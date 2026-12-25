/**
 * Hosted CI settings and workflow policy checks.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { Git } from "@beep/git/Git";
import { GitHubClient } from "@beep/github/GitHubClient";
import { Repo } from "@beep/github/Repo";
import { RetryPolicy } from "@beep/github/Resilience";
import { $RepoCliId } from "@beep/identity/packages";
import { decodeYamlTextWith } from "@beep/repo-cli-kit/schema/TextCodec";
import { findRepoRoot } from "@beep/repo-utils";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import { dual, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { runRepoCommandCaptureSplit } from "../../internal/repo-run/index.ts";
import { CiCommandError } from "./Ci.errors.ts";
import { ciPullRequestBaseSha } from "./CiEventBase.ts";
import { CI_LANE_DESCRIPTORS } from "./CiLane.ts";
import { CiSupportJobName, ciCalledJobName } from "./CiLaneJobs.ts";
import { githubStatusSuffix, layerCiGithub } from "./LaneTimings.ts";
import type { GitHubError } from "@beep/github/GitHubError";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

const $I = $RepoCliId.create("commands/Ci/CiGovernance");
const emptyRecord: Readonly<Record<string, unknown>> = {};
const SizeLabel = LiteralKit(["size/S", "size/M", "size/L", "size/XL"]).pipe(
  $I.annoteSchema("SizeLabel", { description: "The mutually exclusive pull request size labels." })
);
class PrSizeLabelDiff extends S.Opaque<PrSizeLabelDiff, { readonly brand: unique symbol }>()(
  S.Struct({ label: SizeLabel, remove: S.Array(S.String), add: S.Boolean }).pipe(
    $I.annoteSchema("PrSizeLabelDiff", { description: "The size label to keep and contradictory labels to remove." })
  )
) {}
const textRecord = S.Record(S.String, S.Unknown);
class WorkflowStep extends S.Opaque<WorkflowStep, { readonly brand: unique symbol }>()(
  S.Struct({
    uses: S.optionalKey(S.String),
    with: S.optionalKey(textRecord),
    env: S.optionalKey(textRecord),
    run: S.optionalKey(S.String),
    if: S.optionalKey(S.Union([S.String, S.Boolean])),
    "continue-on-error": S.optionalKey(S.Union([S.Boolean, S.String])),
  }).pipe(
    $I.annoteSchema("WorkflowStep", {
      description: "Workflow step fields inspected by credential, artifact and gate-report policy.",
    })
  )
) {}
class WorkflowJob extends S.Opaque<WorkflowJob, { readonly brand: unique symbol }>()(
  S.Struct({
    name: S.optionalKey(S.String),
    environment: S.optionalKey(S.Union([S.String, S.Struct({ name: S.String })])),
    env: S.optionalKey(textRecord),
    steps: WorkflowStep.pipe(S.Array, S.optionalKey),
    strategy: S.optionalKey(S.Struct({ matrix: S.Record(S.String, S.Unknown) })),
  }).pipe(
    $I.annoteSchema("WorkflowJob", {
      description: "Projected YAML job for workflow policy and producing-context checks.",
    })
  )
) {}
class WorkflowDocument extends S.Opaque<WorkflowDocument, { readonly brand: unique symbol }>()(
  S.Struct({ on: S.Unknown, concurrency: S.optionalKey(textRecord), jobs: S.Record(S.String, WorkflowJob) }).pipe(
    $I.annoteSchema("WorkflowDocument", { description: "GitHub workflow document with job projections." })
  )
) {}
class RequiredContext extends S.Opaque<RequiredContext, { readonly brand: unique symbol }>()(
  S.Struct({ context: S.String, integration_id: S.Finite.pipe(S.NullOr, S.optionalKey) }).pipe(
    $I.annoteSchema("RequiredContext", { description: "A required status context and its producing integration." })
  )
) {}
class RulesetRule extends S.Opaque<RulesetRule, { readonly brand: unique symbol }>()(
  S.Struct({
    type: S.String,
    parameters: S.optionalKey(
      S.Struct({
        strict_required_status_checks_policy: S.optionalKey(S.Boolean),
        required_status_checks: RequiredContext.pipe(S.Array, S.optionalKey),
      })
    ),
  }).pipe($I.annoteSchema("RulesetRule", { description: "Required status checks projected from a GitHub ruleset." }))
) {}
class Ruleset extends S.Opaque<Ruleset, { readonly brand: unique symbol }>()(
  S.Struct({ id: S.Finite, name: S.String, enforcement: S.String, rules: S.Array(RulesetRule) }).pipe(
    $I.annoteSchema("Ruleset", { description: "Live ruleset state used for capture and drift checking." })
  )
) {}
/**
 * **Example** (Require a named reviewer on the desktop environment)
 *
 * ```ts
 * import { desktopEnvironmentApproved, SettingsEnvironment } from "@beep/repo-cli/commands/Ci"
 *
 * const unreviewed = SettingsEnvironment.make({ protection_rules: [{ type: "required_reviewers", reviewers: [] }] })
 * const reviewed = SettingsEnvironment.make({
 *   protection_rules: [{ type: "required_reviewers", reviewers: [{ type: "User", reviewer: { login: "octocat" } }] }]
 * })
 *
 * console.log(desktopEnvironmentApproved(unreviewed)) // => false
 * console.log(desktopEnvironmentApproved(reviewed)) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SettingsEnvironment extends S.Opaque<SettingsEnvironment, { readonly brand: unique symbol }>()(
  S.Struct({
    protection_rules: S.Array(S.Struct({ type: S.String, reviewers: S.Unknown.pipe(S.Array, S.optionalKey) })),
  }).pipe(
    $I.annoteSchema("SettingsEnvironment", { description: "Desktop environment reviewer rules without secret values." })
  )
) {}
/**
 * **Example** (Find the stale main run holding the concurrency group)
 *
 * ```ts
 * import { HeldRun, heldGroupRunIds } from "@beep/repo-cli/commands/Ci"
 *
 * const stale = HeldRun.make({ id: 101, status: "waiting", created_at: "2026-10-09T12:00:00Z", head_branch: "main" })
 * const successor = HeldRun.make({ id: 102, status: "pending", created_at: "2026-10-09T13:00:00Z", head_branch: "main" })
 * const twoHoursLater = Date.parse("2026-10-09T14:00:00Z")
 *
 * console.log(heldGroupRunIds([stale, successor], twoHoursLater)) // => [101]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class HeldRun extends S.Opaque<HeldRun, { readonly brand: unique symbol }>()(
  S.Struct({ id: S.Finite, status: S.String, created_at: S.String, head_branch: S.String }).pipe(
    $I.annoteSchema("HeldRun", { description: "Main Check run fields required to detect a held concurrency group." })
  )
) {}
class HeldRunList extends S.Opaque<HeldRunList, { readonly brand: unique symbol }>()(
  S.Struct({ workflow_runs: S.Array(HeldRun) }).pipe(
    $I.annoteSchema("HeldRunList", { description: "Main-push Check runs returned by the GitHub API." })
  )
) {}

const stringListOption = S.Array(S.String).pipe(S.decodeUnknownOption);
const textRecordsOption = S.Array(textRecord).pipe(S.decodeUnknownOption);
const SetupAction = S.Struct({ runs: S.Struct({ steps: S.Array(S.Struct({ uses: S.optionalKey(S.String) })) }) });
const decodeSetupAction = SetupAction.pipe(S.decodeUnknownEffect);
const cacheSaveActions = ["actions/cache@", "actions/cache/save@"];
const decodeWorkflowDocument = WorkflowDocument.pipe(S.decodeUnknownEffect);
const PrFileCount = S.Struct({ changed_files: S.Int });
const PrLabels = S.Array(S.Struct({ name: S.String }));
const PendingDeployments = S.Array(S.Unknown);
const decodeRulesetJson = Ruleset.pipe(S.decodeUnknownEffect);
const decodeEnvironmentJson = SettingsEnvironment.pipe(S.decodeUnknownEffect);
const decodeHeldRunsJson = HeldRunList.pipe(S.decodeUnknownEffect);
const decodePendingDeploymentsJson = PendingDeployments.pipe(S.decodeUnknownEffect);
const decodePrFileCountJson = PrFileCount.pipe(S.decodeUnknownEffect);
const decodePrLabelsJson = PrLabels.pipe(S.decodeUnknownEffect);
const snapshotJson = S.fromJsonString(S.Unknown, { space: 2 });
const encodeSnapshotJson = snapshotJson.pipe(S.encodeUnknownEffect);

/**
 * One `gh api` reply: its exit code, its output text and whether the capture
 * bound truncated it.
 *
 * **Details**
 *
 * A zero exit's `output` is stdout alone (the `--include` headers and the body),
 * so advice gh prints on stderr never reaches a parser. A non-zero exit keeps
 * `gh`'s own error line (for example `gh: Not Found (HTTP 404)`) in `output`,
 * after any stdout, so callers that must tell a permission, missing-data or
 * rate-limit failure apart read it from here.
 *
 * **Example** (Record a not-found reply)
 *
 * ```ts
 * import { GithubApiReply } from "@beep/repo-cli/commands/Ci"
 *
 * const reply = GithubApiReply.make({ exitCode: 1, output: "gh: Not Found (HTTP 404)", truncated: false })
 * console.log(reply.exitCode) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GithubApiReply extends S.Opaque<GithubApiReply, { readonly brand: unique symbol }>()(
  S.Struct({
    exitCode: S.Int,
    output: S.String,
    truncated: S.Boolean,
  }).pipe($I.annoteSchema("GithubApiReply", { description: "Exit code and stdout-first text of one gh api request." }))
) {}

interface GithubPolicyClientShape {
  readonly read: (endpoint: string) => Effect.Effect<unknown, CiCommandError>;
  readonly request: (args: ReadonlyArray<string>) => Effect.Effect<GithubApiReply, CiCommandError>;
  readonly write: (route: string, params?: Readonly<Record<string, unknown>>) => Effect.Effect<void, CiCommandError>;
}
/**
 * Read and write access to the GitHub REST API for the governance commands.
 *
 * **Details**
 *
 * `read` (a `GET` of an endpoint path, decoded JSON) and `write` (a REST route
 * such as `DELETE /repos/{owner}/{repo}/issues/{issue_number}/labels/{name}`
 * with its parameters) go through the `@beep/github` `GitHubClient` built by
 * `layerCiGithub` the first time either is used; any failure is a
 * {@link CiCommandError} that reports the state as unknown. `read` repeats a
 * transport, 5xx or rate-limit failure under `RetryPolicy.default` before it
 * fails; `write` is sent once, because GitHub may have applied a write whose
 * answer was lost. `{owner}` and
 * `{repo}` resolve from `GH_REPO` or the checkout's `origin`. `request` stays
 * on `gh api` and returns the raw {@link GithubApiReply}, failing only when `gh`
 * cannot be spawned: the dependency review reads `gh`'s own exit code, error
 * line and `--include` headers from it, which the client does not reproduce.
 *
 * **Example** (Provide a recorded reply in a test)
 *
 * ```ts
 * import { GithubApiReply, GithubPolicyClient } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 * import * as Layer from "effect/Layer"
 *
 * const reply = GithubApiReply.make({ exitCode: 0, output: "[]", truncated: false })
 * const recorded = Layer.succeed(
 *   GithubPolicyClient,
 *   GithubPolicyClient.of({
 *     read: () => Effect.succeed([]),
 *     write: () => Effect.void,
 *     request: () => Effect.succeed(reply),
 *   })
 * )
 * console.log(Layer.isLayer(recorded)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class GithubPolicyClient extends Context.Service<GithubPolicyClient, GithubPolicyClientShape>()(
  $I`GithubPolicyClient`
) {}
const attemptsSuffix = (error: GitHubError): string =>
  RetryPolicy.default.retries(error) ? ` on every one of ${RetryPolicy.default.maxRetries + 1} attempts` : "";
const readFailure = (error: GitHubError) =>
  CiCommandError.make({
    message: `GitHub policy request failed${githubStatusSuffix(error)}${attemptsSuffix(error)}; state is unknown.`,
  });
const writeFailure = (error: GitHubError) =>
  CiCommandError.make({
    message: `GitHub policy request failed${githubStatusSuffix(error)}; state is unknown.`,
  });
const readWithRetries = (request: Effect.Effect<unknown, GitHubError>) =>
  request.pipe(Effect.retry(RetryPolicy.default.schedule<GitHubError>()), Effect.mapError(readFailure));

const makeClient = Effect.fn("CiGovernance.makeClient")(function* (root: string) {
  const capture = yield* Effect.context<SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner>();
  const scope = yield* Effect.scope;
  const github = yield* Effect.cached(
    Layer.buildWithScope(layerCiGithub(root), scope).pipe(Effect.provideContext(capture))
  );
  const request = Effect.fn("CiGovernance.request")(function* (args: ReadonlyArray<string>) {
    // biome-ignore lint/plugin/no-hand-rolled-git-gh-spawn: reads gh exit code, error line and --include headers (D-19)
    const result = yield* runRepoCommandCaptureSplit("gh", ["api", ...args], root).pipe(
      Effect.provide(capture),
      CiCommandError.mapError("GitHub policy request failed; state is unknown.")
    );
    return GithubApiReply.make({ exitCode: result.exitCode, output: result.output, truncated: result.truncated });
  });
  const call = (
    route: string,
    params: Readonly<Record<string, unknown>>,
    settle: (request: Effect.Effect<unknown, GitHubError>) => Effect.Effect<unknown, CiCommandError>
  ) =>
    Effect.flatMap(github, (context) =>
      Effect.gen(function* () {
        const client = yield* GitHubClient;
        const { owner, repo } = yield* Repo;
        return yield* settle(client.requestDecoded(route, { owner, repo, ...params }, S.Unknown));
      }).pipe(Effect.provideContext(context))
    );
  return GithubPolicyClient.of({
    read: Effect.fn("GithubPolicyClient.read")((endpoint: string) => call(`GET /${endpoint}`, {}, readWithRetries)),
    write: Effect.fn("GithubPolicyClient.write")((route: string, params: Readonly<Record<string, unknown>> = {}) =>
      call(route, params, Effect.mapError(writeFailure)).pipe(Effect.asVoid)
    ),
    request,
  });
});

/**
 * Live {@link GithubPolicyClient} running `gh api` from the repository root.
 *
 * **Details**
 *
 * The client captures its platform dependencies once and builds its GitHub layer on first use, so a
 * client used only for `request` never reads a token.
 *
 * **Example** (Provide the live client)
 *
 * ```ts
 * import { GithubPolicyClientLive } from "@beep/repo-cli/commands/Ci"
 * import * as Layer from "effect/Layer"
 *
 * console.log(Layer.isLayer(GithubPolicyClientLive)) // true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const GithubPolicyClientLive = Layer.effect(
  GithubPolicyClient,
  findRepoRoot().pipe(CiCommandError.mapError("Failed to locate repository root."), Effect.flatMap(makeClient))
);
const strings = S.decodeUnknownOption(S.String);
const stringAt = (record: Readonly<Record<string, unknown>>, key: string): string =>
  pipe(
    O.fromUndefinedOr(record[key]),
    O.flatMap(strings),
    O.getOrElse(() => "")
  );
const recordOption = S.decodeUnknownOption(textRecord);
const TurboWriteTokenSecret = LiteralKit(["secrets.TURBO_TOKEN", "secrets.TURBO_CACHE_WRITE_TOKEN"]).pipe(
  $I.annoteSchema("TurboWriteTokenSecret", {
    description: "A workflow secret reference that carries the Turbo remote-cache write token.",
  })
);
const mentionsWriteToken = (text: string): boolean =>
  A.some(TurboWriteTokenSecret.literals, (reference) => Str.includes(reference)(text));
const hasWriteToken = (record: Readonly<Record<string, unknown>>): boolean =>
  A.some(R.values(record), (value) => O.exists(strings(value), mentionsWriteToken));
const jobsFor = (workflow: WorkflowDocument) => R.toEntries(workflow.jobs);
const environmentName = (job: WorkflowJob): string =>
  S.is(S.String)(job.environment) ? job.environment : (job.environment?.name ?? "");
const isMatrixWriter = (job: WorkflowJob, file: string, id: string): boolean =>
  job.strategy === undefined ||
  Str.includes("matrix.uses_turbo == 'true'")(environmentName(job)) ||
  (file === "check.yml" &&
    A.contains(["lint-shard", "test-unit-shard", "test-integration-shard", "property-laws-shard"], id));

const writerEnvironmentAllowed = (job: WorkflowJob): boolean => {
  const env = environmentName(job);
  return (
    env === "turbo-cache-write" ||
    (Str.includes("github.event_name == 'push'")(env) && Str.includes("turbo-cache-write")(env))
  );
};
const jobCredentialRecords = (job: WorkflowJob) => [
  job.env ?? emptyRecord,
  ...A.flatMap(job.steps ?? [], (step) => [step.with ?? emptyRecord, step.env ?? emptyRecord]),
];
const callerGuardDiagnostics = (id: string, step: WorkflowStep) =>
  A.flatMap([...R.values(step.with ?? emptyRecord), ...R.values(step.env ?? emptyRecord)], (value) =>
    O.exists(strings(value), (text) => mentionsWriteToken(text) && !Str.includes("github.event_name == 'push'")(text))
      ? [`${id}: writer input must stay guarded in the caller workflow`]
      : []
  );
const artifactRetentionDiagnostics = (id: string, step: WorkflowStep) =>
  Str.startsWith("actions/upload-artifact@")(step.uses ?? "") && step.with?.["retention-days"] === undefined
    ? [`${id}: artifact retention-days missing`]
    : [];
const GATE_REPORTS_ACTION = "./.github/actions/gate-reports";
const GATE_REPORTS_STAGE = "${{ runner.temp }}/gate-reports/";
const GATE_REPORTS_RETENTION_DAYS = 30;
const isUploadStep = (step: WorkflowStep): boolean => Str.startsWith("actions/upload-artifact@")(step.uses ?? "");
const CI_LANE_COMMAND = /\bci\s+lane\s/u;
const runsCiLane = (step: WorkflowStep): boolean => O.isSome(Str.match(CI_LANE_COMMAND)(step.run ?? ""));
const rendersGateReports = (step: WorkflowStep): boolean => step.uses === GATE_REPORTS_ACTION;
const uploadsGateReports = (step: WorkflowStep): boolean =>
  isUploadStep(step) && step.with?.path === GATE_REPORTS_STAGE;
const SuppressingStatusCheck = LiteralKit(["success()", "failure()"]).pipe(
  $I.annoteSchema("SuppressingStatusCheck", {
    description: "Status-check functions that stop a gate-report step from running after its lane fails.",
  })
);
const runsOnEveryOutcome = (condition: string): boolean =>
  Str.includes("always()")(condition) &&
  !A.some(SuppressingStatusCheck.literals, (check) => Str.includes(check)(condition));
const runsAsMeasurement = (step: WorkflowStep): boolean =>
  O.exists(strings(step.if), runsOnEveryOutcome) && step["continue-on-error"] === true;
const reportStepDiagnostics = (id: string, step: WorkflowStep) =>
  runsAsMeasurement(step)
    ? []
    : [`${id}: gate report step must run on always(), without success() or failure(), and continue on error`];
const reportUploadDiagnostics = (id: string, step: WorkflowStep) => [
  ...(runsAsMeasurement(step)
    ? []
    : [`${id}: gate report upload must run on always(), without success() or failure(), and continue on error`]),
  ...(O.exists(strings(step.with?.name), Str.startsWith("task-outcomes-"))
    ? []
    : [`${id}: gate report upload must be named task-outcomes-<run>-<attempt>-<job>-<partition>`]),
  ...(step.with?.["include-hidden-files"] === true ? [] : [`${id}: gate report upload must include hidden files`]),
  ...(step.with?.["retention-days"] === GATE_REPORTS_RETENTION_DAYS
    ? []
    : [`${id}: gate report upload must keep retention-days ${GATE_REPORTS_RETENTION_DAYS}`]),
];
const stepOrderDiagnostics = (id: string, steps: ReadonlyArray<WorkflowStep>) => {
  const lastLane = O.getOrElse(A.findLastIndex(steps, runsCiLane), () => -1);
  const report = A.findFirstIndex(steps, rendersGateReports);
  const upload = A.findFirstIndex(steps, uploadsGateReports);
  return [
    ...(O.exists(report, (index) => index < lastLane)
      ? [`${id}: gate report step must follow the job's last ci lane step`]
      : []),
    ...(O.exists(upload, (index) => O.exists(report, (reportIndex) => index < reportIndex))
      ? [`${id}: gate report upload must follow the gate report step`]
      : []),
  ];
};
const gateReportDiagnostics = (id: string, job: WorkflowJob) => {
  const steps = job.steps ?? [];
  if (!A.some(steps, (step) => runsCiLane(step) || rendersGateReports(step) || uploadsGateReports(step))) return [];
  return [
    ...O.match(A.findFirst(steps, rendersGateReports), {
      onNone: () => [`${id}: gate job does not render gate reports through ${GATE_REPORTS_ACTION}`],
      onSome: (step) => reportStepDiagnostics(id, step),
    }),
    ...O.match(A.findFirst(steps, uploadsGateReports), {
      onNone: () => [`${id}: gate job does not upload ${GATE_REPORTS_STAGE}`],
      onSome: (step) => reportUploadDiagnostics(id, step),
    }),
    ...stepOrderDiagnostics(id, steps),
  ];
};
const jobWorkflowDiagnostics = (file: string, id: string, job: WorkflowJob) => [
  ...gateReportDiagnostics(id, job),
  ...(A.some(jobCredentialRecords(job), hasWriteToken) &&
  (!writerEnvironmentAllowed(job) || !isMatrixWriter(job, file, id))
    ? [`${id}: write token requires the trusted Turbo writer environment`]
    : []),
  ...(hasWriteToken(job.env ?? emptyRecord) ? [`${id}: job-level writer credential bypasses setup policy`] : []),
  ...A.flatMap(job.steps ?? [], (step) => [
    ...callerGuardDiagnostics(id, step),
    ...artifactRetentionDiagnostics(id, step),
  ]),
];

/**
 * Check parsed workflow policy, including cache writer isolation, artifact lifetime and gate-report uploads.
 *
 * **Details**
 *
 * Two secret references carry the Turbo write token: `secrets.TURBO_TOKEN` (the Worker cache,
 * turbo-cache stage 2) and `secrets.TURBO_CACHE_WRITE_TOKEN` (the AWS cache, which P6 retires). The
 * writer-isolation rules hold for either.
 *
 * **Example** (Reject a write token without an environment)
 *
 * ```ts
 * import { workflowPolicyDiagnostics } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 * const check = workflowPolicyDiagnostics("fixture.yml", "on: push\njobs:\n  bad:\n    env:\n      TURBO_TOKEN: '${{ secrets.TURBO_TOKEN }}'\n")
 * Effect.isEffect(check) // => true
 * ```
 *
 * @category diagnostics
 * @since 0.0.0
 */
export const workflowPolicyDiagnostics = Effect.fn("CiGovernance.workflowPolicyDiagnostics")(function* (
  file: string,
  text: string
) {
  const workflow = yield* decodeYamlTextWith(decodeWorkflowDocument)(text).pipe(
    CiCommandError.mapError(`Cannot parse ${file}.`)
  );
  const diagnostics = A.flatMap(jobsFor(workflow), ([id, job]) => jobWorkflowDiagnostics(file, id, job));
  const triggers = O.getOrElse(recordOption(workflow.on), () => emptyRecord);
  const push = O.flatMap(O.fromUndefinedOr(triggers.push), recordOption);
  const branches = O.flatMap(push, (value) => stringListOption(value.branches));
  if (
    O.exists(branches, A.contains("main")) &&
    workflow.concurrency !== undefined &&
    workflow.concurrency["cancel-in-progress"] !== false &&
    stringAt(workflow.concurrency, "cancel-in-progress") !== "${{ github.event_name == 'pull_request' }}"
  )
    return [...diagnostics, "main pushes must not be cancelled by workflow concurrency"];
  return diagnostics;
});

/**
 * Check that the setup action declares no step that saves an Actions cache.
 *
 * **Details**
 *
 * Pull requests run the composite action with their own code, so a save step
 * there could seed an entry a trusted main run later restores. Trusted cache
 * entries are written only by push-gated workflow steps.
 *
 * **Example** (A restore-only action)
 *
 * ```ts
 * import { setupActionSavesNoCache } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 * Effect.isEffect(setupActionSavesNoCache("runs:\n  steps: []\n")) // => true
 * ```
 *
 * @category predicates
 * @since 0.0.0
 */
export const setupActionSavesNoCache = Effect.fn("CiGovernance.setupActionSavesNoCache")(function* (text: string) {
  const action = yield* decodeYamlTextWith(decodeSetupAction)(text).pipe(
    CiCommandError.mapError("Cannot parse setup action.")
  );
  return !A.some(action.runs.steps, (step) =>
    A.some(cacheSaveActions, (prefix) => Str.startsWith(prefix)(step.uses ?? ""))
  );
});

const migrationJobName = /^\$\{\{ needs\.admission\.outputs\.[a-z_]+ == 'true' && '([^']+)' \|\| '([^']+)' \}\}$/u;

/**
 * Expand YAML job names into their hosted check contexts.
 *
 * **Details**
 *
 * A check.yml job named by a `needs.admission.outputs.<flag> == 'true' && 'A' || 'B'`
 * expression advertises both contexts: the coverage and integration migration
 * jobs take their live name from whether the resolved reusable heavy workflow
 * still declares the context they are taking over.
 *
 * **Example** (A static job name)
 *
 * ```ts
 * import { workflowJobContexts } from "@beep/repo-cli/commands/Ci"
 * import * as Effect from "effect/Effect"
 * Effect.isEffect(workflowJobContexts("check.yml", "on: push\njobs:\n  lint:\n    name: Lint\n")) // => true
 * ```
 *
 * @category parsing
 * @since 0.0.0
 */
export const workflowJobContexts = Effect.fn("CiGovernance.workflowJobContexts")(function* (
  file: string,
  text: string
) {
  const workflow = yield* decodeYamlTextWith(decodeWorkflowDocument)(text).pipe(
    CiCommandError.mapError(`Cannot parse ${file}.`)
  );
  return A.flatMap(jobsFor(workflow), ([id, job]) => {
    const name = job.name ?? id;
    const migration = file === "check.yml" ? O.fromNullOr(migrationJobName.exec(name)) : O.none();
    if (O.isSome(migration)) return [migration.value[1] ?? name, migration.value[2] ?? name];
    const include = pipe(
      O.fromUndefinedOr(job.strategy?.matrix.include),
      O.flatMap(textRecordsOption),
      O.getOrElse(A.empty)
    );
    const names = name === "${{ matrix.name }}" ? A.map(include, (row) => stringAt(row, "name")) : [name];
    return A.map(names, (context) =>
      file === "heavy.yml" ? ciCalledJobName(context, CiSupportJobName.Enum.Heavy) : context
    );
  });
});

/**
 * Compute one size label and the contradictory labels to remove.
 *
 * **Example** (Retain the matching label)
 *
 * ```ts
 * import { prSizeLabelDiff } from "@beep/repo-cli/commands/Ci"
 * prSizeLabelDiff(25, ["size/S", "size/L", "bug"]).remove // => ["size/S"]
 * ```
 *
 * @param count - Number of changed files in the pull request.
 * @param labels - Current label names, including unrelated labels to retain.
 * @returns The target size label and the add/remove operations required to reconcile it.
 * @category utilities
 * @since 0.0.0
 */
export const prSizeLabelDiff: {
  (labels: ReadonlyArray<string>): (count: number) => PrSizeLabelDiff;
  (count: number, labels: ReadonlyArray<string>): PrSizeLabelDiff;
} = dual(2, (count: number, labels: ReadonlyArray<string>): PrSizeLabelDiff => {
  const label = count > 50 ? "size/XL" : count > 20 ? "size/L" : count > 10 ? "size/M" : "size/S";
  return PrSizeLabelDiff.make({
    label,
    remove: A.filter(labels, (current) => Str.startsWith("size/")(current) && current !== label),
    add: !A.contains(labels, label),
  });
});

/**
 * Identify a waiting main Check run older than an hour with a pending successor.
 *
 * **Example** (A healthy run list)
 *
 * ```ts
 * import { heldGroupRunIds } from "@beep/repo-cli/commands/Ci"
 * heldGroupRunIds([], 0) // => []
 * ```
 *
 * @param runs - Main Check runs ordered by their GitHub creation timestamps.
 * @param nowMillis - Current Unix epoch time in milliseconds.
 * @returns Waiting run identifiers whose pending successors indicate a held concurrency group.
 * @category diagnostics
 * @since 0.0.0
 */
export const heldGroupRunIds: {
  (nowMillis: number): (runs: ReadonlyArray<HeldRun>) => ReadonlyArray<number>;
  (runs: ReadonlyArray<HeldRun>, nowMillis: number): ReadonlyArray<number>;
} = dual(
  2,
  (runs: ReadonlyArray<HeldRun>, nowMillis: number): ReadonlyArray<number> =>
    pipe(
      runs,
      A.filter((run) => {
        const created = DateTime.make(run.created_at);
        return (
          run.head_branch === "main" &&
          run.status === "waiting" &&
          O.exists(created, (at) => nowMillis - DateTime.toEpochMillis(at) > Duration.toMillis(Duration.hours(1))) &&
          A.some(
            runs,
            (next) =>
              next.id !== run.id &&
              next.head_branch === "main" &&
              next.status === "pending" &&
              next.created_at >= run.created_at
          )
        );
      }),
      A.map((run) => run.id)
    )
);

/**
 * Require a configured desktop reviewer rather than GitHub's implicit empty environment.
 *
 * **Example** (Missing approval)
 *
 * ```ts
 * import { desktopEnvironmentApproved, SettingsEnvironment } from "@beep/repo-cli/commands/Ci"
 * desktopEnvironmentApproved(SettingsEnvironment.make({ protection_rules: [] })) // => false
 * ```
 *
 * @param environment - The decoded protection rules returned by GitHub.
 * @returns Whether at least one required-reviewer rule contains a reviewer.
 * @category predicates
 * @since 0.0.0
 */
export const desktopEnvironmentApproved = (environment: SettingsEnvironment): boolean =>
  A.some(
    environment.protection_rules,
    (rule) => rule.type === "required_reviewers" && A.isReadonlyArrayNonEmpty(rule.reviewers ?? [])
  );
const requiredContextEntries = (ruleset: Ruleset): ReadonlyArray<RequiredContext> =>
  pipe(
    ruleset.rules,
    A.flatMap((rule) => (rule.type === "required_status_checks" ? (rule.parameters?.required_status_checks ?? []) : []))
  );
const requiredContexts = (ruleset: Ruleset): ReadonlyArray<string> =>
  pipe(
    requiredContextEntries(ruleset),
    A.map((entry) => entry.context),
    A.dedupe,
    A.sort(Order.String)
  );
const REVIEWER_APP = { context: "beep-reviewer", integrationId: 5321138 } as const;
/**
 * Verify that an optional reviewer context, when required, is pinned to its GitHub App producer.
 *
 * **Details**
 * The reviewer is advisory while the ruleset omits it, so an absent context passes.
 * The reviewer App publishes its check outside the CI workflow lane inventory;
 * `beep reviewer ruleset require|release` switches the requirement on and off.
 *
 * **Example** (Accept the reviewer App or its absence and reject an unpinned context)
 *
 * ```ts
 * import { reviewerAppIntegrationMatches } from "@beep/repo-cli/commands/Ci"
 *
 * reviewerAppIntegrationMatches([{ context: "beep-reviewer", integration_id: 5321138 }]) // => true
 * reviewerAppIntegrationMatches([]) // => true
 * reviewerAppIntegrationMatches([{ context: "beep-reviewer" }]) // => false
 * ```
 *
 * @param entries - Required status checks returned by the live GitHub ruleset.
 * @returns Whether the reviewer context is absent or required exactly once by the expected App integration.
 * @category predicates
 * @since 0.0.0
 */
export const reviewerAppIntegrationMatches = (
  entries: ReadonlyArray<{ readonly context: string; readonly integration_id?: number | null }>
): boolean => {
  const reviewerEntries = A.filter(entries, (entry) => entry.context === REVIEWER_APP.context);
  return (
    A.isReadonlyArrayEmpty(reviewerEntries) ||
    (A.length(reviewerEntries) === 1 &&
      O.exists(A.head(reviewerEntries), (entry) => entry.integration_id === REVIEWER_APP.integrationId))
  );
};
const expectedContexts = () =>
  pipe(
    CI_LANE_DESCRIPTORS,
    A.filter((lane) => lane.required),
    A.map((lane) => lane.contextName),
    A.dedupe,
    A.sort(Order.String)
  );
const withoutReviewer = (contexts: ReadonlyArray<string>) =>
  A.filter(contexts, (context) => context !== REVIEWER_APP.context);
const withClient = Effect.fn("CiGovernance.withClient")(function* <V, E, R>(
  effect: Effect.Effect<V, E, R | GithubPolicyClient>
) {
  const root = yield* findRepoRoot();
  return yield* Effect.scoped(effect.pipe(Effect.provideServiceEffect(GithubPolicyClient, makeClient(root))));
});
const snapshotPath = "standards/branch-protection-contexts.json";
const decodeBaseSnapshot = S.decodeUnknownOption(
  S.fromJsonString(S.Struct({ requiredStatusChecks: S.Array(S.NonEmptyString) }))
);

const matchesBaseSnapshot = Effect.fn("CiGovernance.matchesBaseSnapshot")(
  function* (actual: ReadonlyArray<string>) {
    const base = yield* ciPullRequestBaseSha;
    if (O.isNone(base)) return false;
    const root = yield* findRepoRoot();
    const git = yield* Git;
    const text = yield* git.show(root, base.value, snapshotPath);
    return O.exists(O.flatMap(text, decodeBaseSnapshot), ({ requiredStatusChecks }) =>
      Equal.equals(actual, pipe(requiredStatusChecks, withoutReviewer, A.dedupe, A.sort(Order.String)))
    );
  },
  Effect.orElseSucceed(() => false)
);

const rulesetMessage = Effect.fn("CiGovernance.rulesetMessage")(function* (
  actual: ReadonlyArray<string>,
  allowBase: boolean
) {
  const expected = expectedContexts();
  if (Equal.equals(actual, expected)) return "ruleset: declared contexts match live GitHub settings";
  if (allowBase && (yield* matchesBaseSnapshot(actual))) {
    const added = A.join(A.difference(expected, actual), ", ");
    const removed = A.join(A.difference(actual, expected), ", ");
    return `ruleset: live contexts match the PR base. This PR adds [${added}] and removes [${removed}].`;
  }
  return yield* CiCommandError.make({
    message: `Ruleset drift: live=[${A.join(actual, ", ")}], declared=[${A.join(expected, ", ")}].`,
  });
});

const ciRulesetCommand = Command.make(
  "ruleset",
  {
    capture: Flag.Boolean("capture").pipe(Flag.withDefault(false)),
    check: Flag.Boolean("check").pipe(Flag.withDefault(false)),
  },
  ({ capture, check }) =>
    withClient(
      Effect.gen(function* () {
        if (!capture && !check) return yield* CiCommandError.make({ message: "Use --capture or --check." });
        const client = yield* GithubPolicyClient;
        const ruleset = yield* client
          .read("repos/{owner}/{repo}/rulesets/10240248")
          .pipe(Effect.flatMap(decodeRulesetJson));
        if (!reviewerAppIntegrationMatches(requiredContextEntries(ruleset)))
          return yield* CiCommandError.make({
            message: `Ruleset drift: ${REVIEWER_APP.context} must be pinned to GitHub App integration ${REVIEWER_APP.integrationId}.`,
          });
        const message = yield* rulesetMessage(withoutReviewer(requiredContexts(ruleset)), check && !capture);
        if (capture) {
          const now = yield* DateTime.now;
          const text = yield* encodeSnapshotJson({
            schemaVersion: "branch-protection-contexts/v1",
            capturedAt: DateTime.formatIso(now),
            repository: "beep-effect/beep-effect",
            branch: "main",
            rulesetId: ruleset.id,
            rulesetName: ruleset.name,
            enforcement: ruleset.enforcement,
            strictRequiredStatusChecksPolicy: A.some(
              ruleset.rules,
              (rule) => rule.parameters?.strict_required_status_checks_policy === true
            ),
            requiredStatusChecks: requiredContexts(ruleset),
          });
          const fs = yield* FileSystem.FileSystem;
          const root = yield* findRepoRoot();
          yield* fs.writeFileString(`${root}/${snapshotPath}`, `${text}\n`);
        }
        yield* Console.log(message);
      })
    )
).pipe(Command.withDescription("Read-only ruleset drift check; --capture updates the local snapshot"));
const ciSettingsCommand = Command.make("settings", { check: Flag.Boolean("check").pipe(Flag.withDefault(false)) }, () =>
  withClient(
    Effect.gen(function* () {
      const client = yield* GithubPolicyClient;
      const env = yield* client
        .read("repos/{owner}/{repo}/environments/professional-desktop-release")
        .pipe(Effect.flatMap(decodeEnvironmentJson));
      if (!desktopEnvironmentApproved(env))
        return yield* CiCommandError.make({
          message: "Desktop release environment requires a non-empty required_reviewers rule.",
        });
      yield* Console.log("settings: desktop release reviewer protection present");
    })
  )
).pipe(Command.withDescription("Read-only desktop release environment check"));
const ciHeldGroupCommand = Command.make("held-group", {}, () =>
  withClient(
    Effect.gen(function* () {
      const client = yield* GithubPolicyClient;
      const runs = yield* client
        .read("repos/{owner}/{repo}/actions/workflows/check.yml/runs?branch=main&event=push&per_page=100")
        .pipe(Effect.flatMap(decodeHeldRunsJson));
      const now = yield* DateTime.now;
      const held = heldGroupRunIds(runs.workflow_runs, DateTime.toEpochMillis(now));
      yield* Effect.forEach(
        held,
        (id) =>
          client.read(`repos/{owner}/{repo}/actions/runs/${id}/pending_deployments`).pipe(
            Effect.flatMap(decodePendingDeploymentsJson),
            Effect.flatMap((deployments) =>
              Console.log(`held-group: run=${id}; pending deployments=${A.length(deployments)}`)
            )
          ),
        { concurrency: 4 }
      );
      if (A.isReadonlyArrayNonEmpty(held))
        return yield* CiCommandError.make({
          message: `held-group: ${A.join(
            A.map(held, (id) => `${id}`),
            ", "
          )}`,
        });
      yield* Console.log("held-group: clean");
    })
  )
).pipe(Command.withDescription("Detect a stalled main Check concurrency group without cancelling runs"));
const ciPrSizeCommand = Command.make("pr-size", { number: Argument.Int("number") }, ({ number }) =>
  withClient(
    Effect.gen(function* () {
      const client = yield* GithubPolicyClient;
      const pull = yield* client
        .read(`repos/{owner}/{repo}/pulls/${number}`)
        .pipe(Effect.flatMap(decodePrFileCountJson));
      const labels = yield* client
        .read(`repos/{owner}/{repo}/issues/${number}/labels?per_page=100`)
        .pipe(Effect.flatMap(decodePrLabelsJson));
      const diff = prSizeLabelDiff(
        pull.changed_files,
        A.map(labels, (label) => label.name)
      );
      yield* Effect.forEach(
        diff.remove,
        (label) =>
          client.write("DELETE /repos/{owner}/{repo}/issues/{issue_number}/labels/{name}", {
            issue_number: number,
            name: label,
          }),
        { concurrency: 1 }
      );
      if (diff.add)
        yield* client.write("POST /repos/{owner}/{repo}/issues/{issue_number}/labels", {
          issue_number: number,
          labels: [diff.label],
        });
      yield* Console.log(`Changed files: ${pull.changed_files}; label: ${diff.label}`);
    })
  )
).pipe(Command.withDescription("Replace contradictory size labels on a same-repository PR"));
const ciWorkflowPolicyCommand = Command.make(
  "workflow-lint",
  {},
  Effect.fn("CiGovernance.workflowLint")(function* () {
    const root = yield* findRepoRoot();
    const fs = yield* FileSystem.FileSystem;
    const files = yield* fs.readDirectory(`${root}/.github/workflows`);
    const diagnostics = yield* Effect.forEach(
      A.filter(files, Str.endsWith(".yml")),
      Effect.fnUntraced(function* (file) {
        const text = yield* fs.readFileString(`${root}/.github/workflows/${file}`);
        return yield* workflowPolicyDiagnostics(file, text).pipe(Effect.map(A.map((message) => `${file}: ${message}`)));
      }),
      { concurrency: 4 }
    ).pipe(Effect.map(A.flatten));
    const actionText = yield* fs.readFileString(`${root}/.github/actions/setup-monorepo-ci/action.yml`);
    if (!(yield* setupActionSavesNoCache(actionText)))
      return yield* CiCommandError.make({ message: "setup action must not save an Actions cache" });
    if (A.isReadonlyArrayNonEmpty(diagnostics))
      return yield* CiCommandError.make({ message: A.join(diagnostics, "\n") });
    yield* Console.log("workflow-lint: clean");
  })
).pipe(Command.withDescription("Lint cache writers, push concurrency, artifact retention and gate-report uploads"));

/**
 * Register the hosted-settings, held-group, size-label and workflow-policy commands.
 *
 * **Example** (List the governance command count)
 *
 * ```ts
 * import { ciGovernanceCommands } from "@beep/repo-cli/commands/Ci"
 * ciGovernanceCommands.length // => 5
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const ciGovernanceCommands = [
  ciRulesetCommand,
  ciSettingsCommand,
  ciHeldGroupCommand,
  ciPrSizeCommand,
  ciWorkflowPolicyCommand,
];
