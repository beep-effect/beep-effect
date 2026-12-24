import { discoverEffectImportSourceFiles, EffectImportRulesOptions } from "@beep/repo-cli/commands/Laws/EffectImports";
import { ReportOnlyInertLaneId } from "@beep/repo-cli/commands/Quality";
import { collectGithubCheckLaneWavesForTesting } from "@beep/repo-cli/commands/Quality/Tasks";
import { detectEffectVitestFindings } from "@beep/repo-cli/test/Lint";
import { GithubCheckLaneSpec, GithubCheckLaneWaveSpec, listSourceFiles } from "@beep/repo-cli/test/Quality";
import { it } from "@beep/test-runner";
import { A } from "@beep/utils";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as S from "effect/Schema";
import * as TestConsole from "effect/testing/TestConsole";
import { Project } from "ts-morph";
import { NodeTestLayer } from "./support/CommandTest.ts";
import { initializeLaneProofRepository, laneProofTestLane, runGit } from "./support/LaneProofRepository.ts";
import { holdEnvironment } from "./support/ProcessEnvironment.ts";

const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));

class ReportOnlyTemplate extends Context.Service<ReportOnlyTemplate, { readonly root: string }>()(
  "@beep/repo-cli/test/quality-report-only-gates.test/ReportOnlyTemplate"
) {}

const ReportOnlyTemplateLive = Layer.effect(
  ReportOnlyTemplate,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "report-only-template-" });
    yield* initializeLaneProofRepository(root);
    yield* fs.makeDirectory(path.join(root, "packages/example"), { recursive: true });
    yield* fs.writeFileString(path.join(root, "package.json"), '{"name":"report-fixture","workspaces":["packages/*"]}');
    yield* fs.writeFileString(
      path.join(root, "packages/example/package.json"),
      '{"name":"@beep/example","version":"0.0.0"}'
    );
    yield* runGit(root, ["add", "."]);
    yield* runGit(root, ["commit", "-m", "report workspace base"]);
    yield* runGit(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
    return { root };
  })
);

const copyReportOnlyRepository = Effect.fn("copyReportOnlyRepository")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const template = yield* ReportOnlyTemplate;
  yield* fs.copy(template.root, root);
});

const TestLayer = Layer.provideMerge(ReportOnlyTemplateLive, NodeTestLayer);

it.layer(TestLayer, { concurrent: false, timeout: "30 seconds" })((it) => {
  describe("quality task adapter", () => {
    describe("report-only cheap gate selection", () => {
      const reportLane = (
        root: string,
        id: string,
        source = "mkdir -p .beep; echo invoked >> .beep/invoked; exit 91"
      ) => GithubCheckLaneSpec.make({ ...laneProofTestLane(root)(id, "preflight", source), tier: "cheap-gates" });

      for (const [name, changedPath, accepted] of [
        ["ordinary report", "docs/reports/probe.md", true],
        ["Unicode and newline report", "docs/reports/日本語\nreport.md", true],
        ["unselected docs source", "docs/run.py", true],
        ["docs JavaScript source, which SAST scans like any other code", "docs/run.ts", false],
        ["selected goal source", "goals/demo/run.ts", false],
        ["selected research source", "research/demo/run.js", false],
        ["package source", "packages/probe.ts", false],
        ["root config", "turbo.json", false],
        ["standard", "standards/policy.md", true],
        ["standards inventory", "standards/inventory.json", false],
        ["goal DOT", "goals/demo/diagram.dot", true],
        ["goal SVG", "goals/demo/diagram.svg", true],
        ["goal helper", "goals/demo/scripts/render.py", true],
        ["goal data", "goals/demo/ops/data.json", true],
        ["root goal governance", "goals/manifest.jsonc", false],
        ["root compiler", "tsconfig.json", false],
        ["exploration", "explorations/demo/data.json", true],
        ["research", "research/demo/chart.svg", true],
        ["root Markdown", "README.md", true],
        ["policy docs", "docs/runbooks/policy.md", true],
        ["hidden report tooling", "docs/reports/.tool/probe.md", true],
        ["hidden tooling after newline directory", "docs/reports/new\nline/.tool/probe.md", true],
        ["terminal newline after Markdown suffix", "docs/reports/probe.md\n", true],
        ["agent instructions", "docs/reports/AGENTS.md", true],
        ["MDX", "docs/reports/probe.mdx", true],
      ] as const) {
        it.effect(`classifies ${name} without inventing proof evidence`, () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const root = yield* fs.makeTempDirectoryScoped({ prefix: "report-only-gates-" });
            yield* copyReportOnlyRepository(root);
            yield* fs.makeDirectory(path.dirname(path.join(root, changedPath)), { recursive: true });
            yield* fs.writeFileString(path.join(root, changedPath), "report\n");
            yield* runGit(root, ["add", "."]);
            yield* runGit(root, ["commit", "-m", "report fixture"]);
            const lanes = [
              reportLane(root, "lint:effect-imports"),
              reportLane(root, "goals:index-check", "exit 23"),
              reportLane(root, "lint:effect-imports-markdown", "exit 24"),
              reportLane(root, "lint:effect-vitest", "exit 25"),
              reportLane(root, "lint:schema-first", "exit 26"),
            ];
            yield* holdEnvironment({
              BEEP_YEET_PROOF_BASE: undefined,
              BEEP_YEET_LANE_PROOF_MODE: "off",
              BEEP_QUALITY_REPORT_ONLY_SKIP: undefined,
            });
            const result = yield* collectGithubCheckLaneWavesForTesting(
              "reports",
              [GithubCheckLaneWaveSpec.make({ wave: "preflight", lanes })],
              "collect-all",
              undefined
            );
            expect(A.map(result.report.lanes, (lane) => lane.status)).toEqual([
              accepted ? "skipped" : "failed",
              "failed",
              "failed",
              "failed",
              "failed",
            ]);
            assertSome(result.report.firstRed, accepted ? "goals:index-check" : "lint:effect-imports");
            expect(result.report.skippedAfterRed).toBe(0);
            const invoked = yield* fs.exists(path.join(root, ".beep/invoked"));
            expect(invoked).toBe(!accepted);
            if (accepted) {
              const skipped = O.getOrThrow(A.head(result.laneReport.lanes));
              assertSome(skipped.reason, "clean docs-only diff; source-only lane inputs unchanged");
              assertNone(skipped.startedAt);
              assertNone(skipped.endedAt);
              assertNone(skipped.durationMs);
              assertNone(skipped.exitCode);
              assertNone(skipped.inputDigest);
              expect(skipped.inputPackages).toEqual([]);
              expect(skipped.inputsCacheable).toBe(false);
            }
          }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
        );
      }

      for (const control of [
        "empty",
        "dirty source",
        "staged source",
        "untracked source",
        "dirty report",
        "deletion",
        "source rename",
        "symlink",
        "executable",
        "missing base",
        "disabled",
        "pinned base mismatch",
        "assume-unchanged hidden source",
        "skip-worktree hidden source",
      ] as const) {
        it.effect(`runs full lanes for ${control}`, () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const root = yield* fs.makeTempDirectoryScoped({ prefix: "report-only-control-" });
            yield* copyReportOnlyRepository(root);
            yield* fs.makeDirectory(path.join(root, "docs/reports"), { recursive: true });
            yield* fs.writeFileString(path.join(root, "source.ts"), "baseline\n");
            yield* fs.writeFileString(path.join(root, "docs/reports/existing.md"), "baseline\n");
            yield* runGit(root, ["add", "."]);
            yield* runGit(root, ["commit", "-m", "control base"]);
            yield* runGit(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
            if (control !== "empty") {
              yield* fs.writeFileString(path.join(root, "docs/reports/probe.md"), "report\n");
              yield* Match.value(control).pipe(
                Match.when("deletion", () => fs.remove(path.join(root, "docs/reports/existing.md"))),
                Match.when("source rename", () => runGit(root, ["mv", "source.ts", "docs/reports/renamed.md"])),
                Match.when("symlink", () =>
                  fs
                    .remove(path.join(root, "docs/reports/probe.md"))
                    .pipe(Effect.andThen(fs.symlink("../../source.ts", path.join(root, "docs/reports/probe.md"))))
                ),
                Match.when("executable", () => fs.chmod(path.join(root, "docs/reports/probe.md"), 0o755)),
                Match.orElse(() => Effect.void)
              );
              yield* runGit(root, ["add", "."]);
              yield* runGit(root, ["commit", "-m", "control report"]);
            }
            const dirtySource = fs.writeFileString(path.join(root, "source.ts"), "changed\n");
            yield* Match.value(control).pipe(
              Match.when("dirty source", () => dirtySource),
              Match.when("assume-unchanged hidden source", () =>
                runGit(root, ["update-index", "--assume-unchanged", "source.ts"]).pipe(Effect.andThen(dirtySource))
              ),
              Match.when("skip-worktree hidden source", () =>
                runGit(root, ["update-index", "--skip-worktree", "source.ts"]).pipe(Effect.andThen(dirtySource))
              ),
              Match.when("staged source", () => dirtySource.pipe(Effect.andThen(runGit(root, ["add", "source.ts"])))),
              Match.when("untracked source", () => fs.writeFileString(path.join(root, "unknown.ts"), "changed\n")),
              Match.when("dirty report", () => fs.writeFileString(path.join(root, "docs/reports/probe.md"), "dirty\n")),
              Match.when("missing base", () => runGit(root, ["update-ref", "-d", "refs/remotes/origin/main"])),
              Match.orElse(() => Effect.void)
            );
            const indexBefore = yield* fs.readFile(path.join(root, ".git/index"));
            const lanes = [
              reportLane(root, "lint:effect-imports"),
              reportLane(root, "quality:jsdoc-ratchet:regenerated"),
            ];
            yield* holdEnvironment({
              BEEP_QUALITY_REPORT_ONLY_SKIP: control === "disabled" ? "0" : "1",
              BEEP_YEET_PROOF_BASE:
                control === "pinned base mismatch" ? "0000000000000000000000000000000000000000" : undefined,
              BEEP_YEET_LANE_PROOF_MODE: "off",
            });
            const result = yield* collectGithubCheckLaneWavesForTesting(
              "reports",
              [GithubCheckLaneWaveSpec.make({ wave: "preflight", lanes })],
              "fail-fast",
              undefined
            );
            expect(A.map(result.report.lanes, (lane) => lane.status)).toEqual(["failed", "not-run-early-stop"]);
            assertSome(result.report.firstRed, "lint:effect-imports");
            expect(result.report.skippedAfterRed).toBe(1);
            const indexAfter = yield* fs.readFile(path.join(root, ".git/index"));
            expect(indexAfter).toEqual(indexBefore);
          }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
        );
      }
      const prepareScannerLinkFixture = Effect.fn("prepareScannerLinkFixture")(function* (
        root: string,
        control: string
      ) {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        if (control === "tracked source link") {
          yield* fs.makeDirectory(path.join(root, "packages/example/src"), { recursive: true });
          yield* fs.symlink("../../../.beep/targets/target.test.ts", path.join(root, "packages/example/src/linked.ts"));
          yield* runGit(root, ["add", "-f", "packages/example/src"]);
        }
        if (control === "tracked directory link" || control === "benign directory link") {
          if (control === "benign directory link") {
            yield* fs.remove(path.join(root, ".beep/targets/target.test.ts"));
            yield* fs.writeFileString(path.join(root, ".beep/targets/data.yaml"), "fixture: true\n");
          }
          const link =
            control === "benign directory link" ? "packages/example/fixtures/linked" : "packages/example/src";
          const absoluteLink = path.join(root, link);
          yield* fs.makeDirectory(path.dirname(absoluteLink), { recursive: true });
          yield* fs.symlink(path.relative(path.dirname(absoluteLink), path.join(root, ".beep/targets")), absoluteLink);
          yield* runGit(root, ["add", "-f", link]);
        }
      });

      const writeScannerInputFixture = Effect.fn("writeScannerInputFixture")(function* (
        root: string,
        control: string,
        badSource: string
      ) {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const write = (file: string, text: string) => fs.writeFileString(path.join(root, file), text);
        const sourceIn = (directory: string, file: string) =>
          fs
            .makeDirectory(path.join(root, directory), { recursive: true })
            .pipe(Effect.andThen(write(`${directory}/${file}`, badSource)));
        return yield* Match.value(control).pipe(
          Match.when("ignored test", () => write("packages/example/test/ignored.test.ts", badSource)),
          Match.when("ignored build test", () => sourceIn("packages/example/build/test", "probe.ts")),
          Match.when("ignored hidden source", () => sourceIn("packages/example/src/.internal", "probe.ts")),
          Match.when("ignored root tsdoc", () => write("tsdoc.json", "{}")),
          Match.when("ignored workspace config", () => write("packages/example/tsconfig.json", "{}")),
          Match.when("ignored pnpm config", () => write("pnpm-workspace.yaml", "packages: []\n")),
          Match.when("ignored config", () => write("packages/example/docgen.json", "{}")),
          Match.when("ordinary generated artifacts", () =>
            Effect.gen(function* () {
              yield* write(".oxlintrc.docs.prebuilt.json", "{}");
              yield* fs.makeDirectory(path.join(root, "packages/example/.next"), { recursive: true });
              yield* write("packages/example/.next/package.json", "{}");
            })
          ),
          Match.when("ignored directory link", () =>
            fs
              .makeDirectory(path.join(root, "packages/example/src"), { recursive: true })
              .pipe(Effect.andThen(fs.symlink("../../../.beep/targets", path.join(root, "packages/example/src/test"))))
          ),
          Match.orElse(() => Effect.void)
        );
      });

      for (const control of [
        "ignored test",
        "ignored build test",
        "ignored config",
        "ignored root tsdoc",
        "ignored workspace config",
        "ignored pnpm config",
        "ordinary generated artifacts",
        "ignored hidden source",
        "tracked source link",
        "tracked directory link",
        "ignored directory link",
        "benign directory link",
      ] as const) {
        it.effect(`checks filesystem scanner inputs for ${control}`, () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const root = yield* fs.makeTempDirectoryScoped({ prefix: "report-scanner-inputs-" });
            yield* copyReportOnlyRepository(root);
            yield* fs.makeDirectory(path.join(root, "packages/example/test"), { recursive: true });
            yield* fs.makeDirectory(path.join(root, ".beep/targets"), { recursive: true });
            const badSource =
              'import * as Effect from "effect/Effect"; import { it } from "vitest"; it("probe", () => Effect.runSync(Effect.void));';
            const project = new Project({ skipAddingFilesFromTsConfig: true });
            const source = project.createSourceFile("packages/example/test/probe.test.ts", badSource);
            const findings = yield* detectEffectVitestFindings(
              source,
              "packages/example/test/probe.test.ts",
              "@beep/example"
            );
            expect(A.some(findings, (finding) => finding.ruleId === "EV001")).toBe(true);
            yield* fs.writeFileString(
              path.join(root, ".git/info/exclude"),
              ".beep/\n.oxlintrc.docs.prebuilt.json\ntsdoc.json\npnpm-workspace.yaml\npackages/example/tsconfig.json\npackages/example/.next/\npackages/example/src/\npackages/example/build/\npackages/example/test/ignored.test.ts\npackages/example/docgen.json\n"
            );
            yield* fs.writeFileString(path.join(root, ".beep/targets/target.test.ts"), badSource);
            yield* prepareScannerLinkFixture(root, control);
            yield* runGit(root, ["add", "."]);
            yield* runGit(root, ["commit", "--allow-empty", "-m", "scanner base"]);
            yield* runGit(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
            yield* fs.makeDirectory(path.join(root, "docs/reports"), { recursive: true });
            yield* fs.writeFileString(path.join(root, "docs/reports/probe.md"), "report\n");
            yield* runGit(root, ["add", "."]);
            yield* runGit(root, ["commit", "-m", "scanner report"]);
            yield* writeScannerInputFixture(root, control, badSource);
            yield* holdEnvironment({
              BEEP_YEET_PROOF_BASE: undefined,
              BEEP_YEET_LANE_PROOF_MODE: "off",
              BEEP_QUALITY_REPORT_ONLY_SKIP: "1",
            });
            const result = yield* collectGithubCheckLaneWavesForTesting(
              "scanner-inputs",
              [
                GithubCheckLaneWaveSpec.make({
                  wave: "preflight",
                  lanes: [
                    reportLane(root, "quality:jsdoc-ratchet:regenerated"),
                    reportLane(root, "lint:effect-imports"),
                  ],
                }),
              ],
              "collect-all",
              undefined
            );
            expect(A.map(result.report.lanes, (lane) => lane.status)).toEqual(
              A.replicate(
                control === "benign directory link" ||
                  control === "ignored build test" ||
                  control === "ordinary generated artifacts"
                  ? "skipped"
                  : "failed",
                2
              )
            );
          }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
        );
      }

      for (const [name, srcDir, kind] of [
        ["literal metachar root", "src[one]", "tracked"],
        ["changed docs source", "../../docs/custom", "changed"],
        ["changed goal source", "../../goals/demo/custom", "changed"],
        ["ignored metachar source", "src[one]", "ignored"],
        ["linked metachar root", "src[one]", "linked"],
        ["explicit node_modules root", "node_modules/custom", "ignored"],
        ["known missing custom root", "missing[one]", "missing"],
        ["entry stat refusal", "src", "denied"],
      ] as const) {
        it.effect(`preserves actual JSDoc discovery for ${name}`, () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const root = yield* fs.makeTempDirectoryScoped({ prefix: "report-custom-source-" });
            yield* copyReportOnlyRepository(root);
            const source = path.join(root, "packages/example", srcDir);
            const file = path.join(source, "ordinary.ts");
            const config = yield* encodeJson({ srcDir });
            yield* fs.writeFileString(path.join(root, "packages/example/docgen.json"), config);
            yield* fs.writeFileString(path.join(root, ".git/info/exclude"), ".beep/\nordinary.ts\n");
            if (kind === "tracked" || kind === "denied" || kind === "changed") {
              yield* fs.makeDirectory(source, { recursive: true });
              yield* fs.writeFileString(file, "export const value = 1;\n");
              yield* runGit(root, ["add", "-f", path.relative(root, file)]);
            }
            if (kind === "linked") {
              yield* fs.makeDirectory(path.join(root, ".beep/custom"), { recursive: true });
              yield* fs.writeFileString(path.join(root, ".beep/custom/ordinary.ts"), "export const value = 1;\n");
              yield* fs.symlink("../../.beep/custom", source);
              yield* runGit(root, ["add", "-f", path.relative(root, source)]);
            }
            yield* runGit(root, ["add", "."]);
            yield* runGit(root, ["commit", "-m", "custom source base"]);
            yield* runGit(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
            yield* fs.makeDirectory(path.join(root, "docs/reports"), { recursive: true });
            yield* fs.writeFileString(path.join(root, "docs/reports/probe.md"), "report\n");
            yield* runGit(root, ["add", "."]);
            yield* runGit(root, ["commit", "-m", "custom source report"]);
            yield* Match.value(kind).pipe(
              Match.when("changed", () =>
                fs
                  .writeFileString(file, "export const value = 2;\n")
                  .pipe(
                    Effect.andThen(runGit(root, ["add", "."])),
                    Effect.andThen(runGit(root, ["commit", "-m", "changed custom scanner input"]))
                  )
              ),
              Match.orElse(() => Effect.void)
            );
            if (kind === "ignored") {
              yield* fs.makeDirectory(source, { recursive: true });
              yield* fs.writeFileString(file, "export const value = 1;\n");
            }
            const run = Effect.gen(function* () {
              if (kind === "denied") {
                const error = yield* listSourceFiles(source, path).pipe(Effect.flip);
                expect(error.message).toContain("Failed to stat");
              } else {
                const actual = yield* listSourceFiles(source, path);
                expect(A.length(actual)).toBe(kind === "missing" ? 0 : 1);
              }
              return yield* collectGithubCheckLaneWavesForTesting(
                "custom-source",
                [
                  GithubCheckLaneWaveSpec.make({
                    wave: "preflight",
                    lanes: [
                      reportLane(root, "quality:jsdoc-ratchet:regenerated"),
                      reportLane(root, "lint:effect-imports"),
                    ],
                  }),
                ],
                "collect-all",
                undefined
              );
            });
            const checked =
              kind === "denied"
                ? run.pipe(
                    Effect.provideService(FileSystem.FileSystem, {
                      ...fs,
                      stat: (target) =>
                        target === file
                          ? Effect.fail(
                              PlatformError.systemError({
                                _tag: "PermissionDenied",
                                module: "FileSystem",
                                method: "stat",
                                pathOrDescriptor: file,
                              })
                            )
                          : fs.stat(target),
                    })
                  )
                : run;
            yield* holdEnvironment({
              BEEP_YEET_PROOF_BASE: undefined,
              BEEP_YEET_LANE_PROOF_MODE: "off",
              BEEP_QUALITY_REPORT_ONLY_SKIP: "1",
            });
            const result = yield* checked;
            expect(A.map(result.report.lanes, (lane) => lane.status)).toEqual(
              A.replicate(kind === "tracked" || kind === "missing" ? "skipped" : "failed", 2)
            );
          }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
        );
      }

      it.effect("preserves default import discovery with an explicit current root", () =>
        Effect.gen(function* () {
          const options = EffectImportRulesOptions.make({
            includePaths: ["src/commands/Quality/Tasks.ts"],
            excludePaths: [],
          });
          const explicit = yield* discoverEffectImportSourceFiles(options, process.cwd());
          const implicit = yield* discoverEffectImportSourceFiles(options);
          expect(explicit).toEqual(implicit);
        })
      );

      for (const control of [
        "all selected",
        "restored generator",
        "retained generator",
        "between selected",
        "mixed checkouts",
        "opt-out",
        "automatic default",
        "unknown opt-in",
        "missing base",
      ] as const) {
        it.effect(`revalidates report-only selection for ${control}`, () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const root = yield* fs.makeTempDirectoryScoped({ prefix: "report-only-revalidation-" });
            yield* copyReportOnlyRepository(root);
            yield* fs.writeFileString(path.join(root, "source.ts"), "export const baseline = true;\n");
            yield* runGit(root, ["add", "source.ts"]);
            yield* runGit(root, ["commit", "-m", "tracked source base"]);
            yield* runGit(root, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
            yield* fs.makeDirectory(path.join(root, "docs/reports"), { recursive: true });
            yield* fs.writeFileString(path.join(root, "docs/reports/probe.md"), "report\n");
            yield* runGit(root, ["add", "."]);
            yield* runGit(root, ["commit", "-m", "clean report"]);
            if (control === "restored generator") {
              yield* fs.writeFileString(path.join(root, "source.ts"), "initially dirty\n");
            }
            const other = yield* fs.makeTempDirectoryScoped({ prefix: "report-only-other-" });
            const command = Match.value(control).pipe(
              Match.when("restored generator", () => "git restore --worktree -- source.ts"),
              Match.whenOr("retained generator", "between selected", () => "echo changed > source.ts"),
              Match.when("missing base", () => "git update-ref -d refs/remotes/origin/main"),
              Match.orElse(() => "exit 0")
            );
            const generator = reportLane(control === "mixed checkouts" ? other : root, "retained:generator", command);
            const selected = A.map(ReportOnlyInertLaneId.literals, (id) => reportLane(root, id));
            const ordered = Match.value(control).pipe(
              Match.when("mixed checkouts", () => [...selected, generator]),
              Match.when("between selected", () => [O.getOrThrow(A.head(selected)), generator, ...A.drop(selected, 1)]),
              Match.orElse(() => [generator, ...selected])
            );
            yield* holdEnvironment({
              BEEP_YEET_PROOF_BASE: undefined,
              BEEP_YEET_LANE_PROOF_MODE: "off",
              BEEP_QUALITY_REPORT_ONLY_SKIP: Match.value(control).pipe(
                Match.when("opt-out", () => "0"),
                Match.when("automatic default", () => undefined),
                Match.when("unknown opt-in", () => "true"),
                Match.orElse(() => "1")
              ),
            });
            const result = yield* collectGithubCheckLaneWavesForTesting(
              "reports",
              [GithubCheckLaneWaveSpec.make({ wave: "preflight", lanes: ordered })],
              "collect-all"
            );
            const opted = A.filter(result.laneReport.lanes, (lane) => S.is(ReportOnlyInertLaneId)(lane.id));
            const statuses = Match.value(control).pipe(
              Match.whenOr("all selected", "restored generator", "automatic default", () => ["skipped", "skipped"]),
              Match.when("between selected", () => ["skipped", "failed"]),
              Match.orElse(() => ["failed", "failed"])
            );
            expect(A.map(opted, (lane) => lane.status)).toEqual(statuses);
          }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
        );
      }
    });
  });
});
