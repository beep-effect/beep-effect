import { it } from "@beep/test-runner";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as Struct from "effect/Struct";
import * as TestClock from "effect/testing/TestClock";
import {
  agentHookRepoRoot,
  decodePermissionEventRow,
  ndjsonRows,
  PermissionHookEvent,
  permissionSessionDigest,
  runAgentHook,
} from "./support/AgentHooks.ts";

const RAW_SESSION_ID = "permission-notice-raw-session";
const RAW_CWD = "/workspace/permission-notice";
const CANARY = "PERMISSION-NOTICE-CONTENT-CANARY";
const SILENT_SUCCESS = { exitCode: 0, stderr: "", stdout: "" };
const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));

const HookTestLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);

interface NoticeFixture {
  readonly claudeHook: string;
  readonly codexHook: string;
  readonly evidenceRoot: string;
  readonly home: string;
  readonly rowDir: string;
}

const makeNoticeFixture = Effect.fnUntraced(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-permission-notice-" });
  const claudeHook = path.join(root, ".claude", "hooks", "permission-notice.sh");
  const codexHook = path.join(root, ".codex", "hooks", "permission-notice.sh");
  const fakeNotifier = path.join(root, ".claude", "hooks", "sequence-break-notifier.sh");
  const home = path.join(root, "home");
  const evidenceRoot = path.join(home, "agent-evidence");

  yield* fs.makeDirectory(path.dirname(claudeHook), { recursive: true });
  yield* fs.makeDirectory(path.dirname(codexHook), { recursive: true });
  yield* fs.makeDirectory(home, { recursive: true });
  yield* fs.copyFile(`${agentHookRepoRoot}.claude/hooks/permission-notice.sh`, claudeHook);
  yield* fs.copyFile(`${agentHookRepoRoot}.codex/hooks/permission-notice.sh`, codexHook);
  yield* fs.writeFileString(
    fakeNotifier,
    '#!/usr/bin/env bash\nIFS="|"\nprintf "%s\\n" "$*" >>"$HOME/notifier-calls.txt"\n'
  );
  yield* Effect.forEach([claudeHook, codexHook, fakeNotifier], (file) => fs.chmod(file, 0o755), { concurrency: 1 });

  return {
    claudeHook,
    codexHook,
    evidenceRoot,
    home,
    rowDir: path.join(evidenceRoot, "hook-events"),
  } satisfies NoticeFixture;
});

const hookPayload = (hookEvent: string, extra: Readonly<Record<string, unknown>> = {}) =>
  encodeJson({
    session_id: RAW_SESSION_ID,
    cwd: RAW_CWD,
    hook_event_name: hookEvent,
    tool_name: "AskUserQuestion",
    tool_use_id: "toolu_permission_notice_1",
    tool_input: { question: CANARY },
    tool_response: CANARY,
    ...extra,
  });

const runNotice = (
  fixture: NoticeFixture,
  payload: string,
  env: Readonly<Record<string, string>> = {},
  hook = fixture.claudeHook
) =>
  runAgentHook(
    hook,
    [],
    {
      HOME: fixture.home,
      PATH: "/usr/bin:/bin",
      XDG_STATE_HOME: fixture.home,
      BEEP_AGENT_EVIDENCE_ROOT: fixture.evidenceRoot,
      BEEP_AGENT_HOST: "",
      BEEP_PERMISSION_NOTICE_CAP: "25s",
      BEEP_SEQUENCE_BREAK_FOREGROUND: "1",
      BEEP_SEQUENCE_BREAK_OPEN_URI: "",
      CLAUDE_CODE_HOST_SESSION_ID: "",
      CLAUDE_CODE_SESSION_ID: "",
      CODEX_INTERNAL_ORIGINATOR_OVERRIDE: "",
      CODEX_THREAD_ID: "",
      TERM_PROGRAM: "",
      ...env,
    },
    payload
  );

const decodedRows = Effect.fnUntraced(function* (fixture: NoticeFixture) {
  const rows = yield* ndjsonRows(fixture.rowDir);
  return yield* Effect.forEach(rows, (row) => decodePermissionEventRow(row), { concurrency: 1 });
});

const notifierCalls = Effect.fnUntraced(function* (fixture: NoticeFixture) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const callsPath = path.join(fixture.home, "notifier-calls.txt");
  if (!(yield* fs.exists(callsPath))) return A.empty<string>();
  const calls = yield* fs.readFileString(callsPath);
  return A.filter(Str.split("\n")(calls), Str.isNonEmpty);
});

const makeToolBin = Effect.fnUntraced(function* (fixture: NoticeFixture, tools: ReadonlyArray<string>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const bin = path.join(fixture.home, "bin");
  yield* fs.makeDirectory(bin, { recursive: true });
  yield* Effect.forEach(tools, (tool) => fs.symlink(`/usr/bin/${tool}`, path.join(bin, tool)), { concurrency: 1 });
  return bin;
});

it.layer(HookTestLayer, { timeout: "30 seconds" })("permission notice hook", (it) => {
  it.effect("writes one row per event with the allowed keys and starts the notifier only for a request", () =>
    Effect.gen(function* () {
      const fixture = yield* makeNoticeFixture();
      const digest = yield* permissionSessionDigest(RAW_SESSION_ID);
      const payloads = yield* Effect.forEach(PermissionHookEvent.literals, (hookEvent) => hookPayload(hookEvent));

      const runs = yield* Effect.forEach(payloads, (payload) => runNotice(fixture, payload), { concurrency: 1 });
      expect(runs).toEqual(A.map(payloads, () => SILENT_SUCCESS));

      const rows = yield* decodedRows(fixture);
      expect(A.map(rows, Struct.omit(["ts"]))).toEqual(
        A.map(PermissionHookEvent.literals, (hookEvent) => ({
          agentKind: "claude-code",
          sessionId: digest,
          hookEvent,
          toolName: "AskUserQuestion",
          toolUseId: "toolu_permission_notice_1",
        }))
      );

      const stored = A.join(yield* ndjsonRows(fixture.rowDir), "\n");
      expect(stored).not.toContain(RAW_SESSION_ID);
      expect(stored).not.toContain(RAW_CWD);
      expect(stored).not.toContain(CANARY);

      const requests = A.filter(rows, ({ hookEvent }) => hookEvent === "PermissionRequest");
      expect(yield* notifierCalls(fixture)).toEqual(
        A.map(
          requests,
          ({ ts }) =>
            `claude-code|${digest}|${ts}|tool-permission|human-input|AskUserQuestion|desktop-ntfy-1|${RAW_CWD}|||self`
        )
      );
    })
  );

  it.effect("names the wait after the requested tool", () =>
    Effect.gen(function* () {
      const fixture = yield* makeNoticeFixture();
      const planPayload = yield* hookPayload("PermissionRequest", { tool_name: "ExitPlanMode" });
      const toolPayload = yield* hookPayload("PermissionRequest", { tool_name: "Bash" });
      yield* runNotice(fixture, planPayload);
      yield* runNotice(fixture, toolPayload);

      const calls = yield* notifierCalls(fixture);
      expect(A.map(calls, (call) => A.take(A.drop(Str.split("|")(call), 3), 3))).toEqual([
        ["plan-approval", "plan-approval", "ExitPlanMode"],
        ["tool-permission", "tool-permission", "Bash"],
      ]);
    })
  );

  it.effect("records the wait but starts no notifier on a cloud host", () =>
    Effect.gen(function* () {
      const fixture = yield* makeNoticeFixture();
      const payload = yield* hookPayload("PermissionRequest");

      expect(yield* runNotice(fixture, payload, { BEEP_AGENT_HOST: "cloud" })).toEqual(SILENT_SUCCESS);
      expect(A.length(yield* decodedRows(fixture))).toBe(1);
      expect(yield* notifierCalls(fixture)).toEqual([]);
    })
  );

  it.effect("tags the row and the notice of the Codex adapter as codex-cli", () =>
    Effect.gen(function* () {
      const fixture = yield* makeNoticeFixture();
      const payload = yield* hookPayload("PermissionRequest");

      expect(yield* runNotice(fixture, payload, {}, fixture.codexHook)).toEqual(SILENT_SUCCESS);
      expect(A.map(yield* decodedRows(fixture), ({ agentKind }) => agentKind)).toEqual(["codex-cli"]);
      expect(A.map(yield* notifierCalls(fixture), (call) => A.take(Str.split("|")(call), 1))).toEqual([["codex-cli"]]);
    })
  );

  it.effect("records nothing for Cursor payloads, other events, missing sessions and malformed input", () =>
    Effect.gen(function* () {
      const fixture = yield* makeNoticeFixture();
      const payloads = [
        yield* hookPayload("PermissionRequest", { cursor_version: "3.0.0" }),
        yield* hookPayload("Stop"),
        yield* hookPayload("PermissionRequest", { session_id: "" }),
        yield* hookPayload("PermissionRequest", { tool_name: 'Bash","extra":"value' }),
        "not json",
      ];

      const runs = yield* Effect.forEach(payloads, (payload) => runNotice(fixture, payload), { concurrency: 1 });
      expect(runs).toEqual(A.map(payloads, () => SILENT_SUCCESS));
      expect(yield* ndjsonRows(fixture.rowDir)).toEqual([]);
      expect(yield* notifierCalls(fixture)).toEqual([]);
    })
  );

  it.effect("exits cleanly without a row when jq is missing", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* makeNoticeFixture();
      const payload = yield* hookPayload("PreToolUse");
      const bin = yield* makeToolBin(fixture, ["bash", "timeout", "date", "sha256sum", "mkdir"]);

      expect(yield* runNotice(fixture, payload, { PATH: bin })).toEqual(SILENT_SUCCESS);
      expect(yield* ndjsonRows(fixture.rowDir)).toEqual([]);

      yield* fs.symlink("/usr/bin/jq", `${bin}/jq`);
      expect(yield* runNotice(fixture, payload, { PATH: bin })).toEqual(SILENT_SUCCESS);
      expect(A.length(yield* decodedRows(fixture)), "the same tools with jq record the event").toBe(1);
    })
  );

  it.effect("gives up silently at its own time limit when jq is slow", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* makeNoticeFixture();
      const payload = yield* hookPayload("PermissionRequest");
      const bin = yield* makeToolBin(fixture, []);
      yield* fs.writeFileString(`${bin}/jq`, '#!/usr/bin/env bash\nsleep 20\nexec /usr/bin/jq "$@"\n', { mode: 0o755 });

      const env = { BEEP_PERMISSION_NOTICE_CAP: "1s", PATH: `${bin}:/usr/bin:/bin` };
      expect(yield* runNotice(fixture, payload, env)).toEqual(SILENT_SUCCESS);
      expect(yield* ndjsonRows(fixture.rowDir), "a late jq would still record the event").toEqual([]);
      expect(yield* notifierCalls(fixture)).toEqual([]);
    })
  );

  it.effect("removes only its own files older than two days when a session ends", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* makeNoticeFixture();
      const digest = Str.repeat(64)("a");
      const expired = `permission-events-2026-01-01-${digest}.ndjson`;
      const recent = `permission-events-2026-01-02-${digest}.ndjson`;
      const foreign = [
        `hook-pulse-2026-01-01-${digest}.ndjson`,
        "permission-events-2026-01-01-short.ndjson",
        `permission-events-2026-01-01-${digest}.ndjson.bak`,
        `nested/${expired}`,
      ];
      const nowSeconds = (yield* TestClock.withLive(Clock.currentTimeMillis)) / 1000;
      const writeAged = Effect.fnUntraced(function* (file: string, ageDays: number) {
        const target = path.join(fixture.rowDir, file);
        const modifiedSeconds = nowSeconds - ageDays * 86_400;
        yield* fs.makeDirectory(path.dirname(target), { recursive: true });
        yield* fs.writeFileString(target, "");
        yield* fs.utimes(target, modifiedSeconds, modifiedSeconds);
      });
      const presentFiles = Effect.filter([expired, recent, ...foreign], (file) =>
        fs.exists(path.join(fixture.rowDir, file))
      );
      yield* Effect.forEach([expired, ...foreign], (file) => writeAged(file, 3), { concurrency: 1 });
      yield* writeAged(recent, 1);

      const toolPayload = yield* hookPayload("PreToolUse");
      yield* runNotice(fixture, toolPayload);
      expect(yield* presentFiles, "a tool event cleans up nothing").toEqual([expired, recent, ...foreign]);

      const endPayload = yield* hookPayload("SessionEnd");
      expect(yield* runNotice(fixture, endPayload)).toEqual(SILENT_SUCCESS);
      expect(yield* presentFiles).toEqual([recent, ...foreign]);
    })
  );
});
