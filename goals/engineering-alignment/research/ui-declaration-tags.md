# Shared UI declaration tags

At the provider migration revision `5db7063013`, the declaration rule
reported 29 occurrences of `@since 0.0.0` across 14 files in `@beep/ui`.
All 29 were placeholders. The migration removed those lines only.
The 12 version tags in package overviews stayed in place. No visibility
markers or package exports changed.

## Reproduce the API comparison

From the UI package, run the following at the base and candidate revisions.
Use a different empty output directory for each revision.

```sh
bunx tsrs -p tsconfig.json --emitDeclarationOnly --removeComments \
  --outDir "$output" --tsBuildInfoFile "$output.info"
```

Compare the two directories with `diff -r --exclude='*.map'`. All 26
declaration files had identical paths and bytes. Source maps encode source
positions and change when comment lines move.

The documentation lint config enforces the four declaration tags in the UI
package. The rule fixtures also exercise module overviews, misplaced module
tags, visibility tags and the TSDoc spelling of `@default`. Packages that
use visibility tags still need their own export and consumer checks before
migration.
