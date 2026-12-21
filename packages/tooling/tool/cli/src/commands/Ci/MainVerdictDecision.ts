import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import { CiCertaintyMainRow } from "./Certainty.schemas.ts";

const $I = $RepoCliId.create("commands/Ci/MainVerdictDecision");
const PositiveInt = S.Int.check(S.isGreaterThan(0));
const Sha = S.String.check(S.isPattern(/^[0-9a-f]{40}$/));
const MainRow = S.Struct({
  ...CiCertaintyMainRow.fields,
  sha: Sha,
  runIds: S.Array(PositiveInt).check(S.isMaxLength(1000)),
}).pipe(
  $I.annoteSchema("MainVerdictCensusRow", {
    description:
      "Existing certainty census row with canonical SHA and at most 1000 positive integral run identities, locally constrained for offline joining.",
  })
);
const Run = S.Struct({
  id: PositiveInt,
  run_attempt: PositiveInt,
  event: S.NonEmptyString,
  ref: S.NonEmptyString,
  path: S.NonEmptyString,
  head_sha: Sha,
  status: S.NonEmptyString,
  conclusion: S.NullOr(S.NonEmptyString),
  created_at: S.DateTimeUtcFromString,
  updated_at: S.DateTimeUtcFromString,
  referenced_workflows: S.Array(S.Struct({ path: S.NonEmptyString, sha: Sha })).check(S.isMaxLength(20)),
});
const Reasons = LiteralKit([
  "invalid-input",
  "disabled",
  "incomplete-census",
  "stale-observation",
  "changed-observation",
  "duplicate-evidence",
  "unknown-run-state",
  "main-busy",
  "no-eligible-push",
  "stale-verdict",
  "expired-run",
  "attempt-bound",
  "already-proposed",
  "ambiguous-newest",
]).pipe(
  $I.annoteSchema("MainVerdictRefusalReason", {
    description: "Fail-closed reason an offline main rerun proposal was refused.",
  })
);

/**
 * **Example** (Inspect the snapshot codec)
 *
 * ```ts
 * import { MainVerdictSnapshot } from "@beep/repo-cli/commands/Ci"
 * console.log(MainVerdictSnapshot.fields.rows)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MainVerdictSnapshot extends S.Opaque<MainVerdictSnapshot, { readonly brand: unique symbol }>()(
  S.Struct({
    census: S.Literals(["complete", "partial", "unknown"]),
    capturedAt: S.DateTimeUtcFromString,
    rows: S.Array(MainRow).check(S.isMaxLength(500)),
    runs: S.Array(Run).check(S.isMaxLength(1000)),
  }).pipe(
    $I.annoteSchema("MainVerdictSnapshot", {
      description:
        "Bounded existing certainty main census joined to a complete Check run listing with event and referenced workflow identities; no census is derived here.",
    })
  )
) {}

/**
 * **Example** (Inspect the decision input codec)
 *
 * ```ts
 * import { MainVerdictInput } from "@beep/repo-cli/commands/Ci"
 * console.log(MainVerdictInput.fields.enabled)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class MainVerdictInput extends S.Opaque<MainVerdictInput, { readonly brand: unique symbol }>()(
  S.Struct({
    enabled: S.Boolean,
    now: S.DateTimeUtcFromString,
    maxAgeSeconds: PositiveInt.check(S.isLessThanOrEqualTo(300)),
    maxAttempts: PositiveInt.check(S.isLessThanOrEqualTo(3)),
    observed: MainVerdictSnapshot,
    rechecked: MainVerdictSnapshot,
    proposedShas: S.Array(Sha).check(S.isMaxLength(1000)),
  }).pipe(
    $I.annoteSchema("MainVerdictInput", {
      description:
        "Explicit kill switch, bounded attempts and freshness, initial and immediate recheck evidence, and previously claimed event SHAs. Completeness includes the whole shared main concurrency group, beyond the census window.",
    })
  )
) {}

/**
 * **Details**
 *
 * Event SHA is the verdict target. Referenced workflow SHAs identify the code
 * executing heavy work and never replace that target. Integration must acquire
 * an exclusive claim and recheck under that claim before any write; this pure
 * function cannot prevent a push racing after its last observation.
 *
 * **Example** (Construct a refusal)
 *
 * ```ts
 * import { MainVerdictDecision } from "@beep/repo-cli/commands/Ci"
 * console.log(MainVerdictDecision.cases.Refused.make({ reason: "disabled" }))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const MainVerdictDecision = S.TaggedUnion({
  Refused: { reason: Reasons },
  Proposed: {
    runId: PositiveInt,
    attempt: PositiveInt,
    eventSha: Sha,
    referencedWorkflows: Run.fields.referenced_workflows,
  },
}).pipe(
  $I.annoteSchema("MainVerdictDecision", {
    description:
      "Non-activating main missing-verdict proposal retaining original event identity separately from referenced workflow identities, or a fail-closed refusal.",
  })
);

/** @category type-level
 * @since 0.0.0
 */
export type MainVerdictDecision = typeof MainVerdictDecision.Type;

const refuse = (reason: typeof Reasons.Type): MainVerdictDecision => MainVerdictDecision.cases.Refused.make({ reason });
const snapshotEquivalent = S.toEquivalence(
  S.Struct({ rows: MainVerdictSnapshot.fields.rows, runs: MainVerdictSnapshot.fields.runs })
);
const isMainCheck = (run: typeof Run.Type): boolean =>
  run.event === "push" && run.ref === "refs/heads/main" && run.path === ".github/workflows/check.yml";
const duplicate = <T>(values: ReadonlyArray<T>): boolean => A.dedupe(values).length !== values.length;
const newestRuns = A.sort(Order.flip(Order.mapInput(DateTime.Order, (run: typeof Run.Type) => run.created_at)));

/**
 * Decode bounded offline evidence and propose the newest eligible cancelled main push.
 *
 * **Details**
 *
 * No-run census rows cannot be rerun without an original run identity. Unknown
 * states and any active main run, even outside the census, refuse the proposal.
 * Both snapshots must be complete, fresh and unchanged apart from capture time.
 * Ordering uses the original Check run's REST `created_at`, never git's
 * committer timestamp or an attempt's update time. Equal creation times refuse
 * rather than infer event order from run IDs. The normalized input requires
 * a referenced-workflows array; a future offline REST adapter must handle
 * never-started runs whose field is null or absent without inventing SHAs.
 *
 * **Example** (Refuse malformed input)
 *
 * ```ts
 * import { decideMainVerdict } from "@beep/repo-cli/commands/Ci"
 * console.log(decideMainVerdict({})._tag)
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const decideMainVerdict = (input: unknown): MainVerdictDecision => {
  const decoded = S.decodeUnknownResult(MainVerdictInput)(input);
  if (Result.isFailure(decoded)) return refuse("invalid-input");
  const request = decoded.success;
  if (!request.enabled) return refuse("disabled");
  const { observed, rechecked, now } = request;
  if (observed.census !== "complete" || rechecked.census !== "complete") return refuse("incomplete-census");
  if (
    A.some([observed, rechecked], (snapshot) => {
      const age = DateTime.toEpochMillis(now) - DateTime.toEpochMillis(snapshot.capturedAt);
      return age < 0 || age > request.maxAgeSeconds * 1000;
    }) ||
    DateTime.isLessThan(rechecked.capturedAt, observed.capturedAt)
  )
    return refuse("stale-observation");
  if (!snapshotEquivalent(observed, rechecked)) return refuse("changed-observation");
  const { rows, runs } = rechecked;
  if (
    duplicate(A.map(rows, (row) => row.sha)) ||
    duplicate(A.map(runs, (run) => run.id)) ||
    A.some(rows, (row) => duplicate(row.runIds))
  )
    return refuse("duplicate-evidence");
  if (A.some(rows, (row) => row.verdict === "unread")) return refuse("incomplete-census");
  const main = A.filter(runs, isMainCheck);
  if (
    A.some(
      main,
      (run) =>
        run.status !== "completed" &&
        !A.contains(["queued", "pending", "in_progress", "waiting", "requested"], run.status)
    )
  )
    return refuse("unknown-run-state");
  if (A.some(main, (run) => run.status !== "completed")) return refuse("main-busy");
  if (
    A.some(rows, (row) => {
      const owned = A.filter(main, (run) => run.head_sha === row.sha);
      const success = A.some(owned, (run) => run.conclusion === "success");
      const failure = A.some(owned, (run) => run.conclusion !== null && run.conclusion !== "cancelled");
      return (
        A.some(row.runIds, (id) => !A.some(owned, (run) => run.id === id)) ||
        A.some(owned, (run) => !A.contains(row.runIds, run.id)) ||
        row.verdict === "open" ||
        (row.verdict === "no-run" && A.isReadonlyArrayNonEmpty(owned)) ||
        (row.verdict === "cancelled" &&
          (A.isReadonlyArrayEmpty(owned) || A.some(owned, (run) => run.conclusion !== "cancelled"))) ||
        (row.verdict === "success" && !success) ||
        (row.verdict === "failure" && (success || !failure))
      );
    }) ||
    A.some(
      main,
      (run) =>
        DateTime.isLessThan(run.updated_at, run.created_at) ||
        DateTime.isGreaterThan(run.updated_at, rechecked.capturedAt)
    )
  )
    return refuse("stale-verdict");
  const eligible = A.flatMap(
    A.filter(rows, (row) => !row.docsOnly && row.verdict === "cancelled"),
    (row: typeof MainRow.Type) =>
      O.toArray(
        O.map(
          A.head(newestRuns(A.filter(main, (run) => run.head_sha === row.sha && A.contains(row.runIds, run.id)))),
          (selected) => ({ row, selected })
        )
      )
  );
  const candidates = A.sortWith(eligible, (candidate) => candidate.selected.created_at, Order.flip(DateTime.Order));
  const candidate = A.head(candidates);
  if (O.isNone(candidate)) return refuse("no-eligible-push");
  const { row, selected } = candidate.value;
  if (A.some(A.drop(candidates, 1), (other) => DateTime.Equivalence(other.selected.created_at, selected.created_at)))
    return refuse("ambiguous-newest");
  const owned = A.filter(main, (run) => run.head_sha === row.sha);
  if (A.some(owned, (other) => other.id !== selected.id && DateTime.Equivalence(other.created_at, selected.created_at)))
    return refuse("ambiguous-newest");
  const runAge = DateTime.toEpochMillis(now) - DateTime.toEpochMillis(selected.created_at);
  if (runAge >= 30 * 24 * 60 * 60 * 1000) return refuse("expired-run");
  if (A.reduce(owned, 0, (total, other) => total + other.run_attempt) >= request.maxAttempts)
    return refuse("attempt-bound");
  if (A.contains(request.proposedShas, row.sha)) return refuse("already-proposed");
  return MainVerdictDecision.cases.Proposed.make({
    runId: selected.id,
    attempt: selected.run_attempt,
    eventSha: selected.head_sha,
    referencedWorkflows: selected.referenced_workflows,
  });
};
