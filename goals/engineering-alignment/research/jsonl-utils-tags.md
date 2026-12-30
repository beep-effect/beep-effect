# JSONL and Utils declaration checks

Against `eb6df263a51`, the documentation migration removed 36 unsupported
declaration tags from JSONL and 140 from Utils. Both source trees now run
under the declaration tag rule.

Emit both revisions with separate output directories and build info files
using `tsrs -p tsconfig.json --emitDeclarationOnly --stripInternal --removeComments`.
All 23 public declaration files matched byte for byte, excluding source maps
and the internal directory. All 119 existing fenced examples were unchanged.

For each JSONL export map, resolve the root and the four named modules from
an external consumer with Node's `createRequire`. Both maps resolved all five
entries and rejected `internal/utf8` and `internal/JsonlId` with
`ERR_PACKAGE_PATH_NOT_EXPORTED`. This checks export resolution only.
The helper tests pin the three schema identifiers at runtime.

| Package | Unit tests | Executable examples |
| --- | ---: | ---: |
| JSONL | 92 | 19 |
| Utils | 114 | 5 |

Package type checks and package verification passed for both. The workspace
alias check reported no drift and the Fallow dead-code check had no findings.
