import { gunzipSync } from "node:zlib";
import { GlobPattern, GlobPatternOptions } from "@beep/glob/GlobPattern";
import {
  ChangeAtom,
  CI_LANE_PARTITIONS,
  CiOperationalPatterns,
  ciOperationalPatterns,
  classifyChangeProfile,
  decideHeavyAdmission,
  decideHeavyLaneSkips,
  docgenLaneModeForChangedPaths,
  HeavyAdmissionEvent,
  plannedCiLanePartitions,
  routeLaneDecisions,
} from "@beep/repo-cli/commands/Ci";
import { ChangedPathStatus, pathAtomKind } from "@beep/repo-cli/commands/Ci/RouteClassify";
import {
  LintPolicyChangeFacts,
  planCoverageAffectedScope,
  planLintPolicyScope,
  readLintPolicySeal,
  workspaceCoverageScopeOwners,
} from "@beep/repo-cli/test/Quality";
import { workspaceManifests } from "@beep/repo-cli-kit/RepoWorkspaces";
import { findRepoRoot } from "@beep/repo-utils/Root";
import { sha256Hex } from "@beep/repo-utils/Sha256Hex";
import { it } from "@beep/test-runner";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { parseWorkflowYaml, yamlAt } from "./support/WorkflowYaml.ts";

const CommitSha = S.String.check(S.isPattern(/^[0-9a-f]{40}$/u));
const CorpusPaths = S.Struct({
  files: S.Array(S.NonEmptyString),
  cases: S.Array(S.Tuple([S.NonEmptyArray(CommitSha), S.Array(S.Tuple([ChangedPathStatus, S.Int]))])),
});
const decodePaths = S.decodeUnknownEffect(S.fromJsonString(CorpusPaths));
const decodeOperationalPatterns = S.decodeUnknownEffect(S.fromJsonString(CiOperationalPatterns));
const decodeLaneShellPatterns = S.decodeUnknownEffect(
  S.Struct({ codegen: S.String, ecosystem: S.String, nix: S.String, desktop_ipc: S.String })
);
const ProfilePathSet = S.Array(
  S.Tuple([
    S.Literals(["docs", "goals/example", "packages/example", "apps/labs/example", ".github/workflows", "scripts"]),
    S.Literals([
      "README.md",
      "SPEC.md",
      "guide.mdx",
      "ops/manifest.json",
      "ops/probe.ts",
      "src/index.ts",
      "tsconfig.json",
      "config.yml",
    ]),
  ])
);
const admissionForPaths = (changedPaths: ReadonlyArray<string>) =>
  decideHeavyAdmission(
    HeavyAdmissionEvent.make({
      eventName: "pull_request",
      labels: [],
      draft: false,
      headRepository: "beep-effect/beep-effect",
      baseRepository: "beep-effect/beep-effect",
      changedPaths,
    })
  );
const decodeString = S.decodeUnknownEffect(S.String);
const decodeSteps = S.decodeUnknownEffect(
  S.Array(
    S.Struct({
      id: S.optionalKey(S.String),
      run: S.optionalKey(S.String),
      if: S.optionalKey(S.String),
    })
  )
);
const GlobList = S.Union([S.String, S.Array(S.String)]);
const decodeHookCommands = S.decodeUnknownEffect(
  S.Record(
    S.String,
    S.Struct({
      glob: S.optionalKey(GlobList),
      exclude: S.optionalKey(GlobList),
    })
  )
);
const globOptions = GlobPatternOptions.make({ dot: true, matchBase: true });
const asPatterns = (value: typeof GlobList.Type) => (Str.isString(value) ? [value] : value);
const compileHookGlob = (glob: string) => GlobPattern.compile(Str.replaceAll("**/", "*/**/")(glob), globOptions);

const readHookSelectors = Effect.fnUntraced(function* (source: string) {
  const document = parseWorkflowYaml(source);
  expect(yamlAt(document, ["glob_matcher"]) ?? "gobwas").toBe("gobwas");
  const commands = yield* decodeHookCommands(yamlAt(document, ["pre-commit", "commands"]));
  return yield* Effect.forEach(
    R.toEntries(commands),
    ([name, command]) =>
      Effect.gen(function* () {
        const include = yield* Effect.forEach(asPatterns(command.glob ?? "**"), compileHookGlob, { concurrency: 1 });
        const exclude = yield* Effect.forEach(asPatterns(command.exclude ?? []), compileHookGlob, { concurrency: 1 });
        return [
          name,
          (path: string) =>
            A.some(include, (glob) => glob.matches(path)) && !A.some(exclude, (glob) => glob.matches(path)),
        ] as const;
      }),
    { concurrency: 1 }
  );
});

const grepMatches = Effect.fnUntraced(function* (pattern: string, files: ReadonlyArray<string>) {
  const grep = yield* ChildProcess.make("grep", ["-zE", "--", pattern], {
    stdin: Stream.make(A.join(files, "\0")).pipe(Stream.encodeText),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [code, stdout, stderr] = yield* Effect.all(
    [
      grep.exitCode,
      grep.stdout.pipe(Stream.decodeText, Stream.mkString),
      grep.stderr.pipe(Stream.decodeText, Stream.mkString),
    ],
    { concurrency: 3 }
  );
  expect([0, 1], stderr).toContain(code);
  const matched = new Set(Str.split(stdout, "\0"));
  return (paths: ReadonlyArray<string>) => A.some(paths, (path) => matched.has(path));
}, Effect.scoped);

const disagreement = (lane: string, verdicts: Readonly<Record<string, boolean>>) => {
  const [runs, skips] = A.partition(R.toEntries(verdicts), ([name, selected]) =>
    selected ? Result.succeed(name) : Result.fail(name)
  );
  return A.isReadonlyArrayNonEmpty(skips) && A.isReadonlyArrayNonEmpty(runs)
    ? [`${lane}: ${A.join(runs, "+")} runs / ${A.join(skips, "+")} skips`]
    : [];
};

it.prop(
  "change profile and heavy admission agree across generated docs, code and CI paths",
  { entries: Arbitrary.schema(ProfilePathSet) },
  ({ entries }) => {
    const paths = A.map(entries, ([directory, file]) => `${directory}/${file}`);
    expect(admissionForPaths(paths).docsOnly).toBe(classifyChangeProfile(ciOperationalPatterns, paths).docsOnly);
  }
);

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))((it) => {
  it.effect(
    "compares current CI selectors on every pinned corpus PR path set",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* findRepoRoot();
        const fixture = yield* path.fromFileUrl(
          new URL("./fixtures/ci-route/differential-paths.json.gz", import.meta.url)
        );
        const { files, cases } = yield* fs
          .readFile(fixture)
          .pipe(Effect.flatMap((bytes) => decodePaths(new TextDecoder().decode(gunzipSync(bytes)))));
        const heads = A.flatMap(cases, ([heads]) => heads);
        expect(heads).toHaveLength(8321);
        expect(A.dedupe(heads)).toHaveLength(heads.length);
        expect(cases).toHaveLength(4385);
        const workflowSource = yield* fs.readFileString(path.join(root, ".github/workflows/check.yml"));
        const workflow = parseWorkflowYaml(workflowSource);
        const hookSource = yield* fs.readFileString(path.join(root, "lefthook.yml"));
        const hooks = yield* readHookSelectors(hookSource);
        const readLaneGate = Effect.fnUntraced(function* (job: string) {
          const steps = yield* decodeSteps(yamlAt(workflow, ["jobs", job, "steps"]));
          return yield* decodeString(
            A.findFirst(steps, (step) => step.id === "lane-gate").pipe(
              O.flatMap((step) => O.fromUndefinedOr(step.run)),
              O.getOrUndefined
            )
          );
        });
        const labsGate = yield* readLaneGate("labs");
        const verifyGate = yield* readLaneGate("verify");
        expect(verifyGate).toContain("codegen|ecosystem)");
        expect(verifyGate).toContain(".lanes[$lane] // empty");
        const desktopGate = yield* readLaneGate("professional-desktop-ipc-stdio");
        const nixGate = yield* readLaneGate("nix");
        expect(desktopGate).toContain(".lanes.desktop_ipc // empty");
        expect(nixGate).toContain(".lanes.nix // empty");
        const labsPattern = yield* decodeString(/grep -Eq '([^']+)'/.exec(labsGate)?.[1]);

        const workflowLabs = yield* grepMatches(labsPattern, files);
        const shellPatterns = yield* fs
          .readFileString(path.join(root, "packages/tooling/tool/cli/src/commands/Ci/CiOperational.patterns.json"))
          .pipe(Effect.flatMap(decodeOperationalPatterns));
        const laneShellPatterns = yield* decodeLaneShellPatterns(shellPatterns.lanes);
        const workflowCodegen = yield* grepMatches(laneShellPatterns.codegen, files);
        const workflowEcosystem = yield* grepMatches(laneShellPatterns.ecosystem, files);
        const workflowNix = yield* grepMatches(laneShellPatterns.nix, files);
        const workflowDesktop = yield* grepMatches(laneShellPatterns.desktop_ipc, files);
        const docsPolicyIf = yield* decodeString(yamlAt(workflow, ["jobs", "docs-policy", "if"]));
        expect(docsPolicyIf).toContain("needs.change-profile.outputs.docs_only == 'true'");
        const testPlan = yield* decodeSteps(yamlAt(workflow, ["jobs", "test-plan", "steps"]));
        expect(A.filter(testPlan, (step) => Str.includes("--plan-partitions")(step.run ?? ""))).toEqual([
          expect.objectContaining({
            id: "unit",
            if: "github.event_name == 'pull_request' && steps.profile.outputs.docs_only != 'true'",
            run: "bun run beep ci lane test-unit --plan-partitions --affected --event-base",
          }),
          expect.objectContaining({
            id: "integration",
            if: "github.event_name == 'pull_request' && steps.profile.outputs.docs_only != 'true'",
            run: 'bun run beep ci lane test-integration --plan-partitions --affected --base "origin/${GITHUB_BASE_REF:-main}"',
          }),
        ]);
        const policySeal = yield* readLintPolicySeal(root).pipe(Effect.flatMap(Effect.fromOption));
        const seal = O.some(policySeal);
        const owners = yield* workspaceCoverageScopeOwners(root);
        const workspaces = yield* workspaceManifests(root);
        const workspacesByPath = workspaces.pipe(
          HashMap.entries,
          A.fromIterable,
          A.map(([name, workspace]) => ({
            name,
            directory: path.relative(root, workspace.dir),
            scripts: workspace.manifest.scripts,
          }))
        );
        const taskOwners = (task: string) =>
          A.filter(
            workspacesByPath,
            ({ directory, scripts }) => HashMap.has(scripts, task) && !Str.startsWith("apps/labs/")(directory)
          );
        const unit = taskOwners("test");
        const integration = taskOwners("test:integration:parallel");
        const unitNames = A.map(unit, ({ name }) => name);
        const integrationNames = A.map(integration, ({ name }) => name);
        const directories = A.sort(
          A.map(workspacesByPath, ({ directory }) => directory),
          Order.mapInput(Order.Number, (directory: string) => -directory.length)
        );
        const pathFacts = A.map(files, (file) => {
          const directory = A.findFirst(directories, (directory) => Str.startsWith(`${directory}/`)(file));
          return {
            file,
            directory,
            atom: ChangeAtom.make({ path: file, kind: pathAtomKind(file, directory), digest: file }),
          };
        });
        const covered = A.map(
          A.filter(owners, (owner) => owner.hasCoverage),
          (owner) => owner.packageName
        );
        const testPartitions = A.filter(CI_LANE_PARTITIONS, (partition) => partition.lane !== "lint");
        const outcomes = A.flatMap(cases, ([witnesses, indexedEntries]) => {
          const entries = A.map(indexedEntries, ([status, index]) => {
            const fact = pathFacts[index];
            return [status, fact] as const;
          });
          const facts = A.getSomes(A.map(entries, ([, fact]) => O.fromUndefinedOr(fact)));
          const paths = A.map(facts, ({ file }) => file);
          expect(paths).toHaveLength(indexedEntries.length);
          const changedDirectories = new Set(A.getSomes(A.map(facts, ({ directory }) => directory)));
          const direct = (inventory: typeof unit) =>
            A.getSomes(
              A.map(inventory, ({ name, directory }) => O.liftPredicate(name, () => changedDirectories.has(directory)))
            );
          const profile = classifyChangeProfile(ciOperationalPatterns, paths);
          const atoms = A.dedupeWith(
            A.map(facts, ({ atom }) => atom),
            (left: ChangeAtom, right: ChangeAtom) => left.kind === right.kind
          );
          const route = new Map(
            A.map(routeLaneDecisions(atoms, []), ({ lane, decision }) => [lane, decision !== "skipped"] as const)
          );
          const admission = admissionForPaths(paths);
          const heavySkips = decideHeavyLaneSkips("pull_request", O.some(paths), O.some(ciOperationalPatterns));
          const coverage = planCoverageAffectedScope(owners, paths);
          const coveredPackages = Match.valueTags(coverage, {
            full: () => covered,
            selected: (scope) => scope.packageNames,
            noop: A.empty<string>,
          });
          const lintPolicy = planLintPolicyScope(
            LintPolicyChangeFacts.make({
              changedPaths: paths,
              deletedPaths: A.getSomes(
                A.map(entries, ([status, fact]) =>
                  O.map(
                    O.filter(O.fromUndefinedOr(fact), () => status === "D"),
                    ({ file }) => file
                  )
                )
              ),
              deprecationPaths: [],
            }),
            seal,
            "corpus-base"
          );
          const stagedPaths = A.getSomes(
            A.map(entries, ([status, fact]) =>
              O.map(
                O.filter(O.fromUndefinedOr(fact), () => status !== "D"),
                ({ file }) => file
              )
            )
          );
          const hookRuns = new Map(A.map(hooks, ([name, matches]) => [name, A.some(stagedPaths, matches)] as const));
          const [testUnit, testIntegration] = profile.docsOnly
            ? ([[], []] as const)
            : ([
                plannedCiLanePartitions("test-unit", unitNames, A.dedupe([...direct(unit), ...coveredPackages])),
                plannedCiLanePartitions("test-integration", integrationNames, direct(integration)),
              ] as const);
          const codeRoute = (relevant: boolean) => !profile.docsOnly && relevant;
          const workflowLanes = [
            ["codegen", profile.lanes.codegen, workflowCodegen],
            ["ecosystem", profile.lanes.ecosystem, workflowEcosystem],
            ["nix", profile.lanes.nix, workflowNix],
            ["desktop-ipc", profile.lanes.desktop_ipc, workflowDesktop],
          ] as const;
          const profileLanes = [
            ["sast", profile.lanes.sast],
            ["security", profile.lanes.security],
          ] as const;
          const differences = [
            ...disagreement("docs-only", { profile: profile.docsOnly, admission: admission.docsOnly }),
            ...disagreement("docs-policy", { route: route.get("docs-policy") === true, hosted: profile.docsOnly }),
            ...disagreement("lint-policy", {
              route: route.get("lint-policy") === true,
              heavy: !A.contains(heavySkips, "lint-policy"),
              scope: lintPolicy._tag === "full",
              jsdocHook: hookRuns.get("jsdoc") === true,
            }),
            ...disagreement("lint", { route: route.get("lint") === true, biomeHook: hookRuns.get("biome") === true }),
            ...disagreement("coverage", { route: route.get("coverage") === true, scope: coverage._tag !== "noop" }),
            ...disagreement("docgen", {
              route: route.get("docgen") === true,
              heavy: !A.contains(heavySkips, "docgen"),
              mode: docgenLaneModeForChangedPaths(paths) !== "none",
            }),
            ...disagreement("labs", { route: route.get("labs") === true, workflow: codeRoute(workflowLabs(paths)) }),
            ...A.flatMap(workflowLanes, ([lane, profile, matches]) =>
              disagreement(lane, {
                route: route.get(lane) === true,
                profile: codeRoute(profile),
                workflow: codeRoute(matches(paths)),
              })
            ),
            ...A.flatMap(profileLanes, ([lane, profile]) =>
              disagreement(lane, {
                route: route.get(lane) === true,
                profile: codeRoute(profile),
              })
            ),
            ...disagreement("test-unit", {
              route: route.get("test-unit") === true,
              testPlan: A.isReadonlyArrayNonEmpty(testUnit),
            }),
            ...disagreement("test-integration", {
              route: route.get("test-integration") === true,
              testPlan: A.isReadonlyArrayNonEmpty(testIntegration),
            }),
            ...A.flatMap(testPartitions, ({ id, lane }) =>
              disagreement(`${lane}/${id}`, {
                route: route.get(lane) === true,
                testPlan: A.contains(lane === "test-unit" ? testUnit : testIntegration, id),
              })
            ),
          ];
          return A.map(differences, (difference) => ({ difference, witnesses }));
        });
        const byDifference = A.groupBy(outcomes, (row) => row.difference);
        const groups = A.sort(R.keys(byDifference), Order.String);
        const rows = yield* Effect.forEach(
          groups,
          (group) =>
            Effect.gen(function* () {
              const witnesses = A.sort(
                A.flatMap(byDifference[group] ?? [], (row) => row.witnesses),
                Order.String
              );
              const digest = yield* sha256Hex(A.join(witnesses, "\n"));
              return `${group} | ${witnesses.length} | ${digest} | ${witnesses[0]}`;
            }),
          { concurrency: 1 }
        );
        const packet = path.join(root, "goals/route-soundness-repair");
        const [report, decision] = yield* Effect.all(
          [
            fs.readFileString(path.join(packet, "research/rout-07-classifier-differential.md")),
            fs.readFileString(path.join(packet, "decisions/2026-11-29-rout-07-corpus-admissions.md")),
          ],
          { concurrency: 2 }
        );
        const baseline = yield* decodeString(
          /## Admitted disagreement groups\n\n```text\n([\s\S]+?)\n```/u.exec(report)?.[1]
        );
        const baselineDigest = yield* sha256Hex(baseline);
        expect(decision).toContain(`Corpus admission SHA-256: \`${baselineDigest}\``);
        expect(rows).toEqual(Str.split(baseline, "\n"));
      }),
    300_000
  );
});
