# Driver declarations behind export maps

At `4beb4b4cd67`, the four drivers below already rejected
`./internal/*` through their source and publish export maps. The migration
preserves these maps and removes visibility markers from internal files.
Eleven leading file descriptions now use `@packageDocumentation`. Three
of those headers retain their module version. DuckDB documents statement
effects, execution order and transaction behavior in prose.

| Driver | Declaration versions removed | Internal markers removed | Other tags removed | Public files | Internal files |
| --- | ---: | ---: | ---: | ---: | ---: |
| DuckDB | 33 | 11 | 3 | 4 | 4 |
| M365 MCP | 163 | 7 | 0 | 13 | 3 |
| OCCT | 17 | 43 | 0 | 4 | 4 |
| PDF Tools | 41 | 10 | 0 | 4 | 4 |

## Verification

- Run the expanded documentation lint on all four source directories.
  It reported zero findings after migration. All fenced examples and
  source outside documentation blocks matched the base.
- Repeat the [declaration comparison](ui-declaration-tags.md) per driver.
  All 40 declaration files matched without comments. Repeat with
  `--stripInternal` on both builds. All 25 files outside the internal
  directories matched and none referenced an internal path. The 15
  private files changed because the compiler now retains their declarations.
- For each manifest, stage separate Node resolver fixtures using `exports`
  and `publishConfig.exports`. Place a file at each root and internal target
  with its source or published extension. From outside each package, check
  that `require.resolve` reaches its root and rejects every extensionless
  internal subpath with `ERR_PACKAGE_PATH_NOT_EXPORTED`. All eight root
  resolutions and 30 rejection checks passed. These checks cover package
  resolution only.
