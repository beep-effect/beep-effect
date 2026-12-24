import { $CiopsId } from "@beep/identity/packages";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem";
import { expect } from "@effect/vitest";
import { assertExitFailure, assertNone } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Eq from "effect/Equal";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import { identity } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as N from "effect/Number";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { decodeAdmissionPolicyParams } from "@/projection/AboxPolicy";
import { CiOpsProjection, CiOpsProjectionLive } from "@/projection/CiOpsProjection";
import { admissionWeightFor, projectSchedule } from "@/projection/Engine";
import {
  decodeAdmissionJournal,
  InferredLeaseEviction,
  ReplayEventOutcome,
  ReplayEventVerdict,
  ReplayReport,
  renderReplayEvidence,
  replayAdmissionJournal,
  requireReplayMatch,
} from "@/projection/Replay";
import {
  emptyTokenLedger,
  PendingRequest,
  PlanEpisodeInput,
  PolicyDecodeError,
  ProjectionInput,
  ScheduleProposal,
  ScheduleScope,
  TokenLedgerState,
} from "@/projection/Schemas";
import { emitScheduleAbox } from "@/projection/Turtle";
import type { CiOpsProjectionShape } from "@/projection/CiOpsProjection";
import type { AdmissionPolicyParams, AdmissionWorkKind } from "@/projection/Schemas";

const UnknownJson = S.fromJsonString(S.Unknown);

const PosInt = S.Int.check(S.isGreaterThan(0, { message: "Expected a positive integer" }));

const aboxPath = "test/fixtures/abox.ttl";
const journalPath = "test/fixtures/journal.ndjson";
const evictionFixturePath = "test/fixtures/admission-journal-v2-eviction.ndjson";

const readPolicy = Effect.fn("CiOpsProjectionTest.readPolicy")(function* (): Effect.fn.Return<
  AdmissionPolicyParams,
  PolicyDecodeError,
  FileSystem.FileSystem
> {
  const fs = yield* FileSystem.FileSystem;
  const source = yield* fs
    .readFileString(aboxPath)
    .pipe(Effect.mapError(() => PolicyDecodeError.make({ message: "Unable to read the test A-Box." })));
  return yield* decodeAdmissionPolicyParams(source);
});

const $I = $CiopsId.create("test/projection.test");
class TestPolicy extends Context.Service<TestPolicy, AdmissionPolicyParams>()($I`TestPolicy`) {}
const TestPolicyLive = Layer.effect(TestPolicy, readPolicy()).pipe(
  Layer.provideMerge(Layer.merge(BunFileSystem.layer, BunCrypto.layer))
);

const PendingRequestArbitrary = Arbitrary.schema(PendingRequest);
const proposalEquivalent = S.toEquivalence(ScheduleProposal);

const normalizePending = (
  policy: AdmissionPolicyParams,
  requests: ReadonlyArray<PendingRequest>
): ReadonlyArray<PendingRequest> =>
  A.map(requests, (request, index) =>
    PendingRequest.make({
      ...request,
      nonce: `request-${index}-${request.nonce}`,
      weightTokens: PosInt.make(admissionWeightFor(request.kind, policy)),
    })
  );

const admittedLine = (
  nonce: string,
  kind: AdmissionWorkKind,
  weightTokens: number,
  admittedAtMillis: number,
  enqueuedAtMillis = admittedAtMillis - 1
): string =>
  Result.getOrThrowWith(
    S.encodeUnknownResult(UnknownJson)({
      schemaVersion: "yeet-admission-journal/v1",
      _tag: "admission-admitted",
      nonce,
      kind,
      weightTokens,
      priority: "verify",
      originKey: "origin-test",
      enqueuedAtMillis,
      admittedAtMillis,
    }),
    identity
  );

const releasedLine = (nonce: string, releasedAtMillis: number): string =>
  Result.getOrThrowWith(
    S.encodeUnknownResult(UnknownJson)({
      schemaVersion: "yeet-admission-journal/v1",
      _tag: "admission-released",
      nonce,
      releasedAtMillis,
    }),
    identity
  );

const projectionInstantFor = (pending: ReadonlyArray<PendingRequest>): number =>
  A.reduce(pending, 0, (latest, request) => N.max(latest, request.enqueuedAtMillis));

const inputFor = (
  policy: AdmissionPolicyParams,
  pending: ReadonlyArray<PendingRequest>,
  ledger: TokenLedgerState = emptyTokenLedger,
  projectionInstantMillis: number = projectionInstantFor(pending)
): ProjectionInput =>
  ProjectionInput.make({
    episodeId: "verification-1",
    policy,
    pending,
    ledger,
    projectionInstantMillis: S.Natural.make(projectionInstantMillis),
    policyDigest: "policy-digest",
    journalPrefixDigest: "journal-prefix-digest",
  });

const moduleProjectionDecoder = S.decodeEffect(ProjectionInput);
const moduleUnknownProjectionDecoder = S.decodeUnknownEffect(ProjectionInput);

it.layer(TestPolicyLive, { timeout: "5 seconds" })("@beep/ciops S7 projection", (it) => {
  it.effect("strictly decodes every ratified S6 policy parameter from Turtle bytes", () =>
    Effect.gen(function* () {
      const policy = yield* TestPolicy;

      expect(policy.capacityMaxTokens).toBe(10);
      expect(policy.slotSizeGib).toBe(5);
      expect(policy.reserveGib).toBe(10);
      expect(policy.hardFloorGib).toBe(15);
      expect(policy.heartbeatSeconds).toBe(5);
      expect(policy.publishAgingSeconds).toBe(120);
      expect(policy.reviewFixClassCap).toBe(3);
      expect(policy.weights.fullProof).toBe(3);
      expect(policy.weights.mergedPreview).toBe(5);
      expect(policy.weights.reviewFix).toBe(1);
      expect(policy.weights.publish).toBe(1);
      expect(policy.priorityOrder).toEqual(["publish", "verify"]);
    })
  );

  it.effect.prop(
    "property 1: projection and emitted A-Box are deterministic",
    [Arbitrary.schema(S.Array(PendingRequest).check(S.isMaxLength(12)))],
    ([requests]) =>
      Effect.gen(function* () {
        const policy = yield* TestPolicy;
        const pending = normalizePending(policy, requests);

        const input = inputFor(policy, pending);
        const first = yield* projectSchedule(input);
        const second = yield* projectSchedule(input);
        const firstDocument = yield* emitScheduleAbox(first);
        const secondDocument = yield* emitScheduleAbox(second);

        expect(proposalEquivalent(first, second)).toBe(true);
        expect(firstDocument.content).toBe(secondDocument.content);
        expect(firstDocument.content).toContain("@prefix ciops: <https://oip.law/ontology/ci-ops#> .");
        expect(firstDocument.content).toContain("@prefix ciops-prov: <https://oip.law/ontology/ci-ops-prov#> .");

        return true;
      }),
    { arbitrary: fcRuns(64) }
  );

  it.effect.prop(
    "property 2: every admitted step preserves charge versus capacity",
    [Arbitrary.schema(S.Array(PendingRequest).check(S.isMaxLength(12)))],
    ([requests]) =>
      Effect.gen(function* () {
        const policy = yield* TestPolicy;
        const pending = normalizePending(policy, requests);

        const proposal = yield* projectSchedule(inputFor(policy, pending));
        let active = 0;
        for (const step of proposal.steps) {
          const scope: ScheduleScope = step.scope;
          expect(ScheduleScope.is.admission(scope)).toBe(true);
          active += step.request.weightTokens;
          expect(step.activeTokenTotalAfter).toBe(active);
          expect(active).toBeLessThanOrEqual(policy.capacityMaxTokens);
        }

        return true;
      }),
    { arbitrary: fcRuns(64) }
  );

  it.effect.prop(
    "property 3: every input request occurs once in steps or the deferred tail",
    [Arbitrary.schema(S.Array(PendingRequest).check(S.isMaxLength(12)))],
    ([requests]) =>
      Effect.gen(function* () {
        const policy = yield* TestPolicy;
        const pending = normalizePending(policy, requests);

        const proposal = yield* projectSchedule(inputFor(policy, pending));
        const expected = HashSet.fromIterable(A.map(pending, (request) => request.nonce));
        const projectedNonces = A.appendAll(
          A.map(proposal.steps, (step) => step.request.nonce),
          A.map(proposal.deferredTail, (request) => request.nonce)
        );
        expect(A.length(projectedNonces)).toBe(A.length(pending));
        for (const request of pending) {
          expect(A.length(A.filter(projectedNonces, (nonce) => nonce === request.nonce))).toBe(1);
        }
        const projected = HashSet.fromIterable(projectedNonces);

        expect(HashSet.size(projected)).toBe(A.length(pending));
        expect(HashSet.size(expected)).toBe(A.length(pending));
        expect(HashSet.isSubset(projected, expected)).toBe(true);
        expect(HashSet.isSubset(expected, projected)).toBe(true);

        return true;
      }),
    { arbitrary: fcRuns(64) }
  );

  it.effect.prop(
    "property 4: publish aging is honored",
    [
      PendingRequestArbitrary,
      PendingRequestArbitrary,
      Arbitrary.schema(S.Int.check(S.isBetween({ minimum: 0, maximum: 1_000_000 }))),
    ],
    ([publishSeed, verifySeed, enqueuedAtMillis]) =>
      Effect.gen(function* () {
        const policy = yield* TestPolicy;

        const publish = PendingRequest.make({
          ...publishSeed,
          nonce: "publish-request",
          kind: "publish",
          priority: "publish",
          weightTokens: policy.weights.publish,
          enqueuedAtMillis: S.Natural.make(enqueuedAtMillis),
        });
        const verify = PendingRequest.make({
          ...verifySeed,
          nonce: "verify-request",
          kind: "review-fix",
          priority: "verify",
          weightTokens: policy.weights.reviewFix,
          enqueuedAtMillis: S.Natural.make(enqueuedAtMillis + 1),
        });
        const instant = enqueuedAtMillis + policy.publishAgingSeconds * 1000 + 1;
        const proposal = yield* projectSchedule(inputFor(policy, [verify, publish], emptyTokenLedger, instant));

        expect(pipeHeadNonce(proposal)).toBe(publish.nonce);

        return true;
      }),
    { arbitrary: fcRuns(48) }
  );
  it.effect("identifies the malformed journal record after a valid release", () =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(decodeAdmissionJournal(`${releasedLine("done", 1000)}\n{}`));
      expect(failure.message).toBe("Admission journal line 2 did not match its schema.");
    })
  );

  it.effect("rejects duplicate pending nonces and charges that disagree with policy", () =>
    Effect.gen(function* () {
      const policy = yield* TestPolicy;
      const request = PendingRequest.make({
        nonce: "proof",
        kind: "full-proof",
        priority: "verify",
        weightTokens: policy.weights.fullProof,
        originKey: "origin",
        enqueuedAtMillis: S.Natural.make(0),
      });
      const duplicate = yield* Effect.flip(projectSchedule(inputFor(policy, [request, request])));
      expect(duplicate.message).toBe("Pending requests must have unique nonces.");
      const mischarged = PendingRequest.make({ ...request, weightTokens: policy.weights.reviewFix });
      const charge = yield* Effect.flip(projectSchedule(inputFor(policy, [mischarged])));
      expect(charge.message).toBe('Pending request "proof" did not carry the A-Box weight for full-proof.');
    })
  );

  it.effect("rejects an unpaired release and a repeated active grant even with skewed enqueue times", () =>
    Effect.gen(function* () {
      const policy = yield* TestPolicy;
      const release = yield* decodeAdmissionJournal(releasedLine("unknown", 1000));
      const missing = yield* Effect.flip(replayAdmissionJournal(policy, release, "policy", "journal"));
      expect(missing.message).toBe('Release nonce "unknown" had no active admitted pair.');
      const repeated = yield* decodeAdmissionJournal(
        A.join([admittedLine("busy", "review-fix", 1, 1000, 3000), admittedLine("busy", "review-fix", 1, 2000)], "\n")
      );
      const duplicate = yield* Effect.flip(replayAdmissionJournal(policy, repeated, "policy", "journal"));
      expect(duplicate.message).toBe('Admission nonce "busy" became active twice without a release.');
    })
  );

  it.effect("keeps a saturated review-fix class deferred while admitting a full proof", () =>
    Effect.gen(function* () {
      const policy = yield* TestPolicy;
      const saturatedLedger = TokenLedgerState.make({
        activeGrants: HashMap.make(
          ["active-review-1", policy.weights.reviewFix],
          ["active-review-2", policy.weights.reviewFix],
          ["active-review-3", policy.weights.reviewFix]
        ),
        activeReviewFixNonces: HashSet.make("active-review-1", "active-review-2", "active-review-3"),
        activeTokenTotal: S.Natural.make(3),
      });
      const reviewFix = PendingRequest.make({
        nonce: "queued-review-fix",
        kind: "review-fix",
        priority: "verify",
        weightTokens: policy.weights.reviewFix,
        originKey: "",
        enqueuedAtMillis: S.Natural.make(0),
      });
      const fullProof = PendingRequest.make({
        nonce: "queued-full-proof",
        kind: "full-proof",
        priority: "verify",
        weightTokens: policy.weights.fullProof,
        originKey: "origin-a",
        enqueuedAtMillis: S.Natural.make(1),
      });
      const capped = yield* projectSchedule(inputFor(policy, [reviewFix, fullProof], saturatedLedger, 1));

      expect(pipeHeadNonce(capped)).toBe(fullProof.nonce);
      expect(A.map(capped.deferredTail, (request) => request.nonce)).toContain(reviewFix.nonce);
    })
  );

  it.effect("property 5: frozen journal replay strictly matches every recorded admission", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const policy = yield* TestPolicy;
      const journalSource = yield* fs
        .readFileString(journalPath)
        .pipe(Effect.mapError(() => PolicyDecodeError.make({ message: "Unable to read the frozen journal." })));
      const events = yield* decodeAdmissionJournal(journalSource);
      const report = yield* replayAdmissionJournal(policy, events, "frozen-policy", "frozen-journal").pipe(
        Effect.flatMap(requireReplayMatch)
      );

      expect(report.eventCount).toBe(79);
      expect(report.admittedCount).toBe(41);
      expect(report.releasedCount).toBe(38);
      expect(report.passed).toBe(true);
      expect(report.verdicts).toHaveLength(41);
      expect(A.every(report.verdicts, (verdict) => ReplayEventOutcome.is.pass(verdict.outcome))).toBe(true);
      expect(report.mismatches).toHaveLength(0);
      expect(report.evictions).toHaveLength(1);
      expect(
        O.getOrUndefined(
          O.map(O.fromUndefinedOr(report.evictions[0]), (eviction) => Str.startsWith("1813f29f")(eviction.evictedNonce))
        )
      ).toBe(true);
      expect(report.evictions[0]?.weightTokens).toBe(5);
      expect(report.evictions[0]?.eventIndex).toBe(66);
    })
  );

  it.effect("property 5b: the frozen journal still replays 41 of 41 with SCHE-08 unit keys on every row", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const policy = yield* TestPolicy;
      const journalSource = yield* fs
        .readFileString(journalPath)
        .pipe(Effect.mapError(() => PolicyDecodeError.make({ message: "Unable to read the frozen journal." })));

      const unitsGateKeys =
        '"unit":{"_tag":"tier"},"weightSource":{"_tag":"static-seed"},"owner":{"proofNonce":"n","pid":1,"procStart":"1","originKey":"o","checkoutRoot":"/repo","branch":"main","command":"bun run beep yeet verify"}';
      const gatedSource = A.join(
        A.map(Str.split("\n")(journalSource), Str.replace(/\}$/u, `,${unitsGateKeys}}`)),
        "\n"
      );
      expect(gatedSource).not.toBe(journalSource);
      const plainEvents = yield* decodeAdmissionJournal(journalSource);
      const gatedEvents = yield* decodeAdmissionJournal(gatedSource);
      const plainReport = yield* replayAdmissionJournal(policy, plainEvents, "frozen-policy", "frozen-journal");
      const gatedReport = yield* replayAdmissionJournal(policy, gatedEvents, "frozen-policy", "frozen-journal").pipe(
        Effect.flatMap(requireReplayMatch)
      );

      expect([gatedReport.admittedCount, A.length(gatedReport.mismatches)]).toStrictEqual([41, 0]);
      expect(gatedReport).toStrictEqual(plainReport);
    })
  );

  it.effect("property 5c: the frozen journal still replays 41 of 41 with SCHE-09 pressure stamps", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const policy = yield* TestPolicy;
      const journalSource = yield* fs
        .readFileString(journalPath)
        .pipe(Effect.mapError(() => PolicyDecodeError.make({ message: "Unable to read the frozen journal." })));

      const pressureGateStamp =
        '"pressure":{"capacityTokens":8,"activeTokens":3,"queuedTokens":2,"queuedTickets":1,"memAvailableGib":41.738,"psiCpuSome10":2.13,"psiMemorySome10":0.5,"psiIoSome10":0.31,"unadmittedSliceGib":1.25}';
      const stamped = A.join(
        A.map(Str.split("\n")(journalSource), (line) =>
          O.isSome(Str.match(/"_tag":"admission-(admitted|released)"/u)(line))
            ? Str.replace(/\}$/u, `,${pressureGateStamp}}`)(line)
            : line
        ),
        "\n"
      );
      expect(Str.includes('"pressure"')(stamped)).toBe(true);
      const plainEvents = yield* decodeAdmissionJournal(journalSource);
      const stampedEvents = yield* decodeAdmissionJournal(stamped);
      const plainReport = yield* replayAdmissionJournal(policy, plainEvents, "frozen-policy", "frozen-journal");
      const stampedReport = yield* replayAdmissionJournal(
        policy,
        stampedEvents,
        "frozen-policy",
        "frozen-journal"
      ).pipe(Effect.flatMap(requireReplayMatch));

      expect([stampedReport.admittedCount, A.length(stampedReport.mismatches)]).toStrictEqual([41, 0]);
      expect(stampedReport).toStrictEqual(plainReport);
    })
  );

  it.effect("decodes a v2 lease eviction fixture and folds it as a release", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const policy = yield* TestPolicy;
      const source = yield* fs
        .readFileString(evictionFixturePath)
        .pipe(Effect.mapError(() => PolicyDecodeError.make({ message: "Unable to read the eviction fixture." })));
      const events = yield* decodeAdmissionJournal(source);
      const report = yield* replayAdmissionJournal(policy, events, "fixture-policy", "fixture-journal");

      expect(A.map(events, (event) => event._tag)).toStrictEqual(["admission-admitted", "admission-lease-evicted"]);
      expect(report.eventCount).toBe(2);
      expect(report.admittedCount).toBe(1);
      expect(report.releasedCount).toBe(1);
      expect(renderReplayEvidence(report, "fixture-journal")).toContain("None.");
      expect(report.passed).toBe(true);
    })
  );

  it.effect("replays every v3 variant with legacy rows and counts ledger-neutral queue events in source indexes", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const policy = yield* TestPolicy;
      const source = yield* fs.readFileString("test/fixtures/admission-journal-v3-mixed.ndjson");
      const events = yield* decodeAdmissionJournal(source);
      const report = yield* replayAdmissionJournal(policy, events, "fixture-policy", "mixed-journal").pipe(
        Effect.flatMap(requireReplayMatch)
      );

      expect(A.map(events, (event) => `${event.schemaVersion}:${event._tag}`)).toStrictEqual([
        "yeet-admission-journal/v3:admission-enqueued",
        "yeet-admission-journal/v1:admission-admitted",
        "yeet-admission-journal/v3:admission-withdrawn",
        "yeet-admission-journal/v2:admission-ticket-evicted",
        "yeet-admission-journal/v1:admission-admitted",
        "yeet-admission-journal/v3:admission-released",
        "yeet-admission-journal/v3:admission-lease-evicted",
        "yeet-admission-journal/v1:admission-admitted",
        "yeet-admission-journal/v2:admission-lease-evicted",
        "yeet-admission-journal/v3:admission-enqueued",
        "yeet-admission-journal/v1:admission-admitted",
        "yeet-admission-journal/v1:admission-released",
        "yeet-admission-journal/v3:admission-ticket-evicted",
      ]);
      expect(report.eventCount).toBe(13);
      expect(report.admittedCount).toBe(4);
      expect(report.releasedCount).toBe(4);
      expect(report.evictions).toHaveLength(0);
      expect(A.map(report.verdicts, (verdict) => verdict.eventIndex)).toStrictEqual([1, 4, 7, 10]);
      expect(A.map(report.verdicts, (verdict) => verdict.activeTokenTotal)).toStrictEqual([0, 5, 0, 0]);
      expect(report.passed).toBe(true);
      expect(report.mismatches).toHaveLength(0);
    })
  );

  it.effect("renders byte-identical evidence from a typed replay report", () =>
    Effect.gen(function* () {
      const outcome: ReplayEventOutcome = "pass";
      const report = ReplayReport.make({
        eventCount: S.Natural.make(1),
        admittedCount: S.Natural.make(1),
        releasedCount: S.Natural.make(0),
        verdicts: [
          ReplayEventVerdict.make({
            eventIndex: S.Natural.make(0),
            admittedAtMillis: S.Natural.make(1_000),
            expectedNonce: "request-1",
            projectedNonce: "request-1",
            pendingCount: S.Natural.make(1),
            activeTokenTotal: S.Natural.make(0),
            outcome,
          }),
        ],
        mismatches: [],
        evictions: [
          InferredLeaseEviction.make({
            eventIndex: S.Natural.make(66),
            evictedNonce: "1813f29f",
            weightTokens: PosInt.make(5),
            activeTokenTotalBefore: S.Natural.make(8),
            activeTokenTotalAfter: S.Natural.make(3),
          }),
        ],
        passed: true,
      });
      const rendered = renderReplayEvidence(report, "digest-1");

      expect(rendered).toContain("PASS — all 1 admitted events matched");
      expect(rendered).toContain("## Inferred dead-lease evictions");
      expect(rendered).toContain("`1813f29f`");
      expect(rendered).toBe(renderReplayEvidence(report, "digest-1"));
      return yield* Effect.void;
    })
  );

  it.effect("mints distinct valid-Turtle nodes per proposal and re-points hasCurrentProposal", () =>
    Effect.gen(function* () {
      const policy = yield* TestPolicy;
      const emptyFor = (proposalId: string) =>
        ScheduleProposal.make({
          episodeId: "verification-1",
          proposalId,
          projectionInstantMillis: S.Natural.make(1_000),
          steps: [],
          deferredTail: [],
          policyDigest: "policy",
          journalPrefixDigest: "prefix",
        });
      const slash = yield* emitScheduleAbox(emptyFor("a/b"));
      const question = yield* emitScheduleAbox(emptyFor("a?b"));
      const again = yield* emitScheduleAbox(emptyFor("a/b"));

      expect(slash.content).toBe(again.content);
      expect(slash.content).not.toBe(question.content);
      expect(slash.content).toContain(
        "ciops-prov:episode-verification%2D1 ciops-prov:hasCurrentProposal ciops-prov:a%2Fb ."
      );
      expect(question.content).toContain(
        "ciops-prov:episode-verification%2D1 ciops-prov:hasCurrentProposal ciops-prov:a%3Fb ."
      );
      expect(slash.content).toContain(
        "# PROVISIONAL GRAPH — closure OPEN; excluded from negation and ratified typing."
      );
      expect(slash.content).not.toContain("{");

      const request = PendingRequest.make({
        nonce: "turtle-request",
        kind: "review-fix",
        priority: "verify",
        weightTokens: policy.weights.reviewFix,
        originKey: "origin-a",
        enqueuedAtMillis: S.Natural.make(1),
      });
      const stepped = yield* projectSchedule(inputFor(policy, [request], emptyTokenLedger, 1)).pipe(
        Effect.flatMap(emitScheduleAbox)
      );

      expect(stepped.content).toContain("ciops-prov:schedulesSeatRequest");
      expect(stepped.content).toContain("rdf:type ciops:SeatRequest .");
      expect(stepped.content).not.toContain("WorkUnitSpecification");
      expect(stepped.content).not.toContain("schedulesWorkUnit ");
    })
  );

  it.effect("emits the v2 golden ordering cluster with nonce evidence and a step-less deferred tail", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const policy = yield* TestPolicy;
      const pending = A.map(["admitted-a", "admitted-b", "deferred-c"], (nonce, index) =>
        PendingRequest.make({
          nonce,
          kind: "merged-preview",
          priority: "verify",
          weightTokens: policy.weights.mergedPreview,
          originKey: "origin-test",
          enqueuedAtMillis: S.Natural.make(index),
        })
      );
      const proposal = yield* projectSchedule(inputFor(policy, pending, emptyTokenLedger, 1_000));
      const document = yield* emitScheduleAbox(proposal);
      const golden = yield* fs.readFileString("test/fixtures/emission-v2.ttl");

      expect(document.content).toBe(golden);
      expect(proposal.episodeId).toBe("verification-1");
      expect(A.map(proposal.steps, (step) => step.stepIndex)).toEqual([0, 1]);
      expect(A.map(proposal.deferredTail, (request) => request.nonce)).toEqual(["deferred-c"]);
      expect(document.content).toContain('ciops-prov:scheduledUnitRef "deferred-c"^^xsd:string');
      expect(document.content).toContain('ciops-prov:hasScopeTag "admission"^^xsd:string');
      expect(document.content).not.toContain("ciops-prov:hasScope ");
      expect(document.content).not.toContain("ciops-prov:scheduler ");
      expect(document.content).not.toContain("-step-2 ");
      expect(document.content).not.toContain("ciops-prov:Scope");
    })
  );

  it.effect("keeps empty and fully deferred proposals grounded without inventing steps", () =>
    Effect.gen(function* () {
      const policy = yield* TestPolicy;
      const request = PendingRequest.make({
        nonce: "deferred-only",
        kind: "full-proof",
        priority: "verify",
        weightTokens: policy.weights.fullProof,
        originKey: "origin-test",
        enqueuedAtMillis: S.Natural.make(0),
      });
      const ledger = TokenLedgerState.make({
        activeGrants: HashMap.make(["active", policy.capacityMaxTokens]),
        activeReviewFixNonces: HashSet.empty(),
        activeTokenTotal: S.Natural.make(policy.capacityMaxTokens),
      });
      const empty = yield* projectSchedule(inputFor(policy, []));
      const deferred = yield* projectSchedule(inputFor(policy, [request], ledger));
      for (const proposal of [empty, deferred]) {
        const document = yield* emitScheduleAbox(proposal);
        expect(document.content).toContain("rdf:type ciops-prov:VerificationEpisode .");
        expect(document.content).toContain("rdf:type ciops-prov:AdmissionProjectionSpecification .");
        expect(document.content).toContain("ciops-prov:hasProjectionSpecification ");
        expect(document.content).not.toContain("ciops-prov:hasStep ");
        expect(document.content).not.toContain("ciops-prov:stepIndex ");
      }
      const document = yield* emitScheduleAbox(deferred);
      expect(document.content).toContain("ciops-prov:defersSeatRequest ");
      expect(document.content).toContain('ciops-prov:scheduledUnitRef "deferred-only"^^xsd:string');
    })
  );

  it.effect("separates episode identity from specification content and escapes tuple boundaries", () =>
    Effect.gen(function* () {
      const policy = yield* TestPolicy;
      const first = yield* projectSchedule(inputFor(policy, []));
      const emitVariant = (patch: Partial<ScheduleProposal>) =>
        emitScheduleAbox(ScheduleProposal.make({ ...first, ...patch }));
      const firstDocument = yield* emitVariant({ policyDigest: "a-b", journalPrefixDigest: "c" });
      const otherDigest = yield* emitVariant({ policyDigest: "a", journalPrefixDigest: "b-c" });
      const otherEpisode = yield* emitVariant({ episodeId: "other/episode" });
      const sameSpec = yield* emitVariant({ episodeId: "other?episode", proposalId: "revision-2" });
      const specLine = (content: string) =>
        A.filter(Str.split(content, "\n"), Str.includes("rdf:type ciops-prov:AdmissionProjectionSpecification"));

      expect(specLine(firstDocument.content)).not.toEqual(specLine(otherDigest.content));
      expect(specLine(otherEpisode.content)).toEqual(specLine(sameSpec.content));
      expect(otherEpisode.content).toContain(
        "ciops-prov:episode-other%2Fepisode rdf:type ciops-prov:VerificationEpisode"
      );
      expect(sameSpec.content).toContain("ciops-prov:episode-other%3Fepisode rdf:type ciops-prov:VerificationEpisode");

      const special = yield* emitVariant({ policyDigest: 'policy"\\\n', journalPrefixDigest: 'prefix"\\\n' });
      expect(special.content).toContain('ciops-prov:policyDigest "policy\\"\\\\\\n"^^xsd:string');
      expect(special.content).toContain('ciops-prov:journalPrefixDigest "prefix\\"\\\\\\n"^^xsd:string');
    })
  );

  it.effect("requires a non-empty episode identity at the input boundary", () =>
    Effect.gen(function* () {
      const policy = yield* TestPolicy;
      const input = inputFor(policy, []);
      const empty = yield* moduleProjectionDecoder({ ...input, episodeId: "" }).pipe(Effect.exit);
      assertExitFailure(
        Exit.match(empty, {
          onSuccess: Exit.succeed,
          onFailure: (cause) =>
            Exit.failCause(
              Cause.fromReasons(
                A.map(cause.reasons, (reason) =>
                  Cause.isFailReason(reason) ? Cause.makeFailReason(reason.error._tag) : reason
                )
              )
            ),
        }),
        Cause.fail("SchemaError")
      );
      const { episodeId: _episodeId, ...missingEpisode } = input;
      const missing = yield* moduleUnknownProjectionDecoder(missingEpisode).pipe(Effect.exit);
      assertExitFailure(
        Exit.match(missing, {
          onSuccess: Exit.succeed,
          onFailure: (cause) =>
            Exit.failCause(
              Cause.fromReasons(
                A.map(cause.reasons, (reason) =>
                  Cause.isFailReason(reason) ? Cause.makeFailReason(reason.error._tag) : reason
                )
              )
            ),
        }),
        Cause.fail("SchemaError")
      );
    })
  );

  it.effect("fails typed on ambiguous dead-lease censorship instead of guessing", () =>
    Effect.gen(function* () {
      const policy = yield* TestPolicy;
      const events = yield* decodeAdmissionJournal(
        A.join(
          [
            admittedLine("phantom-a", "merged-preview", 5, 1_000),
            admittedLine("phantom-b", "merged-preview", 5, 2_000),
            admittedLine("blocked-c", "full-proof", 3, 3_000),
          ],
          "\n"
        )
      );
      const failure = yield* Effect.flip(replayAdmissionJournal(policy, events, "policy", "journal"));

      expect(failure._tag).toBe("PolicyDecodeError");
      expect(failure.message).toContain("Ambiguous dead-lease censorship");
      expect(failure.message).toContain("phantom-a");
      expect(failure.message).toContain("phantom-b");
    })
  );

  it.effect("records a mismatch when a unique eviction cannot explain the recorded admission", () =>
    Effect.gen(function* () {
      const policy = yield* TestPolicy;
      const events = yield* decodeAdmissionJournal(
        A.join(
          [
            admittedLine("phantom-a", "review-fix", 1, 1_000),
            admittedLine("released-b", "merged-preview", 5, 2_000),
            admittedLine("released-c", "full-proof", 3, 3_000),
            admittedLine("blocked-d", "merged-preview", 5, 4_000),
            releasedLine("released-b", 5_000),
            releasedLine("released-c", 6_000),
          ],
          "\n"
        )
      );
      const report = yield* replayAdmissionJournal(policy, events, "policy", "journal");

      expect(report.passed).toBe(false);
      expect(report.evictions).toHaveLength(1);
      expect(report.evictions[0]?.evictedNonce).toBe("phantom-a");
      expect(report.evictions[0]?.eventIndex).toBe(3);
      expect(report.mismatches).toHaveLength(1);
      expect(report.mismatches[0]?.expectedNonce).toBe("blocked-d");
      expect((yield* Effect.flip(requireReplayMatch(report)))._tag).toBe("ReplayMismatchError");
    })
  );

  it.layer(CiOpsProjectionLive, { timeout: "5 seconds" })((it) => {
    it.effect("keeps current proposal state transactionally and plans lanes without touching it", () =>
      Effect.gen(function* () {
        const policy = yield* TestPolicy;
        const service: CiOpsProjectionShape = yield* CiOpsProjection;
        const currentProposal1 = yield* service.currentProposal;
        assertNone(currentProposal1);

        const waiting = yield* Effect.forkChild(service.awaitCurrentProposal);
        const projected = yield* service.projectCurrent(inputFor(policy, []));
        const awaited = yield* Fiber.join(waiting);
        const queued = yield* service.nextProposal;

        expect(Eq.equals(projected, awaited)).toBe(true);
        expect(Eq.equals(projected, queued)).toBe(true);
        const planInput = yield* S.decodeEffect(PlanEpisodeInput)({
          episodeId: "episode-1",
          repoRoot: "../../..",
          handoff: {
            path: "apps/labs/ciops/test/fixtures/gate-order-handoff-v1.json",
            sha256: "705f3e754a51c6750529ccec1021293c82fce0994709a18906b863609a0a2198",
          },
        });
        const plan = yield* service.planEpisode(planInput);
        expect(plan.planId).toBe(`lane-plan-${planInput.handoff.sha256}`);
        expect(plan.episodeId).toBe("episode-1");
        expect(plan.laneSteps.length).toBeGreaterThan(0);
        const argument = O.some(projected);
        const currentProposal2 = yield* service.currentProposal;
        expect(Eq.equals(argument, currentProposal2)).toBe(true);
      })
    );
  });
});

const pipeHeadNonce = (proposal: ScheduleProposal): string =>
  O.getOrElse(
    O.map(A.head(proposal.steps), (step) => step.request.nonce),
    () => ""
  );
