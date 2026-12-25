import { LiteralKit } from "@beep/schema/LiteralKit";
import { Sha256Hex } from "@beep/schema/Sha256";
import { it } from "@beep/test-runner";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { expect } from "@effect/vitest";
import { assertFalse, assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Schedule from "effect/Schedule";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import {
  agentHookRepoRoot,
  decodeCircuitBreakerEvent,
  encodePermissionEventRow,
  ndjsonRows,
  PermissionAgentKind,
  permissionSessionDigest,
  runAgentHook,
} from "./support/AgentHooks.ts";

const fakeXdgOpen =
  '#!/usr/bin/env bash\nprintf "%s\\n" "$@" >"$HOME/opened.txt.tmp"\nmv "$HOME/opened.txt.tmp" "$HOME/opened.txt"\n';

const notifierPath = `${agentHookRepoRoot}.claude/hooks/sequence-break-notifier.sh`;
const writerPath = `${agentHookRepoRoot}.claude/hooks/permission-notice.sh`;

const SESSION_ID = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const TOOL_USE_ID = "toolu_sequence_break_1";
const AMBIGUOUS_TOOL_USE_ID = "toolu_sequence_break_2";
const PRE_TS = "2026-09-03T12:00:00.000Z";
const REQUEST_TS = "2026-09-03T12:00:00.001Z";
const POST_TS = "2026-09-03T12:00:00.002Z";
const CANARY = "SEQUENCE-BREAK-CONTENT-CANARY";
const NTFY_BASE_URL = "https://private.example";
const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));

const exactKeys = { onExcessProperty: "error" } as const;
const SequenceBreakTarget = LiteralKit(["human-input", "plan-approval", "tool-permission"]);
const SequenceBreakStage = LiteralKit(["initial", "reminder", "urgent"]);
type SequenceBreakStage = typeof SequenceBreakStage.Type;

const SequenceBreakNotification = S.Struct({
  schemaVersion: S.tag("sequence-break-notification/v1"),
  ts: S.DateTimeUtcFromString,
  requestTs: S.DateTimeUtcFromString,
  sessionId: Sha256Hex,
  agentKind: PermissionAgentKind,
  notifierRev: S.NonEmptyString,
  target: SequenceBreakTarget,
  waitReason: S.Literals(["tool-permission", "plan-approval"]),
  stage: SequenceBreakStage,
  ageMs: S.Finite.check(S.isGreaterThanOrEqualTo(0)),
  evidenceTier: S.tag("derived"),
  transport: S.Literals(["desktop", "ntfy"]),
  delivery: S.Union([
    S.Struct({ status: S.tag("sent") }),
    S.Struct({
      status: S.tag("skipped"),
      reason: S.Literals([
        "transport-unconfigured",
        "storm-damped",
        "circuit-open",
        "bracket-resolved",
        "bracket-unattributed",
        "coordination-unavailable",
        "instrument-disarmed",
      ]),
    }),
    S.Struct({
      status: S.tag("failed"),
      reason: S.Literals(["command-unavailable", "command-failed", "timeout", "unknown"]),
    }),
  ]).pipe(S.toTaggedUnion("status")),
});
const decodeNotification = S.decodeUnknownEffect(S.fromJsonString(SequenceBreakNotification), exactKeys);

const SequenceBreakDamping = S.Struct({
  schemaVersion: S.tag("sequence-break-damping/v1"),
  sessionId: Sha256Hex,
  target: SequenceBreakTarget,
  notifierRev: S.NonEmptyString,
  claimedEpochMs: S.Natural,
  expiresEpochMs: S.Natural,
});
const decodeDamping = S.decodeUnknownEffect(S.fromJsonString(SequenceBreakDamping), exactKeys);

const hookLine = (
  hookEvent: string,
  ts: string,
  toolUseId: string,
  sessionId = SESSION_ID,
  agentId = "",
  agentKind: PermissionAgentKind = "claude-code"
) =>
  encodePermissionEventRow({
    ts,
    agentKind,
    sessionId,
    agentId,
    hookEvent,
    toolName: "AskUserQuestion",
    toolUseId,
  });

const preToolUseLine = (sessionId = SESSION_ID, ts = PRE_TS, toolUseId = TOOL_USE_ID) =>
  hookLine("PreToolUse", ts, toolUseId, sessionId);
const permissionRequestLine = hookLine("PermissionRequest", REQUEST_TS, "");
const postToolUseLine = hookLine("PostToolUse", POST_TS, TOOL_USE_ID);
const ambiguousPostToolUseLine = hookLine("PostToolUse", POST_TS, AMBIGUOUS_TOOL_USE_ID);
const SUBAGENT_ID = "ab1eaeb6ff3540ca4";
const BATCH_TS = "2026-09-03T12:00:02.000Z";
const agentLine = (agentId: string, hookEvent: string, ts: string, toolUseId: string) =>
  hookLine(hookEvent, ts, toolUseId, SESSION_ID, agentId);
const codexLine = (hookEvent: string, ts: string, toolUseId: string) =>
  hookLine(hookEvent, ts, toolUseId, SESSION_ID, "", "codex-cli");

interface NotifierStore {
  readonly circuitEventDir: string;
  readonly circuitOpenPath: string;
  readonly dampingPath: string;
  readonly disarmSentinelPath: string;
  readonly evidenceRoot: string;
  readonly fakeBin: string;
  readonly hookPath: string;
  readonly notificationDir: string;
  readonly stateHome: string;
}

const makeNotifierStore = Effect.fnUntraced(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const stateHome = yield* fs.makeTempDirectoryScoped({ prefix: "beep-sequence-break-" });
  const evidenceRoot = path.join(stateHome, "beep", "agent-evidence");
  const hookDir = path.join(evidenceRoot, "hook-events");
  const fakeBin = path.join(stateHome, "bin");
  const fakeCurl = path.join(fakeBin, "curl");
  const fakeNotifySend = path.join(fakeBin, "notify-send");

  yield* fs.makeDirectory(hookDir, { recursive: true });
  yield* fs.makeDirectory(fakeBin, { recursive: true });
  yield* fs.writeFileString(fakeCurl, "#!/usr/bin/env bash\ncat >/dev/null\nexit 0\n");
  yield* fs.writeFileString(fakeNotifySend, "#!/usr/bin/env bash\nexit 0\n");
  yield* fs.chmod(fakeCurl, 0o755);
  yield* fs.chmod(fakeNotifySend, 0o755);

  return {
    circuitEventDir: path.join(evidenceRoot, "circuit-breaker", "events"),
    circuitOpenPath: path.join(evidenceRoot, "circuit-breaker", "open", "network.json"),
    dampingPath: path.join(evidenceRoot, "sequence-break", "damping", `${SESSION_ID}-human-input.json`),
    disarmSentinelPath: path.join(evidenceRoot, "hook-pulse.disarmed"),
    evidenceRoot,
    fakeBin,
    hookPath: path.join(hookDir, `permission-events-2026-09-03-${SESSION_ID}.ndjson`),
    notificationDir: path.join(evidenceRoot, "sequence-break", "notification-events"),
    stateHome,
  } satisfies NotifierStore;
});

const runNotifier = (
  store: NotifierStore,
  ntfyTopic = "",
  ntfyToken = "",
  maxStage: SequenceBreakStage = "initial",
  originCwd = "",
  openUri = "",
  originTerminal = "",
  openRelation = "",
  extraEnv: Readonly<Record<string, string>> = {},
  agentKind: PermissionAgentKind = "claude-code"
) => {
  const command = Match.value(originTerminal).pipe(
    Match.when("ghostty", () => ({
      executable: "script",
      args: [
        "--quiet",
        "--return",
        "--command",
        'exec 7>/dev/tty; "$BEEP_TEST_NOTIFIER" claude-code "$BEEP_TEST_SESSION" "$BEEP_TEST_TS" tool-permission human-input AskUserQuestion desktop-ntfy-1 "$BEEP_TEST_ORIGIN" "$BEEP_TEST_URI" ghostty "$BEEP_TEST_RELATION" </dev/null',
        "/dev/null",
      ],
    })),
    Match.orElse(() => ({
      executable: notifierPath,
      args: [
        agentKind,
        SESSION_ID,
        REQUEST_TS,
        "tool-permission",
        "human-input",
        "AskUserQuestion",
        "desktop-ntfy-1",
        originCwd,
        openUri,
        originTerminal,
        openRelation,
      ],
    }))
  );
  return runAgentHook(command.executable, command.args, {
    HOME: store.stateHome,
    PATH: `${store.fakeBin}:/usr/bin:/bin`,
    XDG_STATE_HOME: store.stateHome,
    DBUS_SESSION_BUS_ADDRESS: "stub:test-only",
    BEEP_AGENT_EVIDENCE_ROOT: store.evidenceRoot,
    BEEP_HOOK_PULSE_DISARM_SENTINEL: "",
    BEEP_SEQUENCE_BREAK_DESKTOP_ENABLED: "1",
    BEEP_SEQUENCE_BREAK_MAX_STAGE: maxStage,
    BEEP_SEQUENCE_BREAK_SETTLE_SECONDS: "0",
    BEEP_SEQUENCE_BREAK_NTFY_BASE_URL: NTFY_BASE_URL,
    BEEP_SEQUENCE_BREAK_NTFY_TOPIC: ntfyTopic,
    BEEP_SEQUENCE_BREAK_NTFY_TOKEN: ntfyToken,
    BEEP_SEQUENCE_BREAK_REMINDER_SECONDS: "0",
    BEEP_SEQUENCE_BREAK_URGENT_SECONDS: "0",
    BEEP_SEQUENCE_BREAK_CLOSE_WATCH_SECONDS: "0",
    BEEP_TEST_NOTIFIER: notifierPath,
    BEEP_TEST_SESSION: SESSION_ID,
    BEEP_TEST_TS: REQUEST_TS,
    BEEP_TEST_ORIGIN: originCwd,
    BEEP_TEST_URI: openUri,
    BEEP_TEST_RELATION: openRelation,
    ...extraEnv,
  });
};

const foregroundLeavesTheWriterToDisableTheCloseWatch = "";
const nonCloudDesktopHostSoAnAmbientCloudHostCannotTripTheD3NotifierGuard = "";

const runWriter = (
  store: NotifierStore,
  stdin: string,
  foreground?: boolean,
  hostEnv: Readonly<Record<string, string>> = {}
) =>
  runAgentHook(
    writerPath,
    [],
    {
      HOME: store.stateHome,
      PATH: `${store.fakeBin}:/usr/bin:/bin`,
      XDG_STATE_HOME: store.stateHome,
      DBUS_SESSION_BUS_ADDRESS: "stub:test-only",
      BEEP_AGENT_EVIDENCE_ROOT: store.evidenceRoot,
      BEEP_HOOK_PULSE_DISARM_SENTINEL: "",
      BEEP_PERMISSION_NOTICE_CAP: "25s",
      BEEP_SEQUENCE_BREAK_DESKTOP_ENABLED: "1",
      BEEP_SEQUENCE_BREAK_FOREGROUND: foreground === false ? "0" : "1",
      BEEP_SEQUENCE_BREAK_MAX_STAGE: "initial",
      BEEP_SEQUENCE_BREAK_SETTLE_SECONDS: "0",
      BEEP_SEQUENCE_BREAK_CLOSE_WATCH_SECONDS:
        foreground === false ? "0" : foregroundLeavesTheWriterToDisableTheCloseWatch,
      BEEP_SEQUENCE_BREAK_NTFY_TOPIC: "",
      BEEP_SEQUENCE_BREAK_OPEN_URI: "",
      CLAUDE_CODE_HOST_SESSION_ID: "",
      CLAUDE_CODE_SESSION_ID: "",
      CODEX_INTERNAL_ORIGINATOR_OVERRIDE: "",
      CODEX_THREAD_ID: "",
      TERM_PROGRAM: "",
      BEEP_AGENT_HOST: nonCloudDesktopHostSoAnAmbientCloudHostCannotTripTheD3NotifierGuard,
      ...hostEnv,
    },
    stdin
  );

const writerPermissionRequestInput = (rawSessionId: string, rawCwd: string) =>
  encodeJson({
    session_id: rawSessionId,
    cwd: rawCwd,
    transcript_path: "/tmp/sequence-break-writer.jsonl",
    hook_event_name: "PermissionRequest",
    permission_mode: "default",
    tool_name: "AskUserQuestion",
    tool_input: { question: CANARY },
  });

const notificationRows = (store: NotifierStore) => ndjsonRows(store.notificationDir);

const waitForNotificationRows = (store: NotifierStore, minimumCount: number) =>
  notificationRows(store).pipe(
    Effect.filterOrFail(
      (rows) => A.length(rows) >= minimumCount,
      () => "Detached notifier did not emit all expected delivery evidence."
    ),
    Effect.retry(Schedule.recurs(200).pipe(Schedule.addDelay(() => Effect.succeed(Duration.millis(10))))),
    TestClock.withLive
  );

const decodedNotifications = Effect.fnUntraced(function* (store: NotifierStore) {
  const rows = yield* notificationRows(store);
  return yield* Effect.forEach(rows, (row) => decodeNotification(row), { concurrency: 1 });
});

const breakerEventRows = (store: NotifierStore) => ndjsonRows(store.circuitEventDir);

const decodedBreakerEvents = Effect.fnUntraced(function* (store: NotifierStore) {
  const rows = yield* breakerEventRows(store);
  return yield* Effect.forEach(rows, (row) => decodeCircuitBreakerEvent(row), { concurrency: 1 });
});

const expectSilentSuccess = (run: { readonly exitCode: number; readonly stderr: string; readonly stdout: string }) => {
  expect(run.exitCode).toBe(0);
  expect(run.stderr).toBe("");
  expect(run.stdout).toBe("");
};

const HookTestLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);

it.layer(HookTestLayer, { timeout: "30 seconds" })("sequence-break notification contracts", (it) => {
  it.effect("reads UTC notification shards chronologically and preserves their row order", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const store = yield* makeNotifierStore();
      const earlier = `sequence-break-2026-09-27-${SESSION_ID}.ndjson`;
      const later = `sequence-break-2026-09-28-${SESSION_ID}.ndjson`;
      yield* fs.makeDirectory(store.notificationDir, { recursive: true });
      yield* fs.writeFileString(path.join(store.notificationDir, later), "later-2\nlater-1\n");
      yield* fs.writeFileString(path.join(store.notificationDir, earlier), "earlier-2\nearlier-1\n");
      const reverseDirectoryFs: FileSystem.FileSystem = {
        ...fs,
        readDirectory: (directory) =>
          directory === store.notificationDir ? Effect.succeed([later, earlier]) : fs.readDirectory(directory),
      };
      const rows = yield* notificationRows(store).pipe(
        Effect.provideService(FileSystem.FileSystem, reverseDirectoryFs)
      );
      expect(rows).toEqual(["earlier-2", "earlier-1", "later-2", "later-1"]);
    })
  );

  it.effect("admits and titles exactly the agent kinds the permission notice sends", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const source = yield* fs.readFileString(notifierPath);
      const arm = O.fromNullishOr(/case "\$\{agent_kind\}" in\s*\n\s*([^)\n]+)\)\s*;;/.exec(source)?.[1]);
      const admitted = O.match(arm, {
        onNone: () => A.empty<string>(),
        onSome: (body) => A.map(Str.split("|")(body), (kind) => Str.trim(kind)),
      });
      const agentKindTitleArmNotTheTargetTitleArm = O.fromNullishOr(
        /case "\$\{agent_kind\}" in((?:\s*[a-z-]+\) title="[^"]+" ;;)+)\s*esac/.exec(source)?.[1]
      );
      const titled = O.match(agentKindTitleArmNotTheTargetTitleArm, {
        onNone: () => A.empty<string>(),
        onSome: (body) =>
          A.getSomes(
            A.map(A.fromIterable(Str.matchAll(/([a-z-]+)\) title=/g)(body)), (match) => O.fromNullishOr(match[1]))
          ),
      });
      const kinds = A.sort(PermissionAgentKind.literals, Str.Order);

      expect(A.sort(admitted, Str.Order), "a kind missing from the admission arm is silently dropped").toEqual(kinds);
      expect(A.sort(titled, Str.Order), "a kind missing from the title map is admitted with an empty title").toEqual(
        kinds
      );
    })
  );

  it.effect("sends one desktop stage, damps its duplicate, and stops after exact bracket resolution", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);

      const resultNotifier = yield* runNotifier(store);
      expectSilentSuccess(resultNotifier);
      const initial = yield* decodedNotifications(store);
      expect(A.map(initial, ({ delivery, transport }) => `${transport}:${delivery.status}`)).toEqual([
        "desktop:sent",
        "ntfy:skipped",
      ]);
      expect(initial[1]?.delivery).toMatchObject({ status: "skipped", reason: "transport-unconfigured" });
      expect(A.map(initial, ({ target, waitReason }) => `${target}:${waitReason}`)).toEqual([
        "human-input:tool-permission",
        "human-input:tool-permission",
      ]);

      const readFileString4 = yield* fs.readFileString(store.dampingPath);
      const damping = yield* decodeDamping(readFileString4);
      expect(damping.sessionId).toBe(SESSION_ID);
      expect(damping.target).toBe("human-input");
      expect(damping.expiresEpochMs).toBeGreaterThanOrEqual(damping.claimedEpochMs);

      const resultNotifier5 = yield* runNotifier(store);
      expectSilentSuccess(resultNotifier5);
      const damped = yield* decodedNotifications(store);
      expect(A.map(A.takeRight(damped, 2), ({ delivery }) => delivery)).toEqual([
        { status: "skipped", reason: "storm-damped" },
        { status: "skipped", reason: "storm-damped" },
      ]);

      yield* fs.writeFileString(store.hookPath, `${yield* postToolUseLine}\n`, { flag: "a" });
      const resultNotifier6 = yield* runNotifier(store);
      expectSilentSuccess(resultNotifier6);
      const resolved = yield* decodedNotifications(store);
      expect(A.map(A.takeRight(resolved, 2), ({ delivery }) => delivery)).toEqual([
        { status: "skipped", reason: "bracket-resolved" },
        { status: "skipped", reason: "bracket-resolved" },
      ]);
      const notificationRows7 = yield* notificationRows(store);
      pipe(
        A.every(notificationRows7, (row) => !Str.includes(CANARY)(row)),
        assertTrue
      );
    })
  );

  it.effect("keeps a wait open while a parallel call runs and ends it with the batch of the same agent", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const waitAfter = Effect.fnUntraced(function* (events: ReadonlyArray<ReturnType<typeof agentLine>>) {
        const store = yield* makeNotifierStore();
        const lines = yield* Effect.all(events, { concurrency: 1 });
        yield* fs.writeFileString(store.hookPath, `${A.join(lines, "\n")}\n`);
        const run = yield* runNotifier(store);
        expectSilentSuccess(run);
        const [desktop] = yield* decodedNotifications(store);
        return desktop?.delivery;
      });
      const refusedByClaudeCode = (agentId = "") => [
        agentLine(agentId, "PreToolUse", PRE_TS, TOOL_USE_ID),
        agentLine(agentId, "PermissionRequest", REQUEST_TS, ""),
      ];
      const parallelSibling = [
        agentLine("", "PreToolUse", "2026-09-03T12:00:00.030Z", AMBIGUOUS_TOOL_USE_ID),
        agentLine("", "PostToolUse", "2026-09-03T12:00:01.900Z", AMBIGUOUS_TOOL_USE_ID),
      ];
      const open = { status: "sent" };
      const ended = { status: "skipped", reason: "bracket-resolved" };

      const whileSiblingRuns = yield* waitAfter([...refusedByClaudeCode(), ...parallelSibling]);
      expect(whileSiblingRuns).toEqual(open);

      const afterBatch = yield* waitAfter([
        ...refusedByClaudeCode(),
        ...parallelSibling,
        agentLine("", "PostToolBatch", BATCH_TS, ""),
      ]);
      expect(afterBatch).toEqual(ended);

      const afterNextPrompt = yield* waitAfter([
        ...refusedByClaudeCode(),
        agentLine("", "UserPromptSubmit", BATCH_TS, ""),
      ]);
      expect(afterNextPrompt).toEqual(ended);

      const subagentAfterEventsOfTheMainAgent = yield* waitAfter([
        ...refusedByClaudeCode(SUBAGENT_ID),
        agentLine("", "PostToolBatch", BATCH_TS, ""),
        agentLine("", "UserPromptSubmit", BATCH_TS, ""),
      ]);
      expect(subagentAfterEventsOfTheMainAgent).toEqual(open);

      const subagentAfterItsBatch = yield* waitAfter([
        ...refusedByClaudeCode(SUBAGENT_ID),
        agentLine(SUBAGENT_ID, "PostToolBatch", BATCH_TS, ""),
      ]);
      expect(subagentAfterItsBatch).toEqual(ended);
    })
  );

  it.effect("ends the wait of a call rejected in Codex with the next prompt", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      const runCodexNotifier = runNotifier(store, "", "", "initial", "", "", "", "", {}, "codex-cli");
      const rejected = yield* Effect.all(
        [codexLine("PreToolUse", PRE_TS, TOOL_USE_ID), codexLine("PermissionRequest", REQUEST_TS, "")],
        { concurrency: 1 }
      );
      yield* fs.writeFileString(store.hookPath, `${A.join(rejected, "\n")}\n`);

      const beforeThePrompt = yield* runCodexNotifier;
      expectSilentSuccess(beforeThePrompt);
      const [openNotice] = yield* decodedNotifications(store);
      expect(openNotice).toMatchObject({ agentKind: "codex-cli", delivery: { status: "sent" } });

      const nextPrompt = yield* codexLine("UserPromptSubmit", BATCH_TS, "");
      yield* fs.writeFileString(store.hookPath, `${nextPrompt}\n`, { flag: "a" });
      const afterThePrompt = yield* runCodexNotifier;
      expectSilentSuccess(afterThePrompt);
      const notices = yield* decodedNotifications(store);
      expect(A.map(A.takeRight(notices, 2), ({ delivery }) => delivery)).toEqual([
        { status: "skipped", reason: "bracket-resolved" },
        { status: "skipped", reason: "bracket-resolved" },
      ]);
    })
  );

  it.effect("gives a request to the call of its own agent when another agent uses the same tool", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      const lines = yield* Effect.all(
        [
          agentLine("", "PreToolUse", "2026-09-03T11:59:59.900Z", TOOL_USE_ID),
          agentLine(SUBAGENT_ID, "PreToolUse", PRE_TS, AMBIGUOUS_TOOL_USE_ID),
          agentLine("", "PermissionRequest", REQUEST_TS, ""),
          agentLine(SUBAGENT_ID, "PostToolUse", POST_TS, AMBIGUOUS_TOOL_USE_ID),
        ],
        { concurrency: 1 }
      );
      yield* fs.writeFileString(store.hookPath, `${A.join(lines, "\n")}\n`);

      const run = yield* runNotifier(store);
      expectSilentSuccess(run);
      const [desktop] = yield* decodedNotifications(store);
      expect(desktop?.delivery).toEqual({ status: "sent" });
    })
  );

  it.effect("waits a moment before the first notice so a call refused at once sends none", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      const batchLine = yield* agentLine("", "PostToolBatch", BATCH_TS, "");
      yield* fs.writeFileString(
        `${store.fakeBin}/sleep`,
        `#!/usr/bin/env bash\nprintf '%s\\n' "$1" >>"$HOME/slept.txt"\nprintf '%s\\n' '${batchLine}' >>"${store.hookPath}"\n`
      );
      yield* fs.chmod(`${store.fakeBin}/sleep`, 0o755);

      const run = yield* runNotifier(store, "", "", "initial", "", "", "", "", {
        BEEP_SEQUENCE_BREAK_SETTLE_SECONDS: "",
      });
      expectSilentSuccess(run);
      const slept = yield* fs.readFileString(`${store.stateHome}/slept.txt`);
      expect(slept).toBe("3\n");
      const notifications = yield* decodedNotifications(store);
      expect(A.map(notifications, ({ delivery }) => delivery)).toEqual([
        { status: "skipped", reason: "bracket-resolved" },
        { status: "skipped", reason: "bracket-resolved" },
      ]);
      const dampingClaimed = yield* fs.exists(store.dampingPath);
      assertFalse(dampingClaimed);
    })
  );

  it.effect("refuses equal-time same-tool candidates even when one candidate later closes", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      yield* fs.writeFileString(
        store.hookPath,
        `${yield* preToolUseLine()}\n${yield* preToolUseLine(SESSION_ID, PRE_TS, AMBIGUOUS_TOOL_USE_ID)}\n${yield* permissionRequestLine}\n${yield* ambiguousPostToolUseLine}\n`
      );

      const resultNotifier8 = yield* runNotifier(store);
      expectSilentSuccess(resultNotifier8);
      const notifications = yield* decodedNotifications(store);
      expect(A.map(notifications, ({ delivery }) => delivery)).toEqual([
        { status: "skipped", reason: "bracket-unattributed" },
        { status: "skipped", reason: "bracket-unattributed" },
      ]);
      const exists9 = yield* fs.exists(store.dampingPath);
      pipe(exists9, assertFalse);
    })
  );

  it.effect("refuses an invalid damping document instead of honoring its expiry", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const store = yield* makeNotifierStore();
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      yield* fs.makeDirectory(path.dirname(store.dampingPath), { recursive: true });
      const invalidState = yield* encodeJson({ expiresEpochMs: 9_007_199_254_740_991 });
      yield* fs.writeFileString(store.dampingPath, invalidState);

      const resultNotifier10 = yield* runNotifier(store);
      expectSilentSuccess(resultNotifier10);
      const notifications = yield* decodedNotifications(store);
      expect(A.map(notifications, ({ delivery }) => delivery)).toEqual([
        { status: "skipped", reason: "coordination-unavailable" },
        { status: "skipped", reason: "coordination-unavailable" },
      ]);
      const readFileString11 = yield* fs.readFileString(store.dampingPath);
      expect(readFileString11).toBe(invalidState);
    })
  );

  it.effect("labels the agent and escapes local origin without adding it to evidence or phone payloads", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      yield* fs.writeFileString(
        `${store.fakeBin}/notify-send`,
        '#!/usr/bin/env bash\nprintf "%s\\n" "$@" >"$HOME/desktop.txt"\n'
      );
      yield* fs.writeFileString(`${store.fakeBin}/curl`, '#!/usr/bin/env bash\ncat >>"$HOME/phone.txt"\n');
      const resultNotifier12 = yield* runNotifier(store, "test-topic", "", "initial", "/missing/clone<&;\u001bname");
      expectSilentSuccess(resultNotifier12);
      const desktop = yield* fs.readFileString(`${store.stateHome}/desktop.txt`);
      expect(desktop).toContain("Claude Code needs your input");
      expect(desktop).toContain("Clone: clone&lt;&amp;  name");
      expect(desktop).not.toContain("\u001b");
      const readFileString13 = yield* fs.readFileString(`${store.stateHome}/phone.txt`);
      expect(readFileString13).not.toContain("clone");
      const notificationRows14 = yield* notificationRows(store);
      pipe(
        A.every(notificationRows14, (row) => !Str.includes("clone")(row)),
        assertTrue
      );
      const readFileString15 = yield* fs.readFileString(store.dampingPath);
      expect(readFileString15).not.toContain("clone");
    })
  );

  it.effect("distinguishes the owning clone from a linked worktree", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      yield* fs.writeFileString(
        `${store.fakeBin}/git`,
        `#!/usr/bin/env bash
case "$*" in
  *--git-common-dir*) printf '%s\\n' '/workspace/owning-clone/.git' ;;
  *) printf '%s\\n' '/workspace/worktrees/feature-lane' ;;
esac
`
      );
      yield* fs.chmod(`${store.fakeBin}/git`, 0o755);
      yield* fs.writeFileString(
        `${store.fakeBin}/notify-send`,
        '#!/usr/bin/env bash\nprintf "%s\\n" "$@" >"$HOME/desktop.txt"\n'
      );
      const resultNotifier16 = yield* runNotifier(store, "", "", "initial", "/workspace/worktrees/feature-lane/src");
      expectSilentSuccess(resultNotifier16);
      const readFileString17 = yield* fs.readFileString(`${store.stateHome}/desktop.txt`);
      expect(readFileString17).toContain("Clone: owning-clone · Worktree: feature-lane");
    })
  );

  it.effect("opens only the exact desktop session after the default notification action", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      const uri = "claude://code/continue?session=local_test-session";
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      yield* fs.writeFileString(
        `${store.fakeBin}/notify-send`,
        '#!/usr/bin/env bash\nprintf "%s\\n" "$@" >"$HOME/desktop.txt"\nprintf "42\\ndefault\\n"\n'
      );
      yield* fs.writeFileString(`${store.fakeBin}/xdg-open`, fakeXdgOpen);
      yield* fs.chmod(`${store.fakeBin}/xdg-open`, 0o755);
      const resultNotifier18 = yield* runNotifier(store, "", "", "initial", "/workspace/clone", uri);
      expectSilentSuccess(resultNotifier18);
      yield* waitForNotificationRows(store, 2);
      const opened = yield* fs
        .readFileString(`${store.stateHome}/opened.txt`)
        .pipe(
          Effect.retry(Schedule.recurs(200).pipe(Schedule.addDelay(() => Effect.succeed(Duration.millis(10))))),
          TestClock.withLive
        );
      expect(opened, "the fake xdg-open renames a temp capture, so a poller never sees opened.txt empty").toBe(
        `${uri}\n`
      );
      const readFileString19 = yield* fs.readFileString(`${store.stateHome}/desktop.txt`);
      expect(readFileString19).toContain("--action=default=Open task");
      const notificationRows20 = yield* notificationRows(store);
      pipe(
        A.every(notificationRows20, (row) => !Str.includes(uri)(row)),
        assertTrue
      );
    })
  );

  it.effect("identifies a bare owning repository separately from its worktree", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      yield* fs.writeFileString(
        `${store.fakeBin}/git`,
        `#!/usr/bin/env bash
case "$*" in
  *--git-common-dir*) printf '%s\\n' '/workspace/owning.git/' ;;
  *) printf '%s\\n' '/workspace/worktrees/feature-lane' ;;
esac
`
      );
      yield* fs.chmod(`${store.fakeBin}/git`, 0o755);
      yield* fs.writeFileString(
        `${store.fakeBin}/notify-send`,
        '#!/usr/bin/env bash\nprintf "%s\\n" "$@" >"$HOME/desktop.txt"\n'
      );
      const resultNotifier21 = yield* runNotifier(store, "", "", "initial", "/workspace/worktrees/feature-lane");
      expectSilentSuccess(resultNotifier21);
      const readFileString22 = yield* fs.readFileString(`${store.stateHome}/desktop.txt`);
      expect(readFileString22).toContain("Clone: owning.git · Worktree: feature-lane");
    })
  );

  it.effect("rejects arbitrary URLs and cross-agent routes without offering an action", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* Effect.forEach(
        [
          "https://example.com",
          "claude://code/continue?session=last",
          "claude://code/continue?session=local_valid&other=bad",
          "codex://threads/12345678-1234-1234-1234-123456789abc",
        ],
        (uri) =>
          Effect.gen(function* () {
            const store = yield* makeNotifierStore();
            yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
            yield* fs.writeFileString(
              `${store.fakeBin}/notify-send`,
              '#!/usr/bin/env bash\nprintf "%s\\n" "$@" >"$HOME/desktop.txt"\n'
            );
            const resultNotifier23 = yield* runNotifier(store, "", "", "initial", "/workspace/clone", uri);
            expectSilentSuccess(resultNotifier23);
            const readFileString24 = yield* fs.readFileString(`${store.stateHome}/desktop.txt`);
            expect(readFileString24).not.toContain("--action");
          }),
        { concurrency: 1 }
      );
    })
  );

  it.effect("labels a headless child's parent task route and opens only that task", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* Effect.forEach(
        [
          {
            uri: "codex://threads/12345678-1234-1234-1234-123456789abc",
            host: "Headless child of a ChatGPT Desktop task",
          },
          {
            uri: "claude://code/continue?session=local_parent-session",
            host: "Headless child of a Claude Desktop session",
          },
        ],
        ({ host, uri }) =>
          Effect.gen(function* () {
            const store = yield* makeNotifierStore();
            yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
            yield* fs.writeFileString(
              `${store.fakeBin}/notify-send`,
              '#!/usr/bin/env bash\nprintf "%s\\n" "$@" >"$HOME/desktop.txt"\nprintf "42\\ndefault\\n"\n'
            );
            yield* fs.writeFileString(`${store.fakeBin}/xdg-open`, fakeXdgOpen);
            yield* fs.chmod(`${store.fakeBin}/xdg-open`, 0o755);
            const resultNotifier25 = yield* runNotifier(
              store,
              "",
              "",
              "initial",
              "/workspace/clone",
              uri,
              "",
              "parent"
            );
            expectSilentSuccess(resultNotifier25);
            yield* waitForNotificationRows(store, 2);
            const opened = yield* fs
              .readFileString(`${store.stateHome}/opened.txt`)
              .pipe(
                Effect.retry(Schedule.recurs(200).pipe(Schedule.addDelay(() => Effect.succeed(Duration.millis(10))))),
                TestClock.withLive
              );
            expect(opened).toBe(`${uri}\n`);
            const desktop = yield* fs.readFileString(`${store.stateHome}/desktop.txt`);
            expect(desktop).toContain("--action=default=Open parent task");
            expect(desktop).toContain(host);
          }),
        { concurrency: 1 }
      );
    })
  );

  it.effect("rejects malformed parent routes and unknown route relations", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* Effect.forEach(
        [
          { uri: "https://example.com", relation: "parent" },
          { uri: "codex://threads/not-a-uuid", relation: "parent" },
          { uri: "claude://code/continue?session=last", relation: "parent" },
          { uri: "codex://threads/12345678-1234-1234-1234-123456789abc", relation: "sibling" },
        ],
        ({ relation, uri }) =>
          Effect.gen(function* () {
            const store = yield* makeNotifierStore();
            yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
            yield* fs.writeFileString(
              `${store.fakeBin}/notify-send`,
              '#!/usr/bin/env bash\nprintf "%s\\n" "$@" >"$HOME/desktop.txt"\n'
            );
            const resultNotifier26 = yield* runNotifier(
              store,
              "",
              "",
              "initial",
              "/workspace/clone",
              uri,
              "",
              relation
            );
            expectSilentSuccess(resultNotifier26);
            const readFileString27 = yield* fs.readFileString(`${store.stateHome}/desktop.txt`);
            expect(readFileString27).not.toContain("--action");
          }),
        { concurrency: 1 }
      );
    })
  );

  it.effect("derives self and parent desktop routes from the hook host environment", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const rawSessionId = "sequence-break-route-session";
      const rawCwd = "/workspace/sequence-break-route";
      const codexThread = "12345678-1234-1234-1234-123456789abc";
      yield* Effect.forEach(
        [
          {
            hostEnv: { CLAUDE_CODE_HOST_SESSION_ID: "local_desktop-session", CLAUDE_CODE_SESSION_ID: rawSessionId },
            uri: "claude://code/continue?session=local_desktop-session",
            label: "Open task",
          },
          {
            hostEnv: { CLAUDE_CODE_HOST_SESSION_ID: "local_desktop-session", CLAUDE_CODE_SESSION_ID: "launcher" },
            uri: "claude://code/continue?session=local_desktop-session",
            label: "Open parent task",
          },
          {
            hostEnv: { CODEX_INTERNAL_ORIGINATOR_OVERRIDE: "Codex Desktop", CODEX_THREAD_ID: codexThread },
            uri: `codex://threads/${codexThread}`,
            label: "Open parent task",
          },
        ],
        ({ hostEnv, label, uri }) =>
          Effect.gen(function* () {
            const store = yield* makeNotifierStore();
            const sessionDigest = yield* permissionSessionDigest(rawSessionId);
            const prePath = Str.replace(SESSION_ID, sessionDigest)(store.hookPath);
            yield* fs.writeFileString(prePath, `${yield* preToolUseLine(sessionDigest, "2020-01-01T00:00:00.000Z")}\n`);
            yield* fs.writeFileString(
              `${store.fakeBin}/notify-send`,
              '#!/usr/bin/env bash\nprintf "%s\\n" "$@" >"$HOME/desktop.txt"\nprintf "42\\ndefault\\n"\n'
            );
            yield* fs.writeFileString(`${store.fakeBin}/xdg-open`, fakeXdgOpen);
            yield* fs.chmod(`${store.fakeBin}/xdg-open`, 0o755);
            const argument1 = { ...store, hookPath: prePath };
            const writerPermissionRequestInput1 = yield* writerPermissionRequestInput(rawSessionId, rawCwd);
            const resultWriter = yield* runWriter(argument1, writerPermissionRequestInput1, true, hostEnv);
            expectSilentSuccess(resultWriter);
            const opened = yield* fs
              .readFileString(`${store.stateHome}/opened.txt`)
              .pipe(
                Effect.retry(Schedule.recurs(200).pipe(Schedule.addDelay(() => Effect.succeed(Duration.millis(10))))),
                TestClock.withLive
              );
            expect(opened).toBe(`${uri}\n`);
            const readFileString28 = yield* fs.readFileString(`${store.stateHome}/desktop.txt`);
            expect(readFileString28).toContain(`--action=default=${label}`);
          }),
        { concurrency: 1 }
      );
    })
  );

  it.effect("replaces one persistent desktop card across escalation stages", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      yield* fs.writeFileString(
        `${store.fakeBin}/notify-send`,
        `#!/usr/bin/env bash
case " $* " in *" --print-id "*) ;; *) exit 1 ;; esac
case " $* " in *" --replace-id=77 "*) echo replace ;; *) echo new ;; esac >>"$HOME/calls.txt"
printf '77\\n'
`
      );
      const resultNotifier29 = yield* runNotifier(store, "", "", "urgent", "/workspace/clone");
      expectSilentSuccess(resultNotifier29);
      const readFileString30 = yield* fs.readFileString(`${store.stateHome}/calls.txt`);
      expect(readFileString30).toBe("new\nreplace\nreplace\n");
    })
  );

  it.effect("closes the desktop card once the wait resolves", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      yield* fs.writeFileString(`${store.stateHome}/resolve.ndjson`, `${yield* postToolUseLine}\n`);
      const notifySend = `${store.fakeBin}/notify-send`;
      yield* fs.writeFileString(
        notifySend,
        `#!/usr/bin/env bash\ncat "$HOME/resolve.ndjson" >>'${store.hookPath}'\nprintf '77\\n'\n`
      );
      yield* fs.writeFileString(
        `${store.fakeBin}/gdbus`,
        '#!/usr/bin/env bash\nprintf "%s\\n" "$*" >>"$HOME/gdbus.txt"\n'
      );
      yield* fs.chmod(`${store.fakeBin}/gdbus`, 0o755);
      const resultNotifier31 = yield* runNotifier(store, "", "", "urgent", "/workspace/clone");
      expectSilentSuccess(resultNotifier31);
      const closed = yield* fs.readFileString(`${store.stateHome}/gdbus.txt`);
      expect(closed, "the fake operator answers as soon as the card appears").toContain(
        "org.freedesktop.Notifications.CloseNotification 77"
      );
      const decodedNotifications32 = yield* decodedNotifications(store);
      expect(
        A.map(
          A.filter(decodedNotifications32, ({ transport }) => transport === "desktop"),
          ({ stage, delivery }) => ({ stage, delivery })
        )
      ).toEqual([
        { stage: "initial", delivery: { status: "sent" } },
        { stage: "reminder", delivery: { status: "skipped", reason: "bracket-resolved" } },
      ]);
    })
  );

  it.effect("leaves an unresolved card in place", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      yield* fs.writeFileString(`${store.fakeBin}/notify-send`, "#!/usr/bin/env bash\nprintf '77\\n'\n");
      yield* fs.writeFileString(`${store.fakeBin}/gdbus`, '#!/usr/bin/env bash\ntouch "$HOME/closed"\n');
      yield* fs.chmod(`${store.fakeBin}/gdbus`, 0o755);
      const resultNotifier33 = yield* runNotifier(store, "", "", "urgent", "/workspace/clone");
      expectSilentSuccess(resultNotifier33);
      const exists34 = yield* fs.exists(`${store.stateHome}/closed`);
      pipe(exists34, assertFalse);
    })
  );

  it.effect("preserves Ghostty terminal delivery across authenticated phone escalation", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      yield* fs.writeFileString(`${store.fakeBin}/notify-send`, '#!/usr/bin/env bash\ntouch "$HOME/fallback"\n');
      yield* fs.writeFileString(
        `${store.fakeBin}/curl`,
        `#!/usr/bin/env bash
for arg in "$@"; do
  case "$arg" in
    @/dev/fd/*)
      header=$(cat "\${arg#@}")
      [ "$header" = 'Authorization: Bearer test-token' ] || exit 1
      printf 'auth\\n' >>"$HOME/auth.txt"
      ;;
  esac
done
cat >/dev/null
`
      );
      const run = yield* runNotifier(store, "test-topic", "test-token", "urgent", "/workspace/clone", "", "ghostty");
      expect(run.exitCode).toBe(0);
      expect(run.stderr).toBe("");
      expect(A.length(Str.split(run.stdout, "\u001b]777;notify;"))).toBe(4);
      expect(run.stdout).toContain("Claude Code needs your input");
      expect(run.stdout).toContain("Clone: clone");
      const exists35 = yield* fs.exists(`${store.stateHome}/fallback`);
      pipe(exists35, assertFalse);
      const readFileString36 = yield* fs.readFileString(`${store.stateHome}/auth.txt`);
      expect(readFileString36).toBe("auth\nauth\nauth\n");
      const notifications = yield* decodedNotifications(store);
      expect(A.length(notifications)).toBe(6);
      pipe(
        A.every(notifications, ({ delivery }) => delivery.status === "sent"),
        assertTrue
      );
    })
  );

  it.effect("escalates a clickable card in place with exactly one live listener", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      yield* fs.writeFileString(
        `${store.fakeBin}/notify-send`,
        `#!/usr/bin/env bash
trap 'printf "stopped\\n" >>"$HOME/stopped.txt"; exit 0' TERM
case " $* " in *" --replace-id=42 "*) echo replace ;; *) echo new ;; esac >>"$HOME/listeners.txt"
printf '42\\n'
for ((i=0; i<500; i++)); do
  [ -f "$HOME/release" ] && break
  sleep 0.01
done
`
      );
      yield* fs.writeFileString(`${store.fakeBin}/xdg-open`, "#!/usr/bin/env bash\nexit 0\n");
      yield* fs.chmod(`${store.fakeBin}/xdg-open`, 0o755);
      const resultNotifier37 = yield* runNotifier(
        store,
        "",
        "",
        "urgent",
        "/workspace/clone",
        "claude://code/continue?session=local_test"
      );
      expectSilentSuccess(resultNotifier37);
      yield* waitForNotificationRows(store, 6);
      const readFileString38 = yield* fs.readFileString(`${store.stateHome}/listeners.txt`);
      expect(readFileString38).toBe("new\nreplace\nreplace\n");
      const readFileString39 = yield* fs.readFileString(`${store.stateHome}/stopped.txt`);
      expect(readFileString39).toBe("stopped\nstopped\n");
      const decodedNotifications40 = yield* decodedNotifications(store);
      expect(
        A.map(
          A.filter(decodedNotifications40, ({ transport }) => transport === "desktop"),
          ({ stage, delivery }) => ({ stage, delivery })
        )
      ).toEqual([
        { stage: "initial", delivery: { status: "sent" } },
        { stage: "reminder", delivery: { status: "sent" } },
        { stage: "urgent", delivery: { status: "sent" } },
      ]);
      yield* fs.writeFileString(`${store.stateHome}/release`, "");
    })
  );

  it.effect("replaces the last clickable card after its listener has expired", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      const notifySend = `${store.fakeBin}/notify-send`;
      yield* fs.writeFileString(
        notifySend,
        `#!/usr/bin/env bash
case " $* " in *" --replace-id=42 "*) echo replace ;; *) echo new ;; esac >>"$HOME/listeners.txt"
printf '42\\n'
`
      );
      yield* fs.writeFileString(`${store.fakeBin}/xdg-open`, "#!/usr/bin/env bash\nexit 0\n");
      yield* fs.chmod(`${store.fakeBin}/xdg-open`, 0o755);
      const resultNotifier41 = yield* runNotifier(
        store,
        "",
        "",
        "urgent",
        "/workspace/clone",
        "claude://code/continue?session=local_test",
        "",
        "",
        {
          BEEP_SEQUENCE_BREAK_POLL_SECONDS: "1",
          BEEP_SEQUENCE_BREAK_REMINDER_SECONDS: "1",
          BEEP_SEQUENCE_BREAK_URGENT_SECONDS: "2",
        }
      );
      expectSilentSuccess(resultNotifier41);
      yield* waitForNotificationRows(store, 6);
      const readFileString42 = yield* fs.readFileString(`${store.stateHome}/listeners.txt`);
      expect(readFileString42, "the fake listener ends at once, as a timed-out one would").toBe(
        "new\nreplace\nreplace\n"
      );
    })
  );

  it.effect("closes a clickable card whose ID arrives after the wait resolves", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      yield* fs.writeFileString(`${store.stateHome}/resolve.ndjson`, `${yield* postToolUseLine}\n`);
      const slowNotifySend = `${store.fakeBin}/notify-send`;
      yield* fs.writeFileString(
        slowNotifySend,
        `#!/usr/bin/env bash
cat "$HOME/resolve.ndjson" >>'${store.hookPath}'
sleep 2
printf '42\\n'
for ((i=0; i<500; i++)); do
  [ -f "$HOME/release" ] && break
  sleep 0.01
done
`
      );
      yield* fs.writeFileString(
        `${store.fakeBin}/gdbus`,
        '#!/usr/bin/env bash\nprintf "%s\\n" "$*" >>"$HOME/gdbus.txt"\ntouch "$HOME/release"\n'
      );
      yield* fs.chmod(`${store.fakeBin}/gdbus`, 0o755);
      yield* fs.writeFileString(`${store.fakeBin}/xdg-open`, "#!/usr/bin/env bash\nexit 0\n");
      yield* fs.chmod(`${store.fakeBin}/xdg-open`, 0o755);
      const resultNotifier43 = yield* runNotifier(
        store,
        "",
        "",
        "initial",
        "/workspace/clone",
        "claude://code/continue?session=local_test",
        "",
        "",
        { BEEP_SEQUENCE_BREAK_CLOSE_WATCH_SECONDS: "5", BEEP_SEQUENCE_BREAK_POLL_SECONDS: "1" }
      );
      expectSilentSuccess(resultNotifier43);
      const readFileString44 = yield* fs.readFileString(`${store.stateHome}/gdbus.txt`);
      expect(readFileString44, "the slow fake operator answers before the card ID is known").toContain(
        "org.freedesktop.Notifications.CloseNotification 42"
      );
    })
  );

  it.effect("keeps the parent route when the Ghostty terminal write fails", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      const uri = "codex://threads/12345678-1234-1234-1234-123456789abc";
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      const timeoutRefusingOnlyTheOsc777Write = `${store.fakeBin}/timeout`;
      yield* fs.writeFileString(
        timeoutRefusingOnlyTheOsc777Write,
        `#!/usr/bin/env bash\ncase "$*" in *']777;'*) exit 1 ;; esac\nexec /usr/bin/timeout "$@"\n`
      );
      yield* fs.chmod(`${store.fakeBin}/timeout`, 0o755);
      yield* fs.writeFileString(`${store.stateHome}/resolve.ndjson`, `${yield* postToolUseLine}\n`);
      const notifySend = `${store.fakeBin}/notify-send`;
      yield* fs.writeFileString(
        notifySend,
        `#!/usr/bin/env bash
printf "%s\\n" "$@" >"$HOME/desktop.txt"
printf "42\\ndefault\\n"
sleep 0.5
cat "$HOME/resolve.ndjson" >>'${store.hookPath}'
`
      );
      yield* fs.writeFileString(`${store.fakeBin}/xdg-open`, fakeXdgOpen);
      yield* fs.chmod(`${store.fakeBin}/xdg-open`, 0o755);
      yield* fs.writeFileString(`${store.fakeBin}/gdbus`, "#!/usr/bin/env bash\nexit 0\n");
      yield* fs.chmod(`${store.fakeBin}/gdbus`, 0o755);
      const run = yield* runNotifier(store, "", "", "initial", "/workspace/clone", uri, "ghostty", "parent", {
        BEEP_SEQUENCE_BREAK_CLOSE_WATCH_SECONDS: "5",
        BEEP_SEQUENCE_BREAK_POLL_SECONDS: "1",
      });
      expect(run.exitCode).toBe(0);
      expect(run.stdout).not.toContain("\u001b]777;notify;");
      const opened = yield* fs
        .readFileString(`${store.stateHome}/opened.txt`)
        .pipe(
          Effect.retry(Schedule.recurs(200).pipe(Schedule.addDelay(() => Effect.succeed(Duration.millis(10))))),
          TestClock.withLive
        );
      expect(opened, "the click lands before the wait resolves, since the harness ends on worker exit").toBe(
        `${uri}\n`
      );
      const desktop = yield* fs.readFileString(`${store.stateHome}/desktop.txt`);
      expect(desktop).toContain("--action=default=Open parent task");
      expect(desktop).toContain("Headless child of a ChatGPT Desktop task");
    })
  );

  it.effect("launches the notifier from the permission-notice hook", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      const rawSessionId = "sequence-break-writer-session";
      const rawCwd = "/workspace/sequence-break-writer";
      const sessionDigest = yield* permissionSessionDigest(rawSessionId);
      const preLine = yield* preToolUseLine(sessionDigest, "2020-01-01T00:00:00.000Z");
      const prePath = Str.replace(SESSION_ID, sessionDigest)(store.hookPath);
      yield* fs.writeFileString(prePath, `${preLine}\n`);

      const argument2 = { ...store, hookPath: prePath };
      const writerPermissionRequestInput2 = yield* writerPermissionRequestInput(rawSessionId, rawCwd);
      const run = yield* runWriter(argument2, writerPermissionRequestInput2);
      expectSilentSuccess(run);

      const notifications = yield* decodedNotifications(store);
      expect(A.map(notifications, ({ delivery, transport }) => `${transport}:${delivery.status}`)).toEqual([
        "desktop:sent",
        "ntfy:skipped",
      ]);
      const notificationRows45 = yield* notificationRows(store);
      pipe(
        A.every(notificationRows45, (row) => !Str.includes(CANARY)(row)),
        assertTrue
      );
    })
  );

  it.effect("launches the production detached notifier with closed hook streams and forwarded identifiers", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      const rawSessionId = "sequence-break-detached-session";
      const rawCwd = "/workspace/sequence-break-detached";
      const sessionDigest = yield* permissionSessionDigest(rawSessionId);
      const prePath = Str.replace(SESSION_ID, sessionDigest)(store.hookPath);
      yield* fs.writeFileString(prePath, `${yield* preToolUseLine(sessionDigest)}\n`);

      const argument3 = { ...store, hookPath: prePath };
      const writerPermissionRequestInput3 = yield* writerPermissionRequestInput(rawSessionId, rawCwd);
      const resultWriter46 = yield* runWriter(argument3, writerPermissionRequestInput3, false);
      expectSilentSuccess(resultWriter46);
      yield* waitForNotificationRows(store, 2);

      const notifications = yield* decodedNotifications(store);
      expect(
        A.map(notifications, ({ delivery, sessionId, transport }) => `${sessionId}:${transport}:${delivery.status}`)
      ).toEqual([`${sessionDigest}:desktop:sent`, `${sessionDigest}:ntfy:skipped`]);
      const notificationRows47 = yield* notificationRows(store);
      pipe(
        A.every(notificationRows47, (row) => !Str.includes(CANARY)(row)),
        assertTrue
      );
    })
  );

  it.effect("routes configured ntfy delivery through the shared network breaker", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);

      const resultNotifier48 = yield* runNotifier(store, CANARY);
      expectSilentSuccess(resultNotifier48);
      const notifications = yield* decodedNotifications(store);
      expect(A.map(notifications, ({ delivery, transport }) => `${transport}:${delivery.status}`)).toEqual([
        "desktop:sent",
        "ntfy:sent",
      ]);

      const breakerEvents = yield* decodedBreakerEvents(store);
      expect(A.map(breakerEvents, ({ outcome, probe }) => `${probe}:${outcome.status}`)).toEqual([
        "network:probe-succeeded",
      ]);
      const notificationRows49 = yield* notificationRows(store);
      pipe(
        A.every(notificationRows49, (row) => !Str.includes(CANARY)(row)),
        assertTrue
      );
      const breakerEventRows50 = yield* breakerEventRows(store);
      pipe(
        A.every(breakerEventRows50, (row) => !Str.includes(CANARY)(row)),
        assertTrue
      );
    })
  );

  it.effect("distinguishes breaker coordination failure from an open cooldown", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const store = yield* makeNotifierStore();
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      yield* fs.makeDirectory(path.dirname(store.circuitOpenPath), { recursive: true });
      const encodedJson = yield* encodeJson({ schemaVersion: "unknown" });
      yield* fs.writeFileString(store.circuitOpenPath, encodedJson);

      const resultNotifier51 = yield* runNotifier(store, CANARY);
      expectSilentSuccess(resultNotifier51);
      const notifications = yield* decodedNotifications(store);
      expect(A.map(notifications, ({ delivery, transport }) => ({ delivery, transport }))).toEqual([
        { delivery: { status: "sent" }, transport: "desktop" },
        { delivery: { status: "skipped", reason: "coordination-unavailable" }, transport: "ntfy" },
      ]);

      const breakerEvents = yield* decodedBreakerEvents(store);
      expect(A.map(breakerEvents, ({ outcome, probe }) => `${probe}:${outcome.status}`)).toEqual([
        "network:coordination-skipped",
      ]);
    })
  );

  it.effect("keeps ntfy secrets out of child environments while delivering the token by descriptor", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      const fakeCurl = `${store.fakeBin}/curl`;
      const fakeNotifySend = `${store.fakeBin}/notify-send`;
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      yield* fs.writeFileString(
        fakeNotifySend,
        `#!/usr/bin/env bash
if [ -n "\${BEEP_SEQUENCE_BREAK_NTFY_BASE_URL:-}\${BEEP_SEQUENCE_BREAK_NTFY_TOPIC:-}\${BEEP_SEQUENCE_BREAK_NTFY_TOKEN:-}" ]; then
  exit 96
fi
exit 0
`
      );
      yield* fs.writeFileString(
        fakeCurl,
        `#!/usr/bin/env bash
if [ -n "\${BEEP_SEQUENCE_BREAK_NTFY_BASE_URL:-}\${BEEP_SEQUENCE_BREAK_NTFY_TOPIC:-}\${BEEP_SEQUENCE_BREAK_NTFY_TOKEN:-}" ]; then
  exit 97
fi
case " $* " in *" ${NTFY_BASE_URL}/ "*) ;; *) exit 101 ;; esac
case " $* " in
  *" --request POST "*)
    header_path=""
    for argument in "$@"; do
      case "\${argument}" in @/dev/fd/*) header_path="\${argument#@}" ;; esac
    done
    [ -n "\${header_path}" ] || exit 98
    IFS= read -r header <"\${header_path}" || exit 99
    [ "\${header}" = "Authorization: Bearer private-token" ] || exit 100
    ;;
esac
cat >/dev/null
exit 0
`
      );
      yield* fs.chmod(fakeCurl, 0o755);
      yield* fs.chmod(fakeNotifySend, 0o755);

      const resultNotifier52 = yield* runNotifier(store, "private-topic", "private-token", "urgent");
      expectSilentSuccess(resultNotifier52);
      const notifications = yield* decodedNotifications(store);
      expect(
        A.map(notifications, ({ delivery, stage, transport }) => `${stage}:${transport}:${delivery.status}`)
      ).toEqual([
        "initial:desktop:sent",
        "initial:ntfy:sent",
        "reminder:desktop:sent",
        "reminder:ntfy:sent",
        "urgent:desktop:sent",
        "urgent:ntfy:sent",
      ]);
    })
  );

  it.effect("honors a disarm raised during the network probe before phone delivery", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const store = yield* makeNotifierStore();
      const curlCallsPath = path.join(store.evidenceRoot, "curl-calls");
      const fakeCurl = path.join(store.fakeBin, "curl");
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      yield* fs.writeFileString(
        fakeCurl,
        `#!/usr/bin/env bash
case " $* " in
  *" --request POST "*) printf 'post\\n' >>"${curlCallsPath}"; cat >/dev/null ;;
  *) printf 'disarmed\\n' >"${store.disarmSentinelPath}" ;;
esac
exit 0
`
      );
      yield* fs.chmod(fakeCurl, 0o755);

      const resultNotifier53 = yield* runNotifier(store, CANARY);
      expectSilentSuccess(resultNotifier53);
      const notifications = yield* decodedNotifications(store);
      expect(A.map(notifications, ({ delivery, transport }) => `${transport}:${delivery.status}`)).toEqual([
        "desktop:sent",
      ]);
      const exists54 = yield* fs.exists(curlCallsPath);
      pipe(exists54, assertFalse);
      const exists55 = yield* fs.exists(store.disarmSentinelPath);
      pipe(exists55, assertTrue);
    })
  );

  it.effect("creates neither delivery nor damping state while the shared instrument is disarmed", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeNotifierStore();
      yield* fs.writeFileString(store.hookPath, `${yield* preToolUseLine()}\n${yield* permissionRequestLine}\n`);
      yield* fs.writeFileString(store.disarmSentinelPath, "disarmed\n");

      const resultNotifier56 = yield* runNotifier(store);
      expectSilentSuccess(resultNotifier56);
      const notificationRows57 = yield* notificationRows(store);
      expect(notificationRows57).toEqual([]);
      const exists58 = yield* fs.exists(store.dampingPath);
      pipe(exists58, assertFalse);
    })
  );
});
