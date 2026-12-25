import { CacheTaskConfiguration } from "@beep/repo-configs/cache";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as S from "effect/Schema";

const isConfiguration = S.is(CacheTaskConfiguration);

describe("cache policy schemas", () => {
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
