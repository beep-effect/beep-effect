/**
 * Package-scoped law checks: `beep lint laws`.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { failWithPrintedExit, failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { workspaceMembers } from "@beep/repo-cli-kit/RepoWorkspaces";
import { findRepoRoot } from "@beep/repo-utils";
import { A, Str } from "@beep/utils";
import * as Cause from "effect/Cause";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as S from "effect/Schema";
import { LawsSweepShard } from "../Laws/LawsPackage.model.ts";
import { resolveLawsPackageScope, scanLawsPackage, scanLawsPackages } from "../Laws/LawsPackage.ts";
import { NoTrackedPythonOptions } from "../Laws/NoTrackedPython.model.ts";
import { formatNoTrackedPythonFinding, runNoTrackedPython } from "../Laws/NoTrackedPython.ts";
import { TrackedShellAllowlistOptions } from "../Laws/TrackedShellAllowlist.model.ts";
import { formatTrackedShellFinding, runTrackedShellAllowlist } from "../Laws/TrackedShellAllowlist.ts";
import { resolveLintPackage } from "./internal/LintPackage.ts";
import type { LawsPackageFinding, LawsPackageReport } from "../Laws/LawsPackage.model.ts";

const repositoryLaws = Effect.gen(function* () {
  const shell = yield* runTrackedShellAllowlist(
    TrackedShellAllowlistOptions.make({ cwd: process.cwd(), strictCheck: true })
  );
  yield* Console.log(
    `lint laws: tracked-shell-allowlist; tracked_shell_files=${shell.trackedShellFiles}; findings=${shell.findings.length}`
  );
  yield* Effect.forEach(shell.findings, (finding) => Console.log(`lint laws: ${formatTrackedShellFinding(finding)}`), {
    concurrency: 1,
    discard: true,
  });
  const python = yield* runNoTrackedPython(NoTrackedPythonOptions.make({ cwd: process.cwd(), strictCheck: true }));
  yield* Console.log(
    `lint laws: no-tracked-python; tracked_python_files=${python.trackedPythonFiles}; findings=${python.findings.length}`
  );
  yield* Effect.forEach(
    python.findings,
    (finding) => Console.log(`lint laws: ${formatNoTrackedPythonFinding(finding)}`),
    { concurrency: 1, discard: true }
  );
  const failed = A.getSomes([
    O.liftPredicate("tracked-shell-allowlist", () => shell.strictFailure),
    O.liftPredicate("no-tracked-python", () => python.strictFailure),
  ]);
  if (A.isReadonlyArrayNonEmpty(failed))
    return yield* failWithReportedExit(`lint laws: ${A.join(failed, ", ")} failed.`);
}).pipe(Effect.withSpan("Lint.repositoryLaws"));

const packageLaws = Effect.fn("Lint.packageLaws")(function* (directory: string) {
  const root = yield* findRepoRoot();
  const prefix = yield* resolveLintPackage(root, directory);
  const scope = yield* resolveLawsPackageScope(root, prefix);
  if (!Str.startsWith(prefix, "packages/")) {
    yield* Console.log(`lint laws: skipping package-test-imports for ${prefix}; it only scans packages/.`);
  }
  const report = yield* scanLawsPackage(scope);
  yield* Console.log(`lint laws: ${prefix}; project_source_files=${report.projectSourceFileCount}`);
  for (const finding of report.findings) {
    yield* Console.log(`lint laws: ${finding.law}; findings=${finding.findingCount}; advisory=${finding.advisory}`);
    for (const diagnostic of finding.diagnostics) yield* Console.log(`lint laws: ${diagnostic}`);
    if (finding.strictFailure) return yield* failWithReportedExit(`lint laws: ${finding.law} failed.`);
  }
});

type SweptPackage = readonly [packageDir: string, report: LawsPackageReport];

const strictFindingLines =
  (packageDir: string) =>
  ({ law, diagnostics }: LawsPackageFinding): ReadonlyArray<string> =>
    A.match(diagnostics, {
      onEmpty: () => [`  - ${packageDir} ${law}: failed without a diagnostic`],
      onNonEmpty: (lines) => A.map(lines, (diagnostic) => `  - ${packageDir} ${law}: ${diagnostic}`),
    });

const strictFailureLines = ([packageDir, { findings }]: SweptPackage): ReadonlyArray<string> =>
  A.flatMap(
    A.filter(findings, (finding) => finding.strictFailure),
    strictFindingLines(packageDir)
  );

const brokenScanLines = (packageDir: string, cause: Cause.Cause<unknown>): ReadonlyArray<string> =>
  A.map(Str.split(Cause.pretty(cause), "\n"), (line, index) =>
    index === 0 ? `  - ${packageDir}: ${line}` : `    ${line}`
  );

const reportFindingLines =
  (packageDir: string) =>
  ({ advisory, diagnostics, findingCount, law, strictFailure }: LawsPackageFinding): ReadonlyArray<string> => [
    `lint laws: ${packageDir} ${law}; findings=${findingCount}; advisory=${advisory}`,
    ...(strictFailure ? [] : A.map(diagnostics, (diagnostic) => `lint laws: ${packageDir} ${law}: ${diagnostic}`)),
  ];

const reportLines = ([packageDir, { findings, projectSourceFileCount }]: SweptPackage): ReadonlyArray<string> => [
  `lint laws: ${packageDir}; project_source_files=${projectSourceFileCount}`,
  ...A.flatMap(
    A.filter(findings, (finding) => finding.findingCount > 0),
    reportFindingLines(packageDir)
  ),
];

const sweepPackageLaws = Effect.fn("Lint.sweepPackageLaws")(function* (
  root: string,
  packageDirs: ReadonlyArray<string>
) {
  const swept = yield* scanLawsPackages(root, packageDirs);
  const scanned = A.getSomes(
    A.map(swept, ([packageDir, exit]) => O.map(Exit.getSuccess(exit), (report): SweptPackage => [packageDir, report]))
  );
  const strict = A.flatMap(scanned, strictFailureLines);
  const strictPackages = A.length(A.filter(scanned, (entry) => A.isReadonlyArrayNonEmpty(strictFailureLines(entry))));
  const broken = A.flatMap(swept, ([packageDir, exit]) =>
    O.match(Exit.getCause(exit), {
      onNone: A.empty<string>,
      onSome: (cause) => brokenScanLines(packageDir, cause),
    })
  );
  const brokenPackages = A.length(swept) - A.length(scanned);
  const failedPackages = strictPackages + brokenPackages;
  const lines = [
    ...(A.isReadonlyArrayNonEmpty(strict)
      ? [`[lint:laws] strict law findings in ${strictPackages} package(s):`, ...strict]
      : []),
    ...(A.isReadonlyArrayNonEmpty(broken)
      ? [`[lint:laws] the scan itself failed in ${brokenPackages} package(s):`, ...broken]
      : []),
    ...A.flatMap(scanned, reportLines),
    `lint laws: swept ${A.length(swept)} package(s); failed=${failedPackages}`,
  ];
  yield* Effect.forEach(lines, (line) => Console.log(line), { concurrency: 1, discard: true });
  if (failedPackages > 0) return yield* failWithReportedExit(`lint laws: ${failedPackages} package(s) failed.`);
});

const declaresLawsTask = S.is(S.Struct({ scripts: S.Struct({ "lint:laws": S.String }) }));

const inShard = (shard: O.Option<LawsSweepShard>, index: number): boolean =>
  O.match(shard, { onNone: () => true, onSome: (half) => index % 2 === (LawsSweepShard.is["1/2"](half) ? 0 : 1) });

const sweepEveryPackage = Effect.fn("Lint.sweepEveryPackage")(function* (shard: O.Option<LawsSweepShard>) {
  const root = yield* findRepoRoot();
  const members = yield* workspaceMembers(root);
  const declaring = A.sort(
    A.map(
      A.filter(members, (member) => declaresLawsTask(member.manifestRecord)),
      (member) => member.relativePath
    ),
    Order.String
  );
  if (A.isReadonlyArrayEmpty(declaring)) {
    return yield* failWithPrintedExit("lint laws: no workspace package declares the lint:laws script.");
  }
  yield* sweepPackageLaws(
    root,
    A.filter(declaring, (_, index) => inShard(shard, index))
  );
});

const sweepTargets = Effect.fn("Lint.sweepTargets")(function* (targets: ReadonlyArray<string>) {
  const root = yield* findRepoRoot();
  const resolved = yield* Effect.forEach(targets, (target) => resolveLintPackage(root, target), { concurrency: 1 });
  yield* sweepPackageLaws(root, A.sort(A.dedupe(resolved), Order.String));
});

const runLintLaws = Effect.fn("Lint.laws")(function* ({
  allPackages,
  package: directory,
  shard,
  target,
}: {
  readonly allPackages: boolean;
  readonly package: O.Option<string>;
  readonly shard: O.Option<LawsSweepShard>;
  readonly target: ReadonlyArray<string>;
}) {
  const selections = [allPackages, O.isSome(directory), A.isReadonlyArrayNonEmpty(target)];
  if (A.length(A.filter(selections, (selected) => selected)) > 1) {
    return yield* failWithPrintedExit("lint laws: pass only one of --package, --target and --all-packages.");
  }
  if (O.isSome(shard) && !allPackages) {
    return yield* failWithPrintedExit("lint laws: --shard only splits --all-packages.");
  }
  if (allPackages) return yield* sweepEveryPackage(shard);
  if (A.isReadonlyArrayNonEmpty(target)) return yield* sweepTargets(target);
  return yield* O.match(directory, { onNone: () => repositoryLaws, onSome: packageLaws });
});

/**
 * Runs the package-scoped law checks for one workspace or for several in one
 * process, or the repository-wide laws when no package is named.
 *
 * **Details**
 *
 * `--package <dir>` scans one workspace's TypeScript sources and stops at its
 * first failing law. `--target <dir>`, repeatable, and `--all-packages` scan
 * several workspaces one after another in this process; `--all-packages` takes
 * every workspace whose manifest declares `lint:laws`, and `--shard` splits it
 * over two processes. A sweep reports every package before it fails, with the
 * strict findings first and the package directory on each line. A package whose
 * scan breaks is listed after them with its cause.
 *
 * Without a package the command runs the repository-wide
 * `tracked-shell-allowlist` and `no-tracked-python` laws over the git
 * index in check mode. Both laws report before the command fails, so one run
 * lists the findings of both.
 *
 * **Example** (Inspect the subcommand name)
 *
 * ```ts
 * import { lintLawsCommand } from "@beep/repo-cli/commands/Lint"
 *
 * console.log(lintLawsCommand.name) // laws
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const lintLawsCommand = Command.make(
  "laws",
  {
    allPackages: Flag.Boolean("all-packages").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Scan every workspace package that declares lint:laws, in one process")
    ),
    package: Flag.String("package").pipe(
      Flag.withDescription("Workspace directory to scan; omit it to run the repository-wide laws"),
      Flag.optional
    ),
    shard: Flag.Literals("shard", LawsSweepShard.literals).pipe(
      Flag.withDescription("Scan only this half of the packages --all-packages selects"),
      Flag.optional
    ),
    target: Flag.String("target").pipe(
      Flag.atLeast(0),
      Flag.withDescription("Scan these package directories in one process; repeat for each directory")
    ),
  },
  runLintLaws
).pipe(Command.withDescription("Run the package-scoped law checks, or the repository-wide laws without a package"));
