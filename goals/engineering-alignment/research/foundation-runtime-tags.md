# Foundation runtime and data declarations

Starting from `eb6df263a51`, the declaration rule now covers four more
foundation packages. The migration removes 285 placeholder versions and
25 public markers from declarations. Prose preserves the meaning of 55
parameter, 19 result and four type parameter tags. Module overviews retain
their metadata.

| Package | Tags removed | Unchanged declaration files | Unchanged fenced examples |
| --- | ---: | ---: | ---: |
| Runtime Env | 119 | 15 | 60 |
| XDG | 49 | 6 | 31 |
| Gate Report | 160 | 24 | 101 |
| JSONC | 60 | 4 | 35 |

For each package, emit declarations with `tsrs -p tsconfig.json --emitDeclarationOnly --removeComments`
to separate directories and build info files at the base and candidate.
Compare the trees excluding source maps. All 49 declarations matched.
Comparing the source outside JSDoc blocks and the fenced examples inside
them also found no changes. The expanded documentation lint passed.

Repeating the [foundation diagnostic](foundation-declaration-tags.md)
left 1,628 findings across CLI Kit (690), Schema (361), Technical Drawing
(285), Utils (140), MCP Kit (116) and JSONL (36). These counts describe
the remaining work and do not exempt any declaration.
