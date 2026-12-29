# GitHub Commands caller verification

At `5db7063013`, the two public leaves built successfully. The package suite
passed 53 tests across nine files. The GitHub Actions output, property and
reachability suites passed another 46 tests across three files.

## Rewrite replay

Read each source at the parent of `1016bbf0ca3` and run `rewriteLeafImports`
from the GitHub Commands test helpers. Each input had one root declaration.
The rewritten bytes matched that file at `1016bbf0ca3` in all 11 cases.
A second pass returned the same bytes and zero replacements. Running the
same rewrite on each file at `5db7063013` also gave zero replacements.

| Directory | Files |
| --- | --- |
| GitHub Actions source | ActionOutputs.ts |
| CLI kit source | CliLog.ts, CliLogger.ts, CliRuntime.ts, Render.ts |
| CLI kit internal source | failureTarget.ts, fileSink.ts, renderGithubLog.ts |
| CLI kit tests | Render.githubLog.test.ts |
| CLI kit internal tests | failureTarget.property.test.ts, renderGithubLog.property.test.ts |

## Package boundary

The package tests check workflow command escaping, neutralization of both
command syntaxes, schema identifiers, the exact manifest and runtime exports,
and TypeScript resolution of public leaves. Negative fixtures exercise the
obsolete root and internal imports. These results cover this migration only.

## Consumer outside the workspace

Build the declarations for Types, Identity and GitHub Commands. In an empty
directory outside the workspace, stage only the three packages’ `dist`
directories and manifests. Set each staged `exports` map to its
`publishConfig.exports` value. Make the external dependencies listed by
those manifests available without their development dependencies. Use the
GitHub Commands `test/fixtures/leaf-imports.ts` as the only input to a
strict TypeScript project with ESNext modules, bundler resolution, no paths,
no ambient types and library checking enabled.

At `5db7063013` this failed with TS2307 because `Id.d.ts` imported
`Get` and `Paths` from `type-fest`. Moving that dependency into Identity’s
consumer dependencies fixed the same check in a fresh directory. Replacing
the input with `test/fixtures/root-import.ts` then produced exactly two
TS2307 errors, one for the package root and one for the internal identity
leaf. This checks declaration resolution only. The package tests cover
runtime resolution in the workspace.
