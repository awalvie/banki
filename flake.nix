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
            npmDepsHash = "sha256-DNuhfqIvaPtDvkVlsTV4oZYWVwSNE+TCrdNgQCuf1GM=";
            installPhase = "cp -r dist $out";
          };
          # Browsers must check for a new copy on every visit (no-cache), or a
          # phone keeps an old index.html after a deploy.
          caddyfile = pkgs.writeText "Caddyfile" ''
            {
              admin off
              auto_https off
              persist_config off
            }
            :{$PORT:8080} {
              root * {$BANKI_ROOT}
              header Cache-Control "no-cache"
              file_server
            }
          '';
          banki = pkgs.writeShellApplication {
            name = "banki";
            # Store files all date from 1970 and Caddy's ETag uses the date and
            # size, so serve a copy dated now: then each deploy has new ETags.
            text = ''
              bb=${pkgs.busybox}/bin
              root=$("$bb/mktemp" -d)
              "$bb/cp" -r ${web}/. "$root"
              "$bb/chmod" -R u+w "$root"
              "$bb/find" "$root" -exec "$bb/touch" {} +
              state=$("$bb/mktemp" -d)
              export BANKI_ROOT="$root" XDG_DATA_HOME="$state" XDG_CONFIG_HOME="$state"
              exec ${pkgs.caddy}/bin/caddy run --adapter caddyfile --config ${caddyfile}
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
