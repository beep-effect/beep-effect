import * as NodeURL from "node:url";
import {
  YeetAckClearedResolution,
  YeetAckReceipt,
  YeetAckReceiptJson,
  YeetHookSessionStateJson,
  YeetInboxObservedRowKind,
  YeetInboxWaveExemptRowKind,
} from "@beep/repo-cli/test/Yeet";
import { it } from "@beep/test-runner";
import { NodeServices } from "@effect/platform-node";
import { describe, expect } from "@effect/vitest";
import { assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import type * as PlatformError from "effect/PlatformError";

const repoRoot = NodeURL.fileURLToPath(new URL("../../../../../", import.meta.url));
const hookPath = `${repoRoot}.claude/hooks/yeet-inbox.sh`;
const environmentOnlyAckForm = '--environment-only --reason "<text>"';
const wontfixAckForm = '--wontfix --reason "<text>"';

const JsonObject = S.fromJsonString(S.Record(S.String, S.Unknown));
const decodeObject = S.decodeUnknownEffect(JsonObject);
const encodeUnknown = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));
interface HookResult {
  readonly exitCode: number;
  readonly stderr: string;
  readonly stdout: string;
}

const runHook = Effect.fn("YeetInboxHookAdapterTest.runHook")(function* (
  root: string,
  harness: "claude" | "codex" | "grok",
  payload: object,
  env: Readonly<Record<string, string>> = {}
) {
  const payloadJson = yield* encodeUnknown(payload);
  const handle = yield* ChildProcess.make(hookPath, [harness], {
    cwd: root,
    env: { BEEP_YEET_HOOK_ROOT: root, ...env },
    extendEnv: true,
    stdin: {
      stream: Stream.encodeText(Stream.make(payloadJson)),
      endOnDone: true,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = yield* Effect.all(
    [
      handle.stdout.pipe(Stream.decodeText, Stream.mkString),
      handle.stderr.pipe(Stream.decodeText, Stream.mkString),
      handle.exitCode,
    ],
    { concurrency: "unbounded" }
  );

  return { exitCode, stderr, stdout } satisfies HookResult;
});

const withInbox = Effect.fn("YeetInboxHookAdapterTest.withInbox")(function* <Value, Failure, Requirements>(
  use: (fixture: {
    readonly ack: (id: string, contents?: string) => Effect.Effect<void, PlatformError.PlatformError>;
    readonly root: string;
  }) => Effect.Effect<Value, Failure, Requirements>
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-yeet-hook-" });
  const inbox = path.join(root, ".beep", "inbox");
  const acks = path.join(inbox, "acks");
  yield* fs.makeDirectory(path.join(root, ".git"), { recursive: true });
  yield* fs.makeDirectory(acks, { recursive: true });

  const rows = [
    {
      schemaVersion: "yeet-inbox/v1",
      kind: "check-failed",
      id: "coverage-live",
      severity: "P0",
      checkout: root,
      ts: "2026-08-27T00:00:00Z",
      capsule: {
        bucket: "fail",
        headSha: "abc123",
        lane: "Check / Coverage",
        link: "https://github.com/beep/beep/actions/runs/1/job/2",
        observedAt: "2026-08-27T00:00:00Z",
        prNumber: 900,
        state: "FAILURE",
        workflow: "Check",
      },
    },
    {
      schemaVersion: "yeet-inbox/v1",
      kind: "review-thread",
      id: "thread-live",
      severity: "P1",
      checkout: root,
      ts: "2026-08-27T00:00:01Z",
      capsule: {
        headSha: "abc123",
        prNumber: 900,
        threadId: "thread-1",
        link: "https://github.com/beep/beep/pull/900#discussion_r1",
      },
    },
    {
      schemaVersion: "yeet-inbox/v1",
      kind: "base-drift",
      id: "drift-live",
      severity: "P2",
      checkout: root,
      ts: "2026-08-27T00:00:02Z",
      capsule: {
        base: "origin/main",
        headSha: "abc123",
        prNumber: 900,
      },
    },
    {
      schemaVersion: "yeet-inbox/v1",
      kind: "check-failed",
      id: "lint-stale",
      severity: "P0",
      checkout: root,
      ts: "2026-08-26T00:00:00Z",
      capsule: {
        bucket: "fail",
        headSha: "old456",
        lane: "Check / Lint",
        link: null,
        observedAt: "2026-08-26T00:00:00Z",
        prNumber: 899,
        state: "FAILURE",
        workflow: "Check",
      },
    },
  ];

  const encodedRows = yield* Effect.forEach(rows, (row) => encodeUnknown(row), { concurrency: 1 });
  yield* fs.writeFileString(path.join(inbox, "failures.ndjson"), `${A.join(encodedRows, "\n")}\n`);
  const encodedDispatch = yield* encodeUnknown({
    schemaVersion: "yeet-dispatch/v1",
    capsuleIds: ["coverage-live"],
    headSha: "abc123",
    prNumber: 900,
    sessionStartedAt: "2026-08-27T00:00:00Z",
    updatedAt: "2026-08-27T00:00:00Z",
  });
  yield* fs.writeFileString(path.join(inbox, "dispatch.json"), encodedDispatch);

  return yield* use({
    ack: (id, contents = "{}\n") => fs.writeFileString(path.join(acks, id), contents),
    root,
  });
});

describe("Yeet inbox harness adapter", () => {
  it.layer(NodeServices.layer, { timeout: "15 seconds" })((it) => {
    for (const location of ["nested-clone", "outside-checkout"]) {
      it.effect(`blocks Stop from a ${location} using the project inbox`, () =>
        withInbox(({ root }) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const cwd =
              location === "nested-clone" ? path.join(root, ".repos", "effect") : yield* fs.makeTempDirectoryScoped();
            yield* fs.makeDirectory(cwd, { recursive: true });
            if (location === "nested-clone") {
              const handle = yield* ChildProcess.make("git", ["init", "--quiet", cwd], {
                stdout: "ignore",
                stderr: "ignore",
              });
              const exitCode1 = yield* handle.exitCode;
              expect(exitCode1).toBe(0);
            }
            const result = yield* runHook(
              root,
              "claude",
              { cwd, hook_event_name: "Stop" },
              {
                BEEP_YEET_HOOK_ROOT: "",
                CLAUDE_PROJECT_DIR: root,
              }
            );
            expect(result.exitCode).toBe(0);
            expect(result.stderr).toBe("");
            const decodedObject = yield* decodeObject(result.stdout);
            expect(decodedObject).toMatchObject({ decision: "block" });
            expect(result.stdout).toContain("coverage-live");
            const exists2 = yield* fs.exists(path.join(cwd, ".beep"));
            expect(exists2).toBe(false);
          })
        )
      );
    }
    it.effect("uses the process checkout when a Codex payload cwd is outside Git", () =>
      withInbox(({ root }) =>
        Effect.gen(function* () {
          const result = yield* runHook(
            root,
            "codex",
            { cwd: "/", hook_event_name: "Stop" },
            { BEEP_YEET_HOOK_ROOT: "", CLAUDE_PROJECT_DIR: "" }
          );
          expect(result.exitCode).toBe(0);
          expect(result.stderr).toBe("");
          const decision = yield* decodeObject(result.stdout);
          expect(decision).toMatchObject({ decision: "block" });
          expect(result.stdout).toContain("coverage-live");
        })
      )
    );
    it.effect("still blocks Stop on an open P0 within the hook timeout when the bookkeeping lock is held", () =>
      withInbox(({ root }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const bin = yield* fs.makeTempDirectoryScoped({ prefix: "beep-yeet-flock-" });
          const timedOutFlock = path.join(bin, "flock");
          yield* fs.writeFileString(timedOutFlock, '#!/bin/sh\nprintf "%s\\n" "$*" >>"$0.args"\nexit 1\n');
          yield* fs.chmod(timedOutFlock, 0o755);
          const inherited = yield* Config.String("PATH");
          const result = yield* runHook(
            root,
            "claude",
            { cwd: root, hook_event_name: "Stop" },
            { PATH: `${bin}:${inherited}` }
          );
          expect(result.exitCode).toBe(0);
          const decision = yield* decodeObject(result.stdout);
          expect(decision).toMatchObject({ decision: "block" });
          expect(result.stdout).toContain("coverage-live");
          const recordedFlockArgs = yield* fs.readFileString(`${timedOutFlock}.args`);
          expect(recordedFlockArgs, "waits under half a second for the lock").toMatch(/^-w 0\.[0-4]\d* 9\n$/);
        })
      )
    );
    it.effect("fails with a diagnostic when the session directory cannot be created", () =>
      withInbox(({ root }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* fs.writeFileString(`${root}/.beep/inbox/sessions`, "not a directory");
          const result = yield* runHook(root, "claude", { cwd: root, hook_event_name: "Stop" });
          expect(result.exitCode).toBe(1);
          expect(result.stderr).toContain("yeet inbox: cannot create session directory");
        })
      )
    );
    it.effect("scopes linked worktree Stop checks to payload cwd instead of the owning clone", () =>
      withInbox(({ root }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const git = Effect.fn("YeetInboxHookAdapterTest.git")(function* (args: ReadonlyArray<string>) {
            const handle = yield* ChildProcess.make("git", args, { cwd: root, stdout: "ignore", stderr: "ignore" });
            const exitCode3 = yield* handle.exitCode;
            expect(exitCode3).toBe(0);
          });
          yield* fs.remove(path.join(root, ".git"), { recursive: true });
          yield* git(["init", "--quiet"]);
          yield* git([
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@example.com",
            "commit",
            "--allow-empty",
            "-m",
            "fixture",
          ]);
          const lane = path.join(root, "lane");
          yield* git(["worktree", "add", "--detach", lane]);
          const nested = path.join(lane, "packages", "example");
          yield* fs.makeDirectory(nested, { recursive: true });
          const env = { BEEP_YEET_HOOK_ROOT: "", CLAUDE_PROJECT_DIR: root };
          for (const cwd of [lane, nested]) {
            const result = yield* runHook(root, "claude", { cwd, hook_event_name: "Stop" }, env);
            const decodedObject4 = yield* decodeObject(result.stdout);
            expect(decodedObject4).toEqual({});
          }
          const ownInbox = path.join(lane, ".beep", "inbox");
          yield* fs.makeDirectory(ownInbox, { recursive: true });
          const ownRow = yield* encodeUnknown({
            schemaVersion: "yeet-inbox/v1",
            kind: "base-conflict",
            id: "lane-conflict",
            severity: "P0",
            checkout: lane,
            capsule: { base: "origin/main" },
          });
          yield* fs.writeFileString(path.join(ownInbox, "failures.ndjson"), ownRow);
          const own = yield* runHook(root, "claude", { cwd: nested, hook_event_name: "Stop" }, env);
          const decodedObject5 = yield* decodeObject(own.stdout);
          expect(decodedObject5).toMatchObject({ decision: "block" });
          expect(own.stdout).toContain("lane-conflict");
          expect(own.stdout).not.toContain("coverage-live");
          const clone = yield* runHook(root, "claude", { cwd: root, hook_event_name: "Stop" }, env);
          const decodedObject6 = yield* decodeObject(clone.stdout);
          expect(decodedObject6).toMatchObject({ decision: "block" });
          expect(clone.stdout).toContain("coverage-live");
          const exists7 = yield* fs.exists(path.join(root, ".beep", "inbox", "acks", "coverage-live"));
          expect(exists7).toBe(false);
        })
      )
    );
  });

  it.layer(NodeServices.layer, { timeout: "15 seconds" })((it) => {
    it.effect("injects each severity at the intended Claude session boundary and deduplicates it", () =>
      withInbox(({ root }) =>
        Effect.gen(function* () {
          const payload = { cwd: root, hook_event_name: "SessionStart", session_id: "session-start" };
          const first = yield* runHook(root, "claude", payload);
          const second = yield* runHook(root, "claude", payload);

          expect(first.exitCode).toBe(0);
          expect(first.stderr).toBe("");
          expect(first.stdout).toContain("P0 Check / Coverage [coverage-live]");
          expect(first.stdout).toContain("P1 thread-1 [thread-live]");
          expect(first.stdout).toContain("P2 origin/main [drift-live]");
          expect(first.stdout).not.toContain("lint-stale");
          const decodedObject8 = yield* decodeObject(first.stdout);
          expect(decodedObject8).toMatchObject({
            hookSpecificOutput: { additionalContext: expect.stringContaining(wontfixAckForm) },
          });
          expect(second.stdout).toBe("");
        })
      )
    );
  });

  it.layer(NodeServices.layer, { timeout: "15 seconds" })((it) => {
    for (const event of ["Stop", "SubagentStop"]) {
      it.effect(`blocks ${event} once per P0 set in a stop chain and re-arms for fresh stops`, () =>
        withInbox(({ root }) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const payload = { cwd: root, hook_event_name: event, session_id: "stop-chain" };
            const first = yield* runHook(root, "claude", payload);
            expect(first.exitCode).toBe(0);
            const firstDecision = yield* decodeObject(first.stdout);
            expect(firstDecision).toMatchObject({ decision: "block" });
            const activePayload = { ...payload, stop_hook_active: true };
            const repeated = yield* runHook(root, "claude", activePayload);
            expect(repeated.exitCode).toBe(0);
            const released = yield* decodeObject(repeated.stdout);
            expect(released).not.toHaveProperty("decision");
            expect(released).toMatchObject({ systemMessage: expect.stringContaining("coverage-live") });
            expect(released).toMatchObject({ systemMessage: expect.stringContaining("already fired once") });
            const failuresPath = path.join(root, ".beep/inbox/failures.ndjson");
            const failures = yield* fs.readFileString(failuresPath);
            const next = yield* encodeUnknown({
              schemaVersion: "yeet-inbox/v1",
              kind: "check-failed",
              id: "another-p0",
              severity: "P0",
              checkout: root,
              ts: "2026-11-26T00:00:00Z",
              capsule: { headSha: "abc123", prNumber: 900, lane: "new failure" },
            });
            yield* fs.writeFileString(failuresPath, `${failures}${next}\n`);
            const newP0Result = yield* runHook(root, "claude", activePayload);
            const newP0Decision = yield* decodeObject(newP0Result.stdout);
            expect(newP0Decision).toMatchObject({
              decision: "block",
              reason: expect.stringContaining("another-p0"),
            });
            const nextRepeatResult = yield* runHook(root, "claude", activePayload);
            const nextRepeatDecision = yield* decodeObject(nextRepeatResult.stdout);
            expect(nextRepeatDecision).not.toHaveProperty("decision");
            const freshStopResult = yield* runHook(root, "claude", payload);
            const freshStopDecision = yield* decodeObject(freshStopResult.stdout);
            expect(freshStopDecision).toMatchObject({
              decision: "block",
            });
            const sessions = path.join(root, ".beep/inbox/sessions");
            const sessionNames = yield* fs.readDirectory(sessions);
            const names = A.filter(sessionNames, Str.endsWith(".json"));
            const stateText = yield* fs.readFileString(path.join(sessions, A.getUnsafe(names, 0)));
            const state = yield* decodeObject(stateText);
            expect(state).toMatchObject({
              schemaVersion: "yeet-hook-session/v1",
              stopBlockedIds: ["another-p0", "coverage-live"],
            });
          })
        )
      );
    }

    it.effect("keeps every P0 PreToolUse path context-only and blocks Stop until acknowledgement", () =>
      withInbox(({ ack, root }) =>
        Effect.gen(function* () {
          for (const toolName of ["Read", "Skill", "EnterPlanMode", "ToolSearch", "mcp__x__y"]) {
            const available = yield* decodeObject(
              (yield* runHook(root, "codex", {
                cwd: root,
                hook_event_name: "PreToolUse",
                session_id: "repair-session",
                tool_input: {},
                tool_name: toolName,
              })).stdout
            );
            expect(available).toMatchObject({
              hookSpecificOutput: { additionalContext: expect.stringContaining("coverage-live") },
            });
            expect(available).not.toHaveProperty("hookSpecificOutput.permissionDecision");
          }

          for (const toolName of ["Bash", "Write", "Edit", "NotebookEdit", "MultiEdit", "apply_patch"]) {
            const payload = {
              cwd: root,
              hook_event_name: "PreToolUse",
              session_id: `repair-${toolName}`,
              tool_input: { command: "bun run test" },
              tool_name: toolName,
            };
            const first = yield* decodeObject((yield* runHook(root, "codex", payload)).stdout);
            const second = yield* decodeObject((yield* runHook(root, "codex", payload)).stdout);
            expect(first).toMatchObject({
              hookSpecificOutput: {
                hookEventName: "PreToolUse",
                additionalContext: expect.stringContaining("[p0-attention]"),
              },
            });
            expect(first).not.toHaveProperty("hookSpecificOutput.permissionDecision");
            expect(second).toMatchObject({
              hookSpecificOutput: {
                hookEventName: "PreToolUse",
                additionalContext: expect.stringContaining("coverage-live"),
              },
            });
            expect(second).not.toHaveProperty("hookSpecificOutput.permissionDecision");
          }

          for (const [index, newWorkInput] of [
            { toolInput: { command: "git switch -c unrelated" }, toolName: "Bash" },
            { toolInput: {}, toolName: "Agent" },
            { toolInput: {}, toolName: "Task" },
            { toolInput: {}, toolName: "spawn_agent" },
          ].entries()) {
            const sessionId = `new-work-${index}`;
            const newWorkResult = yield* decodeObject(
              (yield* runHook(root, "codex", {
                cwd: root,
                hook_event_name: "PreToolUse",
                session_id: sessionId,
                tool_input: newWorkInput.toolInput,
                tool_name: newWorkInput.toolName,
              })).stdout
            );
            expect(newWorkResult).toMatchObject({
              hookSpecificOutput: {
                hookEventName: "PreToolUse",
                additionalContext: expect.stringContaining("[p0-new-work]"),
              },
            });
            expect(newWorkResult).not.toHaveProperty("hookSpecificOutput.permissionDecision");

            const repair = yield* decodeObject(
              (yield* runHook(root, "codex", {
                cwd: root,
                hook_event_name: "PreToolUse",
                session_id: sessionId,
                tool_input: { command: "bun run test" },
                tool_name: "Bash",
              })).stdout
            );
            expect(repair).toMatchObject({
              hookSpecificOutput: {
                hookEventName: "PreToolUse",
                additionalContext: expect.stringContaining("coverage-live"),
              },
            });
            expect(repair).not.toHaveProperty("hookSpecificOutput.permissionDecision");
          }

          const stop = yield* decodeObject(
            (yield* runHook(root, "codex", {
              cwd: root,
              hook_event_name: "Stop",
              session_id: "repair-session",
            })).stdout
          );

          expect(stop).toMatchObject({
            decision: "block",
            reason: expect.stringContaining(wontfixAckForm),
          });
          expect(stop).toMatchObject({
            reason: expect.stringContaining(environmentOnlyAckForm),
          });

          yield* ack("coverage-live");
          const clearStop = yield* decodeObject(
            (yield* runHook(root, "codex", {
              cwd: root,
              hook_event_name: "Stop",
              session_id: "repair-session",
            })).stdout
          );
          expect(clearStop).toStrictEqual({});

          const expiredAck = yield* encodeUnknown({
            schemaVersion: "yeet-ack/v1",
            id: "coverage-live",
            ackedAt: "2000-01-01T00:00:00Z",
            resolution: {
              kind: "waive",
              actor: "operator",
              expiresAt: "2000-01-01T01:00:00Z",
              reason: "temporary outage",
              shard: "Coverage",
            },
          });
          yield* ack("coverage-live", expiredAck);
          const expiredStop = yield* decodeObject(
            (yield* runHook(root, "codex", {
              cwd: root,
              hook_event_name: "Stop",
              session_id: "repair-session",
            })).stdout
          );
          expect(expiredStop).toMatchObject({ decision: "block" });
        })
      )
    );
  });

  it.layer(NodeServices.layer, { timeout: "15 seconds" })((it) => {
    it.effect("honors an active waiver with BSD date semantics", () =>
      withInbox(({ ack, root }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const bin = path.join(root, "bin");
          yield* fs.makeDirectory(bin);
          const datePath = path.join(bin, "date");
          yield* fs.writeFileString(
            datePath,
            `#!/usr/bin/env bash
case "$*" in
  *" -d "*) exit 1 ;;
  *" -j "*) printf '200' ;;
  *"+%s"*) printf '100' ;;
  *) exec /usr/bin/date "$@" ;;
esac
`
          );
          yield* fs.chmod(datePath, 0o755);
          const waiver = yield* encodeUnknown({
            schemaVersion: "yeet-ack/v1",
            id: "coverage-live",
            ackedAt: "2026-08-27T00:00:00Z",
            resolution: {
              kind: "waive",
              actor: "operator",
              expiresAt: "2026-08-27T01:00:00Z",
              reason: "temporary outage",
              shard: "Coverage",
            },
          });
          yield* ack("coverage-live", waiver);

          const stop = yield* decodeObject(
            (yield* runHook(
              root,
              "codex",
              { cwd: root, hook_event_name: "Stop", session_id: "bsd-date" },
              { PATH: `${bin}:${Bun.env.PATH ?? ""}` }
            )).stdout
          );
          expect(stop).toStrictEqual({});
        })
      )
    );
  });

  it.layer(NodeServices.layer, { timeout: "15 seconds" })((it) => {
    it.effect("renders a liveness-filtered Grok tail", () =>
      withInbox(({ root }) =>
        Effect.gen(function* () {
          const result = yield* runHook(root, "grok", {
            cwd: root,
            hook_event_name: "GrokTail",
            session_id: "grok-monitor",
          });

          expect(result.exitCode).toBe(0);
          expect(result.stderr).toBe("");
          expect(result.stdout).toContain("[yeet] inbox");
          expect(result.stdout).toContain("coverage-live");
          expect(result.stdout).toContain("thread-live");
          expect(result.stdout).toContain("drift-live");
          expect(result.stdout).not.toContain("lint-stale");
        })
      )
    );
  });
});

it.layer(NodeServices.layer, { timeout: "15 seconds" })((it) => {
  it.effect("renders merge-ready as good news with a PR ack and no denial", () =>
    withInbox(({ root }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const row = yield* encodeUnknown({
          schemaVersion: "yeet-inbox/v1",
          kind: "pr-merge-ready",
          id: "ready-7-head",
          severity: "P1",
          checkout: root,
          ts: "2026-09-16T00:00:00Z",
          capsule: {
            prNumber: 7,
            headSha: "head",
            url: "https://github.com/beep/repo/pull/7",
            readyAt: "2026-09-16T00:00:00Z",
            pushedAt: null,
            settledAt: null,
            closeoutAt: null,
            pushToReadyMs: null,
          },
        });
        yield* fs.writeFileString(`${root}/.beep/inbox/failures.ndjson`, `${row}\n`);
        yield* fs.remove(`${root}/.beep/inbox/dispatch.json`);
        const result = yield* runHook(root, "codex", {
          cwd: root,
          hook_event_name: "PreToolUse",
          session_id: "ready-test",
          tool_name: "Read",
          tool_input: {},
        });
        expect(result.exitCode).toBe(0);
        expect(result.stderr).toBe("");
        const output = yield* decodeObject(result.stdout);
        expect(output).toMatchObject({
          hookSpecificOutput: { additionalContext: expect.stringContaining("Good news, not incident work:") },
        });
        expect(result.stdout).toContain("P1 merge-ready [ready-7-head] PR #7");
        expect(result.stdout).toContain("--thread-url https://github.com/beep/repo/pull/7");
        expect(result.stdout).not.toContain("Fix this now");
        expect(output).not.toHaveProperty("hookSpecificOutput.permissionDecision");
      })
    )
  );
});

it.layer(NodeServices.layer, { timeout: "15 seconds" })((it) => {
  it.effect("surfaces P2 jobs at SessionStart and P1 jobs at PreToolUse without denial", () =>
    withInbox(
      Effect.fnUntraced(function* ({ root }) {
        const fs = yield* FileSystem.FileSystem;
        const rows = [
          {
            schemaVersion: "yeet-inbox/v1",
            kind: "proof-job-finished",
            id: "proof-job-green",
            severity: "P2",
            checkout: root,
            ts: "2026-09-15T00:00:00Z",
            capsule: { jobId: "green", phase: "finished" },
          },
          {
            schemaVersion: "yeet-inbox/v1",
            kind: "proof-job-finished",
            id: "proof-job-red",
            severity: "P1",
            checkout: root,
            ts: "2026-09-15T00:00:00Z",
            capsule: { jobId: "red" },
          },
        ];
        const encoded = yield* Effect.forEach(rows, (row) => encodeUnknown(row), { concurrency: 1 });
        yield* fs.writeFileString(`${root}/.beep/inbox/failures.ndjson`, `${A.join(encoded, "\n")}\n`);
        const start = yield* runHook(root, "claude", {
          cwd: root,
          hook_event_name: "SessionStart",
          session_id: "job-start",
        });
        expect(start.exitCode).toBe(0);
        expect(start.stderr).toBe("");
        expect(start.stdout).toContain("P2 proof job finished [proof-job-green]");
        expect(start.stdout).toContain("<id> is the whole value in square brackets");
        expect(start.stdout).toContain("--observed");
        const tool = yield* runHook(root, "claude", {
          cwd: root,
          hook_event_name: "PreToolUse",
          session_id: "job-tool",
          tool_name: "Read",
          tool_input: {},
        });
        expect(tool.exitCode).toBe(0);
        expect(tool.stderr).toBe("");
        expect(tool.stdout).toContain("P1 proof job finished [proof-job-red]");
        expect(tool.stdout).not.toContain("proof-job-green");
        expect(tool.stdout).not.toContain('"deny"');
      })
    )
  );
});

describe("Yeet inbox hook first-seen stamps", () => {
  it.layer(NodeServices.layer, { timeout: "15 seconds" })((it) => {
    it.effect("keeps unchanged clear state on disk and surfaces the next P0 immediately", () =>
      withInbox(({ ack, root }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const tool = {
            cwd: root,
            hook_event_name: "PreToolUse",
            session_id: "unchanged-session",
            tool_name: "Bash",
            tool_input: { command: "true" },
          };
          const initial = yield* runHook(root, "codex", tool);
          expect(initial.stdout).toContain("[p0-attention]");
          yield* ack("coverage-live");
          const cleared = yield* runHook(root, "codex", { ...tool, tool_name: "Read" });
          expect(cleared.stdout).toContain("thread-live");
          const sessionsDir = path.join(root, ".beep/inbox/sessions");
          const sessionNames = yield* fs.readDirectory(sessionsDir);
          const names = A.filter(sessionNames, Str.endsWith(".json"));
          expect(names).toHaveLength(1);
          const statePath = path.join(sessionsDir, A.getUnsafe(names, 0));
          const beforeText = yield* fs.readFileString(statePath);
          const before = yield* YeetHookSessionStateJson.decode(beforeText);
          const beforeObject = yield* decodeObject(beforeText);
          expect(beforeObject).toMatchObject({ incidentId: null });
          const beforeInfo = yield* fs.stat(statePath);
          const unchanged = yield* runHook(root, "codex", tool);
          expect(unchanged.stdout).toBe("");
          const stop = yield* runHook(root, "codex", { ...tool, hook_event_name: "Stop" });
          const stopped = yield* decodeObject(stop.stdout);
          expect(stopped).toEqual({});
          const afterInfo = yield* fs.stat(statePath);
          expect(afterInfo.ino).toEqual(beforeInfo.ino);
          expect(afterInfo.mtime).toEqual(beforeInfo.mtime);
          const unchangedText = yield* fs.readFileString(statePath);
          expect(unchangedText).toBe(beforeText);

          const failuresPath = path.join(root, ".beep/inbox/failures.ndjson");
          const failures = yield* fs.readFileString(failuresPath);
          const next = yield* encodeUnknown({
            schemaVersion: "yeet-inbox/v1",
            kind: "check-failed",
            id: "next-p0",
            severity: "P0",
            checkout: root,
            ts: "2026-11-06T00:00:00Z",
            capsule: { headSha: "abc123", prNumber: 900, lane: "next failure" },
          });
          yield* fs.writeFileString(failuresPath, `${failures}${next}\n`);
          const arrived = yield* runHook(root, "codex", { ...tool, tool_name: "Read" });
          expect(arrived.stdout).toContain("next-p0");
          const afterText = yield* fs.readFileString(statePath);
          const after = yield* YeetHookSessionStateJson.decode(afterText);
          expect(after.seenIds).toEqual(before.seenIds);
          expect(after.firstSeenAt["coverage-live"]).toBe(before.firstSeenAt["coverage-live"]);
          expect(after.firstSeenAt["thread-live"]).toBe(before.firstSeenAt["thread-live"]);
          expect(after.firstSeenAt["next-p0"]).toBeDefined();
          const rearmed = yield* runHook(root, "codex", tool);
          expect(rearmed.stdout).toContain("[p0-attention]");
        })
      )
    );

    it.effect("stamps each row's first injection once and keeps the session file's shape", () =>
      withInbox(({ root }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const sessionsDir = path.join(root, ".beep", "inbox", "sessions");
          const sessionFile = Effect.gen(function* () {
            const readDirectory9 = yield* fs.readDirectory(sessionsDir);
            const names = A.filter(readDirectory9, (name) => !Str.startsWith(".")(name));
            expect(names).toHaveLength(1);
            return path.join(sessionsDir, A.getUnsafe(names, 0));
          });
          const readState = Effect.gen(function* () {
            const sessionFile10 = yield* sessionFile;
            const text = yield* fs.readFileString(sessionFile10);
            const decodedObject11 = yield* decodeObject(text);
            expect(decodedObject11).toMatchObject({ schemaVersion: "yeet-hook-session/v1" });
            return yield* YeetHookSessionStateJson.decode(text);
          });
          const tool = {
            cwd: root,
            hook_event_name: "PreToolUse",
            session_id: "stamp-session",
            tool_input: {},
            tool_name: "Read",
          };

          // A P0 reaches the session at PreToolUse without entering seenIds; its
          // first injection is still stamped.
          const firstResult = yield* runHook(root, "claude", tool);
          expect(firstResult.exitCode).toBe(0);
          expect(firstResult.stderr).toBe("");
          expect(firstResult.stdout).toContain("coverage-live");
          const first = yield* readState;
          expect(first.seenIds).toStrictEqual([]);
          expect(R.keys(first.firstSeenAt)).toStrictEqual(["coverage-live"]);
          const coverageSeen = first.firstSeenAt["coverage-live"];
          expect(coverageSeen).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);

          // A later injection of the same row never moves its stamp.
          yield* TestClock.withLive(Effect.sleep("1100 millis"));
          yield* runHook(root, "claude", tool);
          expect((yield* readState).firstSeenAt["coverage-live"]).toBe(coverageSeen);

          // mark_seen stamps only the ids not already stamped.
          yield* runHook(root, "claude", {
            cwd: root,
            hook_event_name: "UserPromptSubmit",
            session_id: "stamp-session",
          });
          const marked = yield* readState;
          expect(marked.seenIds).toStrictEqual(["coverage-live", "thread-live"]);
          expect(marked.firstSeenAt["coverage-live"]).toBe(coverageSeen);
          expect(marked.firstSeenAt["thread-live"] ?? "").not.toBe(coverageSeen);

          // A file written before the map existed gains it additively: seenIds
          // and schemaVersion are kept, nothing is pruned.
          const sessionFile12 = yield* sessionFile;
          yield* fs.writeFileString(
            sessionFile12,
            '{"schemaVersion":"yeet-hook-session/v1","incidentId":null,"seenIds":["coverage-live","thread-live"]}\n'
          );
          yield* runHook(root, "claude", { cwd: root, hook_event_name: "SessionStart", session_id: "stamp-session" });
          const upgraded = yield* readState;
          expect(upgraded.seenIds).toStrictEqual(["coverage-live", "drift-live", "thread-live"]);
          expect(R.keys(upgraded.firstSeenAt)).toStrictEqual(["drift-live"]);
        })
      )
    );
  });
});

const hookExemptMarker = "# yeet-inbox: wave-exempt-kinds (parity-tested)";
const HookExemptKinds = S.String.pipe(S.Array, S.fromJsonString);
const decodeHookExemptKinds = S.decodeUnknownOption(HookExemptKinds);

// The JSON array on the one line under the marker, sorted. Any other shape,
// including a missing marker or a second line, reads as None.
const hookExemptKindsIn = (hookText: string): O.Option<ReadonlyArray<string>> => {
  const lines = Str.split(hookText, "\n");
  return pipe(
    A.findFirstIndex(lines, (line) => line === hookExemptMarker),
    O.flatMap((index) => A.get(lines, index + 1)),
    O.flatMap(Str.match(/^wave_exempt_kinds='(\[.*\])'$/)),
    O.flatMap((match) => O.fromUndefinedOr(match[1])),
    O.flatMap(decodeHookExemptKinds),
    O.map(A.sort(Order.String))
  );
};

const kitExemptKinds = A.sort(
  [...YeetInboxWaveExemptRowKind.literals, ...YeetInboxObservedRowKind.literals],
  Order.String
);

describe("Yeet inbox hook wave-exempt kinds", () => {
  it.layer(NodeServices.layer, { timeout: "15 seconds" })((it) => {
    it.effect("carries exactly the wave-exempt and observed kits on its one marked literal line", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const hookText = yield* fs.readFileString(hookPath);
        expect(A.filter(Str.split(hookText, "\n"), (line) => line === hookExemptMarker)).toHaveLength(1);
        assertSome(hookExemptKindsIn(hookText), kitExemptKinds);
        // The same parse notices drift on either side: a kind missing from the hook,
        // or a kind the hook carries that no kit has.
        const dropped = Str.replace('"review-thread"', '"review-threads"')(hookText);
        expect(O.getOrThrow(hookExemptKindsIn(dropped))).not.toStrictEqual(kitExemptKinds);
        const extra = Str.replace('["pr-comment",', '["base-drift","pr-comment",')(hookText);
        expect(O.getOrThrow(hookExemptKindsIn(extra))).not.toStrictEqual(kitExemptKinds);
      })
    );
  });

  it.layer(NodeServices.layer, { timeout: "15 seconds" })((it) => {
    it.effect(
      "keeps review threads and comments across a push, drops superseded drift and conflicts, and honours a cleared ack",
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-yeet-hook-exempt-" });
          const inbox = path.join(root, ".beep", "inbox");
          yield* fs.makeDirectory(path.join(root, ".git"), { recursive: true });
          yield* fs.makeDirectory(path.join(inbox, "acks"), { recursive: true });
          const onHead = (headSha: string) => ({ headSha, prNumber: 900 });
          const row = (kind: string, id: string, severity: string, capsule: object) => ({
            schemaVersion: "yeet-inbox/v1",
            kind,
            id,
            severity,
            checkout: root,
            ts: "2026-09-25T00:00:00Z",
            capsule,
          });
          const conflict = (headSha: string) => ({
            ...onHead(headSha),
            base: "origin/main",
            link: "https://github.com/beep/beep/pull/900",
            mergeable: "CONFLICTING",
            mergeStateStatus: "DIRTY",
          });
          const rows = [
            row("review-thread", "thread-old", "P1", { ...onHead("old111"), threadId: "PRRT_1", link: null }),
            row("pr-comment", "comment-old", "P1", {
              ...onHead("old111"),
              author: "reviewer",
              link: "https://github.com/beep/beep/pull/900#issuecomment-1",
            }),
            row("base-drift", "drift-old", "P2", { ...onHead("old111"), base: "origin/main" }),
            row("base-conflict", "conflict-old", "P0", conflict("old111")),
            row("base-conflict", "conflict-new", "P0", conflict("new222")),
          ];
          const encodedRows = yield* Effect.forEach(rows, (value) => encodeUnknown(value), { concurrency: 1 });
          yield* fs.writeFileString(path.join(inbox, "failures.ndjson"), `${A.join(encodedRows, "\n")}\n`);
          const argument = path.join(inbox, "dispatch.json");
          const encodedUnknown = yield* encodeUnknown({
            schemaVersion: "yeet-dispatch/v1",
            capsuleIds: ["conflict-new"],
            headSha: "new222",
            prNumber: 900,
            sessionStartedAt: "2026-09-25T00:00:00Z",
            updatedAt: "2026-09-25T00:00:00Z",
          });
          yield* fs.writeFileString(argument, encodedUnknown);

          const started = yield* runHook(root, "claude", {
            cwd: root,
            hook_event_name: "SessionStart",
            session_id: "exempt-session",
          });
          expect(started.exitCode).toBe(0);
          expect(started.stderr).toBe("");
          expect(started.stdout).toContain("[thread-old]");
          // A comment row renders its PR and comment URL through the hook's generic
          // label, with no comment-specific branch in the hook.
          expect(started.stdout).toContain(
            "P1 pr-comment [comment-old] PR #900 https://github.com/beep/beep/pull/900#issuecomment-1"
          );
          expect(started.stdout).toContain(
            "P0 origin/main [conflict-new] PR #900 https://github.com/beep/beep/pull/900"
          );
          expect(started.stdout).not.toContain("drift-old");
          expect(started.stdout).not.toContain("conflict-old");

          const blocked = yield* decodeObject(
            (yield* runHook(root, "claude", { cwd: root, hook_event_name: "Stop", session_id: "exempt-session" }))
              .stdout
          );
          expect(blocked).toMatchObject({ decision: "block", reason: expect.stringContaining("conflict-new") });

          // The monitor's cleared receipt acknowledges the row like any closing move.
          const receipt = YeetAckReceipt.make({
            ackedAt: "2026-09-25T00:05:00Z",
            id: "conflict-new",
            resolution: YeetAckClearedResolution.make({
              headSha: "new222",
              mergeable: "MERGEABLE",
              mergeStateStatus: "CLEAN",
              jobId: O.none(),
              unit: O.none(),
            }),
          });
          yield* fs.writeFileString(
            path.join(inbox, "acks", "conflict-new"),
            `${yield* YeetAckReceiptJson.encode(receipt)}\n`
          );
          const stopped = yield* decodeObject(
            (yield* runHook(root, "claude", { cwd: root, hook_event_name: "Stop", session_id: "exempt-session" }))
              .stdout
          );
          expect(stopped).toStrictEqual({});
        })
    );
  });
});
