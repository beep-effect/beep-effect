import * as NodeURL from "node:url";
import {
  BootstrapInput,
  buildPortfolioIndexContent,
  canonicalJsonTextPretty,
  compileMaterializationPlan,
  GoalSlug,
  goalsCommand,
  MaterializationPlan,
  PacketEventStoreLive,
  PORTFOLIO_INDEX_PATH,
  renderMaterializationPlanHuman,
} from "@beep/repo-cli/test/Goals";
import { findRepoRoot } from "@beep/repo-utils";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { describe, expect } from "@effect/vitest";
import { assertExitSuccess, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import {
  expectReportedExit,
  gitFixture,
  NodeTestLayer,
  permutedDirectoryReadsFileSystem,
  temporaryWorkingDirectory,
  writeProjectFile,
} from "./support/CommandTest.ts";
import { holdsOnlyWellFormedText } from "./support/WellFormedText.ts";

const decodeGoalSlugEffect = S.decodeEffect(GoalSlug);
const decodeUnknownGoalSlug = S.decodeUnknownEffect(GoalSlug);
const encodeGoalSlugEffect = S.encodeEffect(GoalSlug);
const encodeUnknownMaterializationPlan = S.encodeUnknownEffect(MaterializationPlan);
const isMaterializationPlan2 = S.is(MaterializationPlan);

const FIXTURES_ROOT = NodeURL.fileURLToPath(new URL("./fixtures/goals-plan", import.meta.url));
// biome-ignore lint/suspicious/noUndeclaredEnvVars: Local golden regeneration is an explicit uncached test-authoring mode; REGEN_GOLDENS is declared in turbo.json global.env, which Biome cannot read. Owner: @beep/repo-cli. Exit: Biome reads turbo global.* declarations, or the name joins allowedEnvVars (#1855).
const REGEN = Bun.env.REGEN_GOLDENS === "1";
const PILOT_SLUG = "knowledge-surface-automation";
const PROJECTION_REPEAT_RUNS = 20;

const pilotRepository = Effect.gen(function* () {
  const root = yield* temporaryWorkingDirectory;
  yield* writeProjectFile(`goals/${PILOT_SLUG}/README.md`, "# Pilot\n");
  yield* gitFixture(root);
  return root;
});

const encodePlan = (plan: MaterializationPlan) =>
  Effect.map(encodeUnknownMaterializationPlan(plan), canonicalJsonTextPretty);

const minimalInput = BootstrapInput.make({
  slug: "example-goal",
  title: "Example Goal",
  mission: "Prove the plan compiler.",
  today: "2026-08-17",
});

const fullInput = BootstrapInput.make({
  slug: "full-example-goal",
  title: "Full Example Goal",
  mission: "Prove the fully populated plan compiler.",
  provides: ["goals/bootstrap"],
  requires: ["knowledge/doctor"],
  provenanceExploration: "plan-compiler-exploration",
  provenanceFiles: ["RESEARCH.md", "DECISIONS.md", "MAP.md"],
  today: "2026-08-17",
});

const reportFirstInput = BootstrapInput.make({
  slug: "report-first-goal",
  title: "Report First Goal",
  mission: "Prove the report-first archetype.",
  archetype: "report-first",
  today: "2026-08-17",
});

const expectGolden = Effect.fn("expectGolden")(function* (name: string, plan: MaterializationPlan) {
  const fs = yield* FileSystem.FileSystem;
  const rendered = yield* encodePlan(plan);
  const goldenPath = `${FIXTURES_ROOT}/${name}.json`;
  if (REGEN) {
    yield* fs.makeDirectory(FIXTURES_ROOT, { recursive: true });
    yield* fs.writeFileString(goldenPath, rendered);
    return;
  }
  const golden = yield* fs.readFileString(goldenPath);
  expect(rendered).toBe(golden);
});
const gitPorcelain = (repoRoot: string): string => {
  const result = Bun.spawnSync(["git", "status", "--porcelain"], {
    cwd: repoRoot,
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(result.exitCode, "git status --porcelain must succeed").toBe(0);
  return result.stdout.toString();
};

const proveIndexPermutationParity = Effect.fnUntraced(function* (repoRoot: string) {
  const fs = yield* FileSystem.FileSystem;
  const generated = yield* Effect.forEach(
    A.makeBy(PROJECTION_REPEAT_RUNS, (index) => index),
    (index) =>
      buildPortfolioIndexContent(repoRoot).pipe(
        Effect.provideService(FileSystem.FileSystem, permutedDirectoryReadsFileSystem(fs, index))
      ),
    { concurrency: 1 }
  );
  expect(A.length(generated)).toBe(PROJECTION_REPEAT_RUNS);
  const first = A.head(generated);
  first.pipe(O.isSome, assertTrue);
  if (O.isNone(first)) return generated;
  expect(A.every(generated, (content) => content === first.value)).toBe(true);
  return generated;
});

const proveMinimalCompilerZeroWrite = Effect.fnUntraced(function* (repoRoot: string) {
  const before = gitPorcelain(repoRoot);
  const plan = yield* compileMaterializationPlan(minimalInput, []);
  expect(gitPorcelain(repoRoot)).toBe(before);
  expect(A.length(plan.entries)).toBeGreaterThan(0);
  return plan;
});

const commandTestLayer = PacketEventStoreLive.pipe(Layer.provideMerge(NodeTestLayer));

it.layer(commandTestLayer, { concurrent: false, timeout: "60 seconds" })((it) => {
  describe("goals bootstrap --plan golden fixtures", { concurrent: false }, () => {
    it.effect.prop(
      "round-trips arbitrary goal slugs through the schema codec",
      [Arbitrary.schema(GoalSlug)],
      Effect.fnUntraced(
        function* ([slug]) {
          const encodedGoalSlugEffect = yield* encodeGoalSlugEffect(slug);
          const decodedGoalSlugEffect = yield* decodeGoalSlugEffect(encodedGoalSlugEffect);
          expect(decodedGoalSlugEffect).toBe(slug);
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      ),
      { arbitrary: { runs: 32 } }
    );

    it.effect("pins the minimal standard-delivery plan byte-for-byte", () =>
      Effect.gen(function* () {
        const compileMaterializationPlan1 = yield* compileMaterializationPlan(minimalInput, []);
        yield* expectGolden("bootstrap-minimal", compileMaterializationPlan1);
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("cites only the exploration packet files the caller found", () =>
      Effect.gen(function* () {
        const sourcesOf = Effect.fnUntraced(function* (input: BootstrapInput) {
          const plan = yield* compileMaterializationPlan(input, []);
          const entry = A.findFirst(plan.entries, (row) => Str.endsWith("research/SOURCES.md")(row.path));
          return O.getOrElse(
            O.flatMapNullishOr(entry, (row) => row.payload),
            () => ""
          );
        });
        const partial = yield* sourcesOf(fullInput);
        expect(partial).toContain("`explorations/plan-compiler-exploration/RESEARCH.md`");
        expect(partial).toContain("`explorations/plan-compiler-exploration/MAP.md`");
        expect(partial).not.toContain("BRIEF.md");
        const none = yield* sourcesOf(BootstrapInput.make({ ...fullInput, provenanceFiles: [] }));
        expect(none).toContain("`explorations/plan-compiler-exploration/research/SOURCES.md`");
        expect(none).not.toContain("RESEARCH.md");
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("pins the fully populated plan with capabilities and exploration provenance", () =>
      Effect.gen(function* () {
        const compileMaterializationPlan2 = yield* compileMaterializationPlan(fullInput, []);
        yield* expectGolden("bootstrap-full", compileMaterializationPlan2);
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("pins the report-first archetype plan", () =>
      Effect.gen(function* () {
        const compileMaterializationPlan3 = yield* compileMaterializationPlan(reportFirstInput, []);
        yield* expectGolden("bootstrap-report-first", compileMaterializationPlan3);
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );
  });

  describe("goals bootstrap --plan determinism", { concurrent: false }, () => {
    it.effect("compiles identical bytes and plan ids across repeated runs and permuted input field order", () =>
      Effect.gen(function* () {
        const permuted = BootstrapInput.make({
          today: "2026-08-17",
          mission: "Prove the plan compiler.",
          title: "Example Goal",
          slug: "example-goal",
        });
        const first = yield* compileMaterializationPlan(minimalInput, []);
        const second = yield* compileMaterializationPlan(minimalInput, []);
        const third = yield* compileMaterializationPlan(permuted, []);
        expect(second.planId).toBe(first.planId);
        expect(third.planId).toBe(first.planId);
        const firstBytes = yield* encodePlan(first);
        const secondBytes = yield* encodePlan(second);
        expect(secondBytes).toBe(firstBytes);
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect.prop(
      "property: schema-generated inputs compile deterministic schema-valid plans",
      // A plan id digests the canonical payload, which exists only for
      // well-formed text: the owner refuses an unpaired surrogate.
      [Arbitrary.schema(BootstrapInput).pipe(Arbitrary.filter(holdsOnlyWellFormedText))],
      Effect.fnUntraced(
        function* ([input]) {
          const first = yield* compileMaterializationPlan(input, []);
          const second = yield* compileMaterializationPlan(input, []);
          expect(isMaterializationPlan2(first)).toBe(true);
          expect(second.planId).toBe(first.planId);
          expect(second.entries).toStrictEqual(first.entries);
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      ),
      { arbitrary: fcRuns(32) }
    );
  });

  describe("goals bootstrap --plan input rejection", { concurrent: false }, () => {
    it.effect.each(["Uppercase-Slug", "slug/with/separators", "../escape", "spaced slug", "_template"])(
      "rejects %j at the slug grammar",
      (candidate) =>
        Effect.gen(function* () {
          const outcome = yield* Effect.exit(decodeUnknownGoalSlug(candidate));
          expect(outcome._tag).toBe("Failure");
        }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("fails closed with a slug-exists conflict and no entries", () =>
      Effect.gen(function* () {
        const plan = yield* compileMaterializationPlan(minimalInput, ["example-goal"]);
        expect(A.length(plan.conflicts)).toBe(1);
        expect(plan.conflicts[0]?.reason).toBe("slug-exists");
        expect(A.length(plan.entries)).toBe(0);
        expect(A.length(plan.validations)).toBe(0);
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );
  });

  describe("goals index parity", { concurrent: false }, () => {
    it.effect(
      "regenerates the local index deterministically across all 20 directory permutations",
      () =>
        Effect.gen(function* () {
          const repoRoot = yield* findRepoRoot();
          yield* proveIndexPermutationParity(repoRoot);
          // The local goals/INDEX.md projection is git-ignored workstation state; drift against it is
          // the `goals index --check` command's job (covered below on a temp dir), not this test's.
        }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      60_000
    );
  });

  describe("goals index command", { concurrent: false }, () => {
    const runGoalsCommand = Command.runWith(goalsCommand, { version: "0.0.0" });

    it.effect("accepts an absent or matching local projection and refreshes a stale copy in place", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* fs.makeDirectory("goals", { recursive: true });

          const exit4 = yield* Effect.exit(runGoalsCommand(["index", "--check"]));
          assertExitSuccess(exit4, undefined);
          const exit5 = yield* Effect.exit(runGoalsCommand(["index", "--write"]));
          assertExitSuccess(exit5, undefined);
          const exit6 = yield* Effect.exit(runGoalsCommand(["index", "--check"]));
          assertExitSuccess(exit6, undefined);

          // A stale copy is git-ignored workstation state (left behind by any pull that lands a
          // manifest change) that no hosted lane carries: the check rewrites it instead of failing.
          yield* fs.writeFileString(PORTFOLIO_INDEX_PATH, "# stale local projection\n");
          const exit7 = yield* Effect.exit(runGoalsCommand(["index", "--check"]));
          assertExitSuccess(exit7, undefined);
          const readFileString8 = yield* fs.readFileString(PORTFOLIO_INDEX_PATH);
          const buildPortfolioIndexContent10 = yield* buildPortfolioIndexContent();
          strictEqual(readFileString8, buildPortfolioIndexContent10);
          const logLines9 = yield* TestConsole.logLines;
          deepStrictEqual(A.filter(logLines9, P.isString), [
            "[goals:index] OK: projection generated successfully.",
            "[goals:index] wrote goals/INDEX.md.",
            "[goals:index] OK: projection generated successfully and the local copy matches.",
            "[goals:index] refreshed stale git-ignored goals/INDEX.md from goals/*/ops/manifest.json.",
          ]);
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );
  });

  describe("goals plan human rendering", { concurrent: false }, () => {
    it.effect("renders each entry with its action and ownership, then the conflict count", () =>
      Effect.gen(function* () {
        const plan = yield* compileMaterializationPlan(minimalInput, []);
        const rendered = renderMaterializationPlanHuman(plan);
        expect(rendered).toContain(
          "  create [generated] goals/example-goal/ops/manifest.json: Every byte derives from the input and the archetype."
        );
        expect(rendered).toContain("conflicts (0)");
      })
    );
  });

  describe("goals bootstrap command gate", { concurrent: false }, () => {
    const runGoalsCommand = Command.runWith(goalsCommand, { version: "0.0.0" });

    it.effect("links only the packet files a --from-exploration packet has on disk", () =>
      Effect.andThen(
        temporaryWorkingDirectory,
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* fs.makeDirectory("explorations/half-shaped", { recursive: true });
          yield* fs.writeFileString("explorations/half-shaped/RESEARCH.md", "# Research\n");
          yield* fs.writeFileString("explorations/half-shaped/DECISIONS.md", "# Decisions\n");
          const planned = yield* Effect.exit(
            runGoalsCommand([
              "bootstrap",
              "--slug",
              "half-shaped-goal",
              "--title",
              "Half Shaped Goal",
              "--mission",
              "Cite only what the exploration has.",
              "--from-exploration",
              "half-shaped",
              "--today",
              "2026-11-13",
              "--plan",
              "--json",
            ])
          );
          assertExitSuccess(planned, undefined);
          const logLines = yield* TestConsole.logLines;
          const output = A.join(A.filter(logLines, P.isString), "\n");
          expect(output).toContain("explorations/half-shaped/RESEARCH.md");
          expect(output).toContain("explorations/half-shaped/DECISIONS.md");
          expect(output).not.toContain("explorations/half-shaped/BRIEF.md");
          expect(output).not.toContain("explorations/half-shaped/MAP.md");
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect(
      "rejects an invalid slug and defaults the plan date to the current day",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const invalidSlug = yield* Effect.exit(
              runGoalsCommand([
                "bootstrap",
                "--slug",
                "Not A Slug",
                "--title",
                "Invalid",
                "--mission",
                "The slug grammar refuses this.",
                "--plan",
              ])
            );
            expectReportedExit(invalidSlug);

            // No --today: the compiler falls back to the current date rather
            // than refusing, which is the only path that reads the clock.
            const defaultedDate = yield* Effect.exit(
              runGoalsCommand([
                "bootstrap",
                "--slug",
                "dated-goal",
                "--title",
                "Dated Goal",
                "--mission",
                "Default the capture date from the clock.",
                "--plan",
                "--json",
              ])
            );
            assertExitSuccess(defaultedDate, undefined);
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      30_000
    );

    it.effect(
      "refuses without --plan, on a self-cycle and on an existing slug, and prints JSON and human plans",
      () =>
        Effect.andThen(
          temporaryWorkingDirectory,
          Effect.gen(function* () {
            const missingPlan = yield* Effect.exit(
              runGoalsCommand(["bootstrap", "--slug", "x-goal", "--title", "X", "--mission", "Y."])
            );
            expectReportedExit(missingPlan);

            const selfCycle = yield* Effect.exit(
              runGoalsCommand([
                "bootstrap",
                "--slug",
                "cycle-goal",
                "--title",
                "Cycle",
                "--mission",
                "Self-cycle must refuse.",
                "--today",
                "2026-08-17",
                "--provides",
                "goals/bootstrap",
                "--requires",
                "goals/bootstrap",
                "--plan",
              ])
            );
            expectReportedExit(selfCycle);

            const happy = yield* Effect.exit(
              runGoalsCommand([
                "bootstrap",
                "--slug",
                "fresh-goal",
                "--title",
                "Fresh Goal",
                "--mission",
                "Compile through the command surface.",
                "--today",
                "2026-08-17",
                "--plan",
                "--json",
              ])
            );
            happy.pipe(Exit.isSuccess, assertTrue);

            const humanPlanFor = (slug: string) =>
              Effect.exit(
                runGoalsCommand([
                  "bootstrap",
                  "--slug",
                  slug,
                  "--title",
                  "Human Plan",
                  "--mission",
                  "Print the plan for a reader.",
                  "--today",
                  "2026-08-17",
                  "--plan",
                ])
              );
            const human = yield* humanPlanFor("fresh-goal");
            human.pipe(Exit.isSuccess, assertTrue);

            yield* writeProjectFile("goals/taken-goal/README.md", "# Taken Goal\n");
            const taken = yield* humanPlanFor("taken-goal");
            expectReportedExit(taken);
            const logLines = yield* TestConsole.logLines;
            expect(A.join(A.filter(logLines, P.isString), "\n")).toContain(
              '  slug-exists: Packet "goals/taken-goal" already exists; choose another slug.'
            );
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      30_000
    );
  });

  describe("goals plan zero-write proof", { concurrent: false }, () => {
    it.effect("leaves git status byte-identical around minimal bootstrap compilation", () =>
      Effect.gen(function* () {
        const repoRoot = yield* pilotRepository;
        yield* proveMinimalCompilerZeroWrite(repoRoot);
      })
    );

    for (const mode of ["prune", "owned"]) {
      it.effect(
        `runs all 20 index permutations and the minimal zero-write proof with the pilot declared ${mode}`,
        () =>
          Effect.andThen(
            temporaryWorkingDirectory,
            Effect.gen(function* () {
              const repoRoot = yield* Effect.sync(() => process.cwd());
              yield* writeProjectFile(
                "standards/checkout-prune.jsonc",
                `{ "version": 1, "${mode}": [{ "path": "goals/${PILOT_SLUG}", "why": "Pilot declaration regression" }] }`
              );
              if (mode === "owned")
                yield* writeProjectFile(`goals/${PILOT_SLUG}/README.md`, "# Checkout-owned pilot\n");
              for (const input of [minimalInput, fullInput]) {
                const plan = yield* compileMaterializationPlan(input, []);
                const manifest = O.getOrThrow(
                  A.findFirst(plan.entries, (entry) => Str.endsWith("/ops/manifest.json")(entry.path))
                );
                const payload = yield* S.decodeUnknownEffect(S.String)(manifest.payload);
                yield* writeProjectFile(manifest.path, payload);
              }
              yield* gitFixture(repoRoot);
              const generated = yield* proveIndexPermutationParity(repoRoot);
              expect(A.length(generated)).toBe(20);
              expect(A.getUnsafe(generated, 0)).toContain("example-goal");
              const plan = yield* proveMinimalCompilerZeroWrite(repoRoot);
              expect(plan.slug).toBe(minimalInput.slug);
            })
          ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
        30_000
      );
    }
  });
});
