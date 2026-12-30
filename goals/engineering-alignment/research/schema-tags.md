# Schema declaration and import checks

Compared with main at `5c63ec710e5`, the declaration rule reported 361
findings before migration and zero after. The 58 edited source files
match after removing JSDoc. Of 203 fenced examples, only the installer
example changed its import. The remote host check and tests remain in place.

With comments removed and internal stripping disabled, all 58 declaration
files matched byte for byte excluding maps. With stripping enabled only
FilePath.shared, the LiteralKit builders and the descriptor installer
changed. No other declaration referenced those modules. Node resolution
against isolated copies of each export map accepted the root and nine
utility leaves and rejected all three private paths.

The package type check, 321 unit tests, 86 doctests and
`bun run beep quality package-verify @beep/schema` passed.
`bun run beep lint schema-topology` and `bun run beep tsconfig-sync --check`
passed.

## Strict comment checks

After the tag pass, Oxlint reported 66 comment warnings. Removing the
package warning override and the email inference exception left zero
warnings or errors. A temporary source probe produced errors for both
a prose comment and a redundant RegExp annotation. The private regex
example now checks an address through EmailString and both email examples
import its public path.

Both declaration sets matched the tag pass byte for byte excluding maps.
The type check, 321 unit tests, 86 doctests and package verification passed
again. The repo CLI negative-types test passed with paired positive cases,
diagnostic locations, codes and reasons. Schema source and tests contain
no inline TypeScript, Oxlint or Fallow suppressions.
