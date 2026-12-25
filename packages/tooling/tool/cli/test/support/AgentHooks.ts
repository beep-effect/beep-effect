/**
 * Runs the shell hooks of `.claude/hooks` and reads back the rows they write.
 *
 * @packageDocumentation
 */
import * as NodeURL from "node:url";
import { LiteralKit } from "@beep/schema/LiteralKit";
import { Sha256Hex, Sha256HexFromBytes } from "@beep/schema/Sha256";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

const exactKeys = { onExcessProperty: "error" } as const;

/** The checkout that holds the hooks, with a trailing slash. */
export const agentHookRepoRoot = NodeURL.fileURLToPath(new URL("../../../../../../", import.meta.url));

/** The agent kinds that send permission notices. */
export const PermissionAgentKind = LiteralKit(["claude-code", "codex-cli"]);

/** Type for {@link PermissionAgentKind}. */
export type PermissionAgentKind = typeof PermissionAgentKind.Type;

/** The hook events `permission-notice.sh` records. */
export const PermissionHookEvent = LiteralKit([
  "PreToolUse",
  "PermissionRequest",
  "PostToolUse",
  "PostToolUseFailure",
  "PermissionDenied",
  "PostToolBatch",
  "UserPromptSubmit",
  "SessionEnd",
]);

const PermissionEventRow = S.Struct({
  ts: S.String.check(S.isPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)),
  agentKind: PermissionAgentKind,
  sessionId: Sha256Hex,
  agentId: S.String,
  hookEvent: PermissionHookEvent,
  toolName: S.String,
  toolUseId: S.String,
});

const decodePermissionEventRowJson = S.decodeUnknownEffect(S.fromJsonString(PermissionEventRow), exactKeys);
const encodePermissionEventRowJson = S.encodeUnknownEffect(S.fromJsonString(PermissionEventRow));

/** Decodes one `permission-notice.sh` row and refuses any further key. */
export const decodePermissionEventRow = (row: unknown) => decodePermissionEventRowJson(row);

/** Encodes one `permission-notice.sh` row. */
export const encodePermissionEventRow = (row: unknown) => encodePermissionEventRowJson(row);

const HookRegistrations = S.Struct({
  hooks: S.Record(S.String, S.Array(S.Struct({ hooks: S.Array(S.Struct({ command: S.String })) }))),
});

const decodeHookRegistrationsJson = S.decodeEffect(S.fromJsonString(HookRegistrations));

/** Decodes the hook commands of an agent settings file, by event. */
export const decodeHookRegistrations = (settings: string) => decodeHookRegistrationsJson(settings);

const CircuitBreakerProbe = LiteralKit(["op", "gh", "network"]);
const PositiveInt = S.Int.check(S.isGreaterThan(0));

const CircuitBreakerEvent = S.Struct({
  schemaVersion: S.tag("circuit-breaker-event/v1"),
  ts: S.DateTimeUtcFromString,
  probe: CircuitBreakerProbe,
  caller: S.Literals(["claude-code", "codex-cli", "hook", "operator"]),
  breakerRev: S.NonEmptyString,
  evidenceTier: S.tag("derived"),
  outcome: S.Union([
    S.Struct({ status: S.tag("probe-succeeded") }),
    S.Struct({ status: S.tag("tripped"), exitCode: PositiveInt, retryAfterEpochMs: S.Natural }),
    S.Struct({ status: S.tag("retry-skipped"), retryAfterEpochMs: S.Natural }),
    S.Struct({ status: S.tag("coordination-skipped") }),
    S.Struct({ status: S.tag("reset") }),
  ]).pipe(S.toTaggedUnion("status")),
});

const decodeCircuitBreakerEventJson = S.decodeUnknownEffect(S.fromJsonString(CircuitBreakerEvent), exactKeys);

/** Decodes one `circuit-breaker.sh` event row and refuses any further key. */
export const decodeCircuitBreakerEvent = (row: unknown) => decodeCircuitBreakerEventJson(row);

const CircuitBreakerOpenState = S.Struct({
  schemaVersion: S.tag("circuit-breaker-open/v1"),
  probe: CircuitBreakerProbe,
  breakerRev: S.NonEmptyString,
  trippedEpochMs: S.Natural,
  retryAfterEpochMs: S.Natural,
  exitCode: PositiveInt,
});

const decodeCircuitBreakerOpenStateJson = S.decodeUnknownEffect(S.fromJsonString(CircuitBreakerOpenState), exactKeys);

/** Decodes the open state file of `circuit-breaker.sh` and refuses any further key. */
export const decodeCircuitBreakerOpenState = (state: unknown) => decodeCircuitBreakerOpenStateJson(state);

/** The salted digest `permission-notice.sh` writes in place of a raw session id. */
export const permissionSessionDigest = (rawSessionId: string) =>
  S.decodeEffect(Sha256HexFromBytes)(new TextEncoder().encode(`beep-permission-notice\0${rawSessionId}`));

/** Runs one hook and collects its output; an empty `stdin` leaves standard input closed. */
export const runAgentHook = Effect.fnUntraced(function* (
  executable: string,
  args: ReadonlyArray<string>,
  env: Readonly<Record<string, string>>,
  stdin = ""
) {
  const handle = yield* ChildProcess.make(executable, args, {
    cwd: NodeURL.fileURLToPath(new URL("../../../../../../", import.meta.url)),
    extendEnv: true,
    env,
    stdin: Str.isEmpty(stdin) ? "ignore" : { stream: Stream.encodeText(Stream.make(stdin)), endOnDone: true },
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

  return { exitCode, stderr, stdout };
});

/** Every row of the NDJSON files in a folder, by file name and then by row; none when the folder is absent. */
export const ndjsonRows = Effect.fnUntraced(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  if (!(yield* fs.exists(directory))) return A.empty<string>();

  const files = yield* fs.readDirectory(directory);
  const rows = yield* Effect.forEach(
    A.sort(files, Str.Order),
    (file) => Effect.map(fs.readFileString(path.join(directory, file)), Str.split("\n")),
    { concurrency: 1 }
  );
  return A.filter(A.flatten(rows), Str.isNonEmpty);
});
