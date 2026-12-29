{
  description = "banki";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs, ... }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (s: f nixpkgs.legacyPackages.${s});

      # The Android SDK is unfree and needs its licence accepted, so it comes from its own nixpkgs import.
      androidPkgs = import nixpkgs {
        system = "x86_64-linux";
        config = {
          allowUnfree = true;
          android_sdk.accept_license = true;
        };
      };
      # Versions follow react-native's gradle/libs.versions.toml (RN 0.88).
      androidSdk =
        (androidPkgs.androidenv.composeAndroidPackages {
          platformVersions = [
            "36"
            "37.0"
          ];
          buildToolsVersions = [
            "36.0.0"
            "37.0.0"
          ];
          ndkVersions = [ "27.1.12297006" ];
          cmakeVersions = [ "3.22.1" ];
          includeNDK = true;
          includeEmulator = true;
          includeSystemImages = true;
          systemImageTypes = [ "default" ];
          abiVersions = [ "x86_64" ];
        }).androidsdk;

      # `nix develop .#android`: JDK, Android SDK, NDK and an emulator, for `just android`. Linux x86_64 only.
      androidShell = androidPkgs.mkShell {
        packages = [
          androidPkgs.nodejs_22
          androidPkgs.just
          androidPkgs.jdk17
          androidSdk
        ];
        shellHook = ''
          export JAVA_HOME=${androidPkgs.jdk17.home}
          export ANDROID_HOME=${androidSdk}/libexec/android-sdk
          export ANDROID_SDK_ROOT=$ANDROID_HOME
          export GRADLE_OPTS="-Dorg.gradle.project.android.aapt2FromMavenOverride=$ANDROID_HOME/build-tools/37.0.0/aapt2"
          export EXPO_NO_TELEMETRY=1
          export PATH=$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH
        '';
      };
    in
    {
      devShells =
        nixpkgs.lib.recursiveUpdate
          (forAllSystems (pkgs: {
            default = pkgs.mkShell {
              packages = [
                pkgs.nodejs_22
                pkgs.just
              ]
              # Headless screenshots of the built app. Linux only.
              ++ pkgs.lib.optionals pkgs.stdenv.isLinux [ pkgs.chromium ];
            };
          }))
          {
            x86_64-linux.android = androidShell;
          };

      # The built web app plus banki's own server (server/, ADR 0018). `nix run` serves it on port 8080
      # (set PORT to change it). With BANKI_DATA set to a folder, it has logins and sync.
      packages = forAllSystems (
        pkgs:
        let
          web = pkgs.buildNpmPackage {
            pname = "banki-web";
            version = "0.1.0";
            nodejs = pkgs.nodejs_22;
            src = pkgs.lib.cleanSourceWith {
              src = ./app;
              filter =
                path: _:
                !builtins.elem (baseNameOf path) [
                  "node_modules"
                  "dist"
                ];
            };
            npmDepsHash = "sha256-jdVhrgng1g+SBW2txQDnK5p/LXXsUnQ/Ov8PYH0Mzr0=";
            installPhase = "cp -r dist $out";
          };
          # The server has no npm packages and no build step: Node runs the TypeScript. It takes one file
          # from the app, so both keep their places.
          sources = pkgs.lib.fileset.toSource {
            root = ./.;
            fileset = pkgs.lib.fileset.unions [
              (pkgs.lib.fileset.fileFilter (
                file: file.hasExt "ts" && !pkgs.lib.hasSuffix ".test.ts" file.name && file.name != "testing.ts"
              ) ./server)
              ./app/src/engine/sync/wire.ts
            ];
          };
          server = pkgs.runCommand "banki-server" { } ''
            cp -r ${sources} $out
            chmod u+w $out
            echo '{ "type": "module" }' > $out/package.json
          '';
          banki = pkgs.writeShellScriptBin "banki" ''
            export BANKI_ROOT=${web}
            exec ${pkgs.nodejs-slim_22}/bin/node --disable-warning=ExperimentalWarning ${server}/server/main.ts "$@"
          '';
        in
        {
          inherit banki web;
          default = banki;
        }
      );

      # `nix fmt` formats the whole tree.
      formatter = forAllSystems (pkgs: pkgs.nixfmt-tree);

      # `nix flake check` fails if a file is not formatted. It runs the same formatter as `nix fmt`.
      checks = forAllSystems (pkgs: {
        format =
          pkgs.runCommand "check-format"
            { nativeBuildInputs = [ self.formatter.${pkgs.stdenv.hostPlatform.system} ]; }
            ''
              cp -r ${self} src && chmod -R +w src && cd src
              HOME=$TMPDIR treefmt --ci --tree-root .
              touch $out
            '';
      });
    };
}
