import { checkHolds, holdsCommand } from "@beep/repo-cli/commands/Holds";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as TestConsole from "effect/testing/TestConsole";
import {
  expectReportedExit,
  gitFixture,
  NodeCommandTestLayer,
  temporaryWorkingDirectory,
  writeProjectFile,
} from "./support/CommandTest.ts";

const TestLayer = Layer.mergeAll(NodeCommandTestLayer, TestConsole.layer);

const runHolds = Command.runWith(holdsCommand, { version: "0.0.0" });

const HOLDS = [
  "syncpack.config.ts#heldDependencies.vitest",
  "package.json#overrides.zod",
  "package.json#patchedDependencies.left-pad@1.0.0",
  "osv-scanner.toml#braces",
  "osv-scanner.toml#GHSA-aaaa",
] as const;

const checkout = Effect.fn("HoldsLintTest.checkout")(function* (governed: ReadonlyArray<string>) {
  const root = yield* temporaryWorkingDirectory;
  yield* writeProjectFile("bun.lock", "");
  yield* writeProjectFile("syncpack.config.ts", 'const heldDependencies = ["vitest"];\nexport default {};\n');
  yield* writeProjectFile(
    "package.json",
    '{ "catalog": { "x": "1" }, "overrides": { "zod": "4" }, "patchedDependencies": { "left-pad@1.0.0": "p" } }\n'
  );
  yield* writeProjectFile(
    "osv-scanner.toml",
    '[[PackageOverrides]]\nname = "braces"\n\n[[IgnoredVulns]]\nid = "GHSA-aaaa"\n'
  );
  const governs = A.join(
    A.map(governed, (hold) => `  - ${hold}\n`),
    ""
  );
  yield* writeProjectFile(
    "decisions/2026-12-25-held.md",
    `---\ntitle: Held\ndate: 2026-12-25\nreversal: Drop it.\ngoverns:\n${governs}enforcedBy: []\n---\n\nWhy.\n`
  );
  yield* gitFixture(root);
  return root;
});

it.layer(TestLayer, { timeout: "60 seconds" })((it) => {
  describe("beep holds lint", () => {
    it.effect(
      "passes when a decision file governs every hold",
      Effect.fnUntraced(function* () {
        yield* checkout(HOLDS);
        const earlier = yield* TestConsole.logLines;
        yield* runHolds([]);
        yield* runHolds(["lint"]);
        const lines = yield* TestConsole.logLines;
        expect(A.drop(lines, A.length(earlier))).toEqual([
          "Hold commands:",
          "- bun run beep holds lint",
          "- bun run beep decisions for <file>#<name>",
          "[holds] ok: 5 holds, each with a decision file",
        ]);
      })
    );

    it.effect.each(HOLDS)("refuses %s without a decision file", (hold) =>
      Effect.gen(function* () {
        const root = yield* checkout(A.filter(HOLDS, (other) => other !== hold));
        const { undecided } = yield* checkHolds(root);
        expect(undecided).toEqual([hold]);
        const refused = yield* Effect.exit(runHolds(["lint"]));
        expectReportedExit(refused);
        const lines = yield* TestConsole.logLines;
        expect(lines).toContain(`[holds] ${hold} has no decision file`);
      })
    );

    it.effect(
      "refuses a held package written with backticks without a decision file",
      Effect.fnUntraced(function* () {
        const root = yield* checkout(HOLDS);
        yield* writeProjectFile("syncpack.config.ts", 'const heldDependencies = ["vitest", `effect`];\n');
        const { undecided } = yield* checkHolds(root);
        expect(undecided).toEqual(["syncpack.config.ts#heldDependencies.effect"]);
      })
    );

    it.effect.each(["id = 'GHSA-bbbb'", '"id" = "GHSA-bbbb"', "'id'='GHSA-bbbb'"])(
      "refuses an accepted advisory spelled %s without a decision file",
      Effect.fnUntraced(function* (spelling) {
        const root = yield* checkout(HOLDS);
        yield* writeProjectFile(
          "osv-scanner.toml",
          `[[PackageOverrides]]\nname = "braces"\n\n[[IgnoredVulns]]\nid = "GHSA-aaaa"\n\n[[IgnoredVulns]]\n${spelling}\n`
        );
        const { undecided } = yield* checkHolds(root);
        expect(undecided).toEqual(["osv-scanner.toml#GHSA-bbbb"]);
      })
    );

    it.effect(
      "fails when a file that holds versions cannot be parsed",
      Effect.fnUntraced(function* () {
        const root = yield* checkout(HOLDS);
        yield* writeProjectFile("osv-scanner.toml", "id = \n");
        const failure = yield* Effect.flip(checkHolds(root));
        expect(failure.message).toBe("Failed to parse osv-scanner.toml");
      })
    );

    it.effect(
      "fails when a file that holds versions cannot be read",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* checkout(HOLDS);
        yield* fs.remove(`${root}/osv-scanner.toml`);
        const failure = yield* Effect.flip(checkHolds(root));
        expect(failure.message).toBe("Failed to read osv-scanner.toml");
      })
    );
  });
});
