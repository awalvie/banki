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
    in
    {
      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = [
            pkgs.nodejs_22
            pkgs.just
          ]
          # Headless screenshots of the built app. Linux only.
          ++ pkgs.lib.optionals pkgs.stdenv.isLinux [ pkgs.chromium ];
        };
      });

      # The built web app plus a tiny server. `nix run` serves it on port 8080
      # (set PORT to change it). The app keeps its data in the browser, not here.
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
            npmDepsHash = "sha256-TmWQjDamrwIemiYzGrtFqS9z5xY5bZrJliLbrcZ7/bE=";
            installPhase = "cp -r dist $out";
          };
          banki = pkgs.writeShellApplication {
            name = "banki";
            # Store files all date from 1970, so a browser would keep an old
            # index.html after a deploy. Serve a fresh copy, dated now.
            text = ''
              bb=${pkgs.busybox}/bin
              root=$("$bb/mktemp" -d)
              "$bb/cp" -r ${web}/. "$root"
              "$bb/chmod" -R u+w "$root"
              "$bb/find" "$root" -exec "$bb/touch" {} +
              exec "$bb/httpd" -f -p "''${PORT:-8080}" -h "$root"
            '';
          };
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
