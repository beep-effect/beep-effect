import { BunRuntime } from "@effect/platform-bun";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import {
  decodeEvidenceMode,
  EvidenceMode,
  EvidencePaths,
  EvidenceWriteScript,
  generateReplayEvidence,
} from "@/projection/Evidence";
import type { EvidenceRun } from "@/projection/Evidence";

const paths = EvidencePaths.make({
  abox: "test/fixtures/abox.ttl",
  journal: "test/fixtures/journal.ndjson",
  evidence: "test/fixtures/s7-replay-evidence.md",
});

// decision: opt-in-evidence-writes
const generate = Effect.gen(function* () {
  const mode: EvidenceMode = yield* decodeEvidenceMode(process.argv, EvidenceWriteScript.Enum["evidence:s7:write"]);
  const run: EvidenceRun = yield* generateReplayEvidence(mode, paths);
  if (EvidenceMode.is.check(run.mode)) {
    yield* Console.log(run.rendered);
  }
}).pipe(Effect.withSpan("S7Evidence.generate"));

BunRuntime.runMain(
  BunFileSystem.layer.pipe(
    Layer.merge(BunCrypto.layer),
    Layer.build,
    Effect.flatMap((context) => Effect.provide(generate, context)),
    Effect.scoped
  )
);
