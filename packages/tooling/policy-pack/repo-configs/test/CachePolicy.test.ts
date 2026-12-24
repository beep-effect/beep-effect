import { CacheEvidenceReference, CacheTaskConfiguration } from "@beep/repo-configs/cache";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const isEvidence = S.is(CacheEvidenceReference);
const isConfiguration = S.is(CacheTaskConfiguration);
const sha256 = Str.repeat(64)("a");

describe("cache policy schemas", () => {
  it.each([".beep/receipts/run.json", "standards/cache-baseline/tasks.jsonc", "@scope/file.json"])(
    "accepts the checkout-relative evidence path %s",
    (path) => {
      expect(isEvidence({ path, sha256 })).toBe(true);
    }
  );

  it.each(["", "/private/raw.log", "../outside.json", "receipts/../outside.json", "receipts//run.json"])(
    "rejects the absolute, escaping or empty evidence path %j",
    (path) => {
      expect(isEvidence({ path, sha256 })).toBe(false);
    }
  );

  it("rejects evidence without a full content digest", () => {
    expect(isEvidence({ path: "receipts/run.json", sha256: "missing" })).toBe(false);
  });

  it("requires every reviewed Turbo setting and a named log mode", () => {
    const configuration = {
      cache: true,
      inputs: ["$TURBO_DEFAULT$"],
      env: [],
      passThroughEnv: [],
      outputs: [],
      dependsOn: ["^build"],
      persistent: false,
      interactive: false,
      interruptible: false,
      outputLogs: "full",
    };
    expect(isConfiguration(configuration)).toBe(true);
    expect(isConfiguration({ ...configuration, outputLogs: "" })).toBe(false);
    expect(isConfiguration({ cache: true })).toBe(false);
  });
});
