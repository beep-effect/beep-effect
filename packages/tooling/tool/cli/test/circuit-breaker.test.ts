import { it } from "@beep/test-runner";
import { NodeServices } from "@effect/platform-node";
import { expect } from "@effect/vitest";
import { assertFalse, assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import {
  agentHookRepoRoot,
  decodeCircuitBreakerEvent,
  decodeCircuitBreakerOpenState,
  ndjsonRows,
  runAgentHook,
} from "./support/AgentHooks.ts";

const claudeBreakerPath = `${agentHookRepoRoot}.claude/hooks/circuit-breaker.sh`;
const codexBreakerPath = `${agentHookRepoRoot}.codex/hooks/circuit-breaker.sh`;
const CANARY = "CIRCUIT-BREAKER-COMMAND-CONTENT-CANARY";
const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));

interface BreakerStore {
  readonly eventDir: string;
  readonly evidenceRoot: string;
  readonly markerPath: string;
  readonly openStatePath: string;
  readonly stateHome: string;
}

const makeBreakerStore = Effect.fnUntraced(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const stateHome = yield* fs.makeTempDirectoryScoped({ prefix: "beep-circuit-breaker-" });
  const evidenceRoot = path.join(stateHome, "beep", "agent-evidence");

  return {
    eventDir: path.join(evidenceRoot, "circuit-breaker", "events"),
    evidenceRoot,
    markerPath: path.join(stateHome, CANARY),
    openStatePath: path.join(evidenceRoot, "circuit-breaker", "open", "op.json"),
    stateHome,
  } satisfies BreakerStore;
});

const runBreaker = (store: BreakerStore, args: ReadonlyArray<string>, breakerPath = claudeBreakerPath) =>
  runAgentHook(breakerPath, args, {
    HOME: store.stateHome,
    PATH: "/usr/bin:/bin",
    XDG_STATE_HOME: store.stateHome,
    BEEP_AGENT_EVIDENCE_ROOT: store.evidenceRoot,
    BEEP_CIRCUIT_BREAKER_COOLDOWN_SECONDS: "900",
    BEEP_CIRCUIT_BREAKER_REV: "shared-cooldown-1",
    BEEP_HOOK_PULSE_DISARM_SENTINEL: "",
  });

const decodedEvents = Effect.fnUntraced(function* (store: BreakerStore) {
  const rows = yield* ndjsonRows(store.eventDir);
  return yield* Effect.forEach(rows, (row) => decodeCircuitBreakerEvent(row), { concurrency: 1 });
});

it.layer(NodeServices.layer)("agent command circuit breaker", (it) => {
  it.effect("trips once across agent adapters, labels the retry skip, and recovers only after reset", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const store = yield* makeBreakerStore();

      const failed = yield* runBreaker(store, ["run", "op", "claude-code", "--", "/bin/false"]);
      expect(failed).toEqual({ exitCode: 1, stderr: "", stdout: "" });

      const readFileString2 = yield* fs.readFileString(store.openStatePath);
      const openState = yield* decodeCircuitBreakerOpenState(readFileString2);
      expect(openState.probe).toBe("op");
      expect(openState.exitCode).toBe(1);
      expect(openState.retryAfterEpochMs).toBeGreaterThan(openState.trippedEpochMs);

      const skipped = yield* runBreaker(
        store,
        ["run", "op", "codex-cli", "--", "/usr/bin/touch", store.markerPath],
        codexBreakerPath
      );
      expect(skipped).toEqual({ exitCode: 75, stderr: "", stdout: "" });
      const exists3 = yield* fs.exists(store.markerPath);
      pipe(exists3, assertFalse);

      const reset = yield* runBreaker(store, ["reset", "op", "operator"]);
      expect(reset).toEqual({ exitCode: 0, stderr: "", stdout: "" });
      const exists4 = yield* fs.exists(store.openStatePath);
      pipe(exists4, assertFalse);

      const succeeded = yield* runBreaker(store, ["run", "op", "codex-cli", "--", "/bin/true"]);
      expect(succeeded).toEqual({ exitCode: 0, stderr: "", stdout: "" });

      const events = yield* decodedEvents(store);
      expect(A.map(events, ({ outcome }) => outcome.status)).toEqual([
        "tripped",
        "retry-skipped",
        "reset",
        "probe-succeeded",
      ]);
      expect(A.map(events, ({ caller }) => caller)).toEqual(["claude-code", "codex-cli", "operator", "codex-cli"]);
      const eventRows5 = yield* ndjsonRows(store.eventDir);
      pipe(
        A.every(eventRows5, (row) => !Str.includes(CANARY)(row)),
        assertTrue
      );
    })
  );

  it.effect("refuses malformed shared state without running or guessing", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const store = yield* makeBreakerStore();
      yield* fs.makeDirectory(path.dirname(store.openStatePath), { recursive: true });
      const encodedJson = yield* encodeJson({ schemaVersion: "unknown", command: CANARY, retryAfterEpochMs: 0 });
      yield* fs.writeFileString(store.openStatePath, encodedJson);

      const run = yield* runBreaker(store, ["run", "op", "claude-code", "--", "/usr/bin/touch", store.markerPath]);
      expect(run).toEqual({ exitCode: 76, stderr: "", stdout: "" });
      const exists6 = yield* fs.exists(store.markerPath);
      pipe(exists6, assertFalse);

      const events = yield* decodedEvents(store);
      expect(A.map(events, ({ outcome }) => outcome.status)).toEqual(["coordination-skipped"]);
      const eventRows7 = yield* ndjsonRows(store.eventDir);
      pipe(
        A.every(eventRows7, (row) => !Str.includes(CANARY)(row)),
        assertTrue
      );
    })
  );
});
