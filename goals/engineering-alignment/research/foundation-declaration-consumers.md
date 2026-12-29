# Foundation declaration consumers

Fresh declaration-only builds of the 19 foundation packages produced 302
declaration files. With the Identity manifest from #4078 and the consumer
fixes here, an Oxc traversal of imports, named and star re-exports and
TypeScript import types found no undeclared external package names.
The scan excluded relative paths, node built-ins and self references. It
checked dependency, optional dependency and peer dependency names only.

## Isolated type checks

Stage the emitted declarations for Types, Identity, Utils, Schema, MCP Kit
and Technical Drawing in an empty project. Use the publish export maps,
with external dependencies available under each declaring package only.
Compile with strict checking, ESNext modules, bundler resolution, TypeScript
extension imports enabled, no ambient types, no paths and no library skips.

- Import Str, Option and Struct from Utils. Assign the result of applying
  snakeCase to the literal helloWorld to a variable of literal type hello_world.
- Import VERSION from the MCP Kit root and the Technical Drawing namespace
  from its root. Leave the test peer absent.
- In a second project, add the optional Effect Vitest peer and import
  conformance2026 from the MCP Kit test entry point.

Before the fixes, three Utils declarations could not find type-fest, both
root imports failed, and the conformance declaration could not find its
test peer. Both projects compiled after the corrections. The checks cover
type resolution only. They do not establish JavaScript packaging or runtime
behavior outside the workspace.

## Driver and tooling roots

A separate project imported OCCT, PDF Tools, USPTO, Codegen Kit, MCPB Kit
and Repo Configs from their package roots with only emitted declarations
and the publish export maps present. All six imports failed with TS2307
when the maps targeted `./dist/index.ts`. All six resolved with the package
generator's `./dist/index.js` target. This probe used `skipLibCheck` to
isolate root resolution. It did not check transitive declaration types.

The workspace discovery integration test checks string-valued publish
roots under `./dist/` for source targets ending in `.ts` or `.tsx`.
It excludes declaration files and does not inspect conditional export maps.
