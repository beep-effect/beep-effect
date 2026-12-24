# @beep/codegen-kit

This package owns the drift check for generated TypeScript modules: format in memory, compare with the committed file, print the diff, fail.

## Laws

- A check never writes to the generated file or creates its directory.
- Format with the repository's Biome configuration, so a check agrees with the committed format.
- Report every missing and changed module in one failure.
- Use `ChildProcessSpawner` with `node_modules/.bin/biome`; do not add runtime formatter downloads.
- Root `AGENTS.md` and `standards/ARCHITECTURE.md` govern all other package behavior.
