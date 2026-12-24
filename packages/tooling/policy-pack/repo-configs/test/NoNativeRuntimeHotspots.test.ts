import {
  isNoNativeRuntimeErrorFile,
  isNoNativeRuntimeExtraCheckHotspot,
  NO_NATIVE_RUNTIME_ERROR_FILES,
  NO_NATIVE_RUNTIME_EXTRA_CHECK_PATTERNS,
} from "@beep/repo-configs/laws/NoNativeRuntimeHotspots";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";

describe("NoNativeRuntimeHotspots", () => {
  it("keeps explicit legacy files in blocking scope", () => {
    expect(isNoNativeRuntimeErrorFile(NO_NATIVE_RUNTIME_ERROR_FILES[0])).toBe(true);
    expect(isNoNativeRuntimeErrorFile("packages/law-practice/domain/src/index.ts")).toBe(false);
  });

  it("matches explicit extra-check hotspots", () => {
    expect(isNoNativeRuntimeExtraCheckHotspot("tooling/cli/src/commands/Laws/index.ts")).toBe(true);
    expect(isNoNativeRuntimeExtraCheckHotspot("packages/law-practice/domain/src/index.ts")).toBe(false);
    expect(NO_NATIVE_RUNTIME_EXTRA_CHECK_PATTERNS).not.toHaveLength(0);
  });
});
