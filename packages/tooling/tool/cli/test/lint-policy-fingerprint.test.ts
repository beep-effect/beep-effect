import { Git } from "@beep/git/Git";
import { lintCommand } from "@beep/repo-cli/commands/Lint";
import { FsUtilsLive, TSMorphServiceLive } from "@beep/repo-utils";
import { it } from "@beep/test-runner";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Cause from "effect/Cause";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as S from "effect/Schema";
import { vi } from "vitest";
import { fixturePackageFiles, policyCliFixtureFiles, writeFixtureFiles } from "./support/PolicyCliFixture.ts";

const gitLayer = Git.layer.pipe(Layer.provide(NodeServices.layer));

const selection = vi.hoisted(() => ({ root: "" }));
vi.mock("@beep/repo-utils", (importOriginal) =>
  importOriginal<typeof import("@beep/repo-utils")>().then((original) => ({
    ...original,
    findRepoRoot: () => (selection.root === "" ? original.findRepoRoot() : Effect.succeed(selection.root)),
  }))
);
const platform = Layer.mergeAll(FsUtilsLive, TSMorphServiceLive).pipe(
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer))
);
const runCommand = Command.runWith(lintCommand, { version: "0.0.0" });
const run = (args: ReadonlyArray<string>) =>
  runCommand(args).pipe(Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({})));
const decodeTurboTasks = S.decodeEffect(
  S.fromJsonString(
    S.Struct({
      tasks: S.Record(
        S.String,
        S.Struct({
          dependsOn: S.Array(S.String).pipe(S.optionalKey),
          inputs: S.Array(S.String).pipe(S.optionalKey),
        })
      ),
    })
  )
);

describe("lint policy-fingerprint", { concurrent: false }, () => {
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "checks and writes the per-task seals independently of formatting and source contents",
      Effect.fnUntraced(function* () {
        const seal = "@beep/repo-cli#lint:policy-fingerprint:";
        const fs = yield* FileSystem.FileSystem;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "fingerprint-gate-" });
        yield* writeFixtureFiles(root, {
          ...policyCliFixtureFiles([
            { group: "foo", imports: ["@beep/helper"] },
            { group: "bar", imports: ["./BarHelper.ts"] },
          ]),
          ...fixturePackageFiles("helper"),
          ...fixturePackageFiles("other"),
          "packages/cli/src/commands/Bar/BarHelper.ts": "export const value = 1;\n",
          "package.json":
            '{\n  "name": "fixture",\n  "workspaces": ["packages/*"],\n  "scripts": {\n    "foo:check": "beep-cli foo --check",\n    "bar:check": "bun run beep bar",\n    "lint:policy-fingerprint": "beep-cli lint policy-fingerprint --check",\n    "lint:policy-fingerprint:shared": "true"\n  }\n}\n',
          "standards/lint-policy.sweeps.jsonc": "{}\n",
        });
        const turboFile = `${root}/turbo.json`;
        const turboBefore =
          '{\n  "tasks": {\n    "//#lint:policy-fingerprint": {\n      "cache": true,\n      "outputs": [],\n      "inputs": []\n    },\n    "//#lint:policy-fingerprint:shared": { "cache": true, "outputs": [], "inputs": ["package.json"] },\n    "//#foo:check": { "dependsOn": ["^build", "//#lint:policy-fingerprint"] },\n    "//#bar:check": { "dependsOn": ["//#lint:policy-fingerprint"] },\n    "untouched": { "inputs": ["keep/**"] }\n  }\n}\n';
        yield* fs.writeFileString(turboFile, turboBefore);
        const file = `${root}/standards/policy-tools.fingerprint.json`;
        const driftMessage = Effect.fnUntraced(function* () {
          const exit = yield* run(["policy-fingerprint", "--check"]).pipe(Effect.exit);
          exit.pipe(Exit.isFailure, assertTrue);
          return Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "";
        });
        yield* Effect.gen(function* () {
          selection.root = root;
          const driftMessage4 = yield* driftMessage();
          expect(driftMessage4).toContain(
            'Policy fingerprint drift: standards/policy-tools.fingerprint.json; turbo.json tasks["//#lint:policy-fingerprint"].inputs;'
          );
          yield* run(["policy-fingerprint", "--write"]);
          const declaration = yield* fs.readFileString(file);
          // No fixture module names the sweeps file, so no seal declares it; the check reads the declaration.
          expect(declaration).not.toContain("standards/lint-policy.sweeps.jsonc");
          expect(declaration).toContain("standards/policy-tools.fingerprint.json");
          const turbo = yield* fs.readFileString(turboFile);
          expect(turbo).toContain('"untouched": { "inputs": ["keep/**"] }');
          const tasks = (yield* decodeTurboTasks(turbo)).tasks;
          expect(tasks["//#foo:check"]?.dependsOn).toEqual(["^build", `${seal}foo`]);
          expect(tasks["//#bar:check"]?.dependsOn).toEqual([`${seal}bar`]);
          expect(tasks[`${seal}foo`]?.dependsOn).toEqual([`${seal}shared`]);
          expect(tasks[`${seal}foo`]?.inputs).toContain("$TURBO_ROOT$/packages/helper/src/index.ts");
          expect(tasks[`${seal}bar`]?.inputs).not.toContain("$TURBO_ROOT$/packages/helper/src/index.ts");
          // The legacy root seal and its `true` script are gone: a CLI-workspace seal needs no script.
          expect(tasks["//#lint:policy-fingerprint:shared"]).toBeUndefined();
          const manifest = yield* fs.readFileString(`${root}/package.json`);
          expect(manifest).not.toContain('"lint:policy-fingerprint:shared"');
          expect(manifest).toContain('"lint:policy-fingerprint": "beep-cli lint policy-fingerprint --check"');
          yield* run(["policy-fingerprint", "--check"]);
          // Idempotent bytes.
          yield* run(["policy-fingerprint", "--write"]);
          const readFileString5 = yield* fs.readFileString(file);
          expect(readFileString5).toBe(declaration);
          const readFileString6 = yield* fs.readFileString(turboFile);
          expect(readFileString6).toBe(turbo);
          // Contents and formatting of inputs are not part of the declaration.
          yield* fs.writeFileString(file, `  ${declaration}  `);
          yield* fs.writeFileString(`${root}/packages/helper/src/index.ts`, "export const value = 2;\n");
          yield* fs.writeFileString(`${root}/.oxlintrc.docs.json`, "changed config");
          yield* run(["policy-fingerprint", "--check"]);
          // A new import edge widens one seal and fails the check until --write.
          yield* fs.writeFileString(
            `${root}/packages/cli/src/commands/Bar/BarHelper.ts`,
            'export { value } from "@beep/other";\n'
          );
          const driftMessage7 = yield* driftMessage();
          expect(driftMessage7).toContain(`turbo.json tasks["${seal}bar"]`);
          yield* run(["policy-fingerprint", "--write"]);
          const readFileString8 = yield* fs.readFileString(file);
          expect(readFileString8).toContain("packages/other/src/index.ts");
          yield* run(["policy-fingerprint", "--check"]);
          // An edge the writer owns is restored; a stale seal is reported.
          yield* fs.writeFileString(turboFile, turboBefore);
          const driftMessage9 = yield* driftMessage();
          expect(driftMessage9).toContain('turbo.json tasks["//#foo:check"].dependsOn');
          yield* run(["policy-fingerprint", "--write"]);
          yield* fs.writeFileString(file, "invalid json");
          const fileDrift = yield* driftMessage();
          expect(fileDrift).toContain(
            "Policy fingerprint drift: standards/policy-tools.fingerprint.json; run bun run beep"
          );
          yield* fs.writeFileString(turboFile, "invalid json");
          const pipe10 = yield* run(["policy-fingerprint", "--write"]).pipe(Effect.isFailure);
          expect(pipe10).toBe(true);
          const readFileString11 = yield* fs.readFileString(file);
          expect(readFileString11).toBe("invalid json");
          yield* fs.remove(turboFile);
          const pipe12 = yield* run(["policy-fingerprint", "--check"]).pipe(Effect.isFailure);
          expect(pipe12).toBe(true);
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              selection.root = "";
            })
          )
        );
      })
    );
  });
  it.layer(platform, { timeout: "30 seconds" })((it) => {
    it.effect(
      "ignores fingerprint drift on a pruned or owned workspace, and on nothing else",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "fingerprint-pruned-" });
        yield* writeFixtureFiles(root, {
          ...policyCliFixtureFiles([
            { group: "foo", imports: ["@beep/helper"] },
            { group: "bar", imports: ["@beep/other"] },
            { group: "baz", imports: ["@beep/hubspot"] },
          ]),
          ...fixturePackageFiles("helper"),
          ...fixturePackageFiles("other"),
          "packages/drivers/hubspot/package.json":
            '{ "name": "@beep/hubspot", "exports": { ".": "./src/index.ts" } }\n',
          "packages/drivers/hubspot/src/index.ts": "export const value = 1;\n",
          "package.json":
            '{\n  "name": "fixture",\n  "workspaces": ["packages/*", "packages/drivers/*"],\n  "scripts": {\n    "foo:check": "beep-cli foo --check",\n    "bar:check": "beep-cli bar --check",\n    "baz:check": "beep-cli baz --check",\n    "lint:policy-fingerprint": "beep-cli lint policy-fingerprint --check"\n  }\n}\n',
          "turbo.json":
            '{\n  "tasks": {\n    "//#lint:policy-fingerprint": { "cache": true, "outputs": [], "inputs": [] },\n    "//#foo:check": { "dependsOn": ["//#lint:policy-fingerprint"] },\n    "//#bar:check": { "dependsOn": ["//#lint:policy-fingerprint"] },\n    "//#baz:check": { "dependsOn": ["//#lint:policy-fingerprint"] }\n  }\n}\n',
        });
        const declare = (declaration: string) =>
          writeFixtureFiles(root, { "standards/checkout-prune.jsonc": `${declaration}\n` });
        // Fails the test unless the drift check's verdict is `expected`.
        const expectPasses = Effect.fnUntraced(function* (expected: boolean) {
          const passed = yield* run(["policy-fingerprint", "--check"]).pipe(Effect.isSuccess);
          expect(passed).toBe(expected);
        });
        yield* Effect.gen(function* () {
          selection.root = root;
          yield* run(["policy-fingerprint", "--write"]);
          yield* expectPasses(true);

          // A product leaf whose directory is gone is pruned: its inputs are not drift.
          yield* fs.remove(`${root}/packages/drivers/hubspot`, { recursive: true });
          yield* expectPasses(true);
          // Under a keep entry the same missing leaf is drift again.
          yield* declare(
            '{ "version": 1, "keep": [{ "path": "packages/drivers/hubspot", "why": "kept", "packageName": "@beep/hubspot" }] }'
          );
          yield* expectPasses(false);

          // An undeclared missing workspace is drift; declared pruned, it is not.
          yield* declare('{ "version": 1 }');
          yield* fs.remove(`${root}/packages/other`, { recursive: true });
          yield* expectPasses(false);
          yield* declare(
            '{ "version": 1, "prune": [{ "path": "packages/other", "why": "not shipped", "packageName": "@beep/other" }] }'
          );
          yield* expectPasses(true);
          yield* declare(
            '{ "version": 1, "prune": [{ "path": "packages/other", "why": "not shipped", "packageName": "@beep/other" }], "keep": [{ "path": "packages/other", "why": "the keep wins" }] }'
          );
          yield* expectPasses(false);

          // A live workspace the checkout replaced: its widened closure is drift unless it is owned.
          yield* writeFixtureFiles(root, {
            ...fixturePackageFiles("other"),
            "packages/other/src/index.ts": 'export { extra } from "./Extra.ts";\n',
            "packages/other/src/Extra.ts": "export const extra = 1;\n",
          });
          yield* declare('{ "version": 1 }');
          yield* expectPasses(false);
          yield* declare(
            '{ "version": 1, "owned": [{ "path": "packages/other", "why": "replaced", "packageName": "@beep/other" }] }'
          );
          yield* expectPasses(true);
          // A difference outside every pruned or owned workspace is still drift.
          yield* writeFixtureFiles(root, {
            "packages/helper/src/index.ts": 'export { more as value } from "./More.ts";\n',
            "packages/helper/src/More.ts": "export const more = 1;\n",
          });
          yield* expectPasses(false);
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              selection.root = "";
            })
          )
        );
      })
    );
  });
});
