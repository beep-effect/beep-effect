import { it } from "@beep/test-runner";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem";
import { describe, expect } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import {
  decodeEvidenceMode,
  EvidenceMode,
  EvidencePaths,
  EvidenceRun,
  EvidenceWriteScript,
  generateReplayEvidence,
} from "@/projection/Evidence";

const aboxPath = "test/fixtures/abox.ttl";
const journalPath = "test/fixtures/journal.ndjson";
const mismatchFixturePath = "test/fixtures/admission-journal-v1-mismatch.ndjson";
const frozenRecord = "# frozen dated record — must survive every check run\n";

const PlatformLive = Layer.merge(BunFileSystem.layer, BunCrypto.layer);

const scratchPaths = Effect.fn("EvidenceTest.scratchPaths")(function* (journal: string) {
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "ciops-evidence-" });
  const evidence = `${directory}/s7-replay-evidence.md`;
  yield* fs.writeFileString(evidence, frozenRecord);
  return EvidencePaths.make({ abox: aboxPath, journal, evidence });
});

const readEvidence = Effect.fn("EvidenceTest.readEvidence")(function* (paths: EvidencePaths) {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.readFileString(paths.evidence);
});

describe("@beep/ciops replay evidence", () => {
  it.effect("decodes a bare argv as the read-only check mode", () =>
    Effect.gen(function* () {
      const decodedEvidenceMode = yield* decodeEvidenceMode(
        ["bun", "scripts/generate-replay-evidence.ts"],
        EvidenceWriteScript.Enum["evidence:s7:write"]
      );
      expect(decodedEvidenceMode).toBe(EvidenceMode.Enum.check);
      const decodedEvidenceMode1 = yield* decodeEvidenceMode(
        ["bun", "scripts/generate-replay-evidence.ts", "--check"],
        EvidenceWriteScript.Enum["evidence:s7:write"]
      );
      expect(decodedEvidenceMode1).toBe(EvidenceMode.Enum.check);
    })
  );

  it.effect("decodes --write as the opt-in write mode", () =>
    Effect.gen(function* () {
      const decodedEvidenceMode2 = yield* decodeEvidenceMode(
        ["bun", "scripts/generate-replay-evidence.ts", "--write"],
        EvidenceWriteScript.Enum["evidence:s7:write"]
      );
      expect(decodedEvidenceMode2).toBe(EvidenceMode.Enum.write);
    })
  );

  it.effect("refuses --check together with --write", () =>
    Effect.gen(function* () {
      const argv = ["bun", "script.ts", "--check", "--write"];
      const failure = yield* Effect.flip(decodeEvidenceMode(argv, EvidenceWriteScript.Enum["evidence:s7:write"]));
      const lanePlanFailure = yield* Effect.flip(
        decodeEvidenceMode(argv, EvidenceWriteScript.Enum["evidence:lane-plan:write"])
      );

      expect(failure._tag).toBe("PolicyDecodeError");
      expect(failure.message).toContain("bun run evidence:s7:write");
      expect(lanePlanFailure._tag).toBe("PolicyDecodeError");
      expect(lanePlanFailure.message).toContain("bun run evidence:lane-plan:write");
      expect(lanePlanFailure.message).not.toContain(EvidenceWriteScript.Enum["evidence:s7:write"]);
    })
  );

  it.layer(PlatformLive, { timeout: "10 seconds" })((it) => {
    it.effect("reports the missing journal without overwriting evidence", () =>
      Effect.gen(function* () {
        const paths = yield* scratchPaths("test/fixtures/missing.ndjson");
        const failure = yield* Effect.flip(generateReplayEvidence(EvidenceMode.Enum.write, paths));
        expect(failure.message).toBe(`Failed to read repo-relative artifact "${paths.journal}".`);
        const unchanged = yield* readEvidence(paths);
        expect(unchanged).toBe(frozenRecord);
      })
    );

    it.effect("reports an unwritable evidence destination after a matching replay", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const evidence = yield* fs.makeTempDirectoryScoped();
        const paths = EvidencePaths.make({ abox: aboxPath, journal: journalPath, evidence });
        const failure = yield* Effect.flip(generateReplayEvidence(EvidenceMode.Enum.write, paths));
        expect(failure.message).toBe(`Failed to write repo-relative artifact "${evidence}".`);
      })
    );

    it.effect("check mode validates the frozen replay without touching the evidence file", () =>
      Effect.gen(function* () {
        const paths = yield* scratchPaths(journalPath);
        const run = yield* generateReplayEvidence(EvidenceMode.Enum.check, paths);

        expect(S.is(EvidenceRun)(run)).toBe(true);
        expect(EvidenceMode.is.check(run.mode)).toBe(true);
        expect(Str.includes("PASS")(run.rendered)).toBe(true);
        const readEvidence3 = yield* readEvidence(paths);
        expect(readEvidence3, "scratch copies keep committed exploration evidence outside every test write").toBe(
          frozenRecord
        );
      })
    );

    it.effect("write mode regenerates the evidence file after the replay matched", () =>
      Effect.gen(function* () {
        const paths = yield* scratchPaths(journalPath);
        const run = yield* generateReplayEvidence(EvidenceMode.Enum.write, paths);

        expect(EvidenceMode.is.write(run.mode)).toBe(true);
        const readEvidence4 = yield* readEvidence(paths);
        expect(readEvidence4).toBe(run.rendered);
      })
    );

    it.effect("write mode leaves the evidence file untouched when the replay diverges", () =>
      Effect.gen(function* () {
        const paths = yield* scratchPaths(mismatchFixturePath);
        const failure = yield* Effect.flip(generateReplayEvidence(EvidenceMode.Enum.write, paths));

        expect(failure._tag).toBe("ReplayMismatchError");
        const readEvidence5 = yield* readEvidence(paths);
        expect(readEvidence5).toBe(frozenRecord);
      })
    );
  });
});
