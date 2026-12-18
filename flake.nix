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
