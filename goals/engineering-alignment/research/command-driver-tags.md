# Commands and Git declaration checks

The declaration rule found 265 unsupported tags in these drivers at
`4beb4b4cd67`. Every deleted line contained only a placeholder version or
a public marker. The 14 module headers and all fenced examples stayed intact.

| Driver | Version placeholders | Public markers | Declaration files |
| --- | ---: | ---: | ---: |
| Commands | 52 | 14 | 5 |
| Git | 167 | 32 | 10 |

Run the expanded `bunx oxlint -c .oxlintrc.docs.json` on both driver source
directories. The migrated sources returned zero findings. Compare the
[declaration output](ui-declaration-tags.md) against the base, then repeat
with `--stripInternal` on both builds. All 15 files matched byte for byte
with comments removed in each comparison.

The package and publish export maps still expose the same paths, including
the existing internal subpaths. This comparison verifies preservation of
those paths and types. Closing the internal subpaths requires a separate
consumer migration.
