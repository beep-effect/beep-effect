import { Git } from "@beep/git/Git";
import { qualityCommand, renderAdmissionSnapshotLinesForTesting } from "@beep/repo-cli/test/Quality";
import {
  ADMISSION_JOURNAL_ARCHIVE_DIRECTORY_NAME,
  ADMISSION_JOURNAL_ARCHIVE_RETENTION_MILLIS,
  AdmissionAttemptTerminationJournal,
  AdmissionConfig,
  AdmissionEvictionEmission,
  AdmissionEvictionJournal,
  AdmissionJournalAdmitted,
  AdmissionJournalEnqueued,
  AdmissionJournalEvent,
  AdmissionJournalHistory,
  AdmissionJournalLeaseEvicted,
  AdmissionJournalLeaseEvictedV3,
  AdmissionJournalLockGeneration,
  AdmissionJournalReader,
  AdmissionJournalReleased,
  AdmissionJournalReleasedV3,
  AdmissionJournalRouted,
  AdmissionJournalTicketEvicted,
  AdmissionJournalTicketEvictedV3,
  AdmissionJournalWithdrawn,
  AdmissionLeaseReapClaim,
  AdmissionMemorySample,
  AdmissionPressureStamp,
  AdmissionPromotionTransition,
  AdmissionReapClaim,
  AdmissionRequest,
  AdmissionSnapshot,
  acquireJournalFileLock,
  admissionCapacityTokensFor,
  admissionJournalHistory,
  admissionJournalPath,
  admissionProtocolPath,
  admissionProtocolStatus,
  admissionStatus,
  admissionTokenWeight,
  appendAdmissionEvictionJournalEvent,
  appendAdmissionJournalEvent,
  attemptJournalPathForCheckout,
  decodeAdmissionJournalEvent,
  finishAdmissionJournalLockReapForTesting,
  isAgedAdmissionJournalArchiveSegment,
  isOvershootLoserForTesting,
  isProcessIdentityAliveWithStartForTesting,
  MemoryStats,
  MemoryStatsLive,
  memoryStatsLayerFor,
  noAdmissionOriginGate,
  noteAdmissionWaitForTesting,
  orderAdmissionTicketsForTesting,
  parseAdmissionProcStatStartTime,
  processIdentityStatus,
  processIdentityStatusWithStartForTesting,
  processStartIdentityForPid,
  processStartIdentityProbeForTesting,
  provideRuntimeRootForTesting,
  pruneAgedAdmissionJournalArchive,
  publishAdmissionJournalForTesting,
  QUARANTINE_ARCHIVE_DIRECTORY_NAME,
  QUARANTINE_ARCHIVE_MIN_AGE_MILLIS,
  QualitySchedulerError,
  QualitySchedulerLive,
  qualitySchedulerForTesting,
  quarantinedAtMillisOf,
  RecoveryRecordSettlementWindow,
  RunScopeRecord,
  RuntimeRootChoice,
  readAdmissionJournalArchive,
  readAdmissionJournalHistory,
  reapAdmissionState,
  releaseAdmissionJournalLockForTesting,
  repoRunSafeArtifactName,
  setAdmissionEvictionProtocol,
  tryCreateExclusiveForTesting,
  validatePrivateCoordinationDirectory,
  withQualityAdmission,
  writeFileAtomicForTesting,
  YeetAdmissionLease,
  YeetAdmissionTicket,
} from "@beep/repo-cli/test/RepoRun";
import { UUID } from "@beep/repo-cli/test/SharedInternals";
import {
  attemptJournalPath,
  decodeYeetAttemptJournalEvent,
  RepoRunContext,
  TurboPlanSnapshot,
  YeetAttemptJournalEvent,
} from "@beep/repo-cli/test/Yeet";
import { FsUtilsLive } from "@beep/repo-utils/FsUtils";
import { fcRuns } from "@beep/test-utils";
import { currentHostPlatform, HostProcessPlatform } from "@beep/utils";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import { NodeChildProcessSpawner, NodeServices } from "@effect/platform-node";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { describe, expect, it } from "@effect/vitest";
import { assertDefined, assertNone, assertSome, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Clock from "effect/Clock";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Command from "effect/cli/Command";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Hex from "effect/encoding/Hex";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import { flow, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as R from "effect/Record";
import * as Ref from "effect/Ref";
import * as Schedule from "effect/Schedule";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as Struct from "effect/Struct";
import * as Tuple from "effect/Tuple";
import * as TestClock from "effect/testing/TestClock";
import * as TestConsole from "effect/testing/TestConsole";

const decodeUUID = S.decodeEffect(UUID);
const encodeUnknownAdmissionJournalEventJson = S.encodeUnknownEffect(S.fromJsonString(AdmissionJournalEvent));
const decodeLegacyAdmissionJournalEvent = S.decodeUnknownEffect(
  S.fromJsonString(
    S.Union([
      AdmissionJournalAdmitted,
      AdmissionJournalReleased,
      AdmissionJournalLeaseEvicted,
      AdmissionJournalTicketEvicted,
    ])
  )
);
// Historical wire boundary: the pre-v3 gate accepts protocol v1 only.
const decodeLegacyAdmissionProtocol = S.decodeUnknownOption(
  S.fromJsonString(
    S.Struct({ schemaVersion: S.tag("yeet-admission-protocol/v1"), eviction: AdmissionEvictionEmission })
  )
);

const decodeAdmissionJournalEventJsonEffect = S.decodeEffect(S.fromJsonString(AdmissionJournalEvent));
const decodeAdmissionJournalHistoryJson = S.decodeEffect(S.fromJsonString(AdmissionJournalHistory));
const encodeAdmissionJournalEventJsonEffect = S.encodeEffect(S.fromJsonString(AdmissionJournalEvent));

const PlatformLayer = NodeChildProcessSpawner.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(BunCrypto.layer, NodeFileSystem.layer, NodePath.layer))
);
const SchedulerCommandLayer = Layer.mergeAll(
  NodeServices.layer,
  FsUtilsLive.pipe(Layer.provide(NodeServices.layer)),
  Git.layer.pipe(Layer.provide(NodeServices.layer))
);
// The scheduler subcommands reach admission through the live QualityScheduler service.
const runQualityCommand = flow(
  Command.runWith(qualityCommand, { version: "0.0.0" }),
  Effect.provide(QualitySchedulerLive)
);

const DEAD_PID = 2_147_483_647;
const JOURNALED_ATTEMPT_ID = UUID.make("550e8400-e29b-41d4-a716-446655440020");
const reapClaimPath = Effect.fnUntraced(function* (lockPath: string, observedToken: string) {
  const crypto = yield* Digest.Digest;
  const digest = yield* crypto.digest(Digest.sha256, new TextEncoder().encode(observedToken));
  return `${lockPath}.reap-${Hex.encode(digest)}`;
});
const reapAdopterPath = (
  claimPath: string,
  generation: Pick<AdmissionJournalLockGeneration, "ownerToken" | "pid" | "procStart">,
  claimedAtMillis: number
): string =>
  `${claimPath}.adopt-${generation.pid}.${Base64Url.encode(generation.procStart)}.${Base64Url.encode(generation.ownerToken)}.${claimedAtMillis}`;

const encodeLease = S.encodeUnknownEffect(S.fromJsonString(YeetAdmissionLease));
const encodeTicket = S.encodeUnknownEffect(S.fromJsonString(YeetAdmissionTicket));
const decodeLease = S.decodeUnknownEffect(S.fromJsonString(YeetAdmissionLease));
const decodeTicket = S.decodeUnknownEffect(S.fromJsonString(YeetAdmissionTicket));
const encodeJournalLockGeneration = S.encodeUnknownEffect(S.fromJsonString(AdmissionJournalLockGeneration));
const decodeJournalLockGeneration = S.decodeUnknownEffect(S.fromJsonString(AdmissionJournalLockGeneration));
const decodeAdmissionReapClaim = S.decodeUnknownEffect(S.fromJsonString(AdmissionReapClaim));
const encodeAdmissionReapClaim = S.encodeUnknownEffect(S.fromJsonString(AdmissionReapClaim));
const encodePromotionTransition = S.encodeUnknownEffect(S.fromJsonString(AdmissionPromotionTransition));
const decodePromotionTransition = S.decodeUnknownEffect(S.fromJsonString(AdmissionPromotionTransition));
const decodeJsonObject = S.decodeUnknownEffect(S.fromJsonString(S.JsonObject));
const encodeJsonObject = S.encodeUnknownEffect(S.fromJsonString(S.JsonObject));

it.layer(Layer.mergeAll(PlatformLayer, SchedulerCommandLayer), { concurrent: false, timeout: "5 seconds" })((it) => {
  describe("admission escalation", () => {
    it("maps each wait threshold to its escalation level", () => {
      expect(qualitySchedulerForTesting.escalationLevel(0)).toBe(0);
      expect(qualitySchedulerForTesting.escalationLevel(120_000)).toBe(1);
      expect(qualitySchedulerForTesting.escalationLevel(600_000)).toBe(2);
    });
  });

  describe("memory stats", () => {
    it("parses valid meminfo fields and rejects missing or invalid values", () => {
      assertSome(qualitySchedulerForTesting.parseMeminfoFieldGib("MemTotal: 2097152 kB\n", "MemTotal:"), 2);
      assertNone(qualitySchedulerForTesting.parseMeminfoFieldGib("MemTotal: unavailable kB\n", "MemTotal:"));
      assertNone(qualitySchedulerForTesting.parseMeminfoFieldGib("MemFree: 1024 kB\n", "MemTotal:"));
    });
  });

  describe("process identity liveness", () => {
    it("builds both portable process-inspector probes", () => {
      expect(processStartIdentityProbeForTesting({ pid: 42, platform: "linux" })).toStrictEqual({
        prefix: "ps",
        command: ["ps", "-o", "lstart=", "-p", "42"],
      });
      expect(processStartIdentityProbeForTesting({ pid: 42, platform: "win32" })).toStrictEqual({
        prefix: "win",
        command: [
          "powershell.exe",
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "(Get-Process -Id 42 -ErrorAction Stop).StartTime.ToUniversalTime().Ticks",
        ],
      });
    });

    it.effect("uses a portable process identity when procfs is unavailable", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const withoutProcfs = FileSystem.FileSystem.of({
          ...fs,
          readFileString: Effect.fn("FileSystem.FileSystem.readFileString")((target, encoding) =>
            Str.startsWith("/proc/")(target) ? Effect.succeed("") : fs.readFileString(target, encoding)
          ),
        });
        const identity = yield* processStartIdentityForPid(process.pid).pipe(
          Effect.provideService(FileSystem.FileSystem, withoutProcfs)
        );

        identity.pipe(O.isSome, assertTrue);
        if (O.isSome(identity)) {
          expect(Str.startsWith((yield* HostProcessPlatform) === "win32" ? "win:" : "ps:")(identity.value)).toBe(true);
          const pipe1 = yield* processIdentityStatus({ pid: process.pid, procStart: identity.value }).pipe(
            Effect.provideService(FileSystem.FileSystem, withoutProcfs)
          );
          expect(pipe1).toBe("alive");
        }
        (yield* processStartIdentityForPid(DEAD_PID)).pipe(assertNone);
      }).pipe(Effect.provideService(HostProcessPlatform, currentHostPlatform))
    );

    it.effect("classifies a recorded identity as unknown when the current process start is unreadable", () =>
      Effect.gen(function* () {
        const processIdentityStatusWithStartForTesting2 = yield* processIdentityStatusWithStartForTesting(
          { pid: process.pid, procStart: "recorded-start" },
          O.none()
        );
        expect(processIdentityStatusWithStartForTesting2).toBe("unknown");
      })
    );

    it.effect("retains an unverifiable recorded identity during admission repair", () =>
      Effect.gen(function* () {
        const isProcessIdentityAliveWithStartForTesting3 = yield* isProcessIdentityAliveWithStartForTesting(
          { pid: process.pid, procStart: "recorded-start" },
          O.none()
        );
        expect(isProcessIdentityAliveWithStartForTesting3).toBe(true);
      })
    );

    it.effect("retains PID-only liveness for legacy identities", () =>
      Effect.gen(function* () {
        const isProcessIdentityAliveWithStartForTesting4 = yield* isProcessIdentityAliveWithStartForTesting(
          { pid: process.pid, procStart: "" },
          O.none()
        );
        expect(isProcessIdentityAliveWithStartForTesting4).toBe(true);
      })
    );
  });

  // Millisecond-scale intervals so queue loops resolve fast under the real clock.
  const fastConfig = AdmissionConfig.make({
    heartbeatSeconds: 0.02,
    progressSeconds: 0.4,
    publishAgingSeconds: 0.25,
    suspectAfterSeconds: 0.5,
  });

  const writeExecutable = Effect.fn("QualitySchedulerTest.writeExecutable")(function* (
    filePath: string,
    content: string
  ) {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.writeFileString(filePath, content);
    yield* fs.chmod(filePath, 0o755);
  });

  const withProcessPath = <Value, Failure, Requirements>(
    nextPath: string,
    use: Effect.Effect<Value, Failure, Requirements>
  ) =>
    Effect.acquireUseRelease(
      Effect.sync(() => {
        const previousPath = Bun.env.PATH;
        Bun.env.PATH = nextPath;
        return previousPath;
      }),
      () => use,
      (previousPath) =>
        Effect.sync(() => {
          if (previousPath === undefined) {
            delete Bun.env.PATH;
          } else {
            Bun.env.PATH = previousPath;
          }
        })
    );

  const withPrependedPath = <Value, Failure, Requirements>(
    binDirectory: string,
    use: Effect.Effect<Value, Failure, Requirements>
  ) =>
    Effect.suspend(() =>
      withProcessPath(Bun.env.PATH === undefined ? binDirectory : `${binDirectory}:${Bun.env.PATH}`, use)
    );

  const readJournalEvents = Effect.fnUntraced(function* (root: string) {
    const fs = yield* FileSystem.FileSystem;
    const journalPath = yield* admissionJournalPath(root);
    // The journal is created lazily. Only absence denotes an empty history.
    const text = yield* fs.readFileString(journalPath).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.succeed(Str.empty)
      )
    );
    const lines = pipe(text, Str.split("\n"), A.filter(Str.isNonEmpty));
    return yield* Effect.forEach(lines, (line) => decodeAdmissionJournalEvent(line), { concurrency: 1 });
  });

  const readAttemptJournalEvents = Effect.fnUntraced(function* (checkoutRoot: string, branch: string) {
    const fs = yield* FileSystem.FileSystem;
    const attemptJournalPathForCheckout5 = yield* attemptJournalPathForCheckout(checkoutRoot, branch);
    const text = yield* fs.readFileString(attemptJournalPathForCheckout5);
    return yield* Effect.forEach(
      pipe(text, Str.split("\n"), A.filter(Str.isNonEmpty)),
      (line) => decodeYeetAttemptJournalEvent(line),
      { concurrency: 1 }
    );
  });

  const journalAdmitted = (index: number) =>
    AdmissionJournalAdmitted.make({
      schemaVersion: "yeet-admission-journal/v1",
      _tag: "admission-admitted",
      nonce: `nonce-${index}`,
      pid: index,
      procStart: `${index}`,
      kind: "full-proof",
      weightTokens: 3,
      priority: "verify",
      originKey: `origin-${index}`,
      enqueuedAtMillis: index,
      admittedAtMillis: index,
    });

  const journalRouted = (index: number) =>
    AdmissionJournalRouted.make({
      schemaVersion: "yeet-admission-journal/v3",
      _tag: "admission-routed",
      nonce: `routed-${index}`,
      pid: index,
      procStart: `${index}`,
      routedAtMillis: index,
      checkoutRoot: "/repo/worker",
      branch: "feat/worker",
      command: "bun run beep yeet final-check",
      computeProfile: "worker",
      gateRoute: O.some("check"),
      outcome: "refusal",
    });

  const routedRows = flow(
    A.filter(AdmissionJournalEvent.guards["admission-routed"]),
    A.map((row) => [O.getOrUndefined(row.gateRoute), row.outcome, row.computeProfile, row.forceLocal, row.command])
  );

  const journalLeaseEvicted = AdmissionJournalLeaseEvicted.make({
    schemaVersion: "yeet-admission-journal/v2",
    _tag: "admission-lease-evicted",
    nonce: "evicted-lease",
    pid: DEAD_PID,
    evictedAtMillis: 1,
    reason: "owner-dead-or-reused",
  });

  const request = (overrides: Partial<Parameters<typeof AdmissionRequest.make>[0]> = {}) =>
    AdmissionRequest.make({
      kind: "full-proof",
      weightTokens: admissionTokenWeight("full-proof"),
      priority: "verify",
      originKey: "originaaa111",
      checkoutRoot: "/repo/a",
      branch: "feat/a",
      command: "bun run beep yeet verify",
      ...overrides,
    });

  const orderingTicket = (overrides: Partial<Parameters<typeof YeetAdmissionTicket.make>[0]> = {}) =>
    YeetAdmissionTicket.make({
      schemaVersion: "yeet-admission-ticket/v1",
      pid: process.pid,
      procStart: "proc:test",
      kind: "full-proof",
      weightTokens: 3,
      priority: "verify",
      originKey: "ordering-origin",
      checkoutRoot: "/repo/ordering",
      branch: "feat/ordering",
      enqueuedAtMillis: 0,
      heartbeatAtMillis: 0,
      nonce: "ordering-ticket",
      ...overrides,
    });

  const memoryStats = (gibRef: Ref.Ref<number>, totalGib = 128) =>
    MemoryStats.of({
      availableGib: Ref.get(gibRef),
      totalGib: Effect.succeed(totalGib),
      ceilingGib: Effect.succeed(totalGib),
    });

  const journalV3Events = () => {
    const ticket = orderingTicket({ attemptId: O.some(JOURNALED_ATTEMPT_ID) });
    return [
      AdmissionJournalEnqueued.make({
        ...ticket,
        schemaVersion: "yeet-admission-journal/v3",
        _tag: "admission-enqueued",
      }),
      AdmissionJournalWithdrawn.make({
        ...ticket,
        schemaVersion: "yeet-admission-journal/v3",
        _tag: "admission-withdrawn",
        withdrawnAtMillis: 5,
      }),
      AdmissionJournalReleasedV3.make({
        ...ticket,
        schemaVersion: "yeet-admission-journal/v3",
        _tag: "admission-released",
        releasedAtMillis: 4,
        memoryPeakBytes: 8192,
      }),
      AdmissionJournalLeaseEvictedV3.make({
        ...ticket,
        schemaVersion: "yeet-admission-journal/v3",
        _tag: "admission-lease-evicted",
        evictedAtMillis: 3,
        lastHeartbeatAtMillis: 2,
        reason: "owner-dead-or-reused",
      }),
      AdmissionJournalTicketEvictedV3.make({
        ...ticket,
        schemaVersion: "yeet-admission-journal/v3",
        _tag: "admission-ticket-evicted",
        evictedAtMillis: 1,
        reason: "queued-submitter-death",
      }),
    ];
  };

  const ownProcStart = Effect.fnUntraced(function* () {
    const fs = yield* FileSystem.FileSystem;
    const stat = yield* fs.readFileString(`/proc/${process.pid}/stat`).pipe(Effect.orElseSucceed(() => ""));
    return O.getOrElse(parseAdmissionProcStatStartTime(stat), () => "");
  });

  interface AdmissionTempRoot {
    readonly claims: string;
    readonly leases: string;
    readonly promotions: string;
    readonly quarantine: string;
    readonly queue: string;
    readonly root: string;
  }

  const admissionTemporaryRoot = Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const runtimeDir = yield* fs.makeTempDirectoryScoped();
    const root = path.join(runtimeDir, "beep", "admit");
    const tempRoot: AdmissionTempRoot = {
      root,
      claims: path.join(root, "claims"),
      leases: path.join(root, "leases"),
      promotions: path.join(root, "promotions"),
      queue: path.join(root, "queue"),
      quarantine: path.join(root, "quarantine"),
    };
    return { runtimeDir, tempRoot };
  });

  const writeFakeLease = Effect.fnUntraced(function* (
    tempRoot: AdmissionTempRoot,
    overrides: Partial<Parameters<typeof YeetAdmissionLease.make>[0]>
  ) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const procStart = yield* ownProcStart();
    const lease = YeetAdmissionLease.make({
      schemaVersion: "yeet-admission-lease/v1",
      pid: process.pid,
      procStart,
      kind: "full-proof",
      weightTokens: 3,
      priority: "verify",
      originKey: "origin-other",
      checkoutRoot: "/repo/other",
      branch: "feat/other",
      command: "bun run beep yeet verify",
      startedAt: "2026-08-27T00:00:00Z",
      admittedAtMillis: 0,
      heartbeatAtMillis: 0,
      ...overrides,
    });
    yield* fs.makeDirectory(tempRoot.leases, { recursive: true, mode: 0o700 });
    const name = `fake-${Math.abs(lease.weightTokens)}-${lease.originKey}-${lease.kind}.lease.json`;
    const filePath = path.join(tempRoot.leases, name);
    yield* fs.writeFileString(filePath, `${yield* encodeLease(lease)}\n`);
    return filePath;
  });

  const writeFakeTicket = Effect.fnUntraced(function* (
    tempRoot: AdmissionTempRoot,
    overrides: Partial<Parameters<typeof YeetAdmissionTicket.make>[0]>
  ) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const ticket = YeetAdmissionTicket.make({
      schemaVersion: "yeet-admission-ticket/v1",
      pid: process.pid,
      procStart: yield* ownProcStart(),
      kind: "full-proof",
      weightTokens: 3,
      priority: "verify",
      originKey: "origin-ticket",
      checkoutRoot: "/repo/ticket",
      branch: "feat/ticket",
      enqueuedAtMillis: 0,
      heartbeatAtMillis: 0,
      nonce: "ticket-nonce",
      ...overrides,
    });
    yield* fs.makeDirectory(tempRoot.queue, { recursive: true, mode: 0o700 });
    const filePath = path.join(tempRoot.queue, `${ticket.nonce}.ticket.json`);
    yield* fs.writeFileString(filePath, `${yield* encodeTicket(ticket)}\n`);
    return filePath;
  });

  const writeProtocolDeferredLeaseFixture = Effect.fnUntraced(function* (tempRoot: AdmissionTempRoot) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const binDirectory = path.join(path.dirname(path.dirname(tempRoot.root)), "bin");
    const checkoutRoot = path.join(path.dirname(path.dirname(tempRoot.root)), "checkout");
    yield* fs.makeDirectory(binDirectory, { recursive: true });
    yield* fs.makeDirectory(checkoutRoot, { recursive: true });
    yield* writeExecutable(path.join(binDirectory, "systemctl"), "#!/bin/sh\nexit 0\n");
    yield* writeFakeLease(tempRoot, {
      pid: DEAD_PID,
      nonce: "protocol-deferred-lease",
      originKey: "origin-protocol-deferred",
      checkoutRoot,
      branch: "feat/protocol-deferred",
      attemptId: O.some(JOURNALED_ATTEMPT_ID),
    });
    return { binDirectory, checkoutRoot };
  });

  const readOnlyReapClaim = Effect.fnUntraced(function* (tempRoot: AdmissionTempRoot) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const names = yield* listDirectory(tempRoot.claims);
    const name = O.getOrThrow(A.head(names));
    const claim = yield* fs
      .readFileString(path.join(tempRoot.claims, name))
      .pipe(Effect.flatMap(decodeAdmissionReapClaim));
    return { claim, name, names };
  });

  const writeLegacyTicket = Effect.fnUntraced(function* (
    tempRoot: AdmissionTempRoot,
    options: {
      readonly enqueuedAtMillis: number;
      readonly nonce: string;
      readonly originKey: string;
    }
  ) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const ticketPath = path.join(tempRoot.queue, `legacy-${options.nonce}.ticket.json`);
    const ticketText = yield* encodeJsonObject({
      schemaVersion: "yeet-admission-ticket/v1",
      pid: process.pid,
      procStart: yield* ownProcStart(),
      kind: "full-proof",
      weightTokens: 3,
      priority: "verify",
      originKey: options.originKey,
      checkoutRoot: "/repo/legacy",
      branch: "feat/legacy",
      command: "bun run beep yeet verify",
      enqueuedAtMillis: options.enqueuedAtMillis,
      heartbeatAtMillis: options.enqueuedAtMillis,
      blockedOnOriginAtMillis: 0,
      nonce: options.nonce,
    });
    yield* fs.makeDirectory(tempRoot.queue, { recursive: true, mode: 0o700 });
    yield* fs.writeFileString(ticketPath, `${ticketText}\n`);
    return ticketPath;
  });

  // Transient .tmp- staging files are atomically renamed away; only settled
  // state files count.
  const listDirectory = Effect.fnUntraced(function* (directory: string) {
    const fs = yield* FileSystem.FileSystem;
    // Coordination directories are created lazily; unreadable state is not empty state.
    const names = yield* fs.readDirectory(directory).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.succeed(A.empty<string>())
      )
    );
    return A.filter(names, (name) => !Str.includes(".tmp-")(name));
  });

  describe("scheduler observation failures", () => {
    it.effect("observes absent lazy directories and journals as empty", () =>
      Effect.gen(function* () {
        const { tempRoot } = yield* admissionTemporaryRoot;
        const listDirectory6 = yield* listDirectory(tempRoot.queue);
        expect(listDirectory6).toEqual([]);
        const readJournalEvents7 = yield* readJournalEvents(tempRoot.root);
        expect(readJournalEvents7).toEqual([]);
      })
    );

    for (const reason of ["PermissionDenied", "Unknown"] satisfies Array<PlatformError.SystemErrorTag>) {
      it.effect(`propagates ${reason} from both observation helpers`, () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const failure = PlatformError.systemError({
            _tag: reason,
            module: "FileSystem",
            method: "read",
            pathOrDescriptor: "scheduler-observation-control",
          });
          const unreadable = FileSystem.make({
            ...fs,
            readDirectory: () => Effect.fail(failure),
            readFile: () => Effect.fail(failure),
          });
          const pipe8 = yield* listDirectory("/unreadable").pipe(
            Effect.provideService(FileSystem.FileSystem, unreadable),
            Effect.flip
          );
          expect(pipe8).toBe(failure);
          const pipe9 = yield* readJournalEvents("/unreadable").pipe(
            Effect.provideService(FileSystem.FileSystem, unreadable),
            Effect.flip
          );
          expect(pipe9).toBe(failure);
        })
      );
    }
  });

  const writePromotionTransition = Effect.fnUntraced(function* (
    tempRoot: AdmissionTempRoot,
    transition: AdmissionPromotionTransition
  ) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.makeDirectory(tempRoot.promotions, { recursive: true, mode: 0o700 });
    const transitionPath = path.join(tempRoot.promotions, `${transition.nonce}.promotion.json`);
    yield* fs.writeFileString(transitionPath, `${yield* encodePromotionTransition(transition)}\n`);
    return transitionPath;
  });

  const writePromotionFixture = Effect.fnUntraced(function* (
    tempRoot: AdmissionTempRoot,
    options: {
      readonly keepLease: boolean;
      readonly keepTicket: boolean;
      readonly nonce: string;
      readonly phase: AdmissionPromotionTransition["phase"];
      readonly pid?: number;
    }
  ) {
    const fs = yield* FileSystem.FileSystem;
    const originKey = `${options.nonce}-origin`;
    const pid = O.getOrElse(O.fromUndefinedOr(options.pid), () => process.pid);
    const leasePath = yield* writeFakeLease(tempRoot, {
      pid,
      nonce: options.nonce,
      originKey,
    });
    const ticketPath = yield* writeFakeTicket(tempRoot, {
      pid,
      nonce: options.nonce,
      originKey,
    });
    const lease = yield* fs.readFileString(leasePath).pipe(Effect.flatMap(decodeLease));
    const ticket = yield* fs.readFileString(ticketPath).pipe(Effect.flatMap(decodeTicket));
    yield* options.keepLease ? Effect.void : fs.remove(leasePath, { force: true });
    yield* options.keepTicket ? Effect.void : fs.remove(ticketPath, { force: true });
    const promotionPath = yield* writePromotionTransition(
      tempRoot,
      AdmissionPromotionTransition.make({
        schemaVersion: "yeet-admission-promotion/v1",
        nonce: options.nonce,
        ticketPath,
        leasePath,
        ticket,
        lease,
        phase: options.phase,
        createdAtMillis: 1,
      })
    );
    return { lease, leasePath, promotionPath, ticket, ticketPath };
  });

  const writeLeaseReapClaim = Effect.fnUntraced(function* (
    tempRoot: AdmissionTempRoot,
    name: string,
    nonce: string,
    sinks: {
      readonly admissionJournal: AdmissionLeaseReapClaim["admissionJournal"];
      readonly attemptJournal: AdmissionLeaseReapClaim["attemptJournal"];
    }
  ) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const sourcePath = yield* writeFakeLease(tempRoot, {
      pid: DEAD_PID,
      nonce,
      originKey: `${nonce}-origin`,
    });
    const lease = yield* fs.readFileString(sourcePath).pipe(Effect.flatMap(decodeLease));
    yield* fs.remove(sourcePath, { force: true });
    const claimPath = path.join(tempRoot.claims, name);
    yield* fs.writeFileString(
      claimPath,
      `${yield* encodeAdmissionReapClaim(
        AdmissionLeaseReapClaim.make({
          schemaVersion: "yeet-admission-reap-claim/v1",
          _tag: "lease",
          sourcePath,
          nonce: lease.nonce,
          claimedAtMillis: 1,
          attemptJournal: sinks.attemptJournal,
          admissionJournal: sinks.admissionJournal,
          lease,
        })
      )}\n`
    );
    return claimPath;
  });

  const fileSystemWithMissingExists = (fs: FileSystem.FileSystem, hiddenPath: string): FileSystem.FileSystem =>
    FileSystem.FileSystem.of({
      ...fs,
      exists: Effect.fn("FileSystem.FileSystem.exists")((target) =>
        Str.Equivalence(target, hiddenPath) ? Effect.succeed(false) : fs.exists(target)
      ),
    });

  const fileSystemWithReadUnavailableAfterFirst = Effect.fnUntraced(function* (
    fs: FileSystem.FileSystem,
    targetPath: string,
    missingPath: string
  ) {
    const reads = yield* Ref.make(0);
    return FileSystem.FileSystem.of({
      ...fs,
      readFileString: Effect.fn("QualitySchedulerTest.readFileString")(function* (target, encoding) {
        if (Str.Equivalence(target, targetPath) && (yield* Ref.updateAndGet(reads, (count) => count + 1)) > 1) {
          return yield* fs.readFileString(missingPath, encoding);
        }
        return yield* fs.readFileString(target, encoding);
      }),
    });
  });

  const fileSystemWithLostJournalReapClaim = Effect.fnUntraced(function* (
    fs: FileSystem.FileSystem,
    lossAtRead: number
  ) {
    const adopterReads = yield* Ref.make(0);
    const fileSystem = FileSystem.FileSystem.of({
      ...fs,
      readFileString: Effect.fn("FileSystem.FileSystem.readFileString")(function* (target, encoding) {
        if (Str.includes(".adopt-")(target)) {
          const read = yield* Ref.updateAndGet(adopterReads, (count) => count + 1);
          if (read === lossAtRead) {
            yield* fs.remove(target, { force: true });
          }
        }
        return yield* fs.readFileString(target, encoding);
      }),
    });
    return { adopterReads, fileSystem };
  });

  // A FileSystem whose overridden operation parks forever after signalling
  // `reached`, so a test can interrupt a writer at a precise point inside the
  // stage-and-publish pair.
  const stalledFileSystem = Effect.fnUntraced(function* (
    fs: FileSystem.FileSystem,
    override: (stall: Effect.Effect<never>) => Partial<FileSystem.FileSystem>
  ) {
    const reached = yield* Deferred.make<void>();
    const stall = Deferred.succeed(reached, undefined).pipe(Effect.andThen(Effect.never));
    return { reached, fileSystem: FileSystem.FileSystem.of({ ...fs, ...override(stall) }) };
  });

  const fileWithStalledWriteAll = (file: FileSystem.File, stall: Effect.Effect<never>): FileSystem.File => ({
    [FileSystem.FileTypeId]: FileSystem.FileTypeId,
    stat: file.stat,
    seek: (offset, from) => file.seek(offset, from),
    sync: file.sync,
    read: (buffer) => file.read(buffer),
    readAlloc: (size) => file.readAlloc(size),
    truncate: (length) => file.truncate(length),
    write: (buffer) => file.write(buffer),
    writeAll: () => stall,
  });

  // Parks the writer after `open` has created the staging sibling on disk.
  const fileSystemStallingStagedWrite = (fs: FileSystem.FileSystem) =>
    stalledFileSystem(fs, (stall) => ({
      open: Effect.fn("QualitySchedulerTest.open")(function* (target, options) {
        const file = yield* fs.open(target, options);
        return Str.includes(".tmp-")(target) ? fileWithStalledWriteAll(file, stall) : file;
      }),
    }));

  describe("quality-scheduler", () => {
    it.layer(NodeCrypto.layer, { concurrent: false, timeout: "10 seconds" })((it) => {
      it.effect("publishes atomic state without process identity and removes its staging sibling", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const { runtimeDir } = yield* admissionTemporaryRoot;
          const filePath = `${runtimeDir}/state`;
          const staged = yield* Ref.make<ReadonlyArray<string>>([]);
          const unavailableIdentity = FileSystem.FileSystem.of({
            ...fs,
            readFileString: Effect.fn("FileSystem.FileSystem.readFileString")((target, encoding) =>
              Str.startsWith("/proc/")(target) ? Effect.succeed("") : fs.readFileString(target, encoding)
            ),
            open: Effect.fn("QualitySchedulerTest.openWithoutIdentity")(function* (target, options) {
              const file = yield* fs.open(target, options);
              yield* Ref.update(staged, A.append(target));
              return file;
            }),
          });
          yield* withProcessPath(
            runtimeDir,
            Effect.gen(function* () {
              const identity = yield* processStartIdentityForPid(process.pid);
              identity.pipe(assertNone);
              yield* writeFileAtomicForTesting(filePath, "complete");
              const paths = yield* Ref.get(staged);
              expect(paths).toHaveLength(1);
              const temporary = yield* Effect.fromOption(A.head(paths)).pipe(Effect.orDie);
              const prefix = `${filePath}.tmp-${process.pid}-`;
              expect(Str.startsWith(prefix)(temporary)).toBe(true);
              expect(S.is(UUID)(Str.slice(prefix.length)(temporary))).toBe(true);
              const content = yield* fs.readFileString(filePath);
              expect(content).toBe("complete");
              const siblings = yield* fs.readDirectory(runtimeDir);
              expect(siblings).toEqual(["state"]);
            }).pipe(Effect.provideService(FileSystem.FileSystem, unavailableIdentity))
          );
        }).pipe(TestClock.withLive)
      );
    });

    it.layer(MemoryStatsLive.pipe(Layer.provideMerge(NodeCrypto.layer)), { timeout: "5 seconds" })((it) => {
      it.effect("reads the live memory inputs used by the scheduler capacity model", () =>
        Effect.gen(function* () {
          const stats = yield* MemoryStats;

          const availableGib10 = yield* stats.availableGib;
          expect(availableGib10).toBeGreaterThan(0);
          const totalGib11 = yield* stats.totalGib;
          expect(totalGib11).toBeGreaterThan(0);
        })
      );
    });

    it.layer(NodeCrypto.layer, { timeout: "5 seconds" })((it) => {
      it.effect("preserves an existing file when exclusive publication collides", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const directory = yield* fs.makeTempDirectoryScoped({ prefix: "quality-scheduler-exclusive-publication-" });
          const filePath = `${directory}/existing`;
          yield* fs.writeFileString(filePath, "original");

          const tryCreateExclusiveForTesting12 = yield* tryCreateExclusiveForTesting(filePath, "replacement");
          expect(tryCreateExclusiveForTesting12).toBe(false);
          const readFileString13 = yield* fs.readFileString(filePath);
          expect(readFileString13).toBe("original");
          const readDirectory14 = yield* fs.readDirectory(directory);
          expect(A.some(readDirectory14, Str.includes(".tmp-"))).toBe(false);
        })
      );
    });

    it.layer(NodeCrypto.layer, { timeout: "5 seconds" })((it) => {
      it.effect("removes the staged temporary when an atomic write is interrupted mid-write", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const directory = yield* fs.makeTempDirectoryScoped({ prefix: "quality-scheduler-atomic-write-interrupt-" });
          const filePath = `${directory}/state.json`;
          const { reached, fileSystem } = yield* fileSystemStallingStagedWrite(fs);
          const writer = yield* writeFileAtomicForTesting(filePath, "{}\n").pipe(
            Effect.provideService(FileSystem.FileSystem, fileSystem),
            Effect.forkChild
          );
          yield* Deferred.await(reached);
          // The writer is parked with its staging sibling already on disk.
          const readDirectory15 = yield* fs.readDirectory(directory);
          expect(A.some(readDirectory15, Str.includes(".tmp-"))).toBe(true);

          yield* Fiber.interrupt(writer);

          const readDirectory16 = yield* fs.readDirectory(directory);
          expect(readDirectory16).toStrictEqual([]);
        })
      );
    });

    it.layer(NodeCrypto.layer, { timeout: "5 seconds" })((it) => {
      it.effect("removes the staged temporary when an atomic write is interrupted before publication", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const directory = yield* fs.makeTempDirectoryScoped({
            prefix: "quality-scheduler-atomic-publish-interrupt-",
          });
          const filePath = `${directory}/state.json`;
          const { reached, fileSystem } = yield* stalledFileSystem(fs, (stall) => ({ rename: () => stall }));
          const writer = yield* writeFileAtomicForTesting(filePath, "{}\n").pipe(
            Effect.provideService(FileSystem.FileSystem, fileSystem),
            Effect.forkChild
          );
          yield* Deferred.await(reached);
          // The stage completed; the writer is parked on the rename itself.
          const readDirectory17 = yield* fs.readDirectory(directory);
          expect(A.some(readDirectory17, Str.includes(".tmp-"))).toBe(true);

          yield* Fiber.interrupt(writer);

          const readDirectory18 = yield* fs.readDirectory(directory);
          expect(readDirectory18).toStrictEqual([]);
        })
      );
    });

    it.layer(NodeCrypto.layer, { timeout: "5 seconds" })((it) => {
      it.effect("removes the staged temporary when exclusive publication is interrupted before linking", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const directory = yield* fs.makeTempDirectoryScoped({ prefix: "quality-scheduler-exclusive-interrupt-" });
          const filePath = `${directory}/existing`;
          yield* fs.writeFileString(filePath, "original");
          const { reached, fileSystem } = yield* stalledFileSystem(fs, (stall) => ({ link: () => stall }));
          const writer = yield* tryCreateExclusiveForTesting(filePath, "replacement").pipe(
            Effect.provideService(FileSystem.FileSystem, fileSystem),
            Effect.forkChild
          );
          yield* Deferred.await(reached);
          const readDirectory19 = yield* fs.readDirectory(directory);
          expect(A.some(readDirectory19, Str.includes(".tmp-"))).toBe(true);

          yield* Fiber.interrupt(writer);

          const readDirectory20 = yield* fs.readDirectory(directory);
          expect(readDirectory20).toStrictEqual(["existing"]);
          const readFileString21 = yield* fs.readFileString(filePath);
          expect(readFileString21).toBe("original");
        })
      );
    });

    it.layer(NodeCrypto.layer, { timeout: "5 seconds" })((it) => {
      it.effect("reports a staging temporary that survives its cleanup instead of hiding the refusal", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const directory = yield* fs.makeTempDirectoryScoped({ prefix: "quality-scheduler-staging-cleanup-refused-" });
          const filePath = `${directory}/existing`;
          yield* fs.writeFileString(filePath, "original");
          // A genuine platform failure from the same layer stands in for a removal
          // the operating system refuses.
          const refusal = yield* fs.readFileString(`${directory}/missing`).pipe(Effect.flip);
          const fileSystem = FileSystem.FileSystem.of({
            ...fs,
            remove: Effect.fn("FileSystem.FileSystem.remove")(() => Effect.fail(refusal)),
          });

          const created = yield* tryCreateExclusiveForTesting(filePath, "replacement").pipe(
            Effect.provideService(FileSystem.FileSystem, fileSystem)
          );

          expect(created).toBe(false);
          const readFileString22 = yield* fs.readFileString(filePath);
          expect(readFileString22).toBe("original");
          const errorLines23 = yield* TestConsole.errorLines;
          const errors = A.map(errorLines23, String);
          expect(A.some(errors, Str.includes("failed to remove admission staging file"))).toBe(true);
        }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
      );
    });

    it.layer(NodeCrypto.layer, { timeout: "5 seconds" })((it) => {
      it.effect("accepts an owner-agnostic private directory and rejects an unsafe mode", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const directory = yield* fs.makeTempDirectoryScoped({ prefix: "quality-scheduler-private-directory-" });
          yield* fs.chmod(directory, 0o700);

          const options = {
            effectiveUserId: O.none<number>(),
            label: "Test coordination directory",
            onStatError: () => "stat failed",
            onViolation: (message: string) => message,
          };

          yield* validatePrivateCoordinationDirectory(directory, options);
          const withoutReportedOwner = FileSystem.FileSystem.of({
            ...fs,
            stat: Effect.fn("FileSystem.FileSystem.statWithoutReportedOwner")((target) =>
              fs.stat(target).pipe(Effect.map((info) => ({ ...info, uid: O.none<number>() })))
            ),
          });
          const ownerFailure = yield* validatePrivateCoordinationDirectory(directory, {
            ...options,
            effectiveUserId: O.some(1_000),
          }).pipe(Effect.provideService(FileSystem.FileSystem, withoutReportedOwner), Effect.flip);
          expect(ownerFailure).toContain("reported no owner");

          yield* fs.chmod(directory, 0o755);
          const failure = yield* validatePrivateCoordinationDirectory(directory, options).pipe(Effect.flip);

          expect(failure).toContain("expected 0700");
        })
      );
    });

    describe("capacity formula", () => {
      it("matches the chartered D1 table", () => {
        const config = AdmissionConfig.make({});
        expect(admissionCapacityTokensFor(50, config)).toBe(8);
        expect(admissionCapacityTokensFor(60, config)).toBe(10);
        expect(admissionCapacityTokensFor(14.9, config)).toBe(0);
        expect(admissionCapacityTokensFor(15, config)).toBe(1);
        expect(admissionCapacityTokensFor(1000, config)).toBe(10);
      });

      it.effect.prop(
        "never exceeds the cap and never goes negative",
        [Arbitrary.schema(S.Finite.check(S.isGreaterThanOrEqualTo(0), S.isLessThanOrEqualTo(4096)))],
        ([availableGib]) =>
          Effect.sync(() => {
            const config = AdmissionConfig.make({});
            const capacity = admissionCapacityTokensFor(availableGib, config);
            expect(capacity).toBeGreaterThanOrEqual(0);
            expect(capacity).toBeLessThanOrEqual(config.capacityMaxTokens);
            expect(Number.isInteger(capacity)).toBe(true);
            if (availableGib < config.hardFloorGib) {
              expect(capacity).toBe(0);
            }
          }),
        { arbitrary: fcRuns() }
      );
    });

    const noteEscalationWait = (escalated: number, nowMillis: number) =>
      noteAdmissionWaitForTesting(
        request(),
        YeetAdmissionTicket.make({
          schemaVersion: "yeet-admission-ticket/v1",
          pid: process.pid,
          procStart: "test-start",
          kind: "full-proof",
          weightTokens: 3,
          priority: "verify",
          originKey: "origin-escalation",
          checkoutRoot: "/repo/escalation",
          branch: "feat/escalation",
          enqueuedAtMillis: 0,
          heartbeatAtMillis: 0,
          blockedOnOriginAtMillis: 0,
          nonce: "escalation-ticket",
        }),
        0,
        { escalated, lastProgressMillis: 0 },
        fastConfig,
        {
          availableGib: 10,
          capacityTokens: 0,
          deadlineMillis: O.none(),
          order: O.none(),
          nowMillis,
          state: {
            dead: [],
            deadLeases: [],
            deadTickets: [],
            leases: [],
            quarantined: [],
            tickets: [],
          },
        }
      );

    it.effect("escalates a queued admission after two minutes", () =>
      noteEscalationWait(0, 120_000).pipe(
        Effect.map((progress) => {
          expect(progress.escalated).toBe(1);
          expect(progress.lastProgressMillis).toBe(120_000);
        })
      )
    );

    it.effect("points a queued admission at the holders after ten minutes, once", () =>
      Effect.gen(function* () {
        const early = yield* noteEscalationWait(1, 599_999);
        expect(early.escalated).toBe(1);
        const progress = yield* noteEscalationWait(1, 600_000);
        expect(progress.escalated).toBe(2);
        const repeated = yield* noteEscalationWait(2, 660_000);
        expect(repeated.escalated).toBe(2);
        const lines = yield* TestConsole.logLines;
        const warnings = pipe(lines, A.filter(S.is(S.String)), A.filter(Str.includes("waited 10 minutes")));
        expect(warnings).toHaveLength(1);
        expect(A.join(warnings, "\n")).toContain("quality scheduler status");
        expect(A.join(warnings, "\n")).toContain("quality scheduler reap");
        const hosted = pipe(lines, A.filter(S.is(S.String)), A.filter(Str.includes("leave this work to hosted CI")));
        expect(hosted).toHaveLength(1);
        expect(A.join(hosted, "\n")).toContain("bun run beep push");
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it("pins the chartered token weights", () => {
      expect(admissionTokenWeight("full-proof")).toBe(3);
      expect(admissionTokenWeight("merged-preview")).toBe(5);
      expect(admissionTokenWeight("review-fix")).toBe(1);
      expect(admissionTokenWeight("publish")).toBe(1);
    });

    it("parses /proc stat start time past executable names with spaces and parens", () => {
      const stat = "77 (a (weird) name) S 1 77 77 0 -1 4194560 0 0 0 0 0 0 0 0 20 0 1 0 424242 0 0";
      expect(O.getOrElse(parseAdmissionProcStatStartTime(stat), () => "none")).toBe("424242");
      parseAdmissionProcStatStartTime("garbage").pipe(assertNone);
    });

    it.effect("runs scheduler status and reap command paths", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            yield* runQualityCommand(["scheduler"]);
            const beforeDefaultStatus = yield* TestConsole.logLines;
            yield* runQualityCommand(["scheduler", "status"]);
            const logLines24 = yield* TestConsole.logLines;
            const defaultStatusLines = A.drop(logLines24, A.length(beforeDefaultStatus));
            const beforeExplicitStatus = yield* TestConsole.logLines;
            yield* runQualityCommand(["scheduler", "status", "--no-json"]);
            const logLines25 = yield* TestConsole.logLines;
            const explicitStatusLines = A.drop(logLines25, A.length(beforeExplicitStatus));
            expect(defaultStatusLines).toEqual(explicitStatusLines);
            yield* runQualityCommand(["scheduler", "status", "--json"]);
            yield* runQualityCommand(["scheduler", "reap", "--no-apply"]);
            yield* writeFakeTicket(tempRoot, {
              pid: DEAD_PID,
              procStart: "dead-command-owner",
              nonce: "dead-command-ticket",
              originKey: "dead-command-origin",
            });
            yield* runQualityCommand(["scheduler", "reap", "--no-apply"]);
            yield* runQualityCommand(["scheduler", "reap", "--apply"]);

            const logLines26 = yield* TestConsole.logLines;
            const output = A.join(A.map(logLines26, String), "\n");
            expect(output).toContain("Quality scheduler commands:");
            expect(output).toContain("admission capacity:");
            expect(output).toContain('"capacityTokens": 8');
            expect(output).toContain("dry run — would reap:");
            expect(output).toContain("dead-command-ticket");
            expect(output).toContain("reaped dead admission state:");
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make), TestClock.withLive)
    );

    it.effect("previews the aged-quarantine archive in the reap dry run and reports it on --apply", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* withQualityAdmission(request(), noAdmissionOriginGate, Effect.void, fastConfig);
            const nowMillis = yield* Clock.currentTimeMillis;
            const agedName = "previewed.lease.json.1700000000000";
            const youngName = `young.lease.json.${nowMillis}`;
            yield* fs.writeFileString(path.join(tempRoot.quarantine, agedName), "{aged");
            yield* fs.writeFileString(path.join(tempRoot.quarantine, youngName), "{young");
            const archiveLine = (verb: string) =>
              `${verb} 1 quarantine entry older than 7d 0h -> ${tempRoot.root}/${QUARANTINE_ARCHIVE_DIRECTORY_NAME}`;

            yield* runQualityCommand(["scheduler", "reap", "--no-apply"]);
            const dryRunLines = yield* TestConsole.logLines;
            expect(A.map(dryRunLines, String)).toContain(archiveLine("would archive"));
            const keptByDryRun = yield* listDirectory(tempRoot.quarantine);
            expect([...keptByDryRun].sort()).toStrictEqual([agedName, youngName].sort());

            yield* runQualityCommand(["scheduler", "reap", "--apply"]);
            const applyLines = yield* TestConsole.logLines;
            const applyOutput = A.map(A.drop(applyLines, A.length(dryRunLines)), String);
            expect(applyOutput).toContain(archiveLine("archived"));
            const keptByApply = yield* listDirectory(tempRoot.quarantine);
            expect(keptByApply).toStrictEqual([youngName]);

            yield* runQualityCommand(["scheduler", "reap", "--no-apply"]);
            const finalLines = yield* TestConsole.logLines;
            const finalOutput = A.map(A.drop(finalLines, A.length(applyLines)), String);
            expect(finalOutput).toContain("would archive no aged quarantine entries");
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make), TestClock.withLive)
    );

    it.effect("admits immediately at free capacity and cleans up every artifact", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const during = yield* withQualityAdmission(
              request(),
              noAdmissionOriginGate,
              Effect.gen(function* () {
                const leases = yield* listDirectory(tempRoot.leases);
                const queue = yield* listDirectory(tempRoot.queue);
                return { leases: A.length(leases), queue: A.length(queue) };
              }),
              fastConfig
            );
            expect(during.leases).toBe(1);
            expect(during.queue).toBe(0);
            const listDirectory27 = yield* listDirectory(tempRoot.leases);
            expect(A.length(listDirectory27)).toBe(0);
            const listDirectory28 = yield* listDirectory(tempRoot.queue);
            expect(A.length(listDirectory28)).toBe(0);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("copies ticket nonce and enqueuedAtMillis onto the published lease", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* withQualityAdmission(
            request(),
            noAdmissionOriginGate,
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const leases = yield* listDirectory(tempRoot.leases);
              expect(leases).toHaveLength(1);
              const leaseName = pipe(
                A.head(leases),
                O.getOrElse(() => Str.empty)
              );
              const lease = yield* fs
                .readFileString(path.join(tempRoot.leases, leaseName))
                .pipe(Effect.flatMap(decodeLease));
              expect(lease.nonce).toHaveLength(36);
              expect(lease.nonce).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
              expect(leaseName).toBe(`${lease.nonce}-${lease.pid}.lease.json`);
              expect(lease.enqueuedAtMillis).toBeGreaterThan(0);
              expect(lease.enqueuedAtMillis).toBeLessThanOrEqual(lease.admittedAtMillis);
              expect(O.getOrThrow(O.fromUndefinedOr(lease.runScope)).support).toBe("disabled");
            }),
            fastConfig
          ).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("carries immutable attempt facts from a waiting ticket onto its admitted lease", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(10);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const attemptId = yield* decodeUUID("550e8400-e29b-41d4-a716-446655440023");
            const facts = {
              attemptId: O.some(attemptId),
              resolvedHeadSha: O.some("0123456789abcdef0123456789abcdef01234567"),
              diffFingerprint: O.some("abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd"),
              proofTier: O.some("full" as const),
              envProfile: O.some("local" as const),
              stage: O.some("pre-push" as const),
            };
            const admitted = yield* Effect.forkChild(
              withQualityAdmission(
                request(facts),
                noAdmissionOriginGate,
                Effect.gen(function* () {
                  const listDirectory29 = yield* listDirectory(tempRoot.leases);
                  const leaseName = pipe(listDirectory29, A.head, O.getOrThrow);
                  return yield* fs
                    .readFileString(path.join(tempRoot.leases, leaseName))
                    .pipe(Effect.flatMap(decodeLease));
                }),
                fastConfig
              )
            );

            const ticketNames = yield* listDirectory(tempRoot.queue).pipe(
              Effect.repeat({ schedule: Schedule.spaced("5 millis"), until: A.isReadonlyArrayNonEmpty, times: 100 })
            );
            const ticketName = pipe(ticketNames, A.head, O.getOrThrow);
            const ticket = yield* fs
              .readFileString(path.join(tempRoot.queue, ticketName))
              .pipe(Effect.flatMap(decodeTicket));
            expect(ticket).toMatchObject(facts);

            yield* Ref.set(gibRef, 50);
            const lease = yield* Fiber.join(admitted);
            expect(lease).toMatchObject(facts);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("journals an enqueued-admitted-released chain per nonce after ticket and lease removal", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const admissionRequest = request({ attemptId: O.some(JOURNALED_ATTEMPT_ID) });
            yield* withQualityAdmission(admissionRequest, noAdmissionOriginGate, Effect.void, fastConfig);
            const listDirectory30 = yield* listDirectory(tempRoot.leases);
            expect(listDirectory30).toHaveLength(0);
            const listDirectory31 = yield* listDirectory(tempRoot.queue);
            expect(listDirectory31).toHaveLength(0);
            const events = yield* readJournalEvents(tempRoot.root);
            expect(A.map(events, (event) => event._tag)).toStrictEqual([
              "admission-enqueued",
              "admission-admitted",
              "admission-released",
            ]);
            const enqueued = pipe(
              events,
              A.findFirst(AdmissionJournalEvent.guards["admission-enqueued"]),
              O.getOrThrow
            );
            const admitted = pipe(
              events,
              A.findFirst(AdmissionJournalEvent.guards["admission-admitted"]),
              O.getOrThrow
            );
            const released = pipe(
              events,
              A.findFirst(AdmissionJournalEvent.guards["admission-released"]),
              O.getOrThrow
            );
            expect(admitted.kind).toBe(admissionRequest.kind);
            expect(admitted.weightTokens).toBe(admissionRequest.weightTokens);
            expect(admitted.priority).toBe(admissionRequest.priority);
            expect(admitted.originKey).toBe(admissionRequest.originKey);
            expect(admitted.pid).toBe(process.pid);
            expect(enqueued).toMatchObject({
              schemaVersion: "yeet-admission-journal/v3",
              nonce: admitted.nonce,
              pid: admitted.pid,
              procStart: admitted.procStart,
              attemptId: admitted.attemptId,
              kind: admitted.kind,
              weightTokens: admitted.weightTokens,
              priority: admitted.priority,
              originKey: admitted.originKey,
              checkoutRoot: admissionRequest.checkoutRoot,
              branch: admissionRequest.branch,
              enqueuedAtMillis: admitted.enqueuedAtMillis,
            });
            expect(released).toMatchObject({
              schemaVersion: "yeet-admission-journal/v3",
              checkoutRoot: admissionRequest.checkoutRoot,
              branch: admissionRequest.branch,
            });
            expect(released.nonce).toBe(admitted.nonce);
            expect(released.pid).toBe(admitted.pid);
            assertSome(admitted.attemptId, JOURNALED_ATTEMPT_ID);
            assertSome(released.attemptId, JOURNALED_ATTEMPT_ID);
            expect(admitted.enqueuedAtMillis).toBeLessThanOrEqual(admitted.admittedAtMillis);
            expect(admitted.admittedAtMillis).toBeLessThanOrEqual(released.releasedAtMillis);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("journals a released event when the admitted work fails", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const failed = yield* withQualityAdmission(
              request(),
              noAdmissionOriginGate,
              Effect.fail("boom" as const),
              fastConfig
            ).pipe(Effect.flip);
            expect(failed).toBe("boom");
            const events = yield* readJournalEvents(tempRoot.root);
            expect(A.map(events, (event) => event._tag)).toStrictEqual([
              "admission-enqueued",
              "admission-admitted",
              "admission-released",
            ]);
            const admitted = pipe(
              events,
              A.findFirst(AdmissionJournalEvent.guards["admission-admitted"]),
              O.getOrThrow
            );
            const released = pipe(
              events,
              A.findFirst(AdmissionJournalEvent.guards["admission-released"]),
              O.getOrThrow
            );
            expect(released.nonce).toBe(admitted.nonce);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("journals peak memory when an active run scope releases", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const binDirectory = path.join(path.dirname(path.dirname(tempRoot.root)), "bin");
            yield* fs.makeDirectory(binDirectory, { recursive: true });
            const unitStatePath = path.join(binDirectory, "busctl.unit");
            yield* writeExecutable(
              path.join(binDirectory, "busctl"),
              `#!/bin/sh\nnext_is_unit=0\nfor argument do\n  [ "$next_is_unit" = 1 ] && { printf '%s' "$argument" > '${unitStatePath}'; next_is_unit=0; }\n  [ "$argument" = "ssa(sv)a(sa(sv))" ] && next_is_unit=1\ndone\nfor argument do\n  if [ "$argument" = "GetUnitByPID" ] && [ -f '${unitStatePath}' ]; then\n    printf 'o "/org/freedesktop/systemd1/unit/%s"\\n' "$(sed 's/-/_2d/g; s/\\./_2e/g' '${unitStatePath}')"\n  fi\ndone\nexit 0\n`
            );
            yield* writeExecutable(
              path.join(binDirectory, "systemctl"),
              "#!/bin/sh\nprintf 'MemoryPeak=8192\\nTasksCurrent=5\\n'\n"
            );

            yield* withPrependedPath(
              binDirectory,
              withQualityAdmission(request(), noAdmissionOriginGate, Effect.void, fastConfig)
            );
            const events = yield* readJournalEvents(tempRoot.root);
            const released = pipe(
              events,
              A.findFirst(AdmissionJournalEvent.guards["admission-released"]),
              O.getOrThrow
            );
            expect(released.memoryPeakBytes).toBe(8192);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "1" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef, 128))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect.each(journalV3Events())("round-trips v3 $_tag with present and absent attempt attribution", (event) =>
      Effect.gen(function* () {
        const encoded = yield* encodeUnknownAdmissionJournalEventJson(event);
        const decoded = yield* decodeAdmissionJournalEvent(encoded);
        expect(decoded).toStrictEqual(event);
        expect(AdmissionJournalEvent.guards[event._tag](decoded)).toBe(true);
        (yield* decodeLegacyAdmissionJournalEvent(encoded).pipe(Effect.option)).pipe(assertNone);
        const wire = yield* decodeJsonObject(encoded);
        const absent = yield* encodeJsonObject(Struct.omit(wire, ["attemptId"]));
        expect(absent).not.toContain("attemptId");
        assertNone((yield* decodeAdmissionJournalEvent(absent)).attemptId);
        const withoutBranch = yield* encodeJsonObject(Struct.omit(wire, ["branch"]));
        (yield* decodeAdmissionJournalEvent(withoutBranch).pipe(Effect.option)).pipe(assertNone);
      })
    );

    it.effect("decodes one mixed v1-v2-v3 journal in source order and runs scheduler status and reap", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            yield* admissionStatus(fastConfig);
            const events = [
              journalAdmitted(20),
              ...journalV3Events(),
              AdmissionJournalReleased.make({
                schemaVersion: "yeet-admission-journal/v1",
                _tag: "admission-released",
                nonce: "legacy-release",
                pid: 20,
                releasedAtMillis: 21,
              }),
              journalLeaseEvicted,
              AdmissionJournalTicketEvicted.make({
                schemaVersion: "yeet-admission-journal/v2",
                _tag: "admission-ticket-evicted",
                nonce: "legacy-ticket",
                pid: DEAD_PID,
                evictedAtMillis: 0,
                reason: "queued-submitter-death",
              }),
            ];
            const lines = yield* Effect.forEach(events, (event) => encodeUnknownAdmissionJournalEventJson(event), {
              concurrency: 1,
            });
            const content = `${A.join(lines, "\n")}\n`;
            const journalPath = yield* admissionJournalPath(tempRoot.root);
            yield* fs.writeFileString(journalPath, content);
            const readJournalEvents32 = yield* readJournalEvents(tempRoot.root);
            expect(readJournalEvents32).toStrictEqual(events);
            yield* runQualityCommand(["scheduler", "status", "--json"]);
            yield* runQualityCommand(["scheduler", "status", "--no-json"]);
            yield* runQualityCommand(["scheduler", "reap", "--apply"]);
            const readFileString33 = yield* fs.readFileString(journalPath);
            expect(readFileString33).toBe(content);
            const listDirectory34 = yield* listDirectory(tempRoot.quarantine);
            expect(listDirectory34).toHaveLength(0);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make), TestClock.withLive)
    );

    it.effect("preserves every v3 variant byte-for-byte and in order through a v1-v2 reader ring trim", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            yield* admissionStatus(fastConfig);
            const unknownRows = yield* Effect.forEach(
              journalV3Events(),
              (event) => encodeUnknownAdmissionJournalEventJson(event).pipe(Effect.map((line) => ` \t${line}  `)),
              { concurrency: 1 }
            );
            const admittedRows = yield* Effect.forEach(
              A.makeBy(201, journalAdmitted),
              (event) => encodeUnknownAdmissionJournalEventJson(event),
              { concurrency: 1 }
            );
            const evictionRow = yield* encodeUnknownAdmissionJournalEventJson(journalLeaseEvicted);
            const journalPath = yield* admissionJournalPath(tempRoot.root);
            yield* fs.writeFileString(
              journalPath,
              `${A.join([...A.take(admittedRows, 1), ...unknownRows, ...A.drop(admittedRows, 1), evictionRow], "\n")}\n`
            );
            const unknownCount = yield* Ref.make(0);
            const reader = AdmissionJournalReader.of({
              decode: Effect.fn("AdmissionJournalReader.decode")((line) =>
                decodeLegacyAdmissionJournalEvent(line).pipe(
                  Effect.tapError(() => Ref.update(unknownCount, (count) => count + 1))
                )
              ),
            });
            yield* appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(201)).pipe(
              Effect.provideService(AdmissionJournalReader, reader)
            );
            const got = yield* Ref.get(unknownCount);
            expect(got).toBe(5);
            const appended = yield* encodeUnknownAdmissionJournalEventJson(journalAdmitted(201));
            const expected = `${A.join([...unknownRows, ...A.drop(admittedRows, 2), evictionRow, appended], "\n")}\n`;
            const readFileString35 = yield* fs.readFileString(journalPath);
            expect(readFileString35).toBe(expected);
            const listDirectory36 = yield* listDirectory(tempRoot.quarantine);
            expect(listDirectory36).toHaveLength(0);
            const decoded = yield* readJournalEvents(tempRoot.root);
            expect(A.take(decoded, 5)).toStrictEqual(journalV3Events());
            expect(A.filter(decoded, AdmissionJournalEvent.guards["admission-admitted"])).toHaveLength(200);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("retains the newest bounded set of admitted transitions", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            yield* Effect.forEach(
              A.makeBy(201, (index) => index),
              (index) => appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(index)),
              { discard: true, concurrency: 1 }
            );
            const events = yield* readJournalEvents(tempRoot.root);
            expect(events).toHaveLength(200);
            expect(events[0]?.nonce).toBe("nonce-1");
            expect(events[199]?.nonce).toBe("nonce-200");
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect.each([0, 200])(
      "bounds queue-only churn while preserving %i admitted rows and opaque bytes",
      (admittedCount) =>
        Effect.gen(function* () {
          const gibRef = yield* Ref.make(50);
          {
            const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
            return yield* Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              yield* admissionStatus(fastConfig);
              const admissions = A.take(A.makeBy(200, journalAdmitted), admittedCount);
              expect(admissions).toHaveLength(admittedCount);
              const queuedPair = (index: number) => {
                const ticket = orderingTicket({ nonce: `churn-${index}`, enqueuedAtMillis: index });
                return [
                  AdmissionJournalEnqueued.make({
                    ...ticket,
                    schemaVersion: "yeet-admission-journal/v3",
                    _tag: "admission-enqueued",
                  }),
                  AdmissionJournalWithdrawn.make({
                    ...ticket,
                    schemaVersion: "yeet-admission-journal/v3",
                    _tag: "admission-withdrawn",
                    withdrawnAtMillis: index + 1,
                  }),
                ];
              };
              const seeded = yield* Effect.forEach(
                [...admissions, ...A.flatMap(A.range(0, 1299), queuedPair)],
                (event) => encodeUnknownAdmissionJournalEventJson(event),
                { concurrency: 1 }
              );
              const opaque = ' \t{"schemaVersion":"future","opaque":"preserve  bytes"}  ';
              const journalPath = yield* admissionJournalPath(tempRoot.root);
              yield* fs.writeFileString(journalPath, `${opaque}\n${A.join(seeded, "\n")}\n`);
              // Seed the oversized history cheaply, then exercise repeated real locked appends.
              for (const event of A.flatMap(A.range(1300, 1302), queuedPair)) {
                yield* appendAdmissionJournalEvent(tempRoot.root, event);
                const readFileString37 = yield* fs.readFileString(journalPath);
                const lines = pipe(readFileString37, Str.split("\n"), A.filter(Str.isNonEmpty));
                assertSome(A.head(lines), opaque);
                expect(lines).toHaveLength(2401);
                const decoded = yield* Effect.forEach(A.drop(lines, 1), (line) => decodeAdmissionJournalEvent(line), {
                  concurrency: 1,
                });
                expect(A.filter(decoded, AdmissionJournalEvent.guards["admission-admitted"])).toStrictEqual(admissions);
                assertSome(A.last(decoded), event);
              }
              const expectedTail = yield* Effect.forEach(
                A.takeRight(A.flatMap(A.range(0, 1302), queuedPair), 2400 - admittedCount),
                (event) => encodeUnknownAdmissionJournalEventJson(event),
                { concurrency: 1 }
              );
              const admittedLines = yield* Effect.forEach(
                admissions,
                (event) => encodeUnknownAdmissionJournalEventJson(event),
                { concurrency: 1 }
              );
              const readFileString38 = yield* fs.readFileString(journalPath);
              expect(readFileString38).toBe(`${A.join([opaque, ...admittedLines, ...expectedTail], "\n")}\n`);
            }).pipe(
              provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
              Effect.provideService(
                ConfigProvider.ConfigProvider,
                ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })
              ),
              Effect.provideService(MemoryStats, memoryStats(gibRef))
            );
          }
        }).pipe(TestClock.withLive)
    );

    describe("admission journal archive", () => {
      const trimInstant = DateTime.toEpochMillis(DateTime.makeUnsafe("2026-11-12T10:00:00Z"));

      const withAdmissionRoot = Effect.fnUntraced(function* <Value, Failure, Requirements>(
        body: (tempRoot: AdmissionTempRoot) => Effect.Effect<Value, Failure, Requirements>
      ) {
        const gibRef = yield* Ref.make(50);
        const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
        return yield* body(tempRoot).pipe(
          provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
          Effect.provideService(MemoryStats, memoryStats(gibRef))
        );
      });

      const encodeLines = (events: ReadonlyArray<AdmissionJournalEvent>) =>
        Effect.forEach(events, (event) => encodeUnknownAdmissionJournalEventJson(event), { concurrency: 1 });

      const writeLines = Effect.fnUntraced(function* (filePath: string, lines: ReadonlyArray<string>) {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* fs.makeDirectory(path.dirname(filePath), { recursive: true, mode: 0o700 });
        yield* fs.writeFileString(filePath, `${A.join(lines, "\n")}\n`);
      });

      const writeJournal = Effect.fnUntraced(function* (tempRoot: AdmissionTempRoot, lines: ReadonlyArray<string>) {
        const journalPath = yield* admissionJournalPath(tempRoot.root);
        yield* writeLines(journalPath, lines);
      });

      const archiveDirectoryOf = Effect.fnUntraced(function* (tempRoot: AdmissionTempRoot) {
        const path = yield* Path.Path;
        return path.join(tempRoot.root, ADMISSION_JOURNAL_ARCHIVE_DIRECTORY_NAME);
      });

      const rowCounts = (history: AdmissionJournalHistory) => [
        history.archivedRows,
        history.liveRows,
        history.duplicateRows,
        history.opaqueRows,
      ];

      it("ages a segment once its whole UTC day is past the retention window", () => {
        const dayEnd = DateTime.toEpochMillis(DateTime.makeUnsafe("2026-11-13T00:00:00Z"));
        const agedAt = dayEnd + ADMISSION_JOURNAL_ARCHIVE_RETENTION_MILLIS;
        expect(ADMISSION_JOURNAL_ARCHIVE_DIRECTORY_NAME).toBe("journal-archive");
        expect(isAgedAdmissionJournalArchiveSegment("2026-11-12.ndjson", agedAt)).toBe(true);
        expect(isAgedAdmissionJournalArchiveSegment(agedAt - 1)("2026-11-12.ndjson")).toBe(false);
        expect(isAgedAdmissionJournalArchiveSegment("2026-13-45.ndjson", agedAt)).toBe(false);
        expect(isAgedAdmissionJournalArchiveSegment("2026-11-12.ndjson.tmp", agedAt)).toBe(false);
      });

      it.effect("archives the rows the ring trims and folds them back ahead of the live journal", () =>
        withAdmissionRoot((tempRoot) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* TestClock.setTime(trimInstant);
            const seeded = yield* encodeLines(A.makeBy(200, journalAdmitted));
            yield* writeJournal(tempRoot, seeded);
            yield* appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(200));
            yield* appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(201));

            const archiveDirectory = yield* archiveDirectoryOf(tempRoot);
            const segment = yield* fs.readFileString(path.join(archiveDirectory, "2026-11-12.ndjson"));
            expect(segment).toBe(
              A.join(
                A.map(A.take(seeded, 2), (line) => `\n${line}\n`),
                ""
              )
            );
            const live = yield* readJournalEvents(tempRoot.root);
            expect(A.map(live, (event) => event.nonce)).toStrictEqual(A.makeBy(200, (index) => `nonce-${index + 2}`));

            const history = yield* readAdmissionJournalHistory(tempRoot.root);
            expect(history.archive.segments).toStrictEqual(["2026-11-12.ndjson"]);
            deepStrictEqual(history.events, A.makeBy(202, journalAdmitted));
            expect(rowCounts(history)).toStrictEqual([2, 200, 0, 0]);
          })
        )
      );

      it.effect("archives trimmed worker routing rows and folds them back", () =>
        withAdmissionRoot((tempRoot) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* TestClock.setTime(trimInstant);
            const seeded = yield* encodeLines(A.makeBy(2400, journalRouted));
            yield* writeJournal(tempRoot, seeded);
            yield* appendAdmissionJournalEvent(tempRoot.root, journalRouted(2400));

            const archiveDirectory = yield* archiveDirectoryOf(tempRoot);
            const segment = yield* fs.readFileString(path.join(archiveDirectory, "2026-11-12.ndjson"));
            expect(segment).toBe(`\n${A.getUnsafe(seeded, 0)}\n`);
            const history = yield* readAdmissionJournalHistory(tempRoot.root);
            deepStrictEqual(history.events, A.makeBy(2401, journalRouted));
            expect(rowCounts(history)).toStrictEqual([1, 2400, 0, 0]);
          })
        )
      );

      it.effect("isolates a torn archive tail from the next trimmed batch", () =>
        withAdmissionRoot((tempRoot) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* TestClock.setTime(trimInstant);
            const archiveDirectory = yield* archiveDirectoryOf(tempRoot);
            const segmentPath = path.join(archiveDirectory, "2026-11-12.ndjson");
            const torn = '{"schemaVersion":"yeet-admission-journal/v1","_tag":"admission-adm';
            yield* fs.makeDirectory(archiveDirectory, { recursive: true, mode: 0o700 });
            yield* fs.writeFileString(segmentPath, `\n${torn}`);
            const seeded = yield* encodeLines(A.makeBy(200, journalAdmitted));
            yield* writeJournal(tempRoot, seeded);
            yield* appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(200));

            const segment = yield* fs.readFileString(segmentPath);
            expect(segment).toBe(
              `\n${torn}${A.join(
                A.map(A.take(seeded, 1), (line) => `\n${line}\n`),
                ""
              )}`
            );
            const history = yield* readAdmissionJournalHistory(tempRoot.root);
            deepStrictEqual(history.events, A.makeBy(201, journalAdmitted));
            expect(rowCounts(history)).toStrictEqual([2, 200, 0, 1]);
          })
        )
      );

      it.effect("decodes mixed-revision archive rows in order and drops repeated copies", () =>
        withAdmissionRoot((tempRoot) =>
          Effect.gen(function* () {
            const path = yield* Path.Path;
            const archiveDirectory = yield* archiveDirectoryOf(tempRoot);
            const legacyRelease = AdmissionJournalReleased.make({
              schemaVersion: "yeet-admission-journal/v1",
              _tag: "admission-released",
              nonce: "nonce-1",
              pid: 1,
              releasedAtMillis: 2,
            });
            const older = [journalAdmitted(1), legacyRelease, journalLeaseEvicted];
            const olderLines = yield* encodeLines(older);
            const v3Lines = yield* encodeLines(journalV3Events());
            const future = '{"schemaVersion":"yeet-admission-journal/v9","_tag":"admission-resized"}';
            const liveTail = yield* encodeUnknownAdmissionJournalEventJson(journalAdmitted(9));
            yield* writeLines(path.join(archiveDirectory, "2026-11-10.ndjson"), ["", ...olderLines]);
            yield* writeLines(path.join(archiveDirectory, "2026-11-11.ndjson"), [
              "",
              ...v3Lines,
              future,
              ...A.take(olderLines, 1),
            ]);
            yield* writeLines(path.join(archiveDirectory, "notes.txt"), ["not a segment"]);
            yield* writeJournal(tempRoot, [...A.take(v3Lines, 2), liveTail]);

            const history = yield* readAdmissionJournalHistory(tempRoot.root);
            expect(history.archive.segments).toStrictEqual(["2026-11-10.ndjson", "2026-11-11.ndjson"]);
            deepStrictEqual(history.events, [...older, ...journalV3Events(), journalAdmitted(9)]);
            expect(rowCounts(history)).toStrictEqual([10, 3, 3, 1]);

            // A pre-v3 reader keeps the same rows but cannot decode the v3 ones.
            const legacy = yield* readAdmissionJournalHistory(tempRoot.root).pipe(
              Effect.provideService(
                AdmissionJournalReader,
                AdmissionJournalReader.of({ decode: decodeLegacyAdmissionJournalEvent })
              )
            );
            deepStrictEqual(legacy.events, [...older, journalAdmitted(9)]);
            expect(rowCounts(legacy)).toStrictEqual([10, 3, 3, 6]);
          })
        )
      );

      it.effect("keeps trimmed rows live while the archive cannot be written, then archives them", () =>
        withAdmissionRoot((tempRoot) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* TestClock.setTime(trimInstant);
            const archiveDirectory = yield* archiveDirectoryOf(tempRoot);
            const seeded = yield* encodeLines(A.makeBy(200, journalAdmitted));
            yield* writeJournal(tempRoot, seeded);
            // A regular file where the archive directory belongs blocks every copy.
            yield* fs.writeFileString(archiveDirectory, "blocked\n");
            yield* appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(200));

            const kept = yield* readJournalEvents(tempRoot.root);
            deepStrictEqual(kept, A.makeBy(201, journalAdmitted));
            const errorLines = yield* TestConsole.errorLines;
            const segmentPath = path.join(archiveDirectory, "2026-11-12.ndjson");
            expect(
              A.some(
                A.map(errorLines, String),
                Str.startsWith(`[yeet] could not archive 1 trimmed admission journal row(s) to ${segmentPath} (`)
              )
            ).toBe(true);
            const unreadable = yield* Effect.flip(readAdmissionJournalHistory(tempRoot.root));
            expect(unreadable).toBeInstanceOf(QualitySchedulerError);
            expect(unreadable.message).toBe(
              `Failed to list admission journal archive "${archiveDirectory}" (BadResource).`
            );
            const prunedWhileBlocked = yield* pruneAgedAdmissionJournalArchive(tempRoot.root);
            expect(prunedWhileBlocked).toBe(0);

            yield* fs.remove(archiveDirectory);
            yield* appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(201));
            const history = yield* readAdmissionJournalHistory(tempRoot.root);
            deepStrictEqual(history.events, A.makeBy(202, journalAdmitted));
            expect(rowCounts(history)).toStrictEqual([2, 200, 0, 0]);
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
      );

      it.effect("prunes segments past retention in the reap pass and previews them in the dry run", () =>
        withAdmissionRoot((tempRoot) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* TestClock.setTime(trimInstant);
            const archiveDirectory = yield* archiveDirectoryOf(tempRoot);
            for (const name of ["2026-10-01.ndjson", "2026-10-12.ndjson", "2026-10-13.ndjson", "2026-11-12.ndjson"]) {
              yield* writeLines(path.join(archiveDirectory, name), [""]);
            }
            yield* writeLines(path.join(archiveDirectory, "notes.txt"), ["not a segment"]);
            // An aged name that cannot be removed (a non-empty directory) is skipped, not fatal.
            yield* writeLines(path.join(archiveDirectory, "2026-09-30.ndjson", "stray"), ["kept"]);
            const pruneLine = (verb: string, count: number) =>
              `${verb} ${count} admission journal archive segment(s) older than 30d 0h -> ${archiveDirectory}`;

            yield* runQualityCommand(["scheduler", "reap", "--no-apply"]);
            const dryRunLines = yield* TestConsole.logLines;
            expect(A.map(dryRunLines, String)).toContain(pruneLine("would prune", 3));
            const untouched = yield* readAdmissionJournalArchive(tempRoot.root);
            expect(untouched.segments).toHaveLength(5);

            yield* runQualityCommand(["scheduler", "reap", "--apply"]);
            const applyLines = yield* TestConsole.logLines;
            expect(A.map(A.drop(applyLines, A.length(dryRunLines)), String)).toContain(pruneLine("pruned", 2));
            const pruned = yield* readAdmissionJournalArchive(tempRoot.root);
            expect(pruned.segments).toStrictEqual(["2026-09-30.ndjson", "2026-10-13.ndjson", "2026-11-12.ndjson"]);
            const strayKept = yield* fs.exists(path.join(archiveDirectory, "notes.txt"));
            expect(strayKept).toBe(true);

            yield* runQualityCommand(["scheduler", "reap", "--apply"]);
            const finalLines = yield* TestConsole.logLines;
            expect(A.map(A.drop(finalLines, A.length(applyLines)), String)).toContain(
              "pruned no aged admission journal archive segments"
            );
            const errorLines = yield* TestConsole.errorLines;
            expect(A.filter(A.map(errorLines, String), Str.startsWith("[yeet] pruned "))).toStrictEqual([
              `[yeet] pruned 2 admission journal archive segment(s) older than 30 days from ${archiveDirectory}`,
            ]);

            const unreadable = yield* Effect.flip(admissionJournalHistory());
            expect(unreadable.message).toBe(
              `Failed to read admission journal archive segment "${path.join(archiveDirectory, "2026-09-30.ndjson")}".`
            );
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
      );

      const archiveBlockers = [
        {
          name: "a file",
          reason: "BadResource",
          block: Effect.fnUntraced(function* (directory: string) {
            const fs = yield* FileSystem.FileSystem;
            yield* fs.writeFileString(directory, "blocked\n");
          }),
          unblock: (_directory: string) => Effect.void,
        },
        {
          name: "an unreadable directory",
          reason: "PermissionDenied",
          block: Effect.fnUntraced(function* (directory: string) {
            const fs = yield* FileSystem.FileSystem;
            yield* fs.makeDirectory(directory, { recursive: true, mode: 0o700 });
            yield* fs.chmod(directory, 0o000);
          }),
          unblock: Effect.fnUntraced(function* (directory: string) {
            const fs = yield* FileSystem.FileSystem;
            yield* fs.chmod(directory, 0o700);
          }),
        },
      ];

      for (const blocker of archiveBlockers) {
        it.effect(`reaps dead state and reports the listing failure when the archive is ${blocker.name}`, () =>
          withAdmissionRoot((tempRoot) =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const archiveDirectory = yield* archiveDirectoryOf(tempRoot);
              const deadTicket = yield* writeFakeTicket(tempRoot, {
                pid: DEAD_PID,
                procStart: "dead-archive-owner",
                nonce: "dead-archive-ticket",
                originKey: "dead-archive-origin",
              });
              const listingFailure = `Failed to list admission journal archive "${archiveDirectory}" (${blocker.reason}).`;
              yield* Effect.acquireUseRelease(
                blocker.block(archiveDirectory),
                () =>
                  Effect.gen(function* () {
                    yield* runQualityCommand(["scheduler", "reap", "--no-apply"]);
                    const dryRunLines = yield* TestConsole.logLines;
                    const dryRunOutput = A.map(dryRunLines, String);
                    expect(dryRunOutput).toContain("dry run — would reap:");
                    expect(dryRunOutput).toContain(`- ${deadTicket}`);
                    expect(dryRunOutput).toContain(`could not list admission journal archive: ${listingFailure}`);
                    const keptByDryRun = yield* fs.exists(deadTicket);
                    expect(keptByDryRun).toBe(true);

                    yield* runQualityCommand(["scheduler", "reap", "--apply"]);
                    const applyLines = yield* TestConsole.logLines;
                    const applyOutput = A.map(A.drop(applyLines, A.length(dryRunLines)), String);
                    expect(applyOutput).toContain("reaped dead admission state:");
                    expect(applyOutput).toContain(`- ${deadTicket}`);
                    expect(applyOutput).toContain(`could not list admission journal archive: ${listingFailure}`);
                    expect(A.some(applyOutput, Str.startsWith("reconciled owner-dead attempts: "))).toBe(true);
                    const keptByApply = yield* fs.exists(deadTicket);
                    expect(keptByApply).toBe(false);

                    // The history read is a measurement: it fails rather than report a partial history.
                    const unreadable = yield* Effect.flip(admissionJournalHistory());
                    expect(unreadable.message).toBe(listingFailure);
                  }),
                () => blocker.unblock(archiveDirectory).pipe(Effect.orDie)
              );
            })
          ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make), TestClock.withLive)
        );
      }

      it.effect("renders the folded history and its JSON from the scheduler history command", () =>
        withAdmissionRoot((tempRoot) =>
          Effect.gen(function* () {
            const path = yield* Path.Path;
            yield* TestClock.setTime(trimInstant);
            const archiveDirectory = yield* archiveDirectoryOf(tempRoot);
            const archiveLine = `- archive: ${archiveDirectory} (the reap pass prunes segments older than 30d 0h; --json lists every row)`;

            yield* runQualityCommand(["scheduler", "history"]);
            const emptyLines = yield* TestConsole.logLines;
            expect(A.map(emptyLines, String)).toStrictEqual([
              "admission history: 0 rows from no archive segments and the live journal",
              "- rows read: 0 archived, 0 live; 0 duplicate(s) dropped, 0 undecodable",
              "- admissions: 0",
              archiveLine,
            ]);

            const admittedAt = (iso: string, waitMillis: number, index: number) => {
              const admittedAtMillis = DateTime.toEpochMillis(DateTime.makeUnsafe(iso));
              return AdmissionJournalAdmitted.make({
                ...journalAdmitted(index),
                enqueuedAtMillis: admittedAtMillis - waitMillis,
                admittedAtMillis,
              });
            };
            const archived = [admittedAt("2026-11-11T22:00:00Z", 1000, 1), admittedAt("2026-11-11T23:00:00Z", 3000, 2)];
            const today = admittedAt("2026-11-12T08:00:00Z", 2000, 3);
            const archivedLines = yield* encodeLines(archived);
            const todayLines = yield* encodeLines([today]);
            const liveLines = yield* encodeLines(journalV3Events());
            yield* writeLines(path.join(archiveDirectory, "2026-11-11.ndjson"), ["", ...archivedLines]);
            yield* writeLines(path.join(archiveDirectory, "2026-11-12.ndjson"), ["", ...todayLines]);
            yield* writeJournal(tempRoot, liveLines);

            yield* runQualityCommand(["scheduler", "history"]);
            const textLines = yield* TestConsole.logLines;
            expect(A.map(A.drop(textLines, A.length(emptyLines)), String)).toStrictEqual([
              "admission history: 8 rows from 2 archive segment(s) 2026-11-11.ndjson to 2026-11-12.ndjson and the live journal",
              "- rows read: 3 archived, 5 live; 0 duplicate(s) dropped, 0 undecodable",
              "- admissions: 3 admitted 2026-11-11T22:00:00.000Z to 2026-11-12T08:00:00.000Z; wait p50 2.0s, p95 3.0s, max 3.0s",
              archiveLine,
            ]);

            yield* runQualityCommand(["scheduler", "history", "--json"]);
            const jsonLines = yield* TestConsole.logLines;
            const rendered = A.join(A.map(A.drop(jsonLines, A.length(textLines)), String), "\n");
            const decoded = yield* decodeAdmissionJournalHistoryJson(rendered);
            const expected = yield* readAdmissionJournalHistory(tempRoot.root);
            deepStrictEqual(decoded, expected);
            deepStrictEqual(decoded.events, [...archived, today, ...journalV3Events()]);

            // A worker's routing rows get their own line.
            const forced = AdmissionJournalRouted.make({ ...journalRouted(2), forceLocal: true, outcome: "bypass" });
            const routedLines = yield* encodeLines([journalRouted(1), forced]);
            yield* writeJournal(tempRoot, [...liveLines, ...routedLines]);
            yield* runQualityCommand(["scheduler", "history"]);
            const routedText = yield* TestConsole.logLines;
            expect(A.map(A.drop(routedText, A.length(jsonLines)), String)).toContain(
              "- worker routes: 2 (1 bypass, 1 refusal; 1 forced)"
            );
            expect(A.map(routedText, String)).not.toContainEqual(expect.stringContaining("- pressure stamps:"));

            // Rows that carry the SCHE-09 pressure stamp are counted beside the rows that do not.
            const stamp = AdmissionPressureStamp.make({
              capacityTokens: 8,
              activeTokens: 3,
              queuedTokens: 0,
              queuedTickets: 0,
              memAvailableGib: 50,
              psiCpuSome10: O.some(2.13),
            });
            const stampedLines = yield* encodeLines([
              AdmissionJournalAdmitted.make({ ...today, nonce: "stamped-admission", pressure: O.some(stamp) }),
            ]);
            yield* writeJournal(tempRoot, [...liveLines, ...stampedLines]);
            yield* runQualityCommand(["scheduler", "history"]);
            const stampedText = yield* TestConsole.logLines;
            expect(A.map(A.drop(stampedText, A.length(routedText)), String)).toContain(
              "- pressure stamps: 1 of 4 admitted, 0 of 1 v3 released rows (--json lists them)"
            );
            expect(A.map(stampedText, String)).not.toContainEqual(expect.stringContaining("- memory shadow"));

            const sampledRelease = (nonce: string, releasedAtMillis: number, anonPeakBytes: number) =>
              AdmissionJournalReleasedV3.make({
                ...orderingTicket({ attemptId: O.some(JOURNALED_ATTEMPT_ID) }),
                nonce,
                schemaVersion: "yeet-admission-journal/v3",
                _tag: "admission-released",
                releasedAtMillis,
                memorySample: AdmissionMemorySample.makeOption({
                  kind: "full-proof",
                  chargedTokens: 3,
                  admittedAtMillis: releasedAtMillis - 1,
                  samples: 4,
                  intervalMillis: 5000,
                  anonPeakBytes,
                  filePeakBytes: 1024,
                }),
              });
            const shadowStart = DateTime.toEpochMillis(DateTime.makeUnsafe("2026-11-29T00:00:00Z"));
            const sampledLines = yield* encodeLines([
              sampledRelease("sampled-1", shadowStart, 2 * 1024 ** 3),
              sampledRelease("sampled-2", shadowStart + 1000, 21 * 1024 ** 3),
            ]);
            yield* writeJournal(tempRoot, [...liveLines, ...sampledLines]);
            yield* runQualityCommand(["scheduler", "history"]);
            const sampledText = yield* TestConsole.logLines;
            const shadowLines = A.map(A.drop(sampledText, A.length(stampedText)), String);
            expect(shadowLines).toContain(
              "- memory shadow (SCHE-07): 2 sampled release(s) over 1 unit(s) since 2026-11-29T00:00:00.000Z, readable 2026-12-13T00:00:00.000Z; 1 undercharge(s) against the raise-only calibration, 1 against the charged weight"
            );
            expect(shadowLines).toContain(
              "  - tier:full-proof: 2 sample(s), charged 3, peak measured 5, calibrated 5, 1 undercharge(s)"
            );
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
      );
    });

    it.effect("preserves an unknown protocol row byte-for-byte through a v1 append", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const journalPath = yield* admissionJournalPath(tempRoot.root);
            yield* appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(1));
            const intact = yield* fs.readFileString(journalPath);
            const unknown =
              '{"schemaVersion":"yeet-admission-journal/v3","_tag":"admission-future","opaque":"keep  bytes"}';
            yield* fs.writeFileString(journalPath, `${intact}${unknown}\n`);
            yield* appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(2));
            const rewritten = yield* fs.readFileString(journalPath);
            const second = yield* encodeUnknownAdmissionJournalEventJson(journalAdmitted(2));
            expect(pipe(rewritten, Str.split("\n"), A.filter(Str.isNonEmpty))).toStrictEqual([
              Str.trim(intact),
              unknown,
              second,
            ]);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("reacquires after crash recovery displaces its lock and publishes exactly once", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "journal.lock");
            const tombstonePath = `${lockPath}.reap-crashed-reclaimer.tombstone-${process.pid}`;
            const lockReads = yield* Ref.make(0);
            const displacedFileSystem = FileSystem.FileSystem.of({
              ...fs,
              readFileString: Effect.fn("FileSystem.FileSystem.readFileString")(function* (target, encoding) {
                if (!Str.Equivalence(target, lockPath)) {
                  return yield* fs.readFileString(target, encoding);
                }
                if ((yield* Ref.updateAndGet(lockReads, (count) => count + 1)) === 2) {
                  yield* fs.rename(lockPath, tombstonePath);
                }
                return yield* fs.readFileString(target, encoding);
              }),
            });

            yield* appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(1)).pipe(
              Effect.provideService(FileSystem.FileSystem, displacedFileSystem)
            );

            const exists39 = yield* fs.exists(tombstonePath);
            expect(exists39).toBe(false);
            const readJournalEvents40 = yield* readJournalEvents(tempRoot.root);
            expect(A.map(readJournalEvents40, (event) => event.nonce)).toStrictEqual(["nonce-1"]);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("surfaces typed retry exhaustion without publishing a partial event", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "journal.lock");
            const journalPath = yield* admissionJournalPath(tempRoot.root);
            const repeatedlyDisplacedFileSystem = FileSystem.FileSystem.of({
              ...fs,
              readFileString: Effect.fn("FileSystem.FileSystem.readFileString")(function* (target, encoding) {
                if (Str.Equivalence(target, lockPath)) {
                  yield* fs.remove(lockPath, { force: true });
                }
                return yield* fs.readFileString(target, encoding);
              }),
            });

            const failure = yield* appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(1)).pipe(
              Effect.provideService(FileSystem.FileSystem, repeatedlyDisplacedFileSystem),
              Effect.flip
            );

            expect(failure.reason).toBe("journal-lock-retry-exhausted");
            expect(failure.message).toContain("retry bound exhausted");
            const exists41 = yield* fs.exists(journalPath);
            expect(exists41).toBe(false);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("fails under live or fresh malformed locks and reaps dead or aged malformed generations", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "journal.lock");
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            yield* fs.writeFileString(lockPath, `${process.pid}:live-holder`);
            const busy = yield* appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(0)).pipe(Effect.flip);
            expect(busy.message).toContain("stayed busy");
            const protocolBusy = yield* setAdmissionEvictionProtocol("on").pipe(Effect.flip);
            expect(protocolBusy.message).toContain("could not change the protocol marker");
            const evictionBusy = yield* appendAdmissionEvictionJournalEvent(tempRoot.root, journalLeaseEvicted).pipe(
              Effect.flip
            );
            expect(evictionBusy.message).toContain("dropping one admission-lease-evicted event");
            const readJournalEvents42 = yield* readJournalEvents(tempRoot.root);
            expect(readJournalEvents42).toHaveLength(0);
            const agedLiveSeconds = ((yield* Clock.currentTimeMillis) - 301_000) / 1_000;
            yield* fs.utimes(lockPath, agedLiveSeconds, agedLiveSeconds);
            const agedLive = yield* appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(0)).pipe(Effect.flip);
            expect(agedLive.message).toContain("stayed busy");
            // A fresh unparseable lock is a just-published generation mid-race,
            // never insta-reaped.
            yield* fs.writeFileString(lockPath, "not-a-pid");
            const unparseable = yield* appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(0)).pipe(Effect.flip);
            expect(unparseable.message).toContain("stayed busy");
            yield* fs.writeFileString(lockPath, `${DEAD_PID}:dead-holder`);
            yield* appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(1));
            (yield* fs.stat(lockPath).pipe(Effect.option)).pipe(assertNone);
            // Only a malformed generation can age through the backstop; a
            // parseable live owner is never raced by time-based reclamation.
            yield* fs.writeFileString(lockPath, "aged-malformed-token");
            const agedSeconds = ((yield* Clock.currentTimeMillis) - 301_000) / 1_000;
            yield* fs.utimes(lockPath, agedSeconds, agedSeconds);
            yield* appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(2));
            (yield* fs.stat(lockPath).pipe(Effect.option)).pipe(assertNone);
            const events = yield* readJournalEvents(tempRoot.root);
            expect(A.map(events, (event) => event.nonce)).toStrictEqual(["nonce-1", "nonce-2"]);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("binds concurrent stale-lock reclamation to one observed generation", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "journal.lock");
            const contenderTokens = A.makeBy(16, (index) => `${process.pid}:contender-${index}`);
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            yield* fs.writeFileString(lockPath, `${DEAD_PID}:abandoned-generation`);

            const acquired = yield* Effect.forEach(
              contenderTokens,
              (token) => acquireJournalFileLock(lockPath, token, 16),
              { concurrency: "unbounded" }
            );
            expect(A.filter(acquired, (value) => value)).toHaveLength(1);
            const winnerIndex = A.findFirstIndex(acquired, (value) => value);
            const winnerToken = pipe(
              winnerIndex,
              O.flatMap((index) => A.get(contenderTokens, index)),
              O.getOrThrow
            );
            const lockGeneration = yield* fs.readFileString(lockPath).pipe(Effect.flatMap(decodeJournalLockGeneration));
            expect(lockGeneration.ownerToken).toBe(winnerToken);
            expect(lockGeneration.pid).toBe(process.pid);
            expect(Str.isNonEmpty(lockGeneration.procStart)).toBe(true);
            yield* releaseAdmissionJournalLockForTesting(lockPath, winnerToken);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("adopts an existing generation-specific reap claim after the first reaper crashes", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "journal.lock");
            const observedToken = `${DEAD_PID}:abandoned-generation`;
            const claimPath = yield* reapClaimPath(lockPath, observedToken);
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            yield* fs.writeFileString(lockPath, observedToken);
            yield* fs.link(lockPath, claimPath);

            yield* appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(1));

            (yield* fs.stat(claimPath).pipe(Effect.option)).pipe(assertNone);
            const readDirectory43 = yield* fs.readDirectory(tempRoot.root);
            expect(A.filter(readDirectory43, Str.includes(".tombstone-"))).toHaveLength(0);
            const readJournalEvents44 = yield* readJournalEvents(tempRoot.root);
            expect(A.map(readJournalEvents44, (event) => event.nonce)).toStrictEqual(["nonce-1"]);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("finishes an adopted lock reclaim before honoring interruption", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "journal.lock");
            const observedToken = `${DEAD_PID}:interrupted-adoption`;
            const adopted = yield* Deferred.make<void>();
            const finishAdoption = yield* Deferred.make<void>();
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            yield* fs.writeFileString(lockPath, observedToken);
            const pausedFileSystem = FileSystem.FileSystem.of({
              ...fs,
              rename: Effect.fn("FileSystem.FileSystem.rename")(function* (oldPath, newPath) {
                yield* fs.rename(oldPath, newPath);
                if (Str.includes(".reap-")(oldPath) && Str.includes(".adopt-")(newPath)) {
                  yield* Deferred.succeed(adopted, undefined);
                  yield* Deferred.await(finishAdoption);
                }
              }),
            });
            const reaper = yield* Effect.forkChild(
              acquireJournalFileLock(lockPath, `${process.pid}:interrupted-contender`, 1).pipe(
                Effect.provideService(FileSystem.FileSystem, pausedFileSystem)
              )
            );
            yield* Deferred.await(adopted);
            const interrupter = yield* reaper.pipe(Fiber.interrupt, Effect.forkChild);
            yield* Effect.yieldNow;
            yield* Deferred.succeed(finishAdoption, undefined);
            yield* Fiber.join(interrupter);

            const exists45 = yield* fs.exists(lockPath);
            expect(exists45).toBe(false);
            const readDirectory46 = yield* fs.readDirectory(tempRoot.root);
            expect(A.filter(readDirectory46, Str.includes(".reap-"))).toHaveLength(0);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.layer(TestClock.layer(), { timeout: "5 seconds" })((it) => {
      it.effect("invalidates a timed-out adopter before the suspended owner resumes", () =>
        Effect.gen(function* () {
          const gibRef = yield* Ref.make(50);
          {
            const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
            return yield* Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const lockPath = path.join(tempRoot.root, "timed-out-adopter.lock");
              const observedToken = `${DEAD_PID}:timed-out-adopter-generation`;
              const firstAdopted = yield* Deferred.make<void>();
              const resumeFirst = yield* Deferred.make<void>();
              const takeoverReachedLock = yield* Deferred.make<void>();
              yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
              yield* fs.writeFileString(lockPath, observedToken);
              const pausedFileSystem = FileSystem.FileSystem.of({
                ...fs,
                rename: Effect.fn("FileSystem.FileSystem.rename")(function* (oldPath, newPath) {
                  yield* fs.rename(oldPath, newPath);
                  if (Str.includes(".reap-")(oldPath) && Str.includes(".adopt-")(newPath)) {
                    yield* Deferred.succeed(firstAdopted, undefined);
                    yield* Deferred.await(resumeFirst);
                  }
                }),
              });
              const takeoverFileSystem = FileSystem.FileSystem.of({
                ...fs,
                rename: Effect.fn("FileSystem.FileSystem.rename")(function* (oldPath, newPath) {
                  yield* fs.rename(oldPath, newPath);
                  if (Str.Equivalence(oldPath, lockPath) && Str.includes(".tombstone-")(newPath)) {
                    yield* Deferred.succeed(takeoverReachedLock, undefined);
                  }
                }),
              });
              const first = yield* Effect.forkChild(
                acquireJournalFileLock(lockPath, `${process.pid}:first-adopter`, 1).pipe(
                  Effect.provideService(FileSystem.FileSystem, pausedFileSystem)
                )
              );
              yield* Effect.gen(function* () {
                yield* Deferred.await(firstAdopted);
                yield* TestClock.adjust("31001 millis");

                const takeover = yield* Effect.forkChild(
                  acquireJournalFileLock(lockPath, `${process.pid}:takeover-adopter`, 1).pipe(
                    Effect.provideService(FileSystem.FileSystem, takeoverFileSystem)
                  )
                );
                yield* Deferred.await(takeoverReachedLock);
                const exists47 = yield* fs.exists(lockPath);
                expect(exists47).toBe(false);

                const replacementToken = `${process.pid}:replacement-after-takeover`;
                const acquireJournalFileLock48 = yield* acquireJournalFileLock(lockPath, replacementToken, 1);
                expect(acquireJournalFileLock48).toBe(true);
                yield* Deferred.succeed(resumeFirst, undefined);

                const join49 = yield* Fiber.join(first);
                expect(join49).toBe(false);
                const join50 = yield* Fiber.join(takeover);
                expect(join50).toBe(false);
                const replacement = yield* fs
                  .readFileString(lockPath)
                  .pipe(Effect.flatMap(decodeJournalLockGeneration));
                expect(replacement.ownerToken).toBe(replacementToken);
                const errorLines51 = yield* TestConsole.errorLines;
                expect(A.join(A.map(errorLines51, String), "\n")).toContain("reap claim lost");
                const readDirectory52 = yield* fs.readDirectory(tempRoot.root);
                expect(A.filter(readDirectory52, Str.includes(".reap-"))).toHaveLength(0);
                yield* releaseAdmissionJournalLockForTesting(lockPath, replacementToken);
              }).pipe(Effect.ensuring(Deferred.succeed(resumeFirst, undefined)));
            }).pipe(
              provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
              Effect.provideService(
                ConfigProvider.ConfigProvider,
                ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })
              ),
              Effect.provideService(MemoryStats, memoryStats(gibRef))
            );
          }
        })
      );
    });

    it.effect("fences every destructive reap step when claim ownership is lost", () =>
      Effect.gen(function* () {
        for (const lossAtRead of A.make(1, 2, 4)) {
          const gibRef = yield* Ref.make(50);
          {
            const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
            yield* Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const lockPath = path.join(tempRoot.root, `claim-loss-${lossAtRead}.lock`);
              const observedToken = `${DEAD_PID}:claim-loss-${lossAtRead}`;
              yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
              yield* fs.writeFileString(lockPath, observedToken);
              const claimLoss = yield* fileSystemWithLostJournalReapClaim(fs, lossAtRead);

              const pipe53 = yield* acquireJournalFileLock(lockPath, `${process.pid}:claim-loss-contender`, 1).pipe(
                Effect.provideService(FileSystem.FileSystem, claimLoss.fileSystem)
              );
              expect(pipe53).toBe(false);

              const got54 = yield* Ref.get(claimLoss.adopterReads);
              expect(got54).toBe(lossAtRead);
            }).pipe(
              provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
              Effect.provideService(
                ConfigProvider.ConfigProvider,
                ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })
              ),
              Effect.provideService(MemoryStats, memoryStats(gibRef))
            );
          }
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("retains the reclaimed tombstone when ownership is lost before completion", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "claim-lost-before-completion.lock");
            const observedToken = `${DEAD_PID}:claim-lost-before-completion`;
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            yield* fs.writeFileString(lockPath, observedToken);
            const claimLoss = yield* fileSystemWithLostJournalReapClaim(fs, 3);

            const pipe55 = yield* acquireJournalFileLock(lockPath, `${process.pid}:claim-loss-contender`, 1).pipe(
              Effect.provideService(FileSystem.FileSystem, claimLoss.fileSystem)
            );
            expect(pipe55).toBe(false);

            const got56 = yield* Ref.get(claimLoss.adopterReads);
            expect(got56).toBe(3);
            const exists57 = yield* fs.exists(lockPath);
            expect(exists57).toBe(false);
            const readDirectory58 = yield* fs.readDirectory(tempRoot.root);
            expect(A.filter(readDirectory58, Str.includes(".tombstone-"))).toHaveLength(1);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("releases the adopter claim after completing a journal lock reap", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "completed-reap.lock");
            const observedToken = `${DEAD_PID}:completed-reap-generation`;
            const claimPath = yield* reapClaimPath(lockPath, observedToken);
            const adopterPath = `${claimPath}.adopt-direct`;
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            yield* fs.writeFileString(lockPath, observedToken);
            yield* fs.link(lockPath, adopterPath);

            yield* finishAdmissionJournalLockReapForTesting(lockPath, claimPath, adopterPath, observedToken);

            const exists59 = yield* fs.exists(lockPath);
            expect(exists59).toBe(false);
            const exists60 = yield* fs.exists(adopterPath);
            expect(exists60).toBe(false);
            const readDirectory61 = yield* fs.readDirectory(tempRoot.root);
            expect(A.filter(readDirectory61, Str.includes(".tombstone-"))).toHaveLength(0);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("refuses to restore a displaced generation after its reap claim is lost", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "restore-without-claim.lock");
            const replacementSeedPath = path.join(tempRoot.root, "restore-without-claim-replacement.lock");
            const observedToken = `${DEAD_PID}:restore-without-claim`;
            const replacementToken = `${process.pid}:restore-without-claim-replacement`;
            const adopterReads = yield* Ref.make(0);
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            yield* fs.writeFileString(lockPath, observedToken);
            const acquireJournalFileLock62 = yield* acquireJournalFileLock(replacementSeedPath, replacementToken, 1);
            expect(acquireJournalFileLock62).toBe(true);
            const replacementGeneration = yield* fs.readFileString(replacementSeedPath);
            yield* releaseAdmissionJournalLockForTesting(replacementSeedPath, replacementToken);
            const claimLosingFileSystem = FileSystem.FileSystem.of({
              ...fs,
              readFileString: Effect.fn("FileSystem.FileSystem.readFileString")(function* (target, encoding) {
                if (Str.includes(".adopt-")(target)) {
                  const read = yield* Ref.updateAndGet(adopterReads, (count) => count + 1);
                  if (read === 3) {
                    yield* fs.remove(target, { force: true });
                  }
                }
                return yield* fs.readFileString(target, encoding);
              }),
              rename: Effect.fn("FileSystem.FileSystem.rename")(function* (oldPath, newPath) {
                if (Str.Equivalence(oldPath, lockPath) && Str.includes(".tombstone-")(newPath)) {
                  yield* fs.remove(lockPath, { force: true });
                  yield* fs.writeFileString(lockPath, replacementGeneration);
                }
                yield* fs.rename(oldPath, newPath);
              }),
            });

            const pipe63 = yield* acquireJournalFileLock(
              lockPath,
              `${process.pid}:restore-without-claim-contender`,
              1
            ).pipe(Effect.provideService(FileSystem.FileSystem, claimLosingFileSystem));
            expect(pipe63).toBe(false);

            const exists64 = yield* fs.exists(lockPath);
            expect(exists64).toBe(false);
            const got65 = yield* Ref.get(adopterReads);
            expect(got65).toBe(3);
            const readDirectory66 = yield* fs.readDirectory(tempRoot.root);
            expect(A.filter(readDirectory66, Str.includes(".tombstone-"))).toHaveLength(1);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("elects one claim adopter and restores a replacement published before the reclaim rename", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "journal.lock");
            const replacementSeedPath = path.join(tempRoot.root, "replacement-seed.lock");
            const replacementToken = `${process.pid}:replacement-writer`;
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            const acquireJournalFileLock67 = yield* acquireJournalFileLock(replacementSeedPath, replacementToken, 1);
            expect(acquireJournalFileLock67).toBe(true);
            const replacementGeneration = yield* fs.readFileString(replacementSeedPath);
            yield* releaseAdmissionJournalLockForTesting(replacementSeedPath, replacementToken);
            yield* fs.writeFileString(lockPath, `${DEAD_PID}:abandoned-generation`);

            const stageLinks = yield* Ref.make(0);
            const bothContendersReady = yield* Deferred.make<void>();
            const tombstonePublished = yield* Deferred.make<void>();
            const followerFinished = yield* Deferred.make<void>();
            const lockTombstones = yield* Ref.make(0);
            const interleavedFileSystem = FileSystem.FileSystem.of({
              ...fs,
              link: Effect.fn("FileSystem.FileSystem.link")(function* (existingPath, newPath) {
                if (Str.includes(".stage-")(existingPath) && Str.Equivalence(newPath, lockPath)) {
                  const count = yield* Ref.updateAndGet(stageLinks, (value) => value + 1);
                  if (count === 2) {
                    yield* Deferred.succeed(bothContendersReady, undefined);
                  }
                  yield* Deferred.await(bothContendersReady);
                  return yield* fs
                    .link(existingPath, newPath)
                    .pipe(Effect.tapError(() => (count === 2 ? Deferred.await(tombstonePublished) : Effect.void)));
                }
                return yield* fs.link(existingPath, newPath);
              }),
              rename: Effect.fn("FileSystem.FileSystem.rename")(function* (oldPath, newPath) {
                if (Str.Equivalence(oldPath, lockPath) && Str.includes(".tombstone-")(newPath)) {
                  yield* Ref.update(lockTombstones, (value) => value + 1);
                  yield* fs.remove(lockPath, { force: true });
                  yield* fs.writeFileString(lockPath, replacementGeneration);
                  yield* fs.rename(oldPath, newPath);
                  yield* Deferred.succeed(tombstonePublished, undefined);
                  yield* Deferred.await(followerFinished);
                  return;
                }
                yield* fs.rename(oldPath, newPath);
              }),
            });

            const acquired = yield* Effect.forEach(
              ["first-adopter", "second-adopter"],
              (token) =>
                acquireJournalFileLock(lockPath, `${process.pid}:${token}`, 1).pipe(
                  Effect.provideService(FileSystem.FileSystem, interleavedFileSystem),
                  Effect.ensuring(Deferred.succeed(followerFinished, undefined))
                ),
              { concurrency: "unbounded" }
            );

            expect(acquired).toStrictEqual([false, false]);
            const got68 = yield* Ref.get(lockTombstones);
            expect(got68).toBe(1);
            const readFileString69 = yield* fs.readFileString(lockPath);
            expect(readFileString69).toBe(replacementGeneration);
            yield* releaseAdmissionJournalLockForTesting(lockPath, replacementToken);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    // The hosted ordering behind the "expected 2 to be 1" red on PR #1072: the
    // follower's adopter listing completes before the leader renames its claim,
    // but the follower's claim link runs after that rename freed the claim name.
    // The follower recreates the claim from the still-dead lock and adopts a
    // second time unless the election re-checks after the link.
    it.effect("keeps the adopter election exclusive when a contender links its claim after the winner's rename", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "journal.lock");
            const replacementSeedPath = path.join(tempRoot.root, "replacement-seed.lock");
            const replacementToken = `${process.pid}:replacement-writer`;
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            const acquireJournalFileLock70 = yield* acquireJournalFileLock(replacementSeedPath, replacementToken, 1);
            expect(acquireJournalFileLock70).toBe(true);
            const replacementGeneration = yield* fs.readFileString(replacementSeedPath);
            yield* releaseAdmissionJournalLockForTesting(replacementSeedPath, replacementToken);
            yield* fs.writeFileString(lockPath, `${DEAD_PID}:abandoned-generation`);

            const stageLinks = yield* Ref.make(0);
            const bothContendersReady = yield* Deferred.make<void>();
            const followerListed = yield* Deferred.make<void>();
            const leaderAdopted = yield* Deferred.make<void>();
            const followerLinked = yield* Deferred.make<void>();
            const followerDone = yield* Deferred.make<void>();
            const lockTombstones = yield* Ref.make(0);
            const isClaimLink = (existingPath: string, newPath: string): boolean =>
              Str.Equivalence(existingPath, lockPath) &&
              Str.includes(".reap-")(newPath) &&
              !Str.includes(".adopt-")(newPath);
            const isTombstoneRename = (oldPath: string, newPath: string): boolean =>
              Str.Equivalence(oldPath, lockPath) && Str.includes(".tombstone-")(newPath);
            const rendezvousStageLink = Effect.fn("rendezvousStageLink")(function* (
              existingPath: string,
              newPath: string
            ) {
              if (Str.includes(".stage-")(existingPath) && Str.Equivalence(newPath, lockPath)) {
                const count = yield* Ref.updateAndGet(stageLinks, (value) => value + 1);
                if (count === 2) {
                  yield* Deferred.succeed(bothContendersReady, undefined);
                }
                yield* Deferred.await(bothContendersReady);
              }
            });
            const publishReplacementBeforeTombstone = Effect.fn("publishReplacementBeforeTombstone")(function* (
              oldPath: string,
              newPath: string
            ) {
              if (isTombstoneRename(oldPath, newPath)) {
                yield* Ref.update(lockTombstones, (value) => value + 1);
                yield* fs.remove(lockPath, { force: true });
                yield* fs.writeFileString(lockPath, replacementGeneration);
              }
            });
            const leaderFileSystem = FileSystem.FileSystem.of({
              ...fs,
              link: Effect.fn("leader.link")(function* (existingPath, newPath) {
                yield* rendezvousStageLink(existingPath, newPath);
                if (isClaimLink(existingPath, newPath)) {
                  yield* Deferred.await(followerListed);
                }
                return yield* fs.link(existingPath, newPath);
              }),
              rename: Effect.fn("leader.rename")(function* (oldPath, newPath) {
                if (isTombstoneRename(oldPath, newPath)) {
                  yield* Deferred.await(followerLinked);
                }
                yield* publishReplacementBeforeTombstone(oldPath, newPath);
                yield* fs.rename(oldPath, newPath);
                if (Str.includes(".adopt-")(newPath)) {
                  yield* Deferred.succeed(leaderAdopted, undefined);
                }
              }),
              remove: Effect.fn("leader.remove")(function* (target, options) {
                if (Str.includes(".adopt-")(target)) {
                  yield* Deferred.await(followerDone);
                }
                return yield* fs.remove(target, options);
              }),
            });
            const followerFileSystem = FileSystem.FileSystem.of({
              ...fs,
              readDirectory: Effect.fn("follower.readDirectory")(function* (directory, options) {
                const entries = yield* fs.readDirectory(directory, options);
                if (yield* Deferred.isDone(bothContendersReady)) {
                  yield* Deferred.succeed(followerListed, undefined);
                }
                return entries;
              }),
              link: Effect.fn("follower.link")(function* (existingPath, newPath) {
                yield* rendezvousStageLink(existingPath, newPath);
                if (isClaimLink(existingPath, newPath)) {
                  yield* Deferred.await(leaderAdopted);
                }
                yield* fs.link(existingPath, newPath);
                if (isClaimLink(existingPath, newPath)) {
                  yield* Deferred.succeed(followerLinked, undefined);
                }
              }),
              rename: Effect.fn("follower.rename")(function* (oldPath, newPath) {
                yield* publishReplacementBeforeTombstone(oldPath, newPath);
                yield* fs.rename(oldPath, newPath);
              }),
            });

            const acquired = yield* Effect.all(
              [
                acquireJournalFileLock(lockPath, `${process.pid}:leader`, 1).pipe(
                  Effect.provideService(FileSystem.FileSystem, leaderFileSystem)
                ),
                acquireJournalFileLock(lockPath, `${process.pid}:follower`, 1).pipe(
                  Effect.provideService(FileSystem.FileSystem, followerFileSystem),
                  Effect.ensuring(Deferred.succeed(followerDone, undefined))
                ),
              ],
              { concurrency: "unbounded" }
            );

            expect(acquired).toStrictEqual([false, false]);
            const got71 = yield* Ref.get(lockTombstones);
            expect(got71).toBe(1);
            const readFileString72 = yield* fs.readFileString(lockPath);
            expect(readFileString72).toBe(replacementGeneration);
            const readDirectory73 = yield* fs.readDirectory(tempRoot.root);
            expect(A.filter(readDirectory73, Str.includes(".reap-"))).toStrictEqual([]);
            yield* releaseAdmissionJournalLockForTesting(lockPath, replacementToken);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("retains a displaced generation when a third writer wins and fences its stale publish", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "journal.lock");
            const journalPath = yield* admissionJournalPath(tempRoot.root);
            const replacementSeedPath = path.join(tempRoot.root, "replacement-seed.lock");
            const thirdSeedPath = path.join(tempRoot.root, "third-seed.lock");
            const replacementToken = `${process.pid}:displaced-writer`;
            const thirdToken = `${process.pid}:third-writer`;
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            const acquireJournalFileLock74 = yield* acquireJournalFileLock(replacementSeedPath, replacementToken, 1);
            expect(acquireJournalFileLock74).toBe(true);
            const acquireJournalFileLock75 = yield* acquireJournalFileLock(thirdSeedPath, thirdToken, 1);
            expect(acquireJournalFileLock75).toBe(true);
            const replacementGeneration = yield* fs.readFileString(replacementSeedPath);
            const thirdGeneration = yield* fs.readFileString(thirdSeedPath);
            yield* releaseAdmissionJournalLockForTesting(replacementSeedPath, replacementToken);
            yield* releaseAdmissionJournalLockForTesting(thirdSeedPath, thirdToken);
            yield* fs.writeFileString(lockPath, `${DEAD_PID}:abandoned-generation`);
            const interleavedFileSystem = FileSystem.FileSystem.of({
              ...fs,
              rename: Effect.fn("FileSystem.FileSystem.rename")(function* (oldPath, newPath) {
                if (Str.Equivalence(oldPath, lockPath) && Str.includes(".tombstone-")(newPath)) {
                  yield* fs.remove(lockPath, { force: true });
                  yield* fs.writeFileString(lockPath, replacementGeneration);
                  yield* fs.rename(lockPath, newPath);
                  yield* fs.writeFileString(lockPath, thirdGeneration);
                  return;
                }
                yield* fs.rename(oldPath, newPath);
              }),
            });

            const pipe76 = yield* acquireJournalFileLock(lockPath, `${process.pid}:reclaimer`, 1).pipe(
              Effect.provideService(FileSystem.FileSystem, interleavedFileSystem)
            );
            expect(pipe76).toBe(false);

            const readFileString77 = yield* fs.readFileString(lockPath);
            expect(readFileString77).toBe(thirdGeneration);
            const readDirectory78 = yield* fs.readDirectory(tempRoot.root);
            const tombstones = A.filter(readDirectory78, Str.includes(".tombstone-"));
            expect(tombstones).toHaveLength(1);
            const lockLost = yield* publishAdmissionJournalForTesting(
              journalPath,
              lockPath,
              replacementToken,
              "displaced writer must not publish\n"
            ).pipe(Effect.flip);
            expect(lockLost.message).toContain("was lost before publication");
            const exists79 = yield* fs.exists(journalPath);
            expect(exists79).toBe(false);
            const readDirectory80 = yield* fs.readDirectory(tempRoot.root);
            expect(A.filter(readDirectory80, Str.includes(".tombstone-"))).toHaveLength(1);
            yield* releaseAdmissionJournalLockForTesting(lockPath, thirdToken);
            const recoveryToken = `${process.pid}:recovery-contender`;
            const acquireJournalFileLock81 = yield* acquireJournalFileLock(lockPath, recoveryToken, 1);
            expect(acquireJournalFileLock81).toBe(true);
            const readDirectory82 = yield* fs.readDirectory(tempRoot.root);
            expect(A.filter(readDirectory82, Str.includes(".tombstone-"))).toHaveLength(0);
            yield* publishAdmissionJournalForTesting(journalPath, lockPath, recoveryToken, "fresh recovery writer\n");
            const readFileString83 = yield* fs.readFileString(journalPath);
            expect(readFileString83).toBe("fresh recovery writer\n");
            yield* releaseAdmissionJournalLockForTesting(lockPath, recoveryToken);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("probes only the process-identity source recorded by each live lock generation", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const withoutProcfs = FileSystem.FileSystem.of({
              ...fs,
              readFileString: Effect.fn("FileSystem.FileSystem.readFileString")((target, encoding) =>
                Str.startsWith("/proc/")(target) ? Effect.succeed("") : fs.readFileString(target, encoding)
              ),
            });
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });

            const systemLockPath = path.join(tempRoot.root, "system-source.lock");
            const systemOwner = `${process.pid}:system-source-owner`;
            const pipe84 = yield* acquireJournalFileLock(systemLockPath, systemOwner, 1).pipe(
              Effect.provideService(FileSystem.FileSystem, withoutProcfs)
            );
            expect(pipe84).toBe(true);
            const systemGeneration = yield* fs
              .readFileString(systemLockPath)
              .pipe(Effect.flatMap(decodeJournalLockGeneration));
            expect(
              Str.startsWith((yield* HostProcessPlatform) === "win32" ? "win:" : "ps:")(systemGeneration.procStart)
            ).toBe(true);
            const acquireJournalFileLock85 = yield* acquireJournalFileLock(
              systemLockPath,
              `${process.pid}:proc-contender`,
              1
            );
            expect(acquireJournalFileLock85).toBe(false);
            const argument1 = Str.includes(systemOwner);
            const readFileString1 = yield* fs.readFileString(systemLockPath);
            expect(argument1(readFileString1)).toBe(true);
            yield* releaseAdmissionJournalLockForTesting(systemLockPath, systemOwner);

            const procLockPath = path.join(tempRoot.root, "proc-source.lock");
            const procOwner = `${process.pid}:proc-source-owner`;
            const acquireJournalFileLock86 = yield* acquireJournalFileLock(procLockPath, procOwner, 1);
            expect(acquireJournalFileLock86).toBe(true);
            const procGeneration = yield* fs
              .readFileString(procLockPath)
              .pipe(Effect.flatMap(decodeJournalLockGeneration));
            const expectation = expect(procGeneration.procStart);
            const processStartIdentityForPid2 = yield* processStartIdentityForPid(process.pid);
            expectation.toBe(O.getOrThrow(processStartIdentityForPid2));
            expect(Str.isNonEmpty(procGeneration.procStart) && !Str.includes(":")(procGeneration.procStart)).toBe(true);
            const pipe87 = yield* acquireJournalFileLock(procLockPath, `${process.pid}:system-contender`, 1).pipe(
              Effect.provideService(FileSystem.FileSystem, withoutProcfs)
            );
            expect(pipe87).toBe(false);
            const argument2 = Str.includes(procOwner);
            const readFileString3 = yield* fs.readFileString(procLockPath);
            expect(argument2(readFileString3)).toBe(true);
            yield* releaseAdmissionJournalLockForTesting(procLockPath, procOwner);
          }).pipe(
            Effect.provideService(HostProcessPlatform, currentHostPlatform),
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("sweeps stale reap sidecars before acquiring an absent journal lock", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "journal.lock");
            const claimPath = `${lockPath}.reap-stale-claim`;
            const ownerToken = `${process.pid}:orphan-sweeper`;
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            yield* fs.writeFileString(claimPath, `${DEAD_PID}:orphaned-claim`);

            const acquireJournalFileLock88 = yield* acquireJournalFileLock(lockPath, ownerToken, 1);
            expect(acquireJournalFileLock88).toBe(true);

            const exists89 = yield* fs.exists(claimPath);
            expect(exists89).toBe(false);
            yield* releaseAdmissionJournalLockForTesting(lockPath, ownerToken);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("sweeps orphaned tombstones without reviving an abandoned generation", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const liveLockPath = path.join(tempRoot.root, "live-tombstone.lock");
            const liveOwnerToken = `${process.pid}:live-tombstone-owner`;
            const liveTombstonePath = `${liveLockPath}.reap-stale.tombstone-orphan`;
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            const acquireJournalFileLock90 = yield* acquireJournalFileLock(liveLockPath, liveOwnerToken, 1);
            expect(acquireJournalFileLock90).toBe(true);
            yield* fs.writeFileString(liveTombstonePath, `${DEAD_PID}:stale-tombstone`);

            const acquireJournalFileLock91 = yield* acquireJournalFileLock(
              liveLockPath,
              `${process.pid}:live-contender`,
              1
            );
            expect(acquireJournalFileLock91).toBe(false);
            const exists92 = yield* fs.exists(liveTombstonePath);
            expect(exists92).toBe(false);
            yield* releaseAdmissionJournalLockForTesting(liveLockPath, liveOwnerToken);

            const crashLockPath = path.join(tempRoot.root, "crashed-reclaimer.lock");
            const crashTombstonePath = `${crashLockPath}.reap-stale.tombstone-orphan`;
            const recoveryOwnerToken = `${process.pid}:post-crash-writer`;
            const journalPath = yield* admissionJournalPath(tempRoot.root);
            yield* fs.writeFileString(crashTombstonePath, `${process.pid}:abandoned-live-generation`);

            const acquireJournalFileLock93 = yield* acquireJournalFileLock(crashLockPath, recoveryOwnerToken, 1);
            expect(acquireJournalFileLock93).toBe(true);
            const exists94 = yield* fs.exists(crashTombstonePath);
            expect(exists94).toBe(false);
            yield* publishAdmissionJournalForTesting(
              journalPath,
              crashLockPath,
              recoveryOwnerToken,
              "post-crash writer\n"
            );
            const readFileString95 = yield* fs.readFileString(journalPath);
            expect(readFileString95).toBe("post-crash writer\n");
            const errorLines96 = yield* TestConsole.errorLines;
            expect(A.join(A.map(errorLines96, String), "\n")).toContain(crashTombstonePath);
            yield* releaseAdmissionJournalLockForTesting(crashLockPath, recoveryOwnerToken);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make), TestClock.withLive)
    );

    it.effect("reaps a journal lock when its live PID has a different process start identity", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "journal.lock");
            const reusedGeneration = AdmissionJournalLockGeneration.make({
              schemaVersion: "yeet-admission-journal-lock/v1",
              pid: process.pid,
              procStart: "not-the-current-process-start",
              ownerToken: `${process.pid}:reused-generation`,
            });
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            const encodedJournalLockGeneration = yield* encodeJournalLockGeneration(reusedGeneration);
            yield* fs.writeFileString(lockPath, encodedJournalLockGeneration);

            yield* appendAdmissionJournalEvent(tempRoot.root, journalAdmitted(1));

            const readJournalEvents97 = yield* readJournalEvents(tempRoot.root);
            expect(A.map(readJournalEvents97, (event) => event.nonce)).toStrictEqual(["nonce-1"]);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("preserves an abandoned lock when its reaper claim token cannot be verified", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "journal.lock");
            const observedToken = `${DEAD_PID}:abandoned-generation`;
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            yield* fs.writeFileString(lockPath, observedToken);
            const mismatchedClaimFileSystem = FileSystem.FileSystem.of({
              ...fs,
              readFileString: Effect.fn("FileSystem.FileSystem.readFileString")((target, encoding) =>
                Str.includes(".reap-")(target)
                  ? Effect.succeed(`${process.pid}:replacement-generation`)
                  : fs.readFileString(target, encoding)
              ),
            });

            const acquired = yield* acquireJournalFileLock(lockPath, `${process.pid}:contender`, 1).pipe(
              Effect.provideService(FileSystem.FileSystem, mismatchedClaimFileSystem)
            );

            expect(acquired).toBe(false);
            const readFileString98 = yield* fs.readFileString(lockPath);
            expect(readFileString98).toBe(observedToken);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("waits for live, fresh, unreadable, and concurrently vanished claim adopters", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            const processStartIdentityForPid99 = yield* processStartIdentityForPid(process.pid);
            const procStart = O.getOrThrow(processStartIdentityForPid99);
            const nowMillis = yield* Clock.currentTimeMillis;

            const liveLockPath = path.join(tempRoot.root, "live-adopter.lock");
            const liveToken = `${DEAD_PID}:live-adopter-generation`;
            const liveClaimPath = yield* reapClaimPath(liveLockPath, liveToken);
            const liveAdopterPath = reapAdopterPath(
              liveClaimPath,
              AdmissionJournalLockGeneration.make({
                schemaVersion: "yeet-admission-journal-lock/v1",
                pid: process.pid,
                procStart,
                ownerToken: `${process.pid}:live-adopter`,
              }),
              nowMillis
            );
            yield* fs.writeFileString(liveLockPath, liveToken);
            yield* fs.writeFileString(liveAdopterPath, liveToken);
            const acquireJournalFileLock100 = yield* acquireJournalFileLock(
              liveLockPath,
              `${process.pid}:contender-live`,
              1
            );
            expect(acquireJournalFileLock100).toBe(false);
            const exists101 = yield* fs.exists(liveLockPath);
            expect(exists101).toBe(true);

            const legacyLockPath = path.join(tempRoot.root, "legacy-live-adopter.lock");
            const legacyToken = `${DEAD_PID}:legacy-live-adopter-generation`;
            const legacyClaimPath = yield* reapClaimPath(legacyLockPath, legacyToken);
            const legacyAdopterPath = `${legacyClaimPath}.adopt-${process.pid}.${Base64Url.encode(procStart)}.${Base64Url.encode(`${process.pid}:legacy-live-adopter`)}`;
            yield* fs.writeFileString(legacyLockPath, legacyToken);
            yield* fs.link(legacyLockPath, legacyAdopterPath);
            const acquireJournalFileLock102 = yield* acquireJournalFileLock(
              legacyLockPath,
              `${process.pid}:contender-legacy`,
              1
            );
            expect(acquireJournalFileLock102).toBe(false);
            const exists103 = yield* fs.exists(legacyLockPath);
            expect(exists103).toBe(true);

            const freshLockPath = path.join(tempRoot.root, "fresh-malformed-adopter.lock");
            const freshToken = `${DEAD_PID}:fresh-malformed-generation`;
            const freshClaimPath = yield* reapClaimPath(freshLockPath, freshToken);
            yield* fs.writeFileString(freshLockPath, freshToken);
            yield* fs.writeFileString(`${freshClaimPath}.adopt-malformed`, freshToken);
            const acquireJournalFileLock104 = yield* acquireJournalFileLock(
              freshLockPath,
              `${process.pid}:contender-fresh`,
              1
            );
            expect(acquireJournalFileLock104).toBe(false);
            const exists105 = yield* fs.exists(freshLockPath);
            expect(exists105).toBe(true);

            const unreadableLockPath = path.join(tempRoot.root, "unreadable-adopter-directory.lock");
            const unreadableToken = `${DEAD_PID}:unreadable-adopter-generation`;
            yield* fs.writeFileString(unreadableLockPath, unreadableToken);
            const unavailableDirectory = fs.readDirectory(path.join(tempRoot.root, "missing-directory"));
            const unreadableFileSystem = FileSystem.FileSystem.of({
              ...fs,
              readDirectory: Effect.fn("ProcessIdentityTest.readDirectory")((target) =>
                Str.Equivalence(target, tempRoot.root) ? unavailableDirectory : fs.readDirectory(target)
              ),
            });
            const pipe106 = yield* acquireJournalFileLock(
              unreadableLockPath,
              `${process.pid}:contender-unreadable`,
              1
            ).pipe(Effect.provideService(FileSystem.FileSystem, unreadableFileSystem));
            expect(pipe106).toBe(false);
            const exists107 = yield* fs.exists(unreadableLockPath);
            expect(exists107).toBe(true);

            const vanishedLockPath = path.join(tempRoot.root, "vanished-adopter.lock");
            const vanishedToken = `${DEAD_PID}:vanished-adopter-generation`;
            const vanishedClaimPath = yield* reapClaimPath(vanishedLockPath, vanishedToken);
            const vanishedAdopterName = path.basename(`${vanishedClaimPath}.adopt-vanished`);
            yield* fs.writeFileString(vanishedLockPath, vanishedToken);
            const vanishedFileSystem = FileSystem.FileSystem.of({
              ...fs,
              readDirectory: Effect.fn("ProcessIdentityTest.readDirectory")((target) =>
                Str.Equivalence(target, tempRoot.root)
                  ? fs.readDirectory(target).pipe(Effect.map((entries) => A.append(entries, vanishedAdopterName)))
                  : fs.readDirectory(target)
              ),
            });
            const pipe108 = yield* acquireJournalFileLock(
              vanishedLockPath,
              `${process.pid}:contender-vanished`,
              1
            ).pipe(Effect.provideService(FileSystem.FileSystem, vanishedFileSystem));
            expect(pipe108).toBe(false);
            const exists109 = yield* fs.exists(vanishedLockPath);
            expect(exists109).toBe(true);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("retires stale malformed and dead claim adopters", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            const nowMillis = yield* Clock.currentTimeMillis;
            const agedSeconds = (nowMillis - 31_000) / 1_000;

            const staleLiveLockPath = path.join(tempRoot.root, "stale-live-adopter.lock");
            const staleLiveToken = `${DEAD_PID}:stale-live-adopter-generation`;
            const staleLiveClaimPath = yield* reapClaimPath(staleLiveLockPath, staleLiveToken);
            const processStartIdentityForPid110 = yield* processStartIdentityForPid(process.pid);
            const staleLiveAdopterPath = reapAdopterPath(
              staleLiveClaimPath,
              AdmissionJournalLockGeneration.make({
                schemaVersion: "yeet-admission-journal-lock/v1",
                pid: process.pid,
                procStart: O.getOrThrow(processStartIdentityForPid110),
                ownerToken: `${process.pid}:stale-live-adopter`,
              }),
              nowMillis - 31_000
            );
            yield* fs.writeFileString(staleLiveLockPath, staleLiveToken);
            yield* fs.link(staleLiveLockPath, staleLiveAdopterPath);
            const staleLiveContender = `${process.pid}:stale-live-contender`;
            const acquireJournalFileLock111 = yield* acquireJournalFileLock(staleLiveLockPath, staleLiveContender, 2);
            expect(acquireJournalFileLock111).toBe(true);
            const exists112 = yield* fs.exists(staleLiveAdopterPath);
            expect(exists112).toBe(false);
            yield* releaseAdmissionJournalLockForTesting(staleLiveLockPath, staleLiveContender);

            const staleLockPath = path.join(tempRoot.root, "stale-malformed-adopter.lock");
            const staleToken = `${DEAD_PID}:stale-malformed-generation`;
            const staleClaimPath = yield* reapClaimPath(staleLockPath, staleToken);
            const staleAdopterPath = `${staleClaimPath}.adopt-not-a-number.cHJvYzpzdGFydA.b3duZXI`;
            yield* fs.writeFileString(staleLockPath, staleToken);
            yield* fs.link(staleLockPath, staleAdopterPath);
            yield* fs.utimes(staleAdopterPath, agedSeconds, agedSeconds);
            const acquireJournalFileLock113 = yield* acquireJournalFileLock(
              staleLockPath,
              `${process.pid}:contender-stale`,
              1
            );
            expect(acquireJournalFileLock113).toBe(false);
            const exists114 = yield* fs.exists(staleLockPath);
            expect(exists114).toBe(false);

            const deadLockPath = path.join(tempRoot.root, "dead-adopter.lock");
            const deadToken = `${DEAD_PID}:dead-adopter-generation`;
            const deadClaimPath = yield* reapClaimPath(deadLockPath, deadToken);
            const deadAdopterPath = reapAdopterPath(
              deadClaimPath,
              AdmissionJournalLockGeneration.make({
                schemaVersion: "yeet-admission-journal-lock/v1",
                pid: DEAD_PID,
                procStart: "proc:dead-start",
                ownerToken: `${DEAD_PID}:dead-adopter`,
              }),
              nowMillis
            );
            yield* fs.writeFileString(deadLockPath, deadToken);
            yield* fs.link(deadLockPath, deadAdopterPath);
            const acquireJournalFileLock115 = yield* acquireJournalFileLock(
              deadLockPath,
              `${process.pid}:contender-dead`,
              1
            );
            expect(acquireJournalFileLock115).toBe(false);
            const exists116 = yield* fs.exists(deadLockPath);
            expect(exists116).toBe(false);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("keeps the observed generation when claim validation or tombstoning loses its race", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });

            const changedLockPath = path.join(tempRoot.root, "changed-before-finish.lock");
            const changedToken = `${DEAD_PID}:changed-before-finish-generation`;
            yield* fs.writeFileString(changedLockPath, changedToken);
            const changedFileSystem = FileSystem.FileSystem.of({
              ...fs,
              readFileString: Effect.fn("ProcessIdentityTest.readFileString")((target, encoding) =>
                Str.includes(".adopt-")(target)
                  ? Effect.succeed(`${process.pid}:different-claim-generation`)
                  : fs.readFileString(target, encoding)
              ),
            });
            const pipe117 = yield* acquireJournalFileLock(changedLockPath, `${process.pid}:contender-changed`, 1).pipe(
              Effect.provideService(FileSystem.FileSystem, changedFileSystem)
            );
            expect(pipe117).toBe(false);
            const readFileString118 = yield* fs.readFileString(changedLockPath);
            expect(readFileString118).toBe(changedToken);

            const tombstoneLockPath = path.join(tempRoot.root, "failed-tombstone.lock");
            const tombstoneToken = `${DEAD_PID}:failed-tombstone-generation`;
            yield* fs.writeFileString(tombstoneLockPath, tombstoneToken);
            const failedRename = fs.rename(
              path.join(tempRoot.root, "missing-source"),
              path.join(tempRoot.root, "unused")
            );
            const tombstoneFileSystem = FileSystem.FileSystem.of({
              ...fs,
              rename: Effect.fn("ProcessIdentityTest.rename")((oldPath, newPath) =>
                Str.Equivalence(oldPath, tombstoneLockPath) && Str.includes(".tombstone-")(newPath)
                  ? failedRename
                  : fs.rename(oldPath, newPath)
              ),
            });
            const pipe119 = yield* acquireJournalFileLock(
              tombstoneLockPath,
              `${process.pid}:contender-tombstone`,
              1
            ).pipe(Effect.provideService(FileSystem.FileSystem, tombstoneFileSystem));
            expect(pipe119).toBe(false);
            const readFileString120 = yield* fs.readFileString(tombstoneLockPath);
            expect(readFileString120).toBe(tombstoneToken);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("handles unavailable generation identity, vanished contention, and absent release", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });

            const unavailableLockPath = path.join(tempRoot.root, "unavailable-identity.lock");
            const unavailableFileSystem = FileSystem.FileSystem.of({
              ...fs,
              readFileString: Effect.fn("ProcessIdentityTest.readFileString")((target, encoding) =>
                Str.startsWith("/proc/")(target) ? Effect.succeed("") : fs.readFileString(target, encoding)
              ),
            });
            const pipe121 = yield* acquireJournalFileLock(unavailableLockPath, `${process.pid}:unavailable`, 1).pipe(
              Effect.provideService(FileSystem.FileSystem, unavailableFileSystem),
              Effect.provideService(HostProcessPlatform, "win32")
            );
            expect(pipe121).toBe(false);

            const unavailableAdopterPath = path.join(tempRoot.root, "unavailable-adopter-identity.lock");
            const unavailableAdopterToken = `${DEAD_PID}:unavailable-adopter-generation`;
            const procReads = yield* Ref.make(0);
            yield* fs.writeFileString(unavailableAdopterPath, unavailableAdopterToken);
            const unavailableAdopterFileSystem = FileSystem.FileSystem.of({
              ...fs,
              readFileString: Effect.fn("ProcessIdentityTest.readFileString")(function* (target, encoding) {
                if (!Str.startsWith("/proc/")(target)) {
                  return yield* fs.readFileString(target, encoding);
                }
                const readCount = yield* Ref.updateAndGet(procReads, (count) => count + 1);
                return readCount === 1 ? yield* fs.readFileString(target, encoding) : Str.empty;
              }),
            });
            const withProcessPath122 = yield* withProcessPath(
              Str.empty,
              acquireJournalFileLock(unavailableAdopterPath, `${process.pid}:adopter-unavailable`, 1).pipe(
                Effect.provideService(FileSystem.FileSystem, unavailableAdopterFileSystem),
                Effect.provideService(HostProcessPlatform, "win32")
              )
            );
            expect(withProcessPath122).toBe(false);
            const readFileString123 = yield* fs.readFileString(unavailableAdopterPath);
            expect(readFileString123).toBe(unavailableAdopterToken);

            const vanishedLockPath = path.join(tempRoot.root, "vanished-contention.lock");
            const missingSource = path.join(tempRoot.root, "missing-link-source");
            const vanishedFileSystem = FileSystem.FileSystem.of({
              ...fs,
              link: Effect.fn("ProcessIdentityTest.link")((existingPath, newPath) =>
                Str.includes(".stage-")(existingPath) ? fs.link(missingSource, newPath) : fs.link(existingPath, newPath)
              ),
            });
            const pipe124 = yield* acquireJournalFileLock(vanishedLockPath, `${process.pid}:vanished`, 1).pipe(
              Effect.provideService(FileSystem.FileSystem, vanishedFileSystem)
            );
            expect(pipe124).toBe(false);
            const exists125 = yield* fs.exists(vanishedLockPath);
            expect(exists125).toBe(false);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("restores a replacement generation taken while its predecessor releases", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "release-race.lock");
            const replacementSeedPath = path.join(tempRoot.root, "release-race-replacement.lock");
            const ownerToken = `${process.pid}:release-race-owner`;
            const replacementToken = `${process.pid}:release-race-replacement`;
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            const acquireJournalFileLock126 = yield* acquireJournalFileLock(lockPath, ownerToken, 1);
            expect(acquireJournalFileLock126).toBe(true);
            const acquireJournalFileLock127 = yield* acquireJournalFileLock(replacementSeedPath, replacementToken, 1);
            expect(acquireJournalFileLock127).toBe(true);
            const replacementGeneration = yield* fs.readFileString(replacementSeedPath);
            yield* releaseAdmissionJournalLockForTesting(replacementSeedPath, replacementToken);

            const replacementPublished = yield* Ref.make(false);
            const publishReplacement = Effect.fnUntraced(function* () {
              const shouldPublish = yield* Ref.modify(replacementPublished, (published) => [!published, true]);
              if (shouldPublish) {
                yield* fs.remove(lockPath, { force: true });
                yield* fs.writeFileString(lockPath, replacementGeneration);
              }
            });
            const interleavedFileSystem = FileSystem.FileSystem.of({
              ...fs,
              readFileString: Effect.fn("FileSystem.FileSystem.readFileString")(function* (target, encoding) {
                const content = yield* fs.readFileString(target, encoding);
                if (Str.Equivalence(target, lockPath)) {
                  yield* publishReplacement();
                }
                return content;
              }),
              rename: Effect.fn("FileSystem.FileSystem.rename")(function* (oldPath, newPath) {
                if (Str.Equivalence(oldPath, lockPath) && Str.includes(".tombstone-")(newPath)) {
                  yield* publishReplacement();
                }
                yield* fs.rename(oldPath, newPath);
              }),
            });

            yield* releaseAdmissionJournalLockForTesting(lockPath, ownerToken).pipe(
              Effect.provideService(FileSystem.FileSystem, interleavedFileSystem)
            );

            const readFileString128 = yield* fs.readFileString(lockPath);
            expect(readFileString128).toBe(replacementGeneration);
            const readDirectory129 = yield* fs.readDirectory(tempRoot.root);
            expect(A.filter(readDirectory129, Str.includes(".tombstone-"))).toHaveLength(0);
            yield* releaseAdmissionJournalLockForTesting(lockPath, replacementToken);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("retains a taken release tombstone when a third writer wins the vacant path", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "release-third-writer.lock");
            const replacementToken = `${process.pid}:release-displaced-replacement`;
            const thirdToken = `${process.pid}:release-third-writer`;
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            const acquireJournalFileLock130 = yield* acquireJournalFileLock(lockPath, replacementToken, 1);
            expect(acquireJournalFileLock130).toBe(true);

            const interleavedFileSystem = FileSystem.FileSystem.of({
              ...fs,
              link: Effect.fn("FileSystem.FileSystem.link")(function* (existingPath, newPath) {
                if (Str.includes(".tombstone-")(existingPath) && Str.Equivalence(newPath, lockPath)) {
                  yield* fs.writeFileString(lockPath, thirdToken);
                }
                yield* fs.link(existingPath, newPath);
              }),
            });
            yield* releaseAdmissionJournalLockForTesting(lockPath, `${process.pid}:released-predecessor`).pipe(
              Effect.provideService(FileSystem.FileSystem, interleavedFileSystem)
            );

            const readFileString131 = yield* fs.readFileString(lockPath);
            expect(readFileString131).toBe(thirdToken);
            const readDirectory132 = yield* fs.readDirectory(tempRoot.root);
            expect(A.filter(readDirectory132, Str.includes(".tombstone-"))).toHaveLength(1);
            yield* releaseAdmissionJournalLockForTesting(lockPath, thirdToken);
            const recoveryToken = `${process.pid}:release-recovery`;
            const acquireJournalFileLock133 = yield* acquireJournalFileLock(lockPath, recoveryToken, 1);
            expect(acquireJournalFileLock133).toBe(true);
            const readDirectory134 = yield* fs.readDirectory(tempRoot.root);
            expect(A.filter(readDirectory134, Str.includes(".tombstone-"))).toHaveLength(0);
            yield* releaseAdmissionJournalLockForTesting(lockPath, recoveryToken);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("releases only the owned journal lock generation", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "journal.lock");
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            const ownerToken = `${process.pid}:owned-release`;
            const acquireJournalFileLock135 = yield* acquireJournalFileLock(lockPath, ownerToken, 1);
            expect(acquireJournalFileLock135).toBe(true);

            yield* releaseAdmissionJournalLockForTesting(lockPath, `${process.pid}:not-the-owner`);

            expect(
              (yield* fs.readFileString(lockPath).pipe(Effect.flatMap(decodeJournalLockGeneration))).ownerToken
            ).toBe(ownerToken);
            yield* releaseAdmissionJournalLockForTesting(lockPath, ownerToken);
            (yield* fs.stat(lockPath).pipe(Effect.option)).pipe(assertNone);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("leaves an absent journal lock absent when releasing", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const lockPath = path.join(tempRoot.root, "absent-release.lock");
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });

            yield* releaseAdmissionJournalLockForTesting(lockPath, "absent");

            const exists136 = yield* fs.exists(lockPath);
            expect(exists136).toBe(false);
            const readDirectory137 = yield* fs.readDirectory(tempRoot.root);
            expect(A.filter(readDirectory137, Str.startsWith("absent-release.lock.reap-"))).toHaveLength(0);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      })
    );

    it("uses a stable fallback for an empty artifact-safe name", () => {
      expect(repoRunSafeArtifactName("///")).toBe("repo");
    });

    it.effect("serializes protocol disablement behind the admission journal lock", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const path = yield* Path.Path;
            yield* setAdmissionEvictionProtocol("on");
            const lockPath = path.join(tempRoot.root, "journal.lock");
            const lockToken = `${process.pid}:00000000-0000-4000-8000-000000000124`;
            const acquireJournalFileLock138 = yield* acquireJournalFileLock(lockPath, lockToken, 1);
            expect(acquireJournalFileLock138).toBe(true);
            const disabling = yield* Effect.forkChild(setAdmissionEvictionProtocol("off"));
            yield* Effect.sleep("75 millis");
            expect(disabling.pollUnsafe()).toBeUndefined();
            expect((yield* admissionProtocolStatus()).eviction).toBe("on");
            yield* releaseAdmissionJournalLockForTesting(lockPath, lockToken);
            expect((yield* Fiber.join(disabling)).eviction).toBe("off");
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("requires protocol v2 before emitting v3 evictions", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            yield* admissionStatus(fastConfig);
            const protocolPath = yield* admissionProtocolPath(tempRoot.root);
            yield* fs.writeFileString(protocolPath, '{"schemaVersion":"yeet-admission-protocol/v1","eviction":"on"}\n');
            expect((yield* admissionProtocolStatus()).eviction).toBe("off");
            const event = O.getOrThrow(
              A.findFirst(journalV3Events(), AdmissionJournalEvent.guards["admission-lease-evicted"])
            );
            const appendAdmissionEvictionJournalEvent139 = yield* appendAdmissionEvictionJournalEvent(
              tempRoot.root,
              event
            );
            expect(appendAdmissionEvictionJournalEvent139).toBe(false);
            const readJournalEvents140 = yield* readJournalEvents(tempRoot.root);
            expect(readJournalEvents140).toHaveLength(0);
            expect((yield* setAdmissionEvictionProtocol("on")).schemaVersion).toBe("yeet-admission-protocol/v2");
            const appendAdmissionEvictionJournalEvent141 = yield* appendAdmissionEvictionJournalEvent(
              tempRoot.root,
              event
            );
            expect(appendAdmissionEvictionJournalEvent141).toBe(true);
            const readJournalEvents142 = yield* readJournalEvents(tempRoot.root);
            expect(readJournalEvents142).toStrictEqual([event]);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect.each(["lease", "ticket"])(
      "fences pre-v3 %s recovery after receipt append but before claim acknowledgment",
      (kind) =>
        Effect.gen(function* () {
          const gibRef = yield* Ref.make(50);
          {
            const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
            return yield* Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              yield* admissionStatus(fastConfig);
              const path = yield* Path.Path;
              const binDirectory = path.join(path.dirname(path.dirname(tempRoot.root)), "bin");
              yield* fs.makeDirectory(binDirectory, { recursive: true });
              yield* writeExecutable(path.join(binDirectory, "systemctl"), "#!/bin/sh\nexit 0\n");
              const reap = withPrependedPath(binDirectory, reapAdmissionState({ apply: true }));
              const fixture = { pid: DEAD_PID, nonce: `crashed-${kind}`, originKey: `crashed-${kind}` };
              if (kind === "lease") {
                yield* writeFakeLease(tempRoot, fixture);
              } else {
                yield* writeFakeTicket(tempRoot, fixture);
              }
              yield* setAdmissionEvictionProtocol("on");
              const crashingSink = AdmissionEvictionJournal.of({
                appendOnce: Effect.fnUntraced(function* (root, event) {
                  yield* appendAdmissionEvictionJournalEvent(root, event);
                  return yield* QualitySchedulerError.make({ message: "simulated crash before claim acknowledgment" });
                }),
              });
              yield* reap.pipe(Effect.provideService(AdmissionEvictionJournal, crashingSink), Effect.flip);
              expect((yield* readOnlyReapClaim(tempRoot)).claim.admissionJournal).toBe("pending");
              const journalPath = yield* admissionJournalPath(tempRoot.root);
              const original = yield* fs.readFileString(journalPath);
              const readJournalEvents143 = yield* readJournalEvents(tempRoot.root);
              expect(readJournalEvents143).toHaveLength(1);
              (yield* decodeLegacyAdmissionJournalEvent(Str.trim(original)).pipe(Effect.option)).pipe(assertNone);
              const legacyWrites = yield* Ref.make(0);
              const legacySink = AdmissionEvictionJournal.of({
                appendOnce: Effect.fnUntraced(function* (root, event) {
                  // Model the pre-v3 sink: its old marker decoder fails closed before
                  // the old event reader can miss the already-written v3 identity.
                  const admissionProtocolPath144 = yield* admissionProtocolPath(root);
                  const marker = yield* fs.readFileString(admissionProtocolPath144).pipe(Effect.option);
                  const protocol = O.flatMap(marker, decodeLegacyAdmissionProtocol);
                  if (!O.exists(protocol, (value) => AdmissionEvictionEmission.is.on(value.eviction))) {
                    return false;
                  }
                  yield* Ref.update(legacyWrites, (count) => count + 1);
                  const legacyEvent =
                    event._tag === "admission-lease-evicted"
                      ? AdmissionJournalLeaseEvicted.make({ ...event, schemaVersion: "yeet-admission-journal/v2" })
                      : AdmissionJournalTicketEvicted.make({ ...event, schemaVersion: "yeet-admission-journal/v2" });
                  return yield* appendAdmissionEvictionJournalEvent(root, legacyEvent).pipe(
                    Effect.provideService(
                      AdmissionJournalReader,
                      AdmissionJournalReader.of({
                        decode: Effect.fn("AdmissionJournalReader.decode")((line) =>
                          decodeLegacyAdmissionJournalEvent(line)
                        ),
                      })
                    )
                  );
                }),
              });
              yield* reap.pipe(Effect.provideService(AdmissionEvictionJournal, legacySink));
              const got145 = yield* Ref.get(legacyWrites);
              expect(got145).toBe(0);
              expect((yield* readOnlyReapClaim(tempRoot)).claim.admissionJournal).toBe("pending-protocol-off");
              const readFileString146 = yield* fs.readFileString(journalPath);
              expect(readFileString146).toBe(original);
              yield* reap;
              const listDirectory147 = yield* listDirectory(tempRoot.claims);
              expect(listDirectory147).toHaveLength(0);
              const readFileString148 = yield* fs.readFileString(journalPath);
              expect(readFileString148).toBe(original);
            }).pipe(
              provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
              Effect.provideService(
                ConfigProvider.ConfigProvider,
                ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })
              ),
              Effect.provideService(MemoryStats, memoryStats(gibRef))
            );
          }
        }).pipe(TestClock.withLive)
    );

    it.effect("executes every scheduler CLI mutation and reporting route", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const repositoryMarker = path.join(process.cwd(), ".git");
            const repositoryMarkerFileSystem = FileSystem.FileSystem.of({
              ...fs,
              exists: Effect.fnUntraced(function* (target: string) {
                return target === repositoryMarker ? true : yield* fs.exists(target);
              }),
            });

            yield* Effect.gen(function* () {
              const expectCommandSuccess = Effect.fnUntraced(function* (args: ReadonlyArray<string>) {
                const exit = yield* Effect.exit(runQualityCommand(args));
                expect(exit._tag, `${A.join(args, " ")}: ${String(exit)}`).toBe("Success");
              });
              yield* expectCommandSuccess(["scheduler"]);
              yield* expectCommandSuccess(["scheduler", "status", "--json"]);
              yield* expectCommandSuccess(["scheduler", "reap", "--apply"]);
              yield* expectCommandSuccess(["scheduler", "protocol"]);
              yield* expectCommandSuccess(["scheduler", "protocol", "--enable-evictions"]);
              expect((yield* admissionProtocolStatus()).eviction).toBe("on");
              yield* expectCommandSuccess(["scheduler", "protocol", "--disable-evictions"]);
              expect((yield* admissionProtocolStatus()).eviction).toBe("off");
              yield* expectCommandSuccess(["scheduler", "protocol", "--pressure", "on"]);
              const pressureOn = yield* admissionProtocolStatus();
              expect(pressureOn.pressure).toBe("on");
              yield* expectCommandSuccess(["scheduler", "protocol", "--pressure", "off"]);
              const pressureOff = yield* admissionProtocolStatus();
              expect(pressureOff.pressure).toBe("off");
              yield* expectCommandSuccess(["scheduler", "protocol", "--cpu", "shadow"]);
              const cpuShadow = yield* admissionProtocolStatus();
              expect(cpuShadow.cpu).toBe("shadow");
              yield* expectCommandSuccess(["scheduler", "protocol", "--cpu", "on"]);
              const cpuOn = yield* admissionProtocolStatus();
              expect(cpuOn.cpu).toBe("on");
              yield* expectCommandSuccess(["scheduler", "protocol", "--cpu", "off"]);
              const cpuOff = yield* admissionProtocolStatus();
              expect(cpuOff.cpu).toBe("off");

              yield* expectCommandSuccess([
                "scheduler",
                "protocol",
                "--backfill",
                "easy",
                "--fairness",
                "origin-checkout",
              ]);
              const backfillOn = yield* admissionProtocolStatus();
              expect([backfillOn.backfill, backfillOn.fairness]).toStrictEqual(["easy", "origin-checkout"]);
              yield* expectCommandSuccess(["scheduler", "protocol", "--backfill", "off", "--fairness", "off"]);
              const backfillOff = yield* admissionProtocolStatus();
              expect([backfillOff.backfill, backfillOff.fairness]).toStrictEqual(["off", "off"]);
              yield* expectCommandSuccess(["scheduler", "reconcile-attempts"]);
              const conflict = yield* Effect.exit(
                runQualityCommand(["scheduler", "protocol", "--enable-evictions", "--disable-evictions"])
              );
              expect(conflict._tag).toBe("Failure");
            }).pipe(Effect.provideService(FileSystem.FileSystem, repositoryMarkerFileSystem));
          }).pipe(
            Effect.provideServiceEffect(Console.Console, TestConsole.make),
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("claims dead tickets when terminal publication is absent or cannot be written", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const blockedCheckoutRoot = path.join(tempRoot.root, "blocked-checkout");
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            yield* fs.writeFileString(blockedCheckoutRoot, "not a directory");
            yield* writeFakeTicket(tempRoot, {
              pid: DEAD_PID,
              nonce: "dead-without-attempt",
              attemptId: O.none(),
            });
            yield* writeFakeTicket(tempRoot, {
              pid: DEAD_PID,
              nonce: "dead-unwritable-attempt",
              checkoutRoot: blockedCheckoutRoot,
              attemptId: O.some(JOURNALED_ATTEMPT_ID),
            });

            const failure = yield* reapAdmissionState({ apply: true }).pipe(Effect.flip);

            expect(failure.message).toContain("Failed to create Yeet attempt journal directory");
            const queued = yield* listDirectory(tempRoot.queue);
            const listDirectory149 = yield* listDirectory(tempRoot.claims);
            const claims = yield* Effect.forEach(
              listDirectory149,
              (name) =>
                fs.readFileString(path.join(tempRoot.claims, name)).pipe(Effect.flatMap(decodeAdmissionReapClaim)),
              { concurrency: 1 }
            );
            expect(queued).not.toContain("dead-unwritable-attempt.ticket.json");
            expect(A.some(claims, ({ nonce }) => nonce === "dead-unwritable-attempt")).toBe(true);
            if (A.contains(queued, "dead-without-attempt.ticket.json")) {
              expect(A.some(claims, ({ nonce }) => nonce === "dead-without-attempt")).toBe(true);
            }
          }).pipe(
            Effect.provideServiceEffect(Console.Console, TestConsole.make),
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("decodes legacy lease files without nonce or enqueuedAtMillis", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const procStart = yield* ownProcStart();
            const encoded = yield* encodeLease(
              YeetAdmissionLease.make({
                schemaVersion: "yeet-admission-lease/v1",
                pid: process.pid,
                procStart,
                kind: "full-proof",
                weightTokens: 3,
                priority: "verify",
                originKey: "origin-legacy",
                checkoutRoot: "/repo/legacy",
                branch: "feat/legacy",
                command: "bun run beep yeet verify",
                startedAt: "2026-08-27T00:00:00Z",
                admittedAtMillis: 100,
                heartbeatAtMillis: 100,
              })
            );
            const decodedJsonObject = yield* decodeJsonObject(encoded);
            const legacy = pipe(decodedJsonObject, Struct.omit(["nonce", "enqueuedAtMillis"]));
            yield* fs.makeDirectory(tempRoot.leases, { recursive: true, mode: 0o700 });
            const leasePath = path.join(tempRoot.leases, `legacy-${process.pid}.lease.json`);
            const encodedJsonObject = yield* encodeJsonObject(legacy);
            yield* fs.writeFileString(leasePath, encodedJsonObject);
            const raw = yield* fs.readFileString(leasePath);
            const decoded = yield* decodeLease(raw);
            expect(decoded.nonce).toBe("");
            expect(decoded.enqueuedAtMillis).toBe(0);
            const snapshot = yield* admissionStatus(fastConfig);
            expect((yield* admissionProtocolStatus()).eviction).toBe("off");
            expect(snapshot.leases).toHaveLength(1);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("keeps admission green when the journal cannot be written", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const journalPath = yield* admissionJournalPath(tempRoot.root);
            // A directory squatting on the journal path fails every append;
            // admission stays usable while the durable promotion remains.
            yield* fs.makeDirectory(tempRoot.root, { recursive: true, mode: 0o700 });
            yield* fs.makeDirectory(journalPath, { mode: 0o700 });
            const during = yield* withQualityAdmission(
              request(),
              noAdmissionOriginGate,
              admissionStatus(fastConfig),
              fastConfig
            );
            expect(during.leases).toHaveLength(1);
            const listDirectory150 = yield* listDirectory(tempRoot.leases);
            expect(listDirectory150).toHaveLength(0);
            const listDirectory151 = yield* listDirectory(tempRoot.queue);
            expect(listDirectory151).toHaveLength(0);
            const listDirectory152 = yield* listDirectory(tempRoot.promotions);
            expect(listDirectory152).toHaveLength(1);
            yield* fs.remove(journalPath, { force: true, recursive: true });
            yield* reapAdmissionState({ apply: true });
            const listDirectory153 = yield* listDirectory(tempRoot.promotions);
            expect(listDirectory153).toHaveLength(0);
            const readJournalEvents154 = yield* readJournalEvents(tempRoot.root);
            expect(A.map(readJournalEvents154, (event) => event._tag)).toStrictEqual(["admission-admitted"]);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("reap removes staging siblings of dead or pid-reused writers and keeps live ones", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* Effect.forEach(
              [tempRoot.leases, tempRoot.queue],
              (directory) => fs.makeDirectory(directory, { recursive: true, mode: 0o700 }),
              { concurrency: 1 }
            );
            const processStartIdentityForPid155 = yield* processStartIdentityForPid(process.pid);
            const ownIdentity = O.getOrElse(processStartIdentityForPid155, () => "");
            expect(ownIdentity).not.toBe("");
            const crypto = yield* SecureRandom.SecureRandom;
            // Legacy names carry only the writer pid; identity-bearing names
            // add the hex-encoded process start so a reused pid cannot shield
            // an orphan the way it cannot shield a dead lease.
            const staleLegacy = path.join(
              tempRoot.leases,
              `nonce-${DEAD_PID}.lease.json.tmp-${DEAD_PID}-${yield* crypto.uuidV4()}`
            );
            const liveLegacy = path.join(
              tempRoot.queue,
              `nonce-${process.pid}.ticket.json.tmp-${process.pid}-${yield* crypto.uuidV4()}`
            );
            const reusedPid = path.join(
              tempRoot.leases,
              `nonce-${process.pid}.lease.json.tmp-${process.pid}-${Hex.encode("proc:1")}-${yield* crypto.uuidV4()}`
            );
            const current = path.join(
              tempRoot.queue,
              `nonce-${process.pid}.ticket.json.tmp-${process.pid}-${Hex.encode(ownIdentity)}-${yield* crypto.uuidV4()}`
            );
            yield* Effect.forEach(
              [staleLegacy, liveLegacy, reusedPid, current],
              (file) => fs.writeFileString(file, ""),
              { concurrency: 1 }
            );

            // The dry run previews exactly the staging files apply removes.
            const dryRun = yield* reapAdmissionState({ apply: false });
            expect(A.sort(dryRun.dead, Order.String)).toStrictEqual(A.sort([staleLegacy, reusedPid], Order.String));
            const exists156 = yield* fs.exists(staleLegacy);
            expect(exists156).toBe(true);
            const exists157 = yield* fs.exists(reusedPid);
            expect(exists157).toBe(true);

            const applied = yield* reapAdmissionState({ apply: true });
            expect(A.sort(applied.dead, Order.String)).toStrictEqual(A.sort([staleLegacy, reusedPid], Order.String));
            const exists158 = yield* fs.exists(staleLegacy);
            expect(exists158).toBe(false);
            const exists159 = yield* fs.exists(reusedPid);
            expect(exists159).toBe(false);
            const exists160 = yield* fs.exists(liveLegacy);
            expect(exists160).toBe(true);
            const exists161 = yield* fs.exists(current);
            expect(exists161).toBe(true);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    {
      const EventArbitrary = Arbitrary.schema(AdmissionJournalEvent);
      it.effect.prop(
        "property: admission journal events round-trip through the NDJSON codec",
        [EventArbitrary],
        Effect.fnUntraced(function* ([event]) {
          const encoded = yield* encodeAdmissionJournalEventJsonEffect(event);
          const decoded = yield* decodeAdmissionJournalEventJsonEffect(encoded);
          expect(decoded._tag).toBe(event._tag);
          expect(decoded.nonce).toBe(event.nonce);
          // JSON drops the sign of -0, so the codec law is encode-stability
          // rather than Object.is identity on numeric fields.
          const encodedAdmissionJournalEventJsonEffect = yield* encodeAdmissionJournalEventJsonEffect(decoded);
          expect(encodedAdmissionJournalEventJsonEffect).toBe(encoded);
        }),
        { arbitrary: fcRuns(32) }
      );
    }

    it.effect("queues while tokens are held and admits when the holder releases", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const blocking = yield* writeFakeLease(tempRoot, { weightTokens: 6, originKey: "origin-other" });
            // Deliberately start after the former fixed wait to exercise synchronization.
            const fiber = yield* Effect.forkChild(
              withQualityAdmission(request(), noAdmissionOriginGate, Effect.succeed("ran"), fastConfig).pipe(
                Effect.delay("200 millis")
              )
            );
            const queued = yield* Effect.repeat(listDirectory(tempRoot.queue), {
              until: A.isReadonlyArrayNonEmpty,
              schedule: Schedule.spaced(Duration.millis(10)),
            }).pipe(Effect.timeout(Duration.seconds(5)));
            expect(queued).toHaveLength(1);
            expect(fiber.pollUnsafe()).toBeUndefined();
            yield* fs.remove(blocking, { force: true });
            const join162 = yield* Fiber.join(fiber);
            expect(join162).toBe("ran");
            const listDirectory163 = yield* listDirectory(tempRoot.queue);
            expect(A.length(listDirectory163)).toBe(0);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("admits a same-origin contender when its weight fits beside the active lease", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            yield* writeFakeLease(tempRoot, { weightTokens: 3, originKey: "origin-busy" });
            const sameOrigin = yield* withQualityAdmission(
              request({ originKey: "origin-busy", checkoutRoot: "/repo/busy" }),
              noAdmissionOriginGate,
              Effect.succeed("same"),
              fastConfig
            );
            expect(sameOrigin).toBe("same");
            const otherOrigin = yield* withQualityAdmission(
              request({ originKey: "origin-free", checkoutRoot: "/repo/free" }),
              noAdmissionOriginGate,
              Effect.succeed("other"),
              fastConfig
            );
            expect(otherOrigin).toBe("other");
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    // Real filesystem admission and queue polling must share the live clock.
    it.effect("serializes a same-checkout contender while allowing a sibling checkout", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const blocking = yield* writeFakeLease(tempRoot, {
              checkoutRoot: "/repo/shared",
              originKey: "origin-active",
              weightTokens: 3,
            });
            const sameCheckout = yield* Effect.forkChild(
              withQualityAdmission(
                request({ checkoutRoot: "/repo/shared", originKey: "origin-contender" }),
                noAdmissionOriginGate,
                Effect.succeed("same-checkout"),
                fastConfig
              )
            );

            const queued = yield* Effect.repeat(listDirectory(tempRoot.queue), {
              until: A.isReadonlyArrayNonEmpty,
              schedule: Schedule.spaced(Duration.millis(10)),
            }).pipe(Effect.timeout(Duration.seconds(5)));
            expect(queued).toHaveLength(1);
            expect(sameCheckout.pollUnsafe()).toBeUndefined();

            const sibling = yield* withQualityAdmission(
              request({ checkoutRoot: "/repo/sibling", originKey: "origin-contender" }),
              noAdmissionOriginGate,
              Effect.succeed("sibling"),
              fastConfig
            );
            expect(sibling).toBe("sibling");

            yield* fs.remove(blocking, { force: true });
            const join164 = yield* Fiber.join(sameCheckout);
            expect(join164).toBe("same-checkout");
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("keeps a current contender queued until a same-origin legacy lease drains", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const procStart = yield* ownProcStart();
            yield* fs.makeDirectory(tempRoot.leases, { recursive: true, mode: 0o700 });
            const legacyPath = path.join(tempRoot.leases, "legacy-origin.lease.json");
            const legacyText = yield* encodeJsonObject({
              schemaVersion: "yeet-admission-lease/v1",
              pid: process.pid,
              procStart,
              kind: "full-proof",
              weightTokens: 3,
              priority: "verify",
              originKey: "origin-legacy",
              checkoutRoot: "/repo/legacy",
              branch: "feat/legacy",
              command: "bun run beep yeet verify",
              startedAt: "2026-08-27T00:00:00Z",
              admittedAtMillis: 0,
              heartbeatAtMillis: 0,
            });
            yield* fs.writeFileString(legacyPath, `${legacyText}\n`);

            expect((yield* decodeLease(`${legacyText}\n`)).coordinationProtocol).toBe("legacy-origin-lock/v1");
            const current = yield* Effect.forkChild(
              withQualityAdmission(
                request({ originKey: "origin-legacy", checkoutRoot: "/repo/current" }),
                noAdmissionOriginGate,
                Effect.succeed("current"),
                fastConfig
              )
            );
            yield* Effect.sleep("100 millis");
            expect(current.pollUnsafe()).toBeUndefined();
            yield* fs.remove(legacyPath, { force: true });
            const join165 = yield* Fiber.join(current);
            expect(join165).toBe("current");
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("keeps a current contender queued behind an older same-origin legacy ticket", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const legacyPath = yield* writeLegacyTicket(tempRoot, {
              enqueuedAtMillis: 1,
              nonce: "legacy01",
              originKey: "origin-legacy-ticket",
            });
            const current = yield* Effect.forkChild(
              withQualityAdmission(
                request({ originKey: "origin-legacy-ticket", checkoutRoot: "/repo/current" }),
                noAdmissionOriginGate,
                Effect.succeed("current"),
                fastConfig
              )
            );

            // Loaded runners can enqueue and stamp the contender later than a fixed
            // sleep allows, so poll for the ticket and then for its origin stamp.
            const currentName = yield* Effect.repeat(
              listDirectory(tempRoot.queue).pipe(Effect.map(A.findFirst((name) => !Str.startsWith("legacy-")(name)))),
              { until: O.isSome, schedule: Schedule.spaced(Duration.millis(10)) }
            ).pipe(Effect.timeout(Duration.seconds(5)), Effect.map(O.getOrThrow));
            const currentTicket = yield* Effect.repeat(
              fs.readFileString(path.join(tempRoot.queue, currentName)).pipe(Effect.flatMap(decodeTicket)),
              {
                until: (ticket) => ticket.blockedOnOriginAtMillis > 0,
                schedule: Schedule.spaced(Duration.millis(10)),
              }
            ).pipe(Effect.timeout(Duration.seconds(5)));
            expect(current.pollUnsafe()).toBeUndefined();
            expect(currentTicket.coordinationProtocol).toBe("scheduler-origin-concurrency/v1");
            expect(currentTicket.blockedOnOriginAtMillis).toBeGreaterThan(0);

            yield* fs.remove(legacyPath, { force: true });
            const join166 = yield* Fiber.join(current);
            expect(join166).toBe("current");
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("stamps an older current ticket so a younger legacy client can drain", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(20);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const current = yield* Effect.forkChild(
              withQualityAdmission(
                request({ originKey: "origin-current-first", checkoutRoot: "/repo/current" }),
                noAdmissionOriginGate,
                Effect.succeed("current"),
                fastConfig
              )
            );

            const currentName = yield* Effect.repeat(listDirectory(tempRoot.queue).pipe(Effect.map(A.head)), {
              until: O.isSome,
              schedule: Schedule.spaced(Duration.millis(10)),
            }).pipe(Effect.timeout(Duration.seconds(5)), Effect.map(O.getOrThrow));
            const currentPath = path.join(tempRoot.queue, currentName);
            const firstCurrent = yield* fs.readFileString(currentPath).pipe(Effect.flatMap(decodeTicket));
            expect(firstCurrent.coordinationProtocol).toBe("scheduler-origin-concurrency/v1");

            const legacyPath = yield* writeLegacyTicket(tempRoot, {
              enqueuedAtMillis: firstCurrent.enqueuedAtMillis + 1,
              nonce: "legacy02",
              originKey: "origin-current-first",
            });
            expect((yield* fs.readFileString(legacyPath).pipe(Effect.flatMap(decodeTicket))).coordinationProtocol).toBe(
              "legacy-origin-lock/v1"
            );

            const stampedCurrent = yield* Effect.repeat(
              fs.readFileString(currentPath).pipe(Effect.flatMap(decodeTicket)),
              {
                until: (ticket) => ticket.blockedOnOriginAtMillis > 0,
                schedule: Schedule.spaced(Duration.millis(10)),
              }
            ).pipe(Effect.timeout(Duration.seconds(5)));
            expect(stampedCurrent.blockedOnOriginAtMillis).toBeGreaterThan(0);

            yield* fs.remove(legacyPath, { force: true });
            yield* Ref.set(gibRef, 50);
            const join167 = yield* Fiber.join(current);
            expect(join167).toBe("current");
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.layer(TestClock.layer(), { timeout: "5 seconds" })((it) => {
      it.effect("gives publish priority over a newer verify before its aging threshold", () =>
        Effect.gen(function* () {
          const priorityConfig = AdmissionConfig.make({ ...fastConfig, publishAgingSeconds: 60 });
          yield* TestClock.setTime(1_000);
          const verifyAt = yield* Clock.currentTimeMillis;
          yield* TestClock.adjust("1 millis");
          const publishAt = yield* Clock.currentTimeMillis;
          const ordered = orderAdmissionTicketsForTesting(
            [
              orderingTicket({ enqueuedAtMillis: verifyAt, nonce: "verify", priority: "verify" }),
              orderingTicket({ enqueuedAtMillis: publishAt, nonce: "publish", priority: "publish" }),
            ],
            publishAt,
            priorityConfig
          );

          expect(A.map(ordered, (ticket) => ticket.nonce)).toStrictEqual(["publish", "verify"]);
        })
      );
    });

    it.layer(TestClock.layer(), { timeout: "5 seconds" })((it) => {
      it.effect("keeps an aged verify ahead of a newer publish at the same effective rank", () =>
        Effect.gen(function* () {
          const agedConfig = AdmissionConfig.make({ ...fastConfig, publishAgingSeconds: 60 });
          yield* TestClock.setTime(1_000);
          const verifyAt = yield* Clock.currentTimeMillis;
          yield* TestClock.adjust("60001 millis");
          const publishAt = yield* Clock.currentTimeMillis;
          const ordered = orderAdmissionTicketsForTesting(
            [
              orderingTicket({ enqueuedAtMillis: publishAt, nonce: "publish", priority: "publish" }),
              orderingTicket({ enqueuedAtMillis: verifyAt, nonce: "verify", priority: "verify" }),
            ],
            publishAt,
            agedConfig
          );

          expect(A.map(ordered, (ticket) => ticket.nonce)).toStrictEqual(["verify", "publish"]);
        })
      );
    });

    it.layer(TestClock.layer(), { timeout: "5 seconds" })((it) => {
      it.effect("uses the admission nonce as the stable same-instant tie-break", () =>
        Effect.gen(function* () {
          yield* TestClock.setTime(1_000);
          const enqueuedAtMillis = yield* Clock.currentTimeMillis;
          const ordered = orderAdmissionTicketsForTesting(
            [
              orderingTicket({ enqueuedAtMillis, nonce: "nonce-b", priority: "publish" }),
              orderingTicket({ enqueuedAtMillis, nonce: "nonce-a", priority: "publish" }),
            ],
            enqueuedAtMillis,
            fastConfig
          );

          expect(A.map(ordered, (ticket) => ticket.nonce)).toStrictEqual(["nonce-a", "nonce-b"]);
        })
      );
    });

    it.effect("caps concurrent review-fix admissions at the chartered class cap", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(60);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const capLeases = yield* Effect.forEach(
              A.range(1, 3),
              (index) =>
                writeFakeLease(tempRoot, {
                  kind: "review-fix",
                  weightTokens: 1,
                  originKey: `origin-rf-${index}`,
                }),
              { concurrency: 1 }
            );
            const fiber = yield* Effect.forkChild(
              withQualityAdmission(
                request({ kind: "review-fix", weightTokens: 1, originKey: "" }),
                noAdmissionOriginGate,
                Effect.succeed("review"),
                fastConfig
              )
            );
            yield* Effect.sleep("100 millis");
            expect(fiber.pollUnsafe()).toBeUndefined();
            yield* fs.remove(A.headNonEmpty(capLeases as A.NonEmptyReadonlyArray<string>), { force: true });
            const join168 = yield* Fiber.join(fiber);
            expect(join168).toBe("review");
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("reaps dead-pid state, reaps start-time mismatches, and quarantines garbage", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* writeFakeLease(tempRoot, { pid: DEAD_PID, weightTokens: 9, originKey: "origin-dead" });
            yield* writeFakeLease(tempRoot, { procStart: "1", weightTokens: 9, originKey: "origin-reused" });
            yield* fs.writeFileString(path.join(tempRoot.leases, "garbage.lease.json"), "{not json");
            const result = yield* withQualityAdmission(
              request(),
              noAdmissionOriginGate,
              Effect.succeed("ran"),
              fastConfig
            );
            expect(result).toBe("ran");
            const quarantined = yield* listDirectory(tempRoot.quarantine);
            expect(A.some(quarantined, Str.startsWith("garbage.lease.json"))).toBe(true);
            const listDirectory169 = yield* listDirectory(tempRoot.leases);
            expect(A.length(listDirectory169)).toBe(0);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    // Real filesystem admission and queue polling must share the live clock.
    it.effect("stays queued while the origin gate is busy and releases it after use", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const busy = yield* Ref.make(true);
            const releases = yield* Ref.make(0);
            const tryAcquire = Effect.gen(function* () {
              return (yield* Ref.get(busy)) ? O.none<string>() : O.some("origin-lease");
            });
            const gate = {
              tryAcquire,
              tryAcquireFallback: tryAcquire,
              release: (_: string) => Ref.update(releases, (count) => count + 1),
            };
            const fiber = yield* Effect.forkChild(
              withQualityAdmission(request(), gate, Effect.succeed("ran"), fastConfig)
            );
            const queued = yield* Effect.repeat(listDirectory(tempRoot.queue), {
              until: A.isReadonlyArrayNonEmpty,
              schedule: Schedule.spaced(Duration.millis(10)),
            }).pipe(Effect.timeout(Duration.seconds(5)));
            expect(fiber.pollUnsafe()).toBeUndefined();
            expect(queued).toHaveLength(1);
            yield* Ref.set(busy, false);
            const join170 = yield* Fiber.join(fiber);
            expect(join170).toBe("ran");
            const got171 = yield* Ref.get(releases);
            expect(got171).toBe(1);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("hard-floors admission below 15 GiB and recovers when memory frees", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(10);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fiber = yield* Effect.forkChild(
              withQualityAdmission(request(), noAdmissionOriginGate, Effect.succeed("ran"), fastConfig)
            );
            const queued = yield* Effect.repeat(listDirectory(tempRoot.queue), {
              until: A.isReadonlyArrayNonEmpty,
              schedule: Schedule.spaced(Duration.millis(10)),
            }).pipe(Effect.timeout(Duration.seconds(5)));
            expect(fiber.pollUnsafe()).toBeUndefined();
            expect(queued).toHaveLength(1);
            yield* Ref.set(gibRef, 50);
            const join172 = yield* Fiber.join(fiber);
            expect(join172).toBe("ran");
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("journals an enqueued-withdrawn chain when a waiting contender is interrupted", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(10);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fiber = yield* Effect.forkChild(
              withQualityAdmission(
                request({ attemptId: O.some(JOURNALED_ATTEMPT_ID) }),
                noAdmissionOriginGate,
                Effect.succeed("ran"),
                fastConfig
              ).pipe(Effect.delay("200 millis"))
            );
            const queued = yield* Effect.repeat(listDirectory(tempRoot.queue), {
              until: A.isReadonlyArrayNonEmpty,
              schedule: Schedule.spaced(Duration.millis(10)),
            }).pipe(Effect.timeout(Duration.seconds(5)));
            expect(queued).toHaveLength(1);
            yield* Fiber.interrupt(fiber);
            const listDirectory173 = yield* listDirectory(tempRoot.queue);
            expect(A.length(listDirectory173)).toBe(0);
            const events = yield* readJournalEvents(tempRoot.root);
            expect(A.map(events, (event) => event._tag)).toStrictEqual(["admission-enqueued", "admission-withdrawn"]);
            const enqueued = pipe(
              events,
              A.findFirst(AdmissionJournalEvent.guards["admission-enqueued"]),
              O.getOrThrow
            );
            const withdrawn = pipe(
              events,
              A.findFirst(AdmissionJournalEvent.guards["admission-withdrawn"]),
              O.getOrThrow
            );
            expect(withdrawn).toMatchObject(Struct.omit(enqueued, ["_tag", "weightTokens"]));
            expect(withdrawn.withdrawnAtMillis).toBeGreaterThanOrEqual(enqueued.enqueuedAtMillis);
            const wire = yield* encodeUnknownAdmissionJournalEventJson(withdrawn).pipe(
              Effect.flatMap(decodeJsonObject)
            );
            expect(wire).not.toHaveProperty("reason");
            expect(wire).not.toHaveProperty("weightTokens");
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("releases the lease when the admitted work fails", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const failed = yield* withQualityAdmission(
              request(),
              noAdmissionOriginGate,
              Effect.fail("boom" as const),
              fastConfig
            ).pipe(Effect.flip);
            expect(failed).toBe("boom");
            const listDirectory174 = yield* listDirectory(tempRoot.leases);
            expect(A.length(listDirectory174)).toBe(0);
            const listDirectory175 = yield* listDirectory(tempRoot.queue);
            expect(A.length(listDirectory175)).toBe(0);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("status reports without mutating and reap is dry-run by default", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            // Keep scope-stop attempts off the host bus while exercising apply.
            const binDirectory = path.join(path.dirname(path.dirname(tempRoot.root)), "bin");
            const checkoutRoot = path.join(path.dirname(path.dirname(tempRoot.root)), "checkout");
            yield* fs.makeDirectory(binDirectory, { recursive: true });
            yield* fs.makeDirectory(checkoutRoot, { recursive: true });
            yield* writeExecutable(path.join(binDirectory, "systemctl"), "#!/bin/sh\nexit 0\n");
            const live = yield* writeFakeLease(tempRoot, { weightTokens: 3, originKey: "origin-live" });
            const dead = yield* writeFakeLease(tempRoot, {
              pid: DEAD_PID,
              weightTokens: 5,
              originKey: "origin-dead",
              checkoutRoot,
              attemptId: O.some(JOURNALED_ATTEMPT_ID),
            });
            const snapshot = yield* admissionStatus(fastConfig);
            expect(A.length(snapshot.leases)).toBe(1);
            expect(snapshot.activeTokens).toBe(3);
            expect(snapshot.dead).toStrictEqual([dead]);
            const listDirectory176 = yield* listDirectory(tempRoot.leases);
            expect(A.length(listDirectory176)).toBe(2);

            const dryRun = yield* reapAdmissionState({ apply: false });
            expect(dryRun.dead).toStrictEqual([dead]);
            const listDirectory177 = yield* listDirectory(tempRoot.leases);
            expect(A.length(listDirectory177)).toBe(2);

            const applied = yield* withPrependedPath(binDirectory, reapAdmissionState({ apply: true }));
            expect(applied.dead).toStrictEqual([dead]);
            const remaining = yield* listDirectory(tempRoot.leases);
            expect(remaining).toStrictEqual([path.basename(live)]);
            const events = yield* readJournalEvents(tempRoot.root);
            expect(events).toHaveLength(0);
            const attemptJournalPathForCheckout277 = yield* attemptJournalPathForCheckout(checkoutRoot, "feat/other");
            const readFileString178 = yield* fs.readFileString(attemptJournalPathForCheckout277);
            const attemptLines = pipe(readFileString178, Str.split("\n"), A.filter(Str.isNonEmpty));
            expect(attemptLines).toHaveLength(1);
            const decodedYeetAttemptJournalEvent = yield* decodeYeetAttemptJournalEvent(attemptLines[0]);
            expect(decodedYeetAttemptJournalEvent).toMatchObject({
              _tag: "attempt-terminated",
              reason: "lease-eviction",
            });
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("scheduler reap dispatched without --apply prints the dry-run report and mutates nothing", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const path = yield* Path.Path;
            const deadTicket = yield* writeFakeTicket(tempRoot, {
              pid: DEAD_PID,
              procStart: "dead-flagless-owner",
              nonce: "dead-flagless-ticket",
              originKey: "dead-flagless-origin",
            });
            const before = yield* listDirectory(tempRoot.queue);
            expect(before).toStrictEqual([path.basename(deadTicket)]);

            // Regression: the boolean flag once had no default, so the flagless
            // invocation failed with "Missing required flag: --apply" and the
            // documented dry-run path was unreachable from the CLI.
            const exit = yield* Effect.exit(runQualityCommand(["scheduler", "reap"]));
            expect(exit._tag, String(exit)).toBe("Success");

            const logLines179 = yield* TestConsole.logLines;
            const output = A.join(A.map(logLines179, String), "\n");
            expect(output).toContain("dry run — would reap:");
            expect(output).toContain(deadTicket);
            expect(output).not.toContain("reaped dead admission state:");
            const listDirectory180 = yield* listDirectory(tempRoot.queue);
            expect(listDirectory180).toStrictEqual([path.basename(deadTicket)]);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make), TestClock.withLive)
    );

    it.effect("atomically claims dead leases and tickets before journaling each death once", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const checkoutRoot = path.join(path.dirname(path.dirname(tempRoot.root)), "checkout");
            const leaseAttemptId = yield* decodeUUID("550e8400-e29b-41d4-a716-446655440021");
            const ticketAttemptId = yield* decodeUUID("550e8400-e29b-41d4-a716-446655440022");
            yield* fs.makeDirectory(checkoutRoot, { recursive: true });
            yield* writeFakeLease(tempRoot, {
              pid: DEAD_PID,
              nonce: "",
              checkoutRoot,
              branch: "feat/dead-lease",
              heartbeatAtMillis: 12345,
              attemptId: O.some(leaseAttemptId),
              resolvedHeadSha: O.some("0123456789abcdef0123456789abcdef01234567"),
              diffFingerprint: O.some("abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd"),
              proofTier: O.some("full"),
              envProfile: O.some("local"),
              stage: O.some("pre-push"),
            });
            yield* writeFakeTicket(tempRoot, {
              pid: DEAD_PID,
              nonce: "dead-ticket",
              checkoutRoot,
              branch: "feat/dead-ticket",
              attemptId: O.some(ticketAttemptId),
              resolvedHeadSha: O.some("fedcba9876543210fedcba9876543210fedcba98"),
              diffFingerprint: O.some("1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef"),
              proofTier: O.some("review-fix"),
              envProfile: O.some("hosted"),
              stage: O.some("hosted"),
            });

            yield* setAdmissionEvictionProtocol("on");

            const sinkEntered = yield* Deferred.make<void>();
            const finishSinks = yield* Deferred.make<void>();
            const claimObserved = yield* Deferred.make<void>();
            const claimChecks = yield* Ref.make(0);
            const heldJournal = AdmissionEvictionJournal.of({
              appendOnce: Effect.fnUntraced(function* (root, event) {
                yield* Deferred.succeed(sinkEntered, undefined);
                yield* Deferred.await(finishSinks);
                return yield* appendAdmissionEvictionJournalEvent(root, event);
              }),
            });
            const observingFileSystem = FileSystem.FileSystem.of({
              ...fs,
              exists: Effect.fnUntraced(function* (target) {
                const exists = yield* fs.exists(target);
                if (
                  exists &&
                  Str.Equivalence(path.dirname(target), tempRoot.claims) &&
                  Str.endsWith(".reap.json")(target)
                ) {
                  if ((yield* Ref.updateAndGet(claimChecks, (count) => count + 1)) >= 3) {
                    yield* Deferred.succeed(claimObserved, undefined);
                  }
                }
                return exists;
              }),
            });
            const owner = yield* Effect.forkChild(
              reapAdmissionState({ apply: true }).pipe(Effect.provideService(AdmissionEvictionJournal, heldJournal))
            );
            yield* Deferred.await(sinkEntered);
            // The settlement window is wall-clock time: a CPU-starved owner once outlasted the
            // 5 s default after `finishSinks` and failed this observer with "stayed busy". The
            // observer here must order itself after the owner, so it waits without a deadline.
            const observer = yield* Effect.forkChild(
              reapAdmissionState({ apply: true }).pipe(
                Effect.provideService(FileSystem.FileSystem, observingFileSystem),
                Effect.provideService(RecoveryRecordSettlementWindow, Duration.infinity)
              )
            );

            // Keep the owner in its sink well past the old 25 ms single-sleep window (one second),
            // The second reaper must observe the claim repeatedly without taking it over.
            yield* Deferred.await(claimObserved).pipe(Effect.timeout(Duration.seconds(5)));
            yield* Effect.sleep(Duration.seconds(1));
            const got181 = yield* Ref.get(claimChecks);
            expect(got181).toBeGreaterThan(2);
            expect(observer.pollUnsafe()).toBeUndefined();
            yield* Deferred.succeed(finishSinks, undefined);
            yield* Fiber.join(owner);
            yield* Fiber.join(observer);

            const admissionEvents = yield* readJournalEvents(tempRoot.root);
            expect(A.filter(admissionEvents, AdmissionJournalEvent.guards["admission-lease-evicted"])).toHaveLength(1);
            expect(A.filter(admissionEvents, AdmissionJournalEvent.guards["admission-ticket-evicted"])).toHaveLength(1);
            expect(
              pipe(admissionEvents, A.findFirst(AdmissionJournalEvent.guards["admission-lease-evicted"]), O.getOrThrow)
            ).toMatchObject({
              schemaVersion: "yeet-admission-journal/v3",
              checkoutRoot,
              branch: "feat/dead-lease",
              lastHeartbeatAtMillis: 12345,
            });
            expect(
              pipe(admissionEvents, A.findFirst(AdmissionJournalEvent.guards["admission-ticket-evicted"]), O.getOrThrow)
            ).toMatchObject({
              schemaVersion: "yeet-admission-journal/v3",
              checkoutRoot,
              branch: "feat/dead-ticket",
            });
            const attemptEvents = yield* Effect.forEach(
              [
                ["feat/dead-lease", "lease-eviction"],
                ["feat/dead-ticket", "queued-submitter-death"],
              ] as const,
              ([branch, reason]) =>
                Effect.gen(function* () {
                  const context = RepoRunContext.make({
                    repoRoot: checkoutRoot,
                    cwd: checkoutRoot,
                    base: "origin/main",
                    head: "HEAD",
                    branch,
                    packetDir: ".beep/yeet",
                    originalArgv: [],
                    turbo: TurboPlanSnapshot.make({
                      graphHealthStatus: "ok",
                      graphHealthWarnings: [],
                      tasks: [],
                    }),
                  });
                  const attemptJournalPath182 = yield* attemptJournalPath(context);
                  const text = yield* fs.readFileString(attemptJournalPath182);
                  const rows = yield* Effect.forEach(
                    pipe(text, Str.split("\n"), A.filter(Str.isNonEmpty)),
                    (line) => decodeYeetAttemptJournalEvent(line),
                    { concurrency: 1 }
                  );
                  expect(rows).toHaveLength(1);
                  expect(rows[0]).toMatchObject({ _tag: "attempt-terminated", reason });
                  return rows[0];
                }),
              { concurrency: 1 }
            );
            expect(attemptEvents).toHaveLength(2);
            {
              const actualProjection = attemptEvents[0];
              const expectedProjection = {
                resolvedHeadSha: O.some("0123456789abcdef0123456789abcdef01234567"),
                diffFingerprint: O.some("abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd"),
                proofTier: O.some("full"),
                envProfile: O.some("local"),
                stage: O.some("pre-push"),
              };
              assertDefined(actualProjection);
              const expectedVariant = YeetAttemptJournalEvent.guards["attempt-terminated"](actualProjection);
              assertTrue(expectedVariant);
              deepStrictEqual<typeof expectedProjection>(
                Struct.pick(actualProjection, [
                  "resolvedHeadSha",
                  "diffFingerprint",
                  "proofTier",
                  "envProfile",
                  "stage",
                ]),
                expectedProjection
              );
            }
            {
              const actualProjection = attemptEvents[1];
              const expectedProjection = {
                resolvedHeadSha: O.some("fedcba9876543210fedcba9876543210fedcba98"),
                diffFingerprint: O.some("1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef"),
                proofTier: O.some("review-fix"),
                envProfile: O.some("hosted"),
                stage: O.some("hosted"),
              };
              assertDefined(actualProjection);
              const expectedVariant = YeetAttemptJournalEvent.guards["attempt-terminated"](actualProjection);
              assertTrue(expectedVariant);
              deepStrictEqual<typeof expectedProjection>(
                Struct.pick(actualProjection, [
                  "resolvedHeadSha",
                  "diffFingerprint",
                  "proofTier",
                  "envProfile",
                  "stage",
                ]),
                expectedProjection
              );
            }
            const listDirectory183 = yield* listDirectory(tempRoot.leases);
            expect(listDirectory183).toHaveLength(0);
            const listDirectory184 = yield* listDirectory(tempRoot.queue);
            expect(listDirectory184).toHaveLength(0);
            const listDirectory185 = yield* listDirectory(tempRoot.claims);
            expect(listDirectory185).toHaveLength(0);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("acknowledges completed reap claims and quarantines malformed recovery records", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* admissionStatus(fastConfig);
            yield* writeLeaseReapClaim(tempRoot, "completed.reap.json", "completed-claim", {
              attemptJournal: "complete",
              admissionJournal: "complete",
            });
            const malformedClaimPath = path.join(tempRoot.claims, "malformed.reap.json");
            const malformedPromotionPath = path.join(tempRoot.promotions, "malformed.promotion.json");
            yield* fs.writeFileString(malformedClaimPath, "not-json");
            yield* fs.writeFileString(malformedPromotionPath, "not-json");

            const snapshot = yield* reapAdmissionState({ apply: true });

            const listDirectory186 = yield* listDirectory(tempRoot.claims);
            expect(listDirectory186).toHaveLength(0);
            const listDirectory187 = yield* listDirectory(tempRoot.promotions);
            expect(listDirectory187).toHaveLength(0);
            const readJournalEvents188 = yield* readJournalEvents(tempRoot.root);
            expect(readJournalEvents188).toHaveLength(0);
            expect(
              A.some(snapshot.quarantined, (entry) => Str.startsWith("malformed.reap.json.")(path.basename(entry)))
            ).toBe(true);
            expect(
              A.some(snapshot.quarantined, (entry) => Str.startsWith("malformed.promotion.json.")(path.basename(entry)))
            ).toBe(true);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("leaves a reap claim retryable when it vanishes from the recovery read", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* admissionStatus(fastConfig);
            const claimPath = path.join(tempRoot.claims, "vanished.reap.json");
            yield* fs.writeFileString(claimPath, "temporarily unreadable");
            const unreadableClaimFileSystem = FileSystem.FileSystem.of({
              ...fs,
              readFileString: Effect.fn("QualitySchedulerTest.readFileString")((target, encoding) =>
                Str.Equivalence(target, claimPath)
                  ? fs.readFileString(path.join(tempRoot.claims, "missing.reap.json"), encoding)
                  : fs.readFileString(target, encoding)
              ),
            });

            yield* reapAdmissionState({ apply: true }).pipe(
              Effect.provideService(FileSystem.FileSystem, unreadableClaimFileSystem)
            );

            const exists189 = yield* fs.exists(claimPath);
            expect(exists189).toBe(true);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("rejects a reap claim whose lifecycle identity changes while awaiting its lock", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* admissionStatus(fastConfig);
            const sourcePath = yield* writeFakeLease(tempRoot, {
              pid: DEAD_PID,
              nonce: "observed-claim",
              originKey: "observed-claim-origin",
            });
            const lease = yield* fs.readFileString(sourcePath).pipe(Effect.flatMap(decodeLease));
            yield* fs.remove(sourcePath, { force: true });
            const claimPath = path.join(tempRoot.claims, "changed.reap.json");
            const observed = AdmissionLeaseReapClaim.make({
              schemaVersion: "yeet-admission-reap-claim/v1",
              _tag: "lease",
              sourcePath,
              nonce: lease.nonce,
              claimedAtMillis: 1,
              attemptJournal: "complete",
              admissionJournal: "complete",
              lease,
            });
            const changed = AdmissionLeaseReapClaim.make({ ...observed, nonce: "replacement-claim" });
            const observedText = `${yield* encodeAdmissionReapClaim(observed)}\n`;
            const changedText = `${yield* encodeAdmissionReapClaim(changed)}\n`;
            yield* fs.writeFileString(claimPath, observedText);
            const reads = yield* Ref.make(0);
            const changedClaimFileSystem = FileSystem.FileSystem.of({
              ...fs,
              readFileString: Effect.fn("QualitySchedulerTest.readFileString")(function* (target, encoding) {
                if (!Str.Equivalence(target, claimPath)) {
                  return yield* fs.readFileString(target, encoding);
                }
                return (yield* Ref.updateAndGet(reads, (count) => count + 1)) === 1 ? observedText : changedText;
              }),
            });

            const failure = yield* reapAdmissionState({ apply: true }).pipe(
              Effect.provideService(FileSystem.FileSystem, changedClaimFileSystem),
              Effect.flip
            );

            expect(failure.message).toContain("changed lifecycle identity");
            const exists190 = yield* fs.exists(claimPath);
            expect(exists190).toBe(true);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("distinguishes busy recovery records from records that vanished behind their locks", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            yield* admissionStatus(fastConfig);
            const claimPath = yield* writeLeaseReapClaim(tempRoot, "busy.reap.json", "busy-reap-claim", {
              attemptJournal: "complete",
              admissionJournal: "complete",
            });
            const claimLockPath = `${claimPath}.lock`;
            const claimLockToken = `${process.pid}:busy-reap-claim-lock`;
            const acquireJournalFileLock191 = yield* acquireJournalFileLock(claimLockPath, claimLockToken, 1);
            expect(acquireJournalFileLock191).toBe(true);

            const busyClaim = yield* reapAdmissionState({ apply: true }).pipe(Effect.flip);
            expect(busyClaim.message).toContain("outputs remain pending");
            const vanishedClaimFileSystem = fileSystemWithMissingExists(fs, claimPath);
            yield* reapAdmissionState({ apply: true }).pipe(
              Effect.provideService(FileSystem.FileSystem, vanishedClaimFileSystem)
            );
            yield* releaseAdmissionJournalLockForTesting(claimLockPath, claimLockToken);
            yield* fs.remove(claimPath, { force: true });

            const promotion = yield* writePromotionFixture(tempRoot, {
              keepLease: true,
              keepTicket: true,
              nonce: "busy-promotion",
              phase: "lease-published",
            });
            const promotionLockPath = `${promotion.promotionPath}.lock`;
            const promotionLockToken = `${process.pid}:busy-promotion-lock`;
            const acquireJournalFileLock192 = yield* acquireJournalFileLock(promotionLockPath, promotionLockToken, 1);
            expect(acquireJournalFileLock192).toBe(true);

            const busyPromotion = yield* reapAdmissionState({ apply: true }).pipe(Effect.flip);
            expect(busyPromotion.message).toContain("recovery remains pending");
            const vanishedPromotionFileSystem = fileSystemWithMissingExists(fs, promotion.promotionPath);
            yield* reapAdmissionState({ apply: true }).pipe(
              Effect.provideService(FileSystem.FileSystem, vanishedPromotionFileSystem)
            );
            yield* releaseAdmissionJournalLockForTesting(promotionLockPath, promotionLockToken);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.layer(TestClock.layer(), { timeout: "5 seconds" })((it) => {
      it.effect("observes promotion settlement after lock contention before reporting it busy", () =>
        Effect.gen(function* () {
          const gibRef = yield* Ref.make(50);
          {
            const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
            return yield* Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              yield* admissionStatus(fastConfig);
              const promotion = yield* writePromotionFixture(tempRoot, {
                keepLease: true,
                keepTicket: true,
                nonce: "settling-promotion",
                phase: "lease-published",
              });
              const promotionLockPath = `${promotion.promotionPath}.lock`;
              const promotionLockToken = `${process.pid}:settling-promotion-lock`;
              const acquireJournalFileLock193 = yield* acquireJournalFileLock(promotionLockPath, promotionLockToken, 1);
              expect(acquireJournalFileLock193).toBe(true);

              const recovery = yield* Effect.forkChild(reapAdmissionState({ apply: true }));
              yield* TestClock.adjust(Duration.millis(175));
              expect(recovery.pollUnsafe()).toBeUndefined();
              yield* fs.remove(promotion.promotionPath, { force: true });
              yield* releaseAdmissionJournalLockForTesting(promotionLockPath, promotionLockToken);
              yield* TestClock.adjust(Duration.millis(25));
              yield* Fiber.join(recovery);
            }).pipe(
              provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
              Effect.provideService(
                ConfigProvider.ConfigProvider,
                ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })
              ),
              Effect.provideService(MemoryStats, memoryStats(gibRef))
            );
          }
        })
      );
    });

    it.effect("leaves recovery records retryable when their locked reread is unavailable", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* admissionStatus(fastConfig);
            const claimPath = yield* writeLeaseReapClaim(tempRoot, "reread.reap.json", "reread-reap-claim", {
              attemptJournal: "complete",
              admissionJournal: "complete",
            });
            const unreadableClaimFileSystem = yield* fileSystemWithReadUnavailableAfterFirst(
              fs,
              claimPath,
              path.join(tempRoot.claims, "missing.reap.json")
            );

            yield* reapAdmissionState({ apply: true }).pipe(
              Effect.provideService(FileSystem.FileSystem, unreadableClaimFileSystem)
            );
            const exists194 = yield* fs.exists(claimPath);
            expect(exists194).toBe(true);
            yield* fs.remove(claimPath, { force: true });

            const promotion = yield* writePromotionFixture(tempRoot, {
              keepLease: true,
              keepTicket: true,
              nonce: "reread-promotion",
              phase: "lease-published",
            });
            const unreadablePromotionFileSystem = yield* fileSystemWithReadUnavailableAfterFirst(
              fs,
              promotion.promotionPath,
              path.join(tempRoot.promotions, "missing.promotion.json")
            );

            yield* reapAdmissionState({ apply: true }).pipe(
              Effect.provideService(FileSystem.FileSystem, unreadablePromotionFileSystem)
            );
            const exists195 = yield* fs.exists(promotion.promotionPath);
            expect(exists195).toBe(true);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("rejects a promotion whose nonce changes while awaiting its lock", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const promotion = yield* writePromotionFixture(tempRoot, {
              keepLease: true,
              keepTicket: true,
              nonce: "observed-promotion",
              phase: "lease-published",
            });
            const observedText = yield* fs.readFileString(promotion.promotionPath);
            const observed = yield* decodePromotionTransition(observedText);
            const changedText = `${yield* encodePromotionTransition(
              AdmissionPromotionTransition.make({ ...observed, nonce: "replacement-promotion" })
            )}\n`;
            yield* fs.writeFileString(promotion.promotionPath, observedText);
            const reads = yield* Ref.make(0);
            const changedPromotionFileSystem = FileSystem.FileSystem.of({
              ...fs,
              readFileString: Effect.fn("QualitySchedulerTest.readFileString")(function* (target, encoding) {
                if (!Str.Equivalence(target, promotion.promotionPath)) {
                  return yield* fs.readFileString(target, encoding);
                }
                return (yield* Ref.updateAndGet(reads, (count) => count + 1)) === 1 ? observedText : changedText;
              }),
            });

            const failure = yield* reapAdmissionState({ apply: true }).pipe(
              Effect.provideService(FileSystem.FileSystem, changedPromotionFileSystem),
              Effect.flip
            );

            expect(failure.message).toContain("changed nonce");
            const exists196 = yield* fs.exists(promotion.promotionPath);
            expect(exists196).toBe(true);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("recovers an overlapping promotion as one nonce lifecycle with idempotent publication", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const nonce = "promotion-crash-nonce";
            const binDirectory = path.join(path.dirname(path.dirname(tempRoot.root)), "bin");
            yield* fs.makeDirectory(binDirectory, { recursive: true });
            yield* writeExecutable(path.join(binDirectory, "systemctl"), "#!/bin/sh\nexit 0\n");
            const leasePath = yield* writeFakeLease(tempRoot, {
              pid: DEAD_PID,
              nonce,
              originKey: "promotion-crash-origin",
            });
            const ticketPath = yield* writeFakeTicket(tempRoot, {
              pid: DEAD_PID,
              nonce,
              originKey: "promotion-crash-origin",
            });
            const lease = yield* fs.readFileString(leasePath).pipe(Effect.flatMap(decodeLease));
            const ticket = yield* fs.readFileString(ticketPath).pipe(Effect.flatMap(decodeTicket));
            const promotionPath = path.join(tempRoot.promotions, `${nonce}.promotion.json`);
            const transition = AdmissionPromotionTransition.make({
              schemaVersion: "yeet-admission-promotion/v1",
              nonce,
              ticketPath,
              leasePath,
              ticket,
              lease,
              phase: "lease-published",
              createdAtMillis: lease.admittedAtMillis,
            });
            yield* fs.makeDirectory(tempRoot.promotions, { recursive: true, mode: 0o700 });
            yield* fs.writeFileString(promotionPath, `${yield* encodePromotionTransition(transition)}\n`);
            yield* setAdmissionEvictionProtocol("on");
            yield* appendAdmissionJournalEvent(
              tempRoot.root,
              AdmissionJournalAdmitted.make({
                schemaVersion: "yeet-admission-journal/v1",
                _tag: "admission-admitted",
                nonce,
                pid: ticket.pid,
                procStart: ticket.procStart,
                kind: ticket.kind,
                weightTokens: ticket.weightTokens,
                priority: ticket.priority,
                originKey: ticket.originKey,
                enqueuedAtMillis: ticket.enqueuedAtMillis,
                admittedAtMillis: lease.admittedAtMillis,
                attemptId: ticket.attemptId,
              })
            );

            yield* withPrependedPath(
              binDirectory,
              Effect.all([reapAdmissionState({ apply: true }), reapAdmissionState({ apply: true })], {
                concurrency: "unbounded",
              })
            );

            const events = yield* readJournalEvents(tempRoot.root);
            expect(A.filter(events, AdmissionJournalEvent.guards["admission-admitted"])).toHaveLength(1);
            expect(A.filter(events, AdmissionJournalEvent.guards["admission-lease-evicted"])).toHaveLength(1);
            expect(A.filter(events, AdmissionJournalEvent.guards["admission-ticket-evicted"])).toHaveLength(0);
            const listDirectory197 = yield* listDirectory(tempRoot.promotions);
            expect(listDirectory197).toHaveLength(0);
            const listDirectory198 = yield* listDirectory(tempRoot.queue);
            expect(listDirectory198).toHaveLength(0);
            const listDirectory199 = yield* listDirectory(tempRoot.leases);
            expect(listDirectory199).toHaveLength(0);
            const listDirectory200 = yield* listDirectory(tempRoot.claims);
            expect(listDirectory200).toHaveLength(0);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("finishes a prepared promotion when its lease is already published by a live owner", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const nonce = "prepared-live-promotion";
            const leasePath = yield* writeFakeLease(tempRoot, { nonce, originKey: "prepared-live-origin" });
            const ticketPath = yield* writeFakeTicket(tempRoot, { nonce, originKey: "prepared-live-origin" });
            const lease = yield* fs.readFileString(leasePath).pipe(Effect.flatMap(decodeLease));
            const ticket = yield* fs.readFileString(ticketPath).pipe(Effect.flatMap(decodeTicket));
            const promotionPath = path.join(tempRoot.promotions, `${nonce}.promotion.json`);
            yield* fs.makeDirectory(tempRoot.promotions, { recursive: true, mode: 0o700 });
            yield* fs.writeFileString(
              promotionPath,
              `${yield* encodePromotionTransition(
                AdmissionPromotionTransition.make({
                  schemaVersion: "yeet-admission-promotion/v1",
                  nonce,
                  ticketPath,
                  leasePath,
                  ticket,
                  lease,
                  phase: "prepared",
                  createdAtMillis: lease.admittedAtMillis,
                })
              )}\n`
            );

            yield* reapAdmissionState({ apply: true });

            const listDirectory201 = yield* listDirectory(tempRoot.promotions);
            expect(listDirectory201).toHaveLength(0);
            const listDirectory202 = yield* listDirectory(tempRoot.queue);
            expect(listDirectory202).toHaveLength(0);
            const listDirectory203 = yield* listDirectory(tempRoot.leases);
            expect(listDirectory203).toHaveLength(1);
            const readJournalEvents204 = yield* readJournalEvents(tempRoot.root);
            expect(A.filter(readJournalEvents204, AdmissionJournalEvent.guards["admission-admitted"])).toHaveLength(1);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("recovers prepared, ticket-removed, and already-journaled promotion phases", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const live = yield* writePromotionFixture(tempRoot, {
              keepLease: false,
              keepTicket: true,
              nonce: "prepared-live-without-lease",
              phase: "prepared",
            });
            const dead = yield* writePromotionFixture(tempRoot, {
              keepLease: false,
              keepTicket: true,
              nonce: "prepared-dead-without-lease",
              phase: "prepared",
              pid: DEAD_PID,
            });
            const removed = yield* writePromotionFixture(tempRoot, {
              keepLease: false,
              keepTicket: false,
              nonce: "ticket-removed-without-lease",
              phase: "ticket-removed",
            });
            const journaled = yield* writePromotionFixture(tempRoot, {
              keepLease: false,
              keepTicket: false,
              nonce: "already-journaled-without-lease",
              phase: "admission-journaled",
            });
            yield* setAdmissionEvictionProtocol("on");
            yield* appendAdmissionJournalEvent(
              tempRoot.root,
              AdmissionJournalAdmitted.make({
                schemaVersion: "yeet-admission-journal/v1",
                _tag: "admission-admitted",
                nonce: journaled.ticket.nonce,
                pid: journaled.ticket.pid,
                procStart: journaled.ticket.procStart,
                kind: journaled.ticket.kind,
                weightTokens: journaled.ticket.weightTokens,
                priority: journaled.ticket.priority,
                originKey: journaled.ticket.originKey,
                enqueuedAtMillis: journaled.ticket.enqueuedAtMillis,
                admittedAtMillis: journaled.lease.admittedAtMillis,
                attemptId: journaled.ticket.attemptId,
              })
            );

            yield* reapAdmissionState({ apply: true });

            const exists205 = yield* fs.exists(live.promotionPath);
            expect(exists205).toBe(true);
            const exists206 = yield* fs.exists(live.ticketPath);
            expect(exists206).toBe(true);
            const exists207 = yield* fs.exists(dead.promotionPath);
            expect(exists207).toBe(false);
            const exists208 = yield* fs.exists(dead.ticketPath);
            expect(exists208).toBe(false);
            const exists209 = yield* fs.exists(removed.promotionPath);
            expect(exists209).toBe(false);
            const exists210 = yield* fs.exists(journaled.promotionPath);
            expect(exists210).toBe(false);
            const events = yield* readJournalEvents(tempRoot.root);
            expect(A.filter(events, AdmissionJournalEvent.guards["admission-admitted"])).toHaveLength(2);
            expect(A.filter(events, AdmissionJournalEvent.guards["admission-ticket-evicted"])).toHaveLength(1);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("retains a promotion until its admission receipt can be published", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const promotion = yield* writePromotionFixture(tempRoot, {
              keepLease: false,
              keepTicket: false,
              nonce: "promotion-journal-retry",
              phase: "ticket-removed",
            });
            const journalPath = yield* admissionJournalPath(tempRoot.root);
            yield* fs.makeDirectory(journalPath);

            yield* reapAdmissionState({ apply: true });

            const exists211 = yield* fs.exists(promotion.promotionPath);
            expect(exists211).toBe(true);
            yield* fs.remove(journalPath, { recursive: true });
            yield* reapAdmissionState({ apply: true });
            const exists212 = yield* fs.exists(promotion.promotionPath);
            expect(exists212).toBe(false);
            const readJournalEvents213 = yield* readJournalEvents(tempRoot.root);
            expect(A.filter(readJournalEvents213, AdmissionJournalEvent.guards["admission-admitted"])).toHaveLength(1);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("coalesces legacy overlapping ticket and lease artifacts before terminal publication", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const nonce = "legacy-overlap-nonce";
            const binDirectory = path.join(path.dirname(path.dirname(tempRoot.root)), "bin");
            yield* fs.makeDirectory(binDirectory, { recursive: true });
            yield* writeExecutable(path.join(binDirectory, "systemctl"), "#!/bin/sh\nexit 0\n");
            yield* writeFakeLease(tempRoot, { pid: DEAD_PID, nonce, originKey: "legacy-overlap" });
            yield* writeFakeTicket(tempRoot, { pid: DEAD_PID, nonce, originKey: "legacy-overlap" });
            yield* setAdmissionEvictionProtocol("on");

            yield* withPrependedPath(binDirectory, reapAdmissionState({ apply: true }));

            const events = yield* readJournalEvents(tempRoot.root);
            expect(A.filter(events, AdmissionJournalEvent.guards["admission-lease-evicted"])).toHaveLength(1);
            expect(A.filter(events, AdmissionJournalEvent.guards["admission-ticket-evicted"])).toHaveLength(0);
            const listDirectory214 = yield* listDirectory(tempRoot.queue);
            expect(listDirectory214).toHaveLength(0);
            const listDirectory215 = yield* listDirectory(tempRoot.leases);
            expect(listDirectory215).toHaveLength(0);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("keeps a protocol-disabled eviction sink pending until one enabled pass acknowledges it", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const { binDirectory, checkoutRoot } = yield* writeProtocolDeferredLeaseFixture(tempRoot);
            const evictionJournal = AdmissionEvictionJournal.of({
              appendOnce: appendAdmissionEvictionJournalEvent,
            });
            const reap = Effect.fnUntraced(function* () {
              return yield* withPrependedPath(binDirectory, reapAdmissionState({ apply: true })).pipe(
                Effect.provideService(AdmissionEvictionJournal, evictionJournal)
              );
            });

            yield* reap();

            const listDirectory216 = yield* listDirectory(tempRoot.leases);
            expect(listDirectory216).toHaveLength(0);
            const first = yield* readOnlyReapClaim(tempRoot);
            expect(first.names).toHaveLength(1);
            expect(first.name).toMatch(/\.reap\.pending-protocol-off\.json$/u);
            expect(A.filter(first.names, Str.endsWith(".reap.json"))).toHaveLength(0);
            expect(first.claim.attemptJournal).toBe("complete");
            expect(first.claim.admissionJournal).toBe("pending-protocol-off");
            const readJournalEvents217 = yield* readJournalEvents(tempRoot.root);
            expect(readJournalEvents217).toHaveLength(0);
            const readAttemptJournalEvents218 = yield* readAttemptJournalEvents(checkoutRoot, "feat/protocol-deferred");
            expect(A.filter(readAttemptJournalEvents218, (event) => event._tag === "attempt-terminated")).toHaveLength(
              1
            );

            yield* reap();

            const second = yield* readOnlyReapClaim(tempRoot);
            expect(second.names).toStrictEqual(first.names);
            expect(second.claim.admissionJournal).toBe("pending-protocol-off");
            const readJournalEvents219 = yield* readJournalEvents(tempRoot.root);
            expect(readJournalEvents219).toHaveLength(0);

            yield* setAdmissionEvictionProtocol("on");
            yield* reap();

            const listDirectory220 = yield* listDirectory(tempRoot.claims);
            expect(listDirectory220).toHaveLength(0);
            const readJournalEvents221 = yield* readJournalEvents(tempRoot.root);
            expect(
              A.filter(readJournalEvents221, AdmissionJournalEvent.guards["admission-lease-evicted"])
            ).toHaveLength(1);
            const readAttemptJournalEvents222 = yield* readAttemptJournalEvents(checkoutRoot, "feat/protocol-deferred");
            expect(readAttemptJournalEvents222).toHaveLength(1);

            yield* reap();
            const readJournalEvents223 = yield* readJournalEvents(tempRoot.root);
            expect(
              A.filter(readJournalEvents223, AdmissionJournalEvent.guards["admission-lease-evicted"])
            ).toHaveLength(1);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("moves a legacy-visible claim behind the protocol-off reader fence", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            yield* admissionStatus(fastConfig);
            const legacyPath = yield* writeLeaseReapClaim(
              tempRoot,
              "legacy-visible.reap.json",
              "legacy-visible-claim",
              { attemptJournal: "pending", admissionJournal: "pending" }
            );

            yield* reapAdmissionState({ apply: true });

            const exists224 = yield* fs.exists(legacyPath);
            expect(exists224).toBe(false);
            const deferred = yield* readOnlyReapClaim(tempRoot);
            expect(deferred.name).toMatch(/\.reap\.pending-protocol-off\.json$/u);
            expect(deferred.claim.attemptJournal).toBe("complete");
            expect(deferred.claim.admissionJournal).toBe("pending-protocol-off");
            const readJournalEvents225 = yield* readJournalEvents(tempRoot.root);
            expect(readJournalEvents225).toHaveLength(0);

            yield* setAdmissionEvictionProtocol("on");
            yield* reapAdmissionState({ apply: true });

            const listDirectory226 = yield* listDirectory(tempRoot.claims);
            expect(listDirectory226).toHaveLength(0);
            const readJournalEvents227 = yield* readJournalEvents(tempRoot.root);
            expect(
              A.filter(readJournalEvents227, AdmissionJournalEvent.guards["admission-lease-evicted"])
            ).toHaveLength(1);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("retains and retries a dead-lease claim when its eviction receipt cannot be published", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const binDirectory = path.join(path.dirname(path.dirname(tempRoot.root)), "bin");
            const checkoutRoot = path.join(path.dirname(path.dirname(tempRoot.root)), "checkout");
            yield* fs.makeDirectory(binDirectory, { recursive: true });
            yield* fs.makeDirectory(checkoutRoot, { recursive: true });
            yield* writeExecutable(path.join(binDirectory, "systemctl"), "#!/bin/sh\nexit 0\n");
            yield* writeFakeLease(tempRoot, {
              pid: DEAD_PID,
              weightTokens: 5,
              originKey: "origin-dead-journal-failure",
              checkoutRoot,
              attemptId: O.some(JOURNALED_ATTEMPT_ID),
            });
            yield* setAdmissionEvictionProtocol("on");
            yield* fs.makeDirectory(path.join(tempRoot.root, "journal.ndjson"));

            const failure = yield* withPrependedPath(binDirectory, reapAdmissionState({ apply: true })).pipe(
              Effect.flip
            );

            expect(failure.message).toContain("Failed to read admission journal");
            const listDirectory228 = yield* listDirectory(tempRoot.leases);
            expect(listDirectory228).toHaveLength(0);
            const pendingClaims = yield* listDirectory(tempRoot.claims);
            expect(pendingClaims).toHaveLength(1);
            const pendingClaim = yield* fs
              .readFileString(path.join(tempRoot.claims, O.getOrThrow(A.head(pendingClaims))))
              .pipe(Effect.flatMap(decodeAdmissionReapClaim));
            expect(pendingClaim.attemptJournal).toBe("complete");
            expect(pendingClaim.admissionJournal).toBe("pending");
            yield* fs.remove(path.join(tempRoot.root, "journal.ndjson"), { force: true, recursive: true });
            yield* withPrependedPath(binDirectory, reapAdmissionState({ apply: true }));
            const listDirectory229 = yield* listDirectory(tempRoot.claims);
            expect(listDirectory229).toHaveLength(0);
            const readJournalEvents230 = yield* readJournalEvents(tempRoot.root);
            expect(
              A.filter(readJournalEvents230, AdmissionJournalEvent.guards["admission-lease-evicted"])
            ).toHaveLength(1);
            const attemptRows = yield* readAttemptJournalEvents(checkoutRoot, "feat/other");
            expect(A.filter(attemptRows, (event) => event._tag === "attempt-terminated")).toHaveLength(1);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("retains both pending sinks when attempt termination fails before admission eviction", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const binDirectory = path.join(path.dirname(path.dirname(tempRoot.root)), "bin");
            const checkoutRoot = path.join(path.dirname(path.dirname(tempRoot.root)), "checkout");
            yield* fs.makeDirectory(binDirectory, { recursive: true });
            yield* fs.makeDirectory(checkoutRoot, { recursive: true });
            yield* writeExecutable(path.join(binDirectory, "systemctl"), "#!/bin/sh\nexit 0\n");
            yield* writeFakeLease(tempRoot, {
              pid: DEAD_PID,
              originKey: "origin-attempt-sink-failure",
              checkoutRoot,
              attemptId: O.some(JOURNALED_ATTEMPT_ID),
            });
            const unavailableAttemptJournal = AdmissionAttemptTerminationJournal.of({
              appendOnce: Effect.fn("AdmissionAttemptTerminationJournal.appendOnce")(() =>
                Effect.fail(QualitySchedulerError.make({ message: "attempt termination sink unavailable" }))
              ),
            });
            yield* setAdmissionEvictionProtocol("on");

            const failure = yield* withPrependedPath(binDirectory, reapAdmissionState({ apply: true })).pipe(
              Effect.provideService(AdmissionAttemptTerminationJournal, unavailableAttemptJournal),
              Effect.flip
            );

            expect(failure.message).toContain("attempt termination sink unavailable");
            const listDirectory231 = yield* listDirectory(tempRoot.leases);
            expect(listDirectory231).toHaveLength(0);
            const pendingClaims = yield* listDirectory(tempRoot.claims);
            expect(pendingClaims).toHaveLength(1);
            const pendingClaim = yield* fs
              .readFileString(path.join(tempRoot.claims, O.getOrThrow(A.head(pendingClaims))))
              .pipe(Effect.flatMap(decodeAdmissionReapClaim));
            expect(pendingClaim.attemptJournal).toBe("pending");
            expect(pendingClaim.admissionJournal).toBe("pending");
            const readJournalEvents232 = yield* readJournalEvents(tempRoot.root);
            expect(readJournalEvents232).toHaveLength(0);

            yield* withPrependedPath(binDirectory, reapAdmissionState({ apply: true }));
            const listDirectory233 = yield* listDirectory(tempRoot.claims);
            expect(listDirectory233).toHaveLength(0);
            const readJournalEvents234 = yield* readJournalEvents(tempRoot.root);
            expect(
              A.filter(readJournalEvents234, AdmissionJournalEvent.guards["admission-lease-evicted"])
            ).toHaveLength(1);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("does not journal an eviction when the dead lease file cannot be removed", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const binDirectory = path.join(path.dirname(path.dirname(tempRoot.root)), "bin");
            const checkoutRoot = path.join(path.dirname(path.dirname(tempRoot.root)), "checkout");
            yield* fs.makeDirectory(binDirectory, { recursive: true });
            yield* fs.makeDirectory(checkoutRoot, { recursive: true });
            yield* writeExecutable(path.join(binDirectory, "systemctl"), "#!/bin/sh\nexit 0\n");
            const dead = yield* writeFakeLease(tempRoot, {
              pid: DEAD_PID,
              weightTokens: 5,
              originKey: "origin-dead-remove-failure",
              checkoutRoot,
              attemptId: O.some(JOURNALED_ATTEMPT_ID),
            });
            yield* setAdmissionEvictionProtocol("on");

            const failure = yield* Effect.acquireUseRelease(
              fs.chmod(tempRoot.leases, 0o500),
              () => withPrependedPath(binDirectory, reapAdmissionState({ apply: true })).pipe(Effect.flip),
              () => fs.chmod(tempRoot.leases, 0o700)
            );

            expect(failure.message).toContain("Failed to remove claimed admission state");
            const listDirectory235 = yield* listDirectory(tempRoot.leases);
            expect(listDirectory235).toStrictEqual([path.basename(dead)]);
            const listDirectory236 = yield* listDirectory(tempRoot.claims);
            expect(listDirectory236).toHaveLength(1);
            const readJournalEvents237 = yield* readJournalEvents(tempRoot.root);
            expect(readJournalEvents237).toHaveLength(0);
            yield* withPrependedPath(binDirectory, reapAdmissionState({ apply: true }));
            const listDirectory238 = yield* listDirectory(tempRoot.claims);
            expect(listDirectory238).toHaveLength(0);
            const listDirectory239 = yield* listDirectory(tempRoot.leases);
            expect(listDirectory239).toHaveLength(0);
            const readJournalEvents240 = yield* readJournalEvents(tempRoot.root);
            expect(
              A.filter(readJournalEvents240, AdmissionJournalEvent.guards["admission-lease-evicted"])
            ).toHaveLength(1);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    // Queue polling and subprocess telemetry observe the live filesystem and clock.
    it.effect("enriches active lease scopes with live memory and task telemetry", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const binDirectory = path.join(path.dirname(path.dirname(tempRoot.root)), "bin");
            yield* fs.makeDirectory(binDirectory, { recursive: true });
            yield* writeExecutable(
              path.join(binDirectory, "systemctl"),
              "#!/bin/sh\nprintf 'MemoryPeak=16384\\nTasksCurrent=7\\n'\n"
            );
            yield* writeFakeLease(tempRoot, {
              weightTokens: 10,
              runScope: RunScopeRecord.make({
                unitName: "agent-run-telemetry.scope",
                support: "active",
                attachedPid: process.pid,
                attachedAt: "2026-08-29T00:00:00.000Z",
              }),
            });

            const queued = yield* Effect.forkChild(
              withQualityAdmission(
                request({ originKey: "origin-telemetry-contender" }),
                noAdmissionOriginGate,
                Effect.void,
                fastConfig
              )
            );
            yield* Effect.repeat(listDirectory(tempRoot.queue), {
              until: A.isReadonlyArrayNonEmpty,
              schedule: Schedule.spaced(Duration.millis(10)),
            }).pipe(Effect.timeout(Duration.seconds(5)));

            const snapshot = yield* withPrependedPath(binDirectory, admissionStatus());
            expect(snapshot.leases[0]?.runScope).toMatchObject({
              memoryPeakBytes: 16_384,
              tasksCurrent: 7,
            });
            expect(snapshot.tickets).toHaveLength(1);
            yield* Fiber.interrupt(queued);
            yield* writeExecutable(path.join(binDirectory, "systemctl"), "#!/bin/sh\nexit 0\n");
            const unavailable = yield* withPrependedPath(binDirectory, admissionStatus(fastConfig));
            expect(unavailable.leases[0]?.runScope).not.toHaveProperty("memoryPeakBytes");
            expect(unavailable.leases[0]?.runScope).not.toHaveProperty("tasksCurrent");
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "1" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef, 128))
          );
        }
      }).pipe(TestClock.withLive)
    );

    // The reaper uses live time to age native lease heartbeats.
    it.effect.each(["agent-run-deadbeef.scope", "beep-proof-deadbeef.service"])(
      "stops a dead lease unit %s only when reap applies",
      (unitName) => {
        const exercise = Effect.fnUntraced(function* () {
          const gibRef = yield* Ref.make(50);
          {
            const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
            return yield* Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const runtimeDirectory = path.dirname(path.dirname(tempRoot.root));
              const binDirectory = path.join(runtimeDirectory, "bin");
              const capturePath = path.join(runtimeDirectory, "systemctl.argv");
              yield* fs.makeDirectory(binDirectory, { recursive: true });
              yield* writeExecutable(
                path.join(binDirectory, "systemctl"),
                `#!/bin/sh\nprintf '%s\\n' "$@" >> '${capturePath}'\nexit 0\n`
              );
              const dead = yield* writeFakeLease(tempRoot, {
                pid: DEAD_PID,
                weightTokens: 5,
                originKey: "origin-dead-scope",
                nonce: "deadbeef",
                runScope: RunScopeRecord.make({
                  unitName,
                  support: "active",
                  attachedPid: DEAD_PID,
                  attachedAt: "2026-08-29T00:00:00.000Z",
                }),
              });

              const verifyReap = Effect.fnUntraced(function* () {
                const dryRun = yield* reapAdmissionState({ apply: false });
                expect(dryRun.dead).toStrictEqual([dead]);
                const exists241 = yield* fs.exists(capturePath);
                expect(exists241).toBe(false);

                const applied = yield* reapAdmissionState({ apply: true });
                expect(applied.dead).toStrictEqual([dead]);
                const readFileString242 = yield* fs.readFileString(capturePath);
                expect(readFileString242).toBe(`--user\nstop\n${unitName}\n`);
              });
              yield* withPrependedPath(binDirectory, verifyReap());
            }).pipe(
              provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
              Effect.provideService(
                ConfigProvider.ConfigProvider,
                ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })
              ),
              Effect.provideService(MemoryStats, memoryStats(gibRef))
            );
          }
        });
        return exercise().pipe(TestClock.withLive);
      }
    );

    it.effect("stops the derived scope for a dead lease without a persisted record", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const runtimeDirectory = path.dirname(path.dirname(tempRoot.root));
            const binDirectory = path.join(runtimeDirectory, "bin");
            const capturePath = path.join(runtimeDirectory, "systemctl.argv");
            yield* fs.makeDirectory(binDirectory, { recursive: true });
            yield* writeExecutable(
              path.join(binDirectory, "systemctl"),
              `#!/bin/sh\nprintf '%s\\n' "$@" >> '${capturePath}'\nexit 0\n`
            );
            yield* writeFakeLease(tempRoot, {
              pid: DEAD_PID,
              weightTokens: 5,
              originKey: "origin-dead-unpersisted",
              nonce: "deadbeef",
            });

            yield* withPrependedPath(
              binDirectory,
              Effect.gen(function* () {
                yield* reapAdmissionState({ apply: true });
                const readFileString243 = yield* fs.readFileString(capturePath);
                expect(readFileString243).toBe("--user\nstop\nagent-run-deadbeef.scope\n");
              })
            );
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("retains a dead lease until its run scope stops successfully", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const runtimeDirectory = path.dirname(path.dirname(tempRoot.root));
            const binDirectory = path.join(runtimeDirectory, "bin");
            const systemctl = path.join(binDirectory, "systemctl");
            yield* fs.makeDirectory(binDirectory, { recursive: true });
            yield* writeExecutable(systemctl, "#!/bin/sh\nexit 1\n");
            const dead = yield* writeFakeLease(tempRoot, {
              pid: DEAD_PID,
              weightTokens: 5,
              originKey: "origin-dead-stop-retry",
              nonce: "dead-stop-retry",
              runScope: RunScopeRecord.make({
                unitName: "agent-run-dead-stop-retry.scope",
                support: "failed",
                attachedPid: DEAD_PID,
                attachedAt: "2026-08-29T00:00:00.000Z",
              }),
            });

            yield* withPrependedPath(
              binDirectory,
              Effect.gen(function* () {
                yield* reapAdmissionState({ apply: true });
                const exists244 = yield* fs.exists(dead);
                expect(exists244).toBe(true);

                yield* fs.remove(systemctl);
                yield* withProcessPath(
                  binDirectory,
                  Effect.gen(function* () {
                    yield* reapAdmissionState({ apply: true });
                    const exists245 = yield* fs.exists(dead);
                    expect(exists245).toBe(true);
                  })
                );

                yield* writeExecutable(systemctl, "#!/bin/sh\nexit 0\n");
                yield* reapAdmissionState({ apply: true });
                const exists246 = yield* fs.exists(dead);
                expect(exists246).toBe(false);
              })
            );
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("stops a deduplicated scope once and retains every associated lease on failure", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const runtimeDirectory = path.dirname(path.dirname(tempRoot.root));
            const binDirectory = path.join(runtimeDirectory, "bin");
            const capturePath = path.join(runtimeDirectory, "systemctl.argv");
            const systemctl = path.join(binDirectory, "systemctl");
            yield* fs.makeDirectory(binDirectory, { recursive: true });
            yield* writeExecutable(systemctl, `#!/bin/sh\nprintf '%s\n' "$@" >> '${capturePath}'\nexit 1\n`);
            const first = yield* writeFakeLease(tempRoot, {
              pid: DEAD_PID,
              originKey: "origin-dead-duplicate-first",
              nonce: "duplicate",
              weightTokens: 5,
            });
            const second = yield* writeFakeLease(tempRoot, {
              pid: DEAD_PID,
              originKey: "origin-dead-duplicate-second",
              nonce: "duplicate",
              weightTokens: 5,
            });

            yield* withPrependedPath(
              binDirectory,
              Effect.gen(function* () {
                yield* reapAdmissionState({ apply: true });
                const readFileString247 = yield* fs.readFileString(capturePath);
                expect(readFileString247).toBe(
                  "--user\nstop\nagent-run-duplicate.scope\n" +
                    "--user\nshow\nagent-run-duplicate.scope\n--property=LoadState\n--value\n"
                );
                const exists248 = yield* fs.exists(first);
                expect(exists248).toBe(true);
                const exists249 = yield* fs.exists(second);
                expect(exists249).toBe(true);
              })
            );
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("reaps disabled and unsupported scope records without invoking systemctl", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const runtimeDirectory = path.dirname(path.dirname(tempRoot.root));
            const binDirectory = path.join(runtimeDirectory, "bin");
            const capturePath = path.join(runtimeDirectory, "systemctl.argv");
            yield* fs.makeDirectory(binDirectory, { recursive: true });
            yield* writeExecutable(
              path.join(binDirectory, "systemctl"),
              `#!/bin/sh\nprintf '%s\n' "$@" >> '${capturePath}'\nexit 0\n`
            );
            const disabled = yield* writeFakeLease(tempRoot, {
              pid: DEAD_PID,
              originKey: "origin-dead-disabled",
              nonce: "disabled",
              runScope: RunScopeRecord.make({
                unitName: "agent-run-disabled.scope",
                support: "disabled",
                attachedPid: DEAD_PID,
                attachedAt: "2026-08-29T00:00:00.000Z",
              }),
              weightTokens: 5,
            });
            const unsupported = yield* writeFakeLease(tempRoot, {
              pid: DEAD_PID,
              originKey: "origin-dead-unsupported",
              nonce: "unsupported",
              runScope: RunScopeRecord.make({
                unitName: "agent-run-unsupported.scope",
                support: "unsupported",
                attachedPid: DEAD_PID,
                attachedAt: "2026-08-29T00:00:00.000Z",
              }),
              weightTokens: 5,
            });

            yield* withPrependedPath(
              binDirectory,
              Effect.gen(function* () {
                yield* reapAdmissionState({ apply: true });
                const exists250 = yield* fs.exists(capturePath);
                expect(exists250).toBe(false);
                const exists251 = yield* fs.exists(disabled);
                expect(exists251).toBe(false);
                const exists252 = yield* fs.exists(unsupported);
                expect(exists252).toBe(false);
              })
            );
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("reaps a dead lease when its transient scope was already collected", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const runtimeDirectory = path.dirname(path.dirname(tempRoot.root));
            const binDirectory = path.join(runtimeDirectory, "bin");
            yield* fs.makeDirectory(binDirectory, { recursive: true });
            yield* writeExecutable(
              path.join(binDirectory, "systemctl"),
              '#!/bin/sh\n[ "$2" = "stop" ] && exit 5\n[ "$2" = "show" ] && { printf "not-found\\n"; exit 0; }\nexit 1\n'
            );
            const dead = yield* writeFakeLease(tempRoot, {
              pid: DEAD_PID,
              originKey: "origin-dead-collected",
              nonce: "collected",
              weightTokens: 5,
            });

            yield* withPrependedPath(
              binDirectory,
              Effect.gen(function* () {
                yield* reapAdmissionState({ apply: true });
                const exists253 = yield* fs.exists(dead);
                expect(exists253).toBe(false);
              })
            );
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("never stops a scope represented by a live lease with the same nonce", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const runtimeDirectory = path.dirname(path.dirname(tempRoot.root));
            const binDirectory = path.join(runtimeDirectory, "bin");
            const capturePath = path.join(runtimeDirectory, "systemctl.argv");
            yield* fs.makeDirectory(binDirectory, { recursive: true });
            yield* writeExecutable(
              path.join(binDirectory, "systemctl"),
              `#!/bin/sh\nprintf '%s\n' "$@" >> '${capturePath}'\nexit 0\n`
            );
            const dead = yield* writeFakeLease(tempRoot, {
              pid: DEAD_PID,
              originKey: "origin-dead-collision",
              nonce: "shared-nonce",
              weightTokens: 5,
            });
            const live = yield* writeFakeLease(tempRoot, {
              originKey: "origin-live-collision",
              nonce: "shared-nonce",
              runScope: RunScopeRecord.make({
                unitName: "agent-run-shared-nonce.scope",
                support: "active",
                attachedPid: process.pid,
                attachedAt: "2026-08-29T00:00:00.000Z",
              }),
              weightTokens: 5,
            });

            yield* withPrependedPath(
              binDirectory,
              Effect.gen(function* () {
                yield* reapAdmissionState({ apply: true });
                const systemctlArguments = yield* fs
                  .readFileString(capturePath)
                  .pipe(Effect.orElseSucceed(() => Str.empty));
                expect(Str.includes("stop")(systemctlArguments)).toBe(false);
                const exists254 = yield* fs.exists(dead);
                expect(exists254).toBe(true);
                const exists255 = yield* fs.exists(live);
                expect(exists255).toBe(true);
              })
            );
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("never stops a recorded scope that does not match the dead lease nonce", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const runtimeDirectory = path.dirname(path.dirname(tempRoot.root));
            const binDirectory = path.join(runtimeDirectory, "bin");
            const capturePath = path.join(runtimeDirectory, "systemctl.argv");
            yield* fs.makeDirectory(binDirectory, { recursive: true });
            yield* writeExecutable(
              path.join(binDirectory, "systemctl"),
              `#!/bin/sh\nprintf '%s\n' "$@" >> '${capturePath}'\nexit 0\n`
            );
            const dead = yield* writeFakeLease(tempRoot, {
              pid: DEAD_PID,
              originKey: "origin-dead-mismatch",
              nonce: "dead",
              runScope: RunScopeRecord.make({
                unitName: "agent-run-live.scope",
                support: "active",
                attachedPid: DEAD_PID,
                attachedAt: "2026-08-29T00:00:00.000Z",
              }),
              weightTokens: 5,
            });

            yield* withPrependedPath(
              binDirectory,
              Effect.gen(function* () {
                yield* reapAdmissionState({ apply: true });
                const exists256 = yield* fs.exists(capturePath);
                expect(exists256).toBe(false);
                const exists257 = yield* fs.exists(dead);
                expect(exists257).toBe(true);
              })
            );
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("retains a legacy recorded scope when the lease has no nonce authority", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const runtimeDirectory = path.dirname(path.dirname(tempRoot.root));
            const binDirectory = path.join(runtimeDirectory, "bin");
            const capturePath = path.join(runtimeDirectory, "systemctl.argv");
            yield* fs.makeDirectory(binDirectory, { recursive: true });
            yield* writeExecutable(
              path.join(binDirectory, "systemctl"),
              `#!/bin/sh\nprintf '%s\n' "$@" >> '${capturePath}'\nexit 0\n`
            );
            const dead = yield* writeFakeLease(tempRoot, {
              pid: DEAD_PID,
              originKey: "origin-dead-legacy-recorded",
              nonce: "",
              runScope: RunScopeRecord.make({
                unitName: "agent-run-legacy-recorded.scope",
                support: "active",
                attachedPid: DEAD_PID,
                attachedAt: "2026-08-29T00:00:00.000Z",
              }),
              weightTokens: 5,
            });

            yield* withPrependedPath(
              binDirectory,
              Effect.gen(function* () {
                yield* reapAdmissionState({ apply: true });
                const exists258 = yield* fs.exists(capturePath);
                expect(exists258).toBe(false);
                const exists259 = yield* fs.exists(dead);
                expect(exists259).toBe(true);
              })
            );
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it("renders run-scope details on lease status lines", () => {
      const base = {
        schemaVersion: "yeet-admission-lease/v1" as const,
        pid: 4242,
        procStart: "1",
        kind: "full-proof" as const,
        weightTokens: 3,
        priority: "verify" as const,
        originKey: "origin-render",
        checkoutRoot: "/repo/render",
        branch: "feat/render",
        command: "bun run beep yeet verify",
        startedAt: "2026-08-30T00:00:00Z",
        admittedAtMillis: 0,
        heartbeatAtMillis: 0,
      };
      const snapshot = AdmissionSnapshot.make({
        capacityTokens: 10,
        activeTokens: 9,
        memAvailableGib: 64,
        hardFloorEngaged: false,
        leases: [
          YeetAdmissionLease.make({
            ...base,
            runScope: RunScopeRecord.make({
              unitName: "agent-run-peak.scope",
              support: "active",
              attachedPid: 4242,
              attachedAt: "2026-08-30T00:00:01Z",
              memoryPeakBytes: 4096,
            }),
          }),
          YeetAdmissionLease.make({
            ...base,
            pid: 4243,
            runScope: RunScopeRecord.make({
              unitName: "agent-run-nopeak.scope",
              support: "failed",
              attachedPid: 4243,
              attachedAt: "2026-08-30T00:00:01Z",
            }),
          }),
          YeetAdmissionLease.make({ ...base, pid: 4244 }),
        ],
        tickets: [],
        dead: [],
        quarantined: [],
      });

      const lines = renderAdmissionSnapshotLinesForTesting(snapshot, 0);
      expect(lines[0]).toBe("admission capacity: 9/10 tokens (MemAvailable 64.0 GiB)");
      expect(lines[1]).toContain(" scope=agent-run-peak.scope support=active peak=4096 bytes");
      expect(lines[2]).toContain(" scope=agent-run-nopeak.scope support=failed");
      expect(lines[2]).not.toContain("peak=");
      expect(lines[3]).not.toContain("scope=");
    });

    it("renders the quarantine as one summary line with count, oldest age and archive dir", () => {
      const nowMillis = 1_700_000_000_000;
      const root = "/run/user/1000/beep/admit";
      const quarantined = [
        `${root}/quarantine/a.lease.json.${nowMillis - 3 * 86_400_000 - 2 * 3_600_000}`,
        `${root}/quarantine/b.ticket.json.${nowMillis - 3_600_000}`,
        `${root}/leases/garbage.lease.json`,
      ];
      const snapshot = AdmissionSnapshot.make({
        capacityTokens: 10,
        activeTokens: 0,
        memAvailableGib: 64,
        hardFloorEngaged: false,
        leases: [],
        tickets: [],
        dead: [],
        quarantined,
      });
      const lines = renderAdmissionSnapshotLinesForTesting(snapshot, nowMillis);
      const quarantineLines = A.filter(lines, Str.includes("quarantined"));
      expect(quarantineLines).toStrictEqual([
        `- quarantined: 3 entries, oldest 3d 2h ago; archive ${root}/quarantine-archive (reap --apply archives entries older than 7d 0h; --json lists paths)`,
      ]);
      expect(lines).toHaveLength(2);
      expect(O.getOrNull(quarantinedAtMillisOf(quarantined[1] ?? ""))).toBe(nowMillis - 3_600_000);
      assertNone(quarantinedAtMillisOf(quarantined[2] ?? ""));
    });

    it("renders no quarantine line for an empty quarantine", () => {
      const snapshot = AdmissionSnapshot.make({
        capacityTokens: 10,
        activeTokens: 0,
        memAvailableGib: 64,
        hardFloorEngaged: false,
        leases: [],
        tickets: [],
        dead: [],
        quarantined: [],
      });
      expect(renderAdmissionSnapshotLinesForTesting(snapshot, 0)).toStrictEqual([
        "admission capacity: 0/10 tokens (MemAvailable 64.0 GiB)",
      ]);
    });

    it.effect("never stops a loaded scope merely because the lease scan did not see it", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const runtimeDirectory = path.dirname(path.dirname(tempRoot.root));
            const binDirectory = path.join(runtimeDirectory, "bin");
            const capturePath = path.join(runtimeDirectory, "systemctl.argv");
            yield* fs.makeDirectory(binDirectory, { recursive: true });
            yield* writeExecutable(
              path.join(binDirectory, "systemctl"),
              `#!/bin/sh\nprintf '%s\\n' "$@" >> '${capturePath}'\nprintf 'agent-run-racing.scope loaded active running\\n'\nexit 0\n`
            );

            yield* withPrependedPath(
              binDirectory,
              Effect.gen(function* () {
                yield* reapAdmissionState({ apply: true });
                const exists260 = yield* fs.exists(capturePath);
                expect(exists260).toBe(false);
              })
            );
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("skips a head ticket stuck on an externally held origin lock so later origins still admit", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            // Origin lock held by a process with no admission lease (e.g. a
            // sibling checkout on the previous Yeet release).
            const stuckGate = {
              tryAcquire: Effect.succeed(O.none<string>()),
              tryAcquireFallback: Effect.succeed(O.none<string>()),
              release: (_: string) => Effect.void,
            };
            const stuck = yield* Effect.forkChild(
              withQualityAdmission(
                request({ originKey: "origin-external", checkoutRoot: "/repo/external" }),
                stuckGate,
                Effect.succeed("never"),
                fastConfig
              )
            );
            yield* Effect.sleep("120 millis");
            expect(stuck.pollUnsafe()).toBeUndefined();
            const other = yield* withQualityAdmission(
              request({ originKey: "origin-elsewhere", checkoutRoot: "/repo/elsewhere" }),
              noAdmissionOriginGate,
              Effect.succeed("elsewhere"),
              fastConfig
            );
            expect(other).toBe("elsewhere");
            const listDirectory261 = yield* listDirectory(tempRoot.queue);
            expect(A.length(listDirectory261)).toBe(1);
            yield* Fiber.interrupt(stuck);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it("rolls back every lease outside the capacity-fitting admission prefix", () => {
      const lease = (pid: number, admittedAtMillis: number, weightTokens: number) =>
        YeetAdmissionLease.make({
          schemaVersion: "yeet-admission-lease/v1",
          pid,
          procStart: "1",
          kind: "merged-preview",
          weightTokens,
          priority: "verify",
          originKey: `origin-${pid}`,
          checkoutRoot: `/repo/${pid}`,
          branch: "feat/x",
          command: "bun run beep yeet verify",
          startedAt: `2026-08-27T00:00:0${pid}Z`,
          admittedAtMillis,
          heartbeatAtMillis: admittedAtMillis + 5000,
        });
      const first = lease(1, 100, 5);
      const second = lease(2, 200, 5);
      const third = lease(3, 300, 5);
      const state = {
        leases: [
          { path: "/a", lease: third },
          { path: "/b", lease: first },
          { path: "/c", lease: second },
        ],
        tickets: [],
        dead: [],
        deadLeases: [],
        deadTickets: [],
        quarantined: [],
      };
      // 5 + 5 + 5 against capacity 8: only the oldest admission fits the prefix.
      expect(isOvershootLoserForTesting(state, 8, first)).toBe(false);
      expect(isOvershootLoserForTesting(state, 8, second)).toBe(true);
      expect(isOvershootLoserForTesting(state, 8, third)).toBe(true);
      // Within capacity nothing rolls back.
      expect(isOvershootLoserForTesting(state, 15, third)).toBe(false);
      // A lease absent from the scan cannot be selected as the rollback loser.
      expect(isOvershootLoserForTesting(state, 8, lease(4, 400, 5))).toBe(false);
    });

    it.effect("fails closed when the admission state directory cannot be listed", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            // Materialize the directories, then make the queue unlistable.
            yield* withQualityAdmission(request(), noAdmissionOriginGate, Effect.void, fastConfig);
            yield* Effect.acquireUseRelease(
              fs.chmod(tempRoot.queue, 0o000),
              () =>
                Effect.gen(function* () {
                  const failure = yield* admissionStatus(fastConfig).pipe(Effect.flip);
                  expect(failure._tag).toBe("QualitySchedulerError");
                  expect(failure.message).toContain("Failed to list admission state");
                }),
              () => fs.chmod(tempRoot.queue, 0o700).pipe(Effect.orDie)
            );
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("releases the origin gate when lease staging fails after acquisition", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const releases = yield* Ref.make(0);
            const gate = {
              tryAcquire: Effect.succeedSome("origin-lease"),
              tryAcquireFallback: Effect.succeedSome("origin-lease"),
              release: (_: string) => Ref.update(releases, (count) => count + 1),
            };
            // Materialize the directories, then make the leases dir unwritable
            // so staging the lease fails after the gate has been acquired.
            yield* withQualityAdmission(request(), noAdmissionOriginGate, Effect.void, fastConfig);
            yield* Effect.acquireUseRelease(
              fs.chmod(tempRoot.leases, 0o500),
              () =>
                Effect.gen(function* () {
                  const failure = yield* withQualityAdmission(
                    request(),
                    gate,
                    Effect.succeed("never"),
                    fastConfig
                  ).pipe(Effect.flip);
                  expect(failure._tag).toBe("QualitySchedulerError");
                  const got262 = yield* Ref.get(releases);
                  expect(got262).toBe(1);
                }),
              () => fs.chmod(tempRoot.leases, 0o700).pipe(Effect.orDie)
            );
            const listDirectory263 = yield* listDirectory(tempRoot.queue);
            expect(A.length(listDirectory263)).toBe(0);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("does not journal withdrawal when a published lease awaits failed promotion cleanup", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const useRan = yield* Ref.make(false);
            const failedPromotionCleanup = FileSystem.FileSystem.of({
              ...fs,
              remove: Effect.fnUntraced(function* (target, options) {
                if (Str.endsWith(".ticket.json")(target) && options?.force === true) {
                  return yield* fs.remove(path.join(tempRoot.root, "missing-promotion-cleanup"));
                }
                return yield* fs.remove(target, options);
              }),
            });
            const failure = yield* withQualityAdmission(
              request(),
              noAdmissionOriginGate,
              Ref.set(useRan, true),
              fastConfig
            ).pipe(Effect.provideService(FileSystem.FileSystem, failedPromotionCleanup), Effect.flip);
            expect(failure._tag).toBe("QualitySchedulerError");
            const got264 = yield* Ref.get(useRan);
            expect(got264).toBe(false);
            const listDirectory265 = yield* listDirectory(tempRoot.queue);
            expect(listDirectory265).toHaveLength(0);
            const listDirectory266 = yield* listDirectory(tempRoot.leases);
            expect(listDirectory266).toHaveLength(1);
            const listDirectory267 = yield* listDirectory(tempRoot.promotions);
            expect(listDirectory267).toHaveLength(1);
            const readJournalEvents268 = yield* readJournalEvents(tempRoot.root);
            expect(A.map(readJournalEvents268, (event) => event._tag)).toStrictEqual(["admission-enqueued"]);
            yield* reapAdmissionState({ apply: true });
            const readJournalEvents269 = yield* readJournalEvents(tempRoot.root);
            expect(A.map(readJournalEvents269, (event) => event._tag)).toStrictEqual([
              "admission-enqueued",
              "admission-admitted",
            ]);
            const listDirectory270 = yield* listDirectory(tempRoot.promotions);
            expect(listDirectory270).toHaveLength(0);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("keeps persisted quarantine contents on the status surface", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* withQualityAdmission(request(), noAdmissionOriginGate, Effect.void, fastConfig);
            const parked = path.join(tempRoot.quarantine, "old.lease.json.123");
            yield* fs.writeFileString(parked, "{not json");
            const snapshot = yield* admissionStatus(fastConfig);
            expect(snapshot.quarantined).toContain(parked);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("archives aged quarantine entries in the reap pass and keeps young ones and live leases", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* withQualityAdmission(request(), noAdmissionOriginGate, Effect.void, fastConfig);
            const liveLease = yield* writeFakeLease(tempRoot, { weightTokens: 1, originKey: "origin-live" });
            const nowMillis = yield* Clock.currentTimeMillis;
            const youngName = `young.lease.json.${nowMillis - 60_000}`;
            const agedName = `aged.lease.json.${nowMillis - QUARANTINE_ARCHIVE_MIN_AGE_MILLIS - 60_000}`;
            yield* fs.writeFileString(path.join(tempRoot.quarantine, youngName), "{young");
            const agedTicketName = `aged.ticket.json.${nowMillis - QUARANTINE_ARCHIVE_MIN_AGE_MILLIS - 120_000}`;
            yield* fs.writeFileString(path.join(tempRoot.quarantine, agedName), "{aged");
            yield* fs.writeFileString(path.join(tempRoot.quarantine, agedTicketName), "{aged ticket");
            const archiveDirectory = path.join(tempRoot.root, QUARANTINE_ARCHIVE_DIRECTORY_NAME);

            // Status is read-only: it reports both entries and archives nothing.
            const before = yield* admissionStatus(fastConfig);
            expect(before.leases).toHaveLength(1);
            expect(A.map(before.quarantined, (entry) => path.basename(entry)).sort()).toStrictEqual(
              [agedName, agedTicketName, youngName].sort()
            );
            const archivedBefore = yield* listDirectory(archiveDirectory);
            expect(archivedBefore).toHaveLength(0);

            const after = yield* reapAdmissionState({ apply: true });
            const quarantineAfter = yield* listDirectory(tempRoot.quarantine);
            expect(quarantineAfter).toStrictEqual([youngName]);
            const archivedAfter = yield* listDirectory(archiveDirectory);
            expect([...archivedAfter].sort()).toStrictEqual([agedName, agedTicketName].sort());
            const archivedText = yield* fs.readFileString(path.join(archiveDirectory, agedName));
            expect(archivedText).toBe("{aged");
            expect(A.map(after.quarantined, (entry) => path.basename(entry))).toStrictEqual([youngName]);
            // Live leases are never touched by the archive.
            expect(after.leases).toHaveLength(A.length(before.leases));
            const liveLeaseKept = yield* fs.exists(liveLease);
            expect(liveLeaseKept).toBe(true);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("keeps aged quarantine entries in place when the archive cannot take them", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            yield* withQualityAdmission(request(), noAdmissionOriginGate, Effect.void, fastConfig);
            const agedName = "stuck.lease.json.1700000000000";
            const agedPath = path.join(tempRoot.quarantine, agedName);
            yield* fs.writeFileString(agedPath, "{stuck");
            const archiveDirectory = path.join(tempRoot.root, QUARANTINE_ARCHIVE_DIRECTORY_NAME);

            // A live holder of the archive lock defers the archive to a later reap.
            const lockPath = path.join(tempRoot.claims, "quarantine-archive.lock");
            const procStart = yield* ownProcStart();
            const liveGeneration = yield* encodeJournalLockGeneration(
              AdmissionJournalLockGeneration.make({
                schemaVersion: "yeet-admission-journal-lock/v1",
                pid: process.pid,
                procStart,
                ownerToken: `${process.pid}:quarantine-archive-holder`,
              })
            );
            yield* fs.writeFileString(lockPath, liveGeneration);
            yield* reapAdmissionState({ apply: true });
            const keptWhileLocked = yield* fs.exists(agedPath);
            expect(keptWhileLocked).toBe(true);
            const archiveWhileLocked = yield* fs.exists(archiveDirectory);
            expect(archiveWhileLocked).toBe(false);
            yield* fs.remove(lockPath, { force: true });

            // An archive path that cannot become a directory archives nothing.
            yield* fs.writeFileString(archiveDirectory, "not a directory");
            yield* reapAdmissionState({ apply: true });
            const keptWithoutArchive = yield* fs.exists(agedPath);
            expect(keptWithoutArchive).toBe(true);
            yield* fs.remove(archiveDirectory, { force: true });

            // An existing archived copy is never overwritten.
            yield* fs.makeDirectory(archiveDirectory, { recursive: true, mode: 0o700 });
            yield* fs.writeFileString(path.join(archiveDirectory, agedName), "{earlier copy");
            yield* reapAdmissionState({ apply: true });
            const keptOnCollision = yield* fs.readFileString(agedPath);
            expect(keptOnCollision).toBe("{stuck");
            const earlierCopy = yield* fs.readFileString(path.join(archiveDirectory, agedName));
            expect(earlierCopy).toBe("{earlier copy");
            yield* fs.remove(path.join(archiveDirectory, agedName), { force: true });

            // A failed move leaves the entry in quarantine.
            yield* fs.chmod(archiveDirectory, 0o500);
            yield* reapAdmissionState({ apply: true }).pipe(
              Effect.ensuring(fs.chmod(archiveDirectory, 0o700).pipe(Effect.ignore))
            );
            const keptOnFailedMove = yield* fs.exists(agedPath);
            expect(keptOnFailedMove).toBe(true);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("refuses an admission root that is not private before reading or archiving it", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            yield* withQualityAdmission(request(), noAdmissionOriginGate, Effect.void, fastConfig);
            yield* fs.chmod(tempRoot.root, 0o755);
            const failure = yield* reapAdmissionState({ apply: true }).pipe(
              Effect.flip,
              Effect.ensuring(fs.chmod(tempRoot.root, 0o700).pipe(Effect.ignore))
            );
            expect(failure.message).toContain("has mode 755; expected 0700");
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("keeps waiting behind a live lease with a fresh heartbeat until it is released", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            // A live owner with a fresh heartbeat is reported without the suspect marker.
            const nowMillis = yield* Clock.currentTimeMillis;
            const heldLease = yield* writeFakeLease(tempRoot, {
              weightTokens: 9,
              originKey: "origin-fresh",
              heartbeatAtMillis: nowMillis + 60_000,
            });
            const fiber = yield* Effect.forkChild(
              withQualityAdmission(request(), noAdmissionOriginGate, Effect.succeed("ran"), fastConfig)
            );
            // Wait for the first 0.4 s progress report, which names the owner. It is polled (every 10 ms, at
            // most 300 times) rather than read after a fixed 600 ms a loaded host can outrun.
            const holderLines = yield* TestConsole.logLines.pipe(
              Effect.map((lines) => A.filter(A.map(lines, String), Str.includes("holders: pid"))),
              Effect.repeat({ schedule: Schedule.spaced("10 millis"), times: 300, until: A.isReadonlyArrayNonEmpty })
            );
            expect(fiber.pollUnsafe()).toBeUndefined();
            expect(A.some(holderLines, Str.includes("@ feat/other"))).toBe(true);
            expect(A.some(holderLines, Str.includes("[suspect: heartbeat stale]"))).toBe(false);
            const heldLeaseKept = yield* fs.exists(heldLease);
            expect(heldLeaseKept).toBe(true);
            yield* fs.remove(heldLease, { force: true });
            const result = yield* Fiber.join(fiber);
            expect(result).toBe("ran");
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make), TestClock.withLive)
    );

    it.effect("restores an archived lease into leases/ with the quarantine suffix stripped", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            // Hold the admission until its first 20 ms heartbeat has landed, then read the lease it holds.
            // The heartbeat stamps the clock after a full interval, so it is always later than the
            // admission; what a fixed 80 ms wait raced was a loaded host running that first heartbeat at
            // all. Polling (every 10 ms, at most 300 times) waits for it instead.
            const readHeldLease = Effect.gen(function* () {
              const leaseNames = yield* listDirectory(tempRoot.leases);
              const leaseName = O.getOrThrow(A.head(A.filter(leaseNames, Str.endsWith(".json"))));
              const leaseText = yield* fs.readFileString(path.join(tempRoot.leases, leaseName));
              return yield* decodeLease(leaseText);
            });
            const heldLease = yield* withQualityAdmission(
              request(),
              noAdmissionOriginGate,
              readHeldLease.pipe(
                Effect.repeat({
                  schedule: Schedule.spaced("10 millis"),
                  times: 300,
                  until: (lease) => lease.heartbeatAtMillis > lease.admittedAtMillis,
                })
              ),
              fastConfig
            );
            expect(heldLease.heartbeatAtMillis).toBeGreaterThan(heldLease.admittedAtMillis);

            const archiveDirectory = path.join(tempRoot.root, QUARANTINE_ARCHIVE_DIRECTORY_NAME);
            // A lease that was quarantined once, then repaired by hand while archived.
            const liveLeasePath = yield* writeFakeLease(tempRoot, { weightTokens: 1, originKey: "origin-restored" });
            const leaseName = path.basename(liveLeasePath);
            const quarantinedName = `${leaseName}.1700000000000`;
            yield* fs.rename(liveLeasePath, path.join(tempRoot.quarantine, quarantinedName));
            const leaseBytes = yield* fs.readFileString(path.join(tempRoot.quarantine, quarantinedName));
            yield* reapAdmissionState({ apply: true });
            const archivedOnce = yield* listDirectory(archiveDirectory);
            expect(archivedOnce).toStrictEqual([quarantinedName]);

            // Moving it back into quarantine/ keeps the aged suffix, so the next reap archives it again.
            yield* fs.rename(
              path.join(archiveDirectory, quarantinedName),
              path.join(tempRoot.quarantine, quarantinedName)
            );
            yield* reapAdmissionState({ apply: true });
            const quarantineAfterMoveBack = yield* listDirectory(tempRoot.quarantine);
            expect(quarantineAfterMoveBack).toStrictEqual([]);
            const archivedAgain = yield* listDirectory(archiveDirectory);
            expect(archivedAgain).toStrictEqual([quarantinedName]);

            // Restore: move into leases/ under the original name; a second reap leaves it live.
            yield* fs.rename(path.join(archiveDirectory, quarantinedName), path.join(tempRoot.leases, leaseName));
            const afterRestore = yield* reapAdmissionState({ apply: true });
            const restoredBytes = yield* fs.readFileString(path.join(tempRoot.leases, leaseName));
            expect(restoredBytes).toBe(leaseBytes);
            const archivedAfterRestore = yield* listDirectory(archiveDirectory);
            expect(archivedAfterRestore).toStrictEqual([]);
            expect(A.map(afterRestore.leases, (lease) => lease.originKey)).toStrictEqual(["origin-restored"]);
            expect(afterRestore.quarantined).toStrictEqual([]);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("bypasses weighted admission when the hard floor is unattainable", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(14);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            // 18 GiB total clears one slot numerically but can never hold the
            // 15 GiB floor plus a 5 GiB slot of available memory.
            const result = yield* withQualityAdmission(
              request(),
              noAdmissionOriginGate,
              Effect.succeed("ran"),
              fastConfig
            );
            expect(result).toBe("ran");
            const listDirectory271 = yield* listDirectory(tempRoot.queue);
            expect(A.length(listDirectory271)).toBe(0);
            const listDirectory272 = yield* listDirectory(tempRoot.leases);
            expect(A.length(listDirectory272)).toBe(0);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef, 18))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("bypasses weighted admission on machines below the scheduling envelope", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(6);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const releases = yield* Ref.make(0);
            const gate = {
              tryAcquire: Effect.succeedSome("origin-lease"),
              tryAcquireFallback: Effect.succeedSome("origin-lease"),
              release: (_: string) => Ref.update(releases, (count) => count + 1),
            };
            const result = yield* withQualityAdmission(request(), gate, Effect.succeed("ran"), fastConfig);
            expect(result).toBe("ran");
            const got273 = yield* Ref.get(releases);
            expect(got273).toBe(1);
            // No ticket or lease bookkeeping happens below the envelope.
            const listDirectory274 = yield* listDirectory(tempRoot.queue);
            expect(A.length(listDirectory274)).toBe(0);
            const listDirectory275 = yield* listDirectory(tempRoot.leases);
            expect(A.length(listDirectory275)).toBe(0);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef, 8))
          );
        }
      }).pipe(TestClock.withLive)
    );

    // A 7 GiB slice on a 15 GiB host: the worker compute profile (D4).
    const workerMemoryStats = MemoryStats.of({
      availableGib: Effect.succeed(6),
      totalGib: Effect.succeed(15),
      ceilingGib: Effect.succeed(7),
    });
    const countingOriginGate = (releases: Ref.Ref<number>) => ({
      tryAcquire: Effect.succeedSome("origin-lease"),
      tryAcquireFallback: Effect.succeedSome("origin-lease"),
      release: (_: string) => Ref.update(releases, (count) => count + 1),
    });

    it.effect("refuses a hosted-only gate on a worker compute profile and names the push commands", () =>
      Effect.gen(function* () {
        const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
        return yield* Effect.gen(function* () {
          const ran = yield* Ref.make(false);
          const error = yield* Effect.flip(
            withQualityAdmission(
              request({ gateRoute: O.some("check") }),
              noAdmissionOriginGate,
              Ref.set(ran, true),
              fastConfig
            )
          );
          expect(error.reason).toBe("compute-profile-refusal");
          expect(error.refusal?._tag).toBe("ComputeProfileRefusal");
          expect(error.refusal?.gate).toBe("check");
          expect(error.refusal?.ceilingGib).toBe(7);
          expect(error.refusal?.envelopeGib).toBe(20);
          expect(error.message).toContain(
            "bun run beep push, then bun run beep pr open --title <title> --body-file <md>"
          );
          const ranValue = yield* Ref.get(ran);
          expect(ranValue).toBe(false);
          const queued = yield* listDirectory(tempRoot.queue);
          expect(A.length(queued)).toBe(0);
          // The worker never queues, so the refusal is the admission fact it leaves.
          const journal = yield* readJournalEvents(tempRoot.root);
          expect(routedRows(journal)).toEqual([["check", "refusal", "worker", false, "bun run beep yeet verify"]]);
        }).pipe(
          provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
          Effect.provideService(MemoryStats, workerMemoryStats)
        );
      }).pipe(TestClock.withLive)
    );

    it.effect("runs a hosted-only gate on worker with forceLocal, logs it and journals the bypass", () =>
      Effect.gen(function* () {
        const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
        const testConsole = yield* TestConsole.make;
        const logLines: Array<string> = [];
        return yield* Effect.gen(function* () {
          const releases = yield* Ref.make(0);
          const result = yield* withQualityAdmission(
            request({ gateRoute: O.some("check"), forceLocal: true }),
            countingOriginGate(releases),
            Effect.succeed("ran"),
            fastConfig
          );
          expect(result).toBe("ran");
          const released = yield* Ref.get(releases);
          expect(released).toBe(1);
          expect(A.some(logLines, Str.includes("compute-profile=worker force-local=true"))).toBe(true);
          const journal = yield* readJournalEvents(tempRoot.root);
          expect(routedRows(journal)).toEqual([["check", "bypass", "worker", true, "bun run beep yeet verify"]]);
        }).pipe(
          provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
          Effect.provideService(MemoryStats, workerMemoryStats),
          Effect.provideService(Console.Console, {
            ...testConsole,
            log: (...args: ReadonlyArray<unknown>) => {
              logLines.push(A.join(A.map(args, String), " "));
            },
          })
        );
      }).pipe(TestClock.withLive)
    );

    it.effect("runs a local gate on worker through the origin gate", () =>
      Effect.gen(function* () {
        const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
        return yield* Effect.gen(function* () {
          const releases = yield* Ref.make(0);
          const result = yield* withQualityAdmission(
            request({ gateRoute: O.some("lint") }),
            countingOriginGate(releases),
            Effect.succeed("ran"),
            fastConfig
          );
          expect(result).toBe("ran");
          const released = yield* Ref.get(releases);
          expect(released).toBe(1);
          const leases = yield* listDirectory(tempRoot.leases);
          expect(A.length(leases)).toBe(0);
        }).pipe(
          provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
          Effect.provideService(MemoryStats, workerMemoryStats)
        );
      }).pipe(TestClock.withLive)
    );

    it.effect("runs a hosted-only gate on worker under the hosted posture without refusing", () =>
      Effect.gen(function* () {
        const { runtimeDir } = yield* admissionTemporaryRoot;
        return yield* Effect.gen(function* () {
          const releases = yield* Ref.make(0);
          const result = yield* withQualityAdmission(
            request({ gateRoute: O.some("check"), envProfile: O.some("hosted") }),
            countingOriginGate(releases),
            Effect.succeed("ran"),
            fastConfig
          );
          expect(result).toBe("ran");
          const released = yield* Ref.get(releases);
          expect(released).toBe(1);
        }).pipe(
          provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
          Effect.provideService(MemoryStats, workerMemoryStats)
        );
      }).pipe(TestClock.withLive)
    );

    it.effect("fails admission with a scheduler error when the compute-profile override is invalid", () =>
      Effect.gen(function* () {
        const { runtimeDir } = yield* admissionTemporaryRoot;
        return yield* Effect.gen(function* () {
          const error = yield* Effect.flip(
            withQualityAdmission(request(), noAdmissionOriginGate, Effect.succeed("ran"), fastConfig)
          );
          expect(error._tag).toBe("QualitySchedulerError");
          expect(error.message).toContain("BEEP_COMPUTE_PROFILE");
        }).pipe(
          provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
          Effect.provideService(
            ConfigProvider.ConfigProvider,
            ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0", BEEP_COMPUTE_PROFILE: "bogus" })
          ),
          Effect.provideService(MemoryStats, workerMemoryStats)
        );
      }).pipe(TestClock.withLive)
    );

    it.effect("runs a local gate on worker with the default admission config", () =>
      Effect.gen(function* () {
        const { runtimeDir } = yield* admissionTemporaryRoot;
        return yield* Effect.gen(function* () {
          const releases = yield* Ref.make(0);
          const result = yield* withQualityAdmission(
            request({ gateRoute: O.some("lint") }),
            countingOriginGate(releases),
            Effect.succeed("ran")
          );
          expect(result).toBe("ran");
          const released = yield* Ref.get(releases);
          expect(released).toBe(1);
        }).pipe(
          provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
          Effect.provideService(MemoryStats, workerMemoryStats)
        );
      }).pipe(TestClock.withLive)
    );

    it.effect(
      "falls back to the origin gate on a workstation whose reserve leaves no token, polling until it grants",
      () =>
        Effect.gen(function* () {
          const gibRef = yield* Ref.make(50);
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const attempts = yield* Ref.make(0);
            const releases = yield* Ref.make(0);
            const pollingGate = {
              tryAcquire: Effect.succeedSome("origin-lease"),
              tryAcquireFallback: Ref.updateAndGet(attempts, (count) => count + 1).pipe(
                Effect.map((count) => (count < 2 ? O.none<string>() : O.some("origin-lease")))
              ),
              release: (_: string) => Ref.update(releases, (count) => count + 1),
            };
            const result = yield* withQualityAdmission(
              request(),
              pollingGate,
              Effect.succeed("ran"),
              AdmissionConfig.make({ ...fastConfig, reserveGib: 1_000 })
            );
            expect(result).toBe("ran");
            const attempted = yield* Ref.get(attempts);
            expect(attempted).toBe(2);
            const released = yield* Ref.get(releases);
            expect(released).toBe(1);
            const queued = yield* listDirectory(tempRoot.queue);
            expect(A.length(queued)).toBe(0);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }).pipe(TestClock.withLive)
    );

    it.effect("skips empty and unreadable queue entries and an unreadable promotion transition while admitting", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
        return yield* Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* fs.makeDirectory(tempRoot.queue, { recursive: true, mode: 0o700 });
          yield* fs.makeDirectory(tempRoot.promotions, { recursive: true, mode: 0o700 });
          yield* fs.writeFileString(path.join(tempRoot.queue, "empty.ticket.json"), "");
          yield* fs.makeDirectory(path.join(tempRoot.queue, "unreadable.ticket.json"), { mode: 0o700 });
          yield* fs.makeDirectory(path.join(tempRoot.promotions, "unreadable.promotion.json"), { mode: 0o700 });
          const result = yield* withQualityAdmission(
            request(),
            noAdmissionOriginGate,
            Effect.succeed("ran"),
            fastConfig
          );
          expect(result).toBe("ran");
        }).pipe(
          provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
          Effect.provideService(MemoryStats, memoryStats(gibRef))
        );
      }).pipe(TestClock.withLive)
    );

    const GIB = 1024 * 1024 * 1024;
    const readMemoryStats = Effect.fn("readMemoryStats")(function* (
      constrained: number | undefined,
      total: number,
      resident: number
    ) {
      const services = yield* Layer.build(
        memoryStatsLayerFor({
          constrainedMemoryBytes: () => constrained,
          totalMemoryBytes: () => total,
          residentBytes: () => resident,
        })
      );
      const stats = Context.get(services, MemoryStats);
      return {
        available: yield* stats.availableGib,
        ceiling: yield* stats.ceilingGib,
        total: yield* stats.totalGib,
      };
    });

    it.effect("checks the prospective destination without moving queued work and reuses adoption after rollback", () =>
      Effect.gen(function* () {
        const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const bin = path.join(runtimeDir, "bin");
        const unit = path.join(bin, "unit");
        const starts = path.join(bin, "starts");
        yield* fs.makeDirectory(bin);
        yield* writeExecutable(
          path.join(bin, "busctl"),
          `#!/bin/sh\nnext=0\nfor arg do\n [ "$next" = 1 ] && { printf '%s' "$arg" > '${unit}'; printf 'start\\n' >> '${starts}'; next=0; }\n [ "$arg" = 'ssa(sv)a(sa(sv))' ] && next=1\ndone\nfor arg do\n if [ "$arg" = GetUnitByPID ] && [ -f '${unit}' ]; then printf 'o "/org/freedesktop/systemd1/unit/%s"\\n' "$(sed 's/-/_2d/g; s/\\./_2e/g' '${unit}')"; fi\ndone\nexit 0\n`
        );
        yield* writeExecutable(path.join(bin, "systemctl"), "#!/bin/sh\nprintf '/execution\\n'\n");
        const waiting = yield* Deferred.make<void>();
        const allow = yield* Ref.make(false);
        const postchecks = yield* Ref.make(0);
        const stats = MemoryStats.of({
          availableGib: Effect.succeed(32),
          totalGib: Effect.succeed(128),
          ceilingGib: Effect.succeed(128),
          reservationCapacity: Effect.fn("MemoryStats.reservationCapacity")(function* (
            _leases,
            _config,
            destination = O.none()
          ) {
            if (O.isSome(destination)) {
              expect(destination.value).toBe("/execution");
              if (!(yield* Ref.get(allow))) {
                const reading1 = yield* fs.exists(unit).pipe(Effect.orDie);
                expect(reading1).toBe(false);
                yield* Deferred.succeed(waiting, undefined);
                return 0;
              }
              return 10;
            }
            const reading2 = yield* fs.exists(unit).pipe(Effect.orDie);
            expect(reading2).toBe(true);
            const count = yield* Ref.updateAndGet(postchecks, Num.increment);
            return count === 1 ? 0 : 10;
          }),
        });
        yield* withPrependedPath(
          bin,
          Effect.gen(function* () {
            const fiber = yield* Effect.forkChild(
              withQualityAdmission(request(), noAdmissionOriginGate, Effect.succeed("ran"), fastConfig)
            );
            yield* Deferred.await(waiting);
            const reading3 = yield* fs.exists(unit).pipe(Effect.orDie);
            expect(reading3).toBe(false);
            yield* Ref.set(allow, true);
            const reading4 = yield* Fiber.join(fiber);
            expect(reading4).toBe("ran");
            const reading5 = yield* Ref.get(postchecks);
            expect(reading5).toBe(2);
            const reading6 = yield* fs.readFileString(starts);
            expect(reading6).toBe("start\n");
            const reading7 = yield* listDirectory(tempRoot.leases);
            expect(A.length(reading7)).toBe(0);
            const reading8 = yield* listDirectory(tempRoot.queue);
            expect(A.length(reading8)).toBe(0);
          })
        ).pipe(
          provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "1" })),
          Effect.provideService(MemoryStats, stats)
        );
      }).pipe(TestClock.withLive)
    );

    it.effect("reports status capacity from the reservations of the live leases", () =>
      Effect.gen(function* () {
        const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
        const fs = yield* FileSystem.FileSystem;
        const reserved = yield* Ref.make(A.empty<number>());
        const stats = MemoryStats.of({
          availableGib: Effect.succeed(1),
          totalGib: Effect.succeed(128),
          ceilingGib: Effect.succeed(128),
          reservationCapacity: Effect.fn("MemoryStats.reservationCapacity")(function* (leases) {
            yield* Ref.set(
              reserved,
              A.map(leases, (lease) => lease.weightTokens)
            );
            return 10;
          }),
        });
        const snapshot = yield* withQualityAdmission(
          request(),
          noAdmissionOriginGate,
          admissionStatus(fastConfig),
          fastConfig
        ).pipe(
          provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
          Effect.provideService(MemoryStats, stats)
        );
        expect(snapshot.capacityTokens).toBe(10);
        expect(snapshot.activeTokens).toBe(3);
        expect(snapshot.leases).toHaveLength(1);
        const identity = yield* processStartIdentityForPid(process.pid);
        identity.pipe(O.isSome, assertTrue);
        const procStart = yield* Effect.fromOption(identity).pipe(Effect.orDie);
        assertSome(A.head(snapshot.leases).pipe(O.map((lease) => lease.procStart)), procStart);
        const remainingLeases = yield* fs.readDirectory(tempRoot.leases);
        const remainingTickets = yield* fs.readDirectory(tempRoot.queue);
        expect(remainingLeases).toEqual([]);
        expect(remainingTickets).toEqual([]);
        const weights = yield* Ref.get(reserved);
        expect(weights).toEqual([request().weightTokens]);
      }).pipe(TestClock.withLive)
    );

    it.effect("keeps failed adoption on the caller budget and cleans a cancelled retry", () =>
      Effect.gen(function* () {
        const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const bin = path.join(runtimeDir, "bin");
        yield* fs.makeDirectory(bin);
        yield* writeExecutable(
          path.join(bin, "busctl"),
          '#!/bin/sh\nfor arg do [ "$arg" = StartTransientUnit ] && exit 23; done\nexit 0\n'
        );
        yield* writeExecutable(path.join(bin, "systemctl"), "#!/bin/sh\nprintf '/execution\\n'\n");
        const retried = yield* Deferred.make<void>();
        const calls = yield* Ref.make(0);
        const releases = yield* Ref.make(0);
        const used = yield* Ref.make(false);
        const stats = MemoryStats.of({
          availableGib: Effect.succeed(32),
          totalGib: Effect.succeed(128),
          ceilingGib: Effect.succeed(128),
          reservationCapacity: Effect.fn("MemoryStats.reservationCapacity")(function* (
            _leases,
            _config,
            destination = O.none()
          ) {
            const count = yield* Ref.updateAndGet(calls, Num.increment);
            if (count === 1) {
              assertSome(destination, "/execution");
              return 10;
            }
            assertNone(destination);
            if (count === 2) return 4;
            yield* Deferred.succeed(retried, undefined);
            return 0;
          }),
        });
        yield* withPrependedPath(
          bin,
          Effect.gen(function* () {
            yield* writeFakeLease(tempRoot, {});
            const gate = {
              tryAcquire: Effect.succeedSome("origin"),
              tryAcquireFallback: Effect.succeedSome("origin"),
              release: () => Ref.update(releases, Num.increment),
            };
            const fiber = yield* Effect.forkChild(
              withQualityAdmission(request(), gate, Ref.set(used, true), fastConfig)
            );
            yield* Deferred.await(retried);
            const reading9 = yield* Ref.get(used);
            expect(reading9).toBe(false);
            const reading10 = yield* Ref.get(releases);
            expect(reading10).toBe(1);
            yield* Fiber.interrupt(fiber);
            const reading11 = yield* listDirectory(tempRoot.leases);
            expect(A.length(reading11)).toBe(1);
            const reading12 = yield* listDirectory(tempRoot.queue);
            expect(A.length(reading12)).toBe(0);
            const reading13 = yield* listDirectory(tempRoot.promotions);
            expect(A.length(reading13)).toBe(0);
          })
        ).pipe(
          provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "1" })),
          Effect.provideService(MemoryStats, stats)
        );
      }).pipe(TestClock.withLive)
    );

    it.effect("uses the same scoped reservation budget before promotion and during overshoot rollback", () =>
      Effect.gen(function* () {
        const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
        const calls = yield* Ref.make(0);
        const used = yield* Ref.make(false);
        const gibRef = yield* Ref.make(32);
        const stats = MemoryStats.of({
          ...memoryStats(gibRef),
          reservationCapacity: Effect.fn("MemoryStats.reservationCapacity")(function* (leases) {
            const count = yield* Ref.updateAndGet(calls, Num.increment);
            expect(A.length(leases)).toBe(1);
            return count === 1 ? 7 : 4;
          }),
        });
        yield* Effect.gen(function* () {
          yield* writeFakeLease(tempRoot, {});
          const running = yield* Effect.forkChild(
            withQualityAdmission(request(), noAdmissionOriginGate, Ref.set(used, true), fastConfig)
          );
          // Call 1 is the tick poll, call 2 the publish-time poll that rolls the lease back,
          // and call 3 happens only once the rollback has returned to the wait loop; an
          // admitted run stops polling, so waiting for it is deterministic and a regression
          // dies at the deadline instead of racing a fixed sleep.
          const reading14 = yield* Effect.repeat(Ref.get(calls), {
            until: (count) => count >= 3,
            schedule: Schedule.spaced(Duration.millis(10)),
          }).pipe(
            Effect.timeoutOrElse({
              duration: Duration.seconds(5),
              orElse: () => Effect.die(new Error("reservationCapacity was not polled three times within 5 seconds")),
            })
          );
          expect(reading14).toBeGreaterThanOrEqual(3);
          const reading15 = yield* Ref.get(used);
          expect(reading15).toBe(false);
          yield* Fiber.interrupt(running);
          const names = yield* listDirectory(tempRoot.leases);
          expect(A.length(names)).toBe(1);
        }).pipe(
          provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
          Effect.provideService(MemoryStats, stats)
        );
      }).pipe(TestClock.withLive)
    );

    it.effect("separates host reservations from caller and shared ancestor cgroup budgets", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const identity = yield* processStartIdentityForPid(process.ppid);
        const procStart = O.getOrElse(identity, () => "");
        expect(procStart).not.toBe("");
        const lease = YeetAdmissionLease.make({
          schemaVersion: "yeet-admission-lease/v1",
          pid: process.ppid,
          procStart,
          kind: "full-proof",
          weightTokens: 3,
          priority: "verify",
          originKey: "other",
          checkoutRoot: "/repo/other",
          branch: "test",
          command: "test",
          startedAt: "2026-11-08T00:00:00Z",
          admittedAtMillis: 1,
          heartbeatAtMillis: 1,
          runScope: RunScopeRecord.make({
            unitName: "agent-run-fixture.scope",
            support: "disabled",
            attachedPid: process.ppid,
            attachedAt: "2026-11-08T00:00:00Z",
          }),
        });
        const capacity = Effect.fnUntraced(function* (
          member: string,
          hostGib: number,
          ancestorGib: number,
          malformed = false,
          destination: O.Option<string> = O.none(),
          fault = ""
        ) {
          let liveAncestorGib = ancestorGib;
          let callerReads = 0;
          const unavailableRoot = fault === "root-absent" || fault === "root-denied";
          const partialRoot = fault === "root-partial";
          const tightRoot = fault === "namespace-root" || fault === "subtree-root";
          const rootFailure = Effect.failSync(() =>
            PlatformError.systemError({
              _tag: fault === "root-denied" ? "PermissionDenied" : "NotFound",
              module: "FileSystem",
              method: "readFileString",
            })
          );
          const controllerReadings = R.fromEntries(
            A.flatMap(["", "/shared", "/shared/caller", "/caller", "/execution"], (suffix) => {
              const isRoot = suffix === "";
              const rootMissing = isRoot && unavailableRoot;
              // The changing limit is evaluated only when the file is read.
              const limitGib = () =>
                isRoot && tightRoot
                  ? 20
                  : suffix === "/shared/caller"
                    ? fault === "loose-caller"
                      ? 64
                      : 32
                    : liveAncestorGib;
              const limit = Effect.sync(() => (fault === "unlimited" ? "max" : `${limitGib() * GIB}`));
              const current = Effect.sync(() => (fault === "current" ? "malformed" : "0"));
              const directory = `/sys/fs/cgroup${suffix}`;
              return [
                Tuple.make(`${directory}/memory.high`, rootMissing || (isRoot && partialRoot) ? rootFailure : limit),
                Tuple.make(`${directory}/memory.max`, rootMissing ? rootFailure : limit),
                Tuple.make(`${directory}/memory.current`, rootMissing ? rootFailure : current),
              ];
            })
          );
          const readings = R.fromEntries(
            A.appendAll(R.toEntries(controllerReadings), [
              Tuple.make(
                "/proc/meminfo",
                Effect.sync(() => `MemAvailable: ${hostGib * 1024 * 1024} kB\nMemTotal: 134217728 kB\n`)
              ),
              Tuple.make(
                "/proc/self/mountinfo",
                Effect.sync(() =>
                  fault === "mount"
                    ? "invalid"
                    : `1 0 0:1 ${fault === "subtree-root" ? "/shared" : fault === "foreign-root" ? "/foreign" : "/"} /sys/fs/cgroup rw - cgroup2 cgroup rw`
                )
              ),
              Tuple.make(
                `/proc/${process.pid}/cgroup`,
                Effect.sync(() => {
                  callerReads += 1;
                  if (fault === "caller") return "invalid";
                  return fault === "moved-caller" && callerReads > 1 ? "0::/shared/moved\n" : "0::/shared/caller\n";
                })
              ),
              Tuple.make(
                `/proc/${process.ppid}/cgroup`,
                Effect.sync(() => (malformed === true ? "invalid" : `0::${member}\n`))
              ),
            ])
          );
          const mocked = FileSystem.FileSystem.of({
            ...fs,
            readFileString: Effect.fn("FileSystem.FileSystem.readFileString")((target, encoding) =>
              pipe(
                R.get(readings, target),
                O.getOrElse(() => fs.readFileString(target, encoding))
              )
            ),
          });
          const context = yield* Layer.build(
            memoryStatsLayerFor({
              constrainedMemoryBytes: () => (fault === "runtime-tight" ? 20 : 32) * GIB,
              totalMemoryBytes: () => 128 * GIB,
              residentBytes: () => 0,
            }).pipe(Layer.provide(Layer.succeed(FileSystem.FileSystem, mocked)))
          );
          const stats = Context.get(context, MemoryStats);
          assertDefined(stats.reservationCapacity);
          const leases = [
            fault === "pid-reuse" ? YeetAdmissionLease.make({ ...lease, procStart: "not-the-recorded-start" }) : lease,
          ];
          const initial = yield* stats.reservationCapacity(leases, AdmissionConfig.make({}), destination);
          if (fault === "fresh") {
            expect(initial).toBe(10);
            liveAncestorGib = 20;
            return yield* stats.reservationCapacity(leases, AdmissionConfig.make({}), destination);
          }
          return initial;
        });
        // Host capacity 10, private capacity 4: foreign 3 plus new 3 fits.
        const reading16 = yield* capacity("/elsewhere", 80, 128);
        expect(reading16).toBe(7);
        // The new weight is compared with global reservations, so effective
        // capacity 7 admits 3 + 3, whereas effective capacity 4 holds it.
        const reading17 = yield* capacity("/shared/caller/child", 80, 128);
        expect(reading17).toBe(4);
        const reading18 = yield* capacity("/shared/sibling", 80, 32);
        expect(reading18).toBe(4);
        const reading19 = yield* capacity("/elsewhere", 25, 128);
        expect(reading19).toBe(3);
        const reading20 = yield* capacity("/elsewhere", 80, 128, true);
        expect(reading20).toBe(4);
        // Prospective execution in a larger sibling slice does not charge the
        // caller's private preparation scope with the full workload weight.
        const reading21 = yield* capacity("/elsewhere", 80, 128, false, O.some("/execution"));
        expect(reading21).toBe(10);
        const reading22 = yield* capacity("/execution/peer", 80, 32, false, O.some("/execution"));
        expect(reading22).toBe(4);
        const withoutLimits = yield* capacity("/execution/peer", 80, 32, false, O.some("/execution"), "unlimited");
        expect(withoutLimits).toBe(10);
        const reading23 = yield* capacity("/elsewhere", 80, 128, false, O.some("/bad/../path"));
        expect(reading23).toBe(4);
        const reading24 = yield* capacity("/elsewhere", 80, 128, false, O.none(), "mount");
        expect(reading24).toBe(4);
        const reading25 = yield* capacity("/elsewhere", 80, 128, false, O.none(), "caller");
        expect(reading25).toBe(4);
        const reading26 = yield* capacity("/elsewhere", 80, 128, false, O.none(), "current");
        expect(reading26).toBe(4);
        const reading27 = yield* capacity("/elsewhere", 80, 128, false, O.none(), "pid-reuse");
        expect(reading27).toBe(4);
        const reading28 = yield* capacity("/elsewhere", 80, 128, false, O.some("/execution"), "namespace-root");
        expect(reading28).toBe(2);
        const reading29 = yield* capacity("/shared/sibling", 80, 128, false, O.some("/shared/caller"), "subtree-root");
        expect(reading29).toBe(2);
        const reading30 = yield* capacity("/elsewhere", 80, 128, false, O.some("/execution"), "root-absent");
        expect(reading30).toBe(10);
        const reading31 = yield* capacity("/elsewhere", 80, 128, false, O.some("/execution"), "root-denied");
        expect(reading31).toBe(4);
        const reading32 = yield* capacity("/elsewhere", 80, 128, false, O.some("/execution"), "root-partial");
        expect(reading32).toBe(4);
        const reading33 = yield* capacity("/elsewhere", 80, 128, false, O.some("/execution"), "fresh");
        expect(reading33).toBe(2);
        // Without a fault this inspection reads 7 (reading16); each of these distrusts it and falls back to 4.
        const reading34 = yield* capacity("/elsewhere", 80, 128, false, O.none(), "foreign-root");
        expect(reading34).toBe(4);
        const reading35 = yield* capacity("/elsewhere", 80, 128, false, O.none(), "moved-caller");
        expect(reading35).toBe(4);
        // The source's 32 GiB ceiling is tighter than every cgroup limit, so it decides. A prospective
        // destination is judged by its own limits instead.
        const reading36 = yield* capacity("/elsewhere", 80, 128, false, O.none(), "loose-caller");
        expect(reading36).toBe(4);
        const reading37 = yield* capacity("/elsewhere", 80, 128, false, O.some("/shared/caller"), "loose-caller");
        expect(reading37).toBeGreaterThan(4);
        const runtimeCeiling = yield* capacity("/elsewhere", 80, 128, false, O.none(), "runtime-tight");
        expect(runtimeCeiling).toBe(2);
        const migratedDestinationCaller = yield* capacity(
          "/elsewhere",
          80,
          128,
          false,
          O.some("/execution"),
          "moved-caller"
        );
        expect(migratedDestinationCaller).toBe(4);
      })
    );

    it.effect("reports the cgroup ceiling and clamps available memory to ceiling minus RSS", () =>
      Effect.gen(function* () {
        const reading = yield* readMemoryStats(0.5 * GIB, 1024 * GIB, 0.25 * GIB);
        expect(reading.ceiling).toBe(0.5);
        expect(reading.available).toBeLessThanOrEqual(0.25);
        expect(reading.available).toBeGreaterThanOrEqual(0);
      })
    );

    it.effect("clamps available memory at zero when RSS exceeds the cgroup ceiling", () =>
      Effect.gen(function* () {
        const reading = yield* readMemoryStats(0.5 * GIB, 1024 * GIB, 2 * GIB);
        expect(reading.available).toBe(0);
      })
    );

    it.effect("reports installed memory as the ceiling when the process is uncapped", () =>
      Effect.gen(function* () {
        const reading = yield* readMemoryStats(undefined, 1024 * GIB, 0);
        expect(reading.ceiling).toBe(reading.total);
      })
    );

    it.effect("admits a hosted-only gate normally on workstation and records the profile and forceLocal", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
        return yield* Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const leaseDuringUse = Effect.gen(function* () {
            const names = yield* listDirectory(tempRoot.leases);
            const leaseNames = A.filter(names, Str.endsWith(".lease.json"));
            expect(A.length(leaseNames)).toBe(1);
            const leaseText = yield* fs.readFileString(path.join(tempRoot.leases, leaseNames[0] ?? ""));
            return yield* decodeLease(leaseText);
          });
          const lease = yield* withQualityAdmission(
            request({ gateRoute: O.some("check"), forceLocal: true }),
            noAdmissionOriginGate,
            leaseDuringUse,
            fastConfig
          );
          assertSome(lease.computeProfile, "workstation");
          expect(lease.forceLocal).toBe(true);
        }).pipe(
          provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
          Effect.provideService(MemoryStats, memoryStats(gibRef))
        );
      }).pipe(TestClock.withLive)
    );

    it.effect("clamps work to the installed-memory token ceiling", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            const admissionRequest = request({ kind: "merged-preview", weightTokens: 5 });
            yield* withQualityAdmission(admissionRequest, noAdmissionOriginGate, Effect.void, fastConfig);
            const readJournalEvents276 = yield* readJournalEvents(tempRoot.root);
            const admitted = pipe(
              readJournalEvents276,
              A.findFirst(AdmissionJournalEvent.guards["admission-admitted"]),
              O.getOrThrow
            );

            expect(admitted.kind).toBe(admissionRequest.kind);
            expect(admitted.weightTokens).toBe(2);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef, 20))
          );
        }
      }).pipe(TestClock.withLive)
    );

    it.effect("holds two full proofs at 8-token capacity but refuses a merged preview beside one", () =>
      Effect.gen(function* () {
        const gibRef = yield* Ref.make(50);
        {
          const { runtimeDir, tempRoot } = yield* admissionTemporaryRoot;
          return yield* Effect.gen(function* () {
            yield* writeFakeLease(tempRoot, { weightTokens: 3, originKey: "origin-one" });
            // Second full proof (3 + 3 <= 8) admits immediately.
            const second = yield* withQualityAdmission(
              request({ originKey: "origin-two", checkoutRoot: "/repo/two" }),
              noAdmissionOriginGate,
              Effect.succeed("second"),
              fastConfig
            );
            expect(second).toBe("second");
            yield* writeFakeLease(tempRoot, { weightTokens: 5, originKey: "origin-three", kind: "merged-preview" });
            // 3 + 5 = 8 tokens held; another merged preview (5) must wait.
            const preview = yield* Effect.forkChild(
              withQualityAdmission(
                request({ kind: "merged-preview", weightTokens: 5, originKey: "origin-four" }),
                noAdmissionOriginGate,
                Effect.succeed("preview"),
                fastConfig
              )
            );
            yield* Effect.sleep("100 millis");
            expect(preview.pollUnsafe()).toBeUndefined();
            yield* Fiber.interrupt(preview);
          }).pipe(
            provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
            Effect.provideService(MemoryStats, memoryStats(gibRef))
          );
        }
      }).pipe(TestClock.withLive)
    );
  });
});
