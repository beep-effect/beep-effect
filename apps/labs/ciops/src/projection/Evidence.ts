/**
 * Frozen S7 replay-evidence program: argv mode decoding and the write-gated
 * replay run shared by the `evidence:s7` / `evidence:s7:write` scripts.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $CiopsId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import * as FileSystem from "effect/FileSystem";
import * as S from "effect/Schema";
import { decodeAdmissionPolicyParams } from "./AboxPolicy.ts";
import { decodeAdmissionJournal, renderReplayEvidence, replayAdmissionJournal, requireReplayMatch } from "./Replay.ts";
import { PolicyDecodeError } from "./Schemas.ts";
import type { ReplayReport, ReplayWindowError } from "./Replay.ts";
import type { ReplayMismatchError } from "./Schemas.ts";

const $I = $CiopsId.create("projection/Evidence");

/**
 * Run mode of the replay-evidence script.
 *
 * `check` recomputes and validates the replay without touching the committed
 * record; `write` regenerates the frozen evidence file and is opt-in only.
 *
 * **Example** (Recognize the write mode)
 *
 * ```ts
 * import { EvidenceMode } from "@/projection/Evidence"
 *
 * console.log(EvidenceMode.is.write("write")) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const EvidenceMode = LiteralKit(["check", "write"]).pipe(
  $I.annoteSchema("EvidenceMode", {
    description: "Replay-evidence run mode: read-only check (default) or opt-in regeneration.",
  })
);

/**
 * Decoded run mode accepted by {@link EvidenceMode}.
 *
 * @see {@link EvidenceMode} for runtime decoding and literal helpers.
 * @category models
 * @since 0.0.0
 */
export type EvidenceMode = typeof EvidenceMode.Type;

/**
 * A committed evidence record no longer equals the bytes a check-mode run recomputed.
 *
 * **Details**
 *
 * Check mode never writes, so drift is reported as this typed failure naming
 * the committed path; the `:write` sibling script is the only path that
 * regenerates the record.
 *
 * **Example** (Construct a golden drift failure)
 *
 * ```ts
 * import { EvidenceDriftError } from "@/projection/Evidence"
 *
 * const error = EvidenceDriftError.make({
 *   path: "test/fixtures/lane-plan-v1.ttl",
 *   message: "drifted from the emitted lane plan"
 * })
 * console.log(error._tag) // "EvidenceDriftError"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class EvidenceDriftError extends S.TaggedError<EvidenceDriftError, { readonly brand: unique symbol }>(
  $I`EvidenceDriftError`
)(
  "EvidenceDriftError",
  { path: S.String, message: S.String },
  $I.annoteError<EvidenceDriftError>("EvidenceDriftError", {
    description: "A committed evidence record differs from the bytes a check-mode run recomputed.",
  })
) {}

/**
 * Repo-relative inputs and output of one replay-evidence run.
 *
 * **Example** (Describe the frozen S6 packet)
 *
 * ```ts
 * import { EvidencePaths } from "@/projection/Evidence"
 *
 * const paths = EvidencePaths.make({
 *   abox: "graphs/abox.ttl",
 *   journal: "snapshot/raw/journal.ndjson",
 *   evidence: "research/s7-replay-evidence.md"
 * })
 * console.log(paths.evidence) // "research/s7-replay-evidence.md"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EvidencePaths extends S.Opaque<EvidencePaths, { readonly brand: unique symbol }>()(
  S.Struct({
    abox: S.String,
    journal: S.String,
    evidence: S.String,
  }).pipe(
    $I.annoteSchema("EvidencePaths", {
      description: "Policy A-Box, admission journal and evidence report paths for one replay run.",
    })
  )
) {}

/**
 * The package-owned `:write` script that regenerates one frozen evidence record.
 *
 * **Details**
 *
 * Each generator passes its own write command to {@link decodeEvidenceMode} for conflict diagnostics.
 *
 * **Example** (Name the lane-plan write script)
 *
 * ```ts
 * import { EvidenceWriteScript } from "@/projection/Evidence"
 *
 * console.log(EvidenceWriteScript.is["evidence:lane-plan:write"]("evidence:lane-plan:write")) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const EvidenceWriteScript = LiteralKit(["evidence:s7:write", "evidence:lane-plan:write"]).pipe(
  $I.annoteSchema("EvidenceWriteScript", {
    description: "The package script that regenerates one frozen evidence record (`:write` sibling of a check script).",
  })
);

/**
 * Type of {@link EvidenceWriteScript}.
 *
 * @category schemas
 * @since 0.0.0
 */
export type EvidenceWriteScript = typeof EvidenceWriteScript.Type;

const conflictingModes = (writeScript: EvidenceWriteScript) =>
  PolicyDecodeError.make({
    message: `\`--check\` and \`--write\` are mutually exclusive; regenerate the frozen evidence with \`bun run ${writeScript}\`.`,
  });

/**
 * Decodes the script argv into an {@link EvidenceMode}.
 *
 * **Details**
 *
 * The absence of `--write` is the read-only `check` mode, so a bare
 * `bun run evidence:s7` can never rewrite the dated record. Passing both
 * flags is a typed failure rather than a silent precedence choice, and the
 * refusal names the caller's own `writeScript` so the hint is never another
 * record's regenerate command.
 *
 * **Example** (Default to check mode)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { decodeEvidenceMode } from "@/projection/Evidence"
 *
 * console.log(Effect.runSync(decodeEvidenceMode(["bun", "script.ts"], "evidence:s7:write"))) // "check"
 * ```
 *
 * @category decoding
 * @since 0.0.0
 */
export const decodeEvidenceMode = Effect.fn("Evidence.decodeEvidenceMode")(function* (
  argv: ReadonlyArray<string>,
  writeScript: EvidenceWriteScript
): Effect.fn.Return<EvidenceMode, PolicyDecodeError> {
  const write = A.contains(argv, "--write");
  if (write && A.contains(argv, "--check")) {
    return yield* conflictingModes(writeScript);
  }
  return write ? EvidenceMode.Enum.write : EvidenceMode.Enum.check;
});

const ioFailure = (operation: string, path: string) =>
  PolicyDecodeError.make({ message: `Failed to ${operation} repo-relative artifact "${path}".` });

const readArtifact = Effect.fn("Evidence.readArtifact")(function* (
  path: string
): Effect.fn.Return<string, PolicyDecodeError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.readFileString(path).pipe(Effect.mapError(() => ioFailure("read", path)));
});

const writeEvidence = Effect.fn("Evidence.writeEvidence")(function* (
  path: string,
  content: string
): Effect.fn.Return<void, PolicyDecodeError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.writeFileString(path, content).pipe(Effect.mapError(() => ioFailure("write", path)));
});

const utf8 = new TextEncoder();

const sha256Bytes = Effect.fn("Evidence.sha256Bytes")(function* (
  bytes: Uint8Array
): Effect.fn.Return<string, PolicyDecodeError, Digest.Digest> {
  const crypto = yield* Digest.Digest;
  const digest = yield* crypto
    .digest(Digest.sha256, bytes)
    .pipe(Effect.mapError(() => PolicyDecodeError.make({ message: "Failed to digest a replay artifact." })));
  return Hex.encode(digest);
});

const sha256 = (content: string) => sha256Bytes(utf8.encode(content));

/**
 * Outcome of one replay-evidence run: the validated report and its rendering.
 *
 * **Example** (Describe a passing check run)
 *
 * ```ts
 * import { EvidenceRun } from "@/projection/Evidence"
 *
 * const run = EvidenceRun.make({ mode: "check", rendered: "# S7 replay evidence\n\nPASS" })
 * console.log(run.mode) // "check"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EvidenceRun extends S.Opaque<EvidenceRun, { readonly brand: unique symbol }>()(
  S.Struct({
    mode: EvidenceMode,
    rendered: S.String,
  }).pipe(
    $I.annoteSchema("EvidenceRun", {
      description: "Mode and rendered Markdown of a replay-evidence run that passed the differential replay.",
    })
  )
) {}

/**
 * Replays the frozen journal against the policy A-Box and, only in `write`
 * mode and only after the replay matched, regenerates the evidence file.
 *
 * **Details**
 *
 * `requireReplayMatch` runs before any write, so a diverging replay can never
 * overwrite a good committed record. The rendering is computed first and
 * printed when the replay diverges, so the FAIL table (expected versus
 * projected nonces) stays available for diagnosis. `check` mode never touches
 * the file system beyond reading its inputs.
 *
 * **Example** (Validate without writing)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { EvidencePaths, generateReplayEvidence } from "@/projection/Evidence"
 *
 * const program = generateReplayEvidence("check", EvidencePaths.make({
 *   abox: "graphs/abox.ttl",
 *   journal: "snapshot/raw/journal.ndjson",
 *   evidence: "research/s7-replay-evidence.md"
 * }))
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export const generateReplayEvidence = Effect.fn("Evidence.generateReplayEvidence")(function* (
  mode: EvidenceMode,
  paths: EvidencePaths
): Effect.fn.Return<
  EvidenceRun,
  PolicyDecodeError | ReplayMismatchError | ReplayWindowError,
  FileSystem.FileSystem | Digest.Digest
> {
  const artifacts = yield* Effect.all(
    { abox: readArtifact(paths.abox), journal: readArtifact(paths.journal) },
    { concurrency: 2 }
  );
  const policy = yield* decodeAdmissionPolicyParams(artifacts.abox);
  const events = yield* decodeAdmissionJournal(artifacts.journal);
  const policyDigest = yield* sha256(artifacts.abox);
  const journalDigest = yield* sha256(artifacts.journal);
  const replayed: ReplayReport = yield* replayAdmissionJournal(policy, events, policyDigest, journalDigest);
  const rendered = renderReplayEvidence(replayed, journalDigest);

  const report = yield* requireReplayMatch(replayed).pipe(Effect.tapError(() => Console.log(rendered)));
  if (EvidenceMode.is.write(mode)) {
    yield* writeEvidence(paths.evidence, rendered);
  }
  return EvidenceRun.make({ mode, rendered: renderReplayEvidence(report, journalDigest) });
});
