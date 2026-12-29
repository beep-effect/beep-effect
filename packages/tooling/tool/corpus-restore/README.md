# @beep/corpus-restore

Command-line tool that preserves a salvaged corpus and restores its mail, recycle-bin surfaces and legacy Word files.
Every step writes an append-only JSONL ledger under the corpus root, and a step runs only when the sealed archive it
starts from verifies.

The code is tested on made-up data only. A real run needs the corpus back on a disk, mounted at the folder given as
`--corpus-root`.

## Safety boundaries

- Sealed ledgers must stay readable. Do not change a ledger `schemaVersion` string, field name or hash rule;
  `test/restoration-ledger-format.test.ts` pins today's rows.
- Everything `restore-launch` decides stays in `src/CorpusRestore.launcher.ts`. A launch manifest holds the digest of
  that one file, so a rule moved elsewhere is no longer covered by it.
- Keep the order of the launch checks and their exit codes. `test/corpus-restore-launcher.test.ts` pins them.
- Never run `restore-launch` to try it out: each recovery ordinal gets one attempt, and most refusals use it up.
- Tests use made-up data only. Never point a command or a test at a real corpus while working on the code.
- Nothing here imports `@beep/repo-cli`.

## Installation

The package is private and is not published. Check out the repository and install its dependencies from the root:

```bash
bun install
```

## Usage

Run a command from the repository root:

```bash
bun run packages/tooling/tool/corpus-restore/src/bin.ts <command> --corpus-root <directory>
```

| Command | What it does |
| --- | --- |
| `restore-preserve` | Copies the source tree and the root archive into the corpus and seals the archive ledger |
| `restore-verify` | Reads every sealed archive object again and writes a verification report |
| `restore-mail` | Exports one PST store or the complete mail estate |
| `restore-recycle` | Joins recycle-bin metadata with its content and restores the files |
| `restore-legacy-word` | Converts each distinct legacy `.doc` file and checks the rendered pages |
| `restore-accept` | Reconciles the preservation, mail, recycle and legacy Word ledgers into four acceptance records |

`--help` after a command lists its flags. A refused run and a usage error of these six commands exit with code 1.

`restore-mail` and `restore-legacy-word` run their engines inside `bwrap`. They need Java and a Tika jar. `restore-mail`
also needs `pffexport`; `restore-legacy-word` also needs LibreOffice, ImageMagick `compare`, `pdfinfo` and `pdftoppm`.

## Launch a frozen recovery run

`restore-launch` starts `restore-mail` for one recovery ordinal, but only if everything still matches the ordinal's
committed launch manifest. Start it from inside the repository checkout that holds the frozen restore code:

```bash
bun run packages/tooling/tool/corpus-restore/src/bin.ts restore-launch \
  --ordinal 7 \
  --corpus-root <directory> \
  --manifest <launch-manifest.json> \
  --membership-file <membership.json> \
  --state-dir <directory> \
  --tika-jar <tika-app.jar>
```

| Argument | What it is |
| --- | --- |
| `--ordinal` | `7`, `8` or `9` |
| `--corpus-root` | The corpus root. It must exist, and it has no default |
| `--manifest` | The launch manifest of this ordinal (`MailRecoveryRunManifest`) |
| `--membership-file` | The membership file whose digest is in the manifest |
| `--state-dir` | The folder for the started and result files. Use the same folder for every launch |
| `--tika-jar` | The Tika jar whose digest is in the manifest |

A relative location is read from the folder you start the command in.

The labels, the limits and the paths of `pffexport`, `bwrap` and Java come from the manifest. Its `tikaJar` field is a
record only: the jar is the one given as `--tika-jar`. The limits are fixed in the manifest's schema, so a manifest with
other limits is refused.

The checks run in this order, and the first one that fails ends the launch:

| Exit code | Refused when |
| --- | --- |
| 64 | The ordinal is not 7, 8 or 9 |
| 64 | The manifest cannot be read, does not match its schema, or names another ordinal. Its engine paths must be absolute |
| 65 | The ordinal already has a result file, a started file or a log file, or another launch creates one at the same moment |
| 66 | The corpus already has a run folder for the run label |
| 70 | The corpus disk has less than 100,000,000,000 bytes free |
| 71 | `packages/tooling/tool/corpus-restore` or `packages/drivers/libpff` in the checkout differs from the manifest's `codeHead` |
| 72 | The running launcher differs from the manifest's `launchScriptSha256` |
| 73 | The membership file differs from the manifest's `membershipSha256` |
| 74 | The version of `pffexport`, `bwrap` or Java, the real path of Java, or the Tika jar differs from the manifest |
| 75 | The manifest's `objectId` is not this ordinal's member of the membership file |

Each ordinal gets one attempt. The started file is written after the check for code 66, so a refusal with code 70 or
higher uses up the attempt. The log file marks the attempt under the corpus root, so another `--state-dir` does not give a
second one. Compare the manifest with the machine by hand before you launch.

After the started file is written, the launch ends with a result file that holds its exit code, unless the launch itself is
killed. If `restore-mail` runs, the launch exits with the code of `restore-mail`. Any other failure, and a missing
argument or corpus root, exits with code 1. The output goes to `<corpus-root>/logs/corpus-restore/`.

If the started file exists, the result file is missing and nothing is running any more, the launch was killed and the
restore may have stopped halfway. A missing result file is not a reason to launch again, with this ordinal or with a new
one. Keep the log, the ledger, the output and the started file as they are, and first compare the output with the ledger.

`launchScriptSha256` is the digest of the launcher's source file at the frozen commit:

```bash
sha256sum packages/tooling/tool/corpus-restore/src/CorpusRestore.launcher.ts
```

The launcher hashes the file it is running from, so it runs from source only. A built copy is refused with code 72.

## Read a ledger

The ledger schemas are exported, so other code can read a ledger:

```ts
import { decodeTransformationLedgerRecordJson } from "@beep/corpus-restore"
```

## Development

```bash
# Build
bun run build

# Type check
bun run check

# Test
bun run test

# Lint
bun run lint:fix
```

Tests import package source through `@beep/corpus-restore` or other `@beep/*` aliases. Use relative imports only for local helpers, fixtures, and snapshots.

## License

MIT
