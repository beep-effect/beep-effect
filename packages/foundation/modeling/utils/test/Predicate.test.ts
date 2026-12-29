import { it } from "@beep/test-runner";
import { throwInTest } from "@beep/test-runner/throwInTest";
import { P } from "@beep/utils";
import { describe, expect } from "@effect/vitest";

describe("Predicate utilities", () => {
  it("detects objects that cannot be safely reflected", () => {
    const blocked = new Proxy(
      {},
      {
        ownKeys: () => throwInTest(new Error("blocked")),
      }
    );

    expect(P.hasInspectableObjectShape({ ok: true })).toBe(true);
    expect(P.hasInspectableObjectShape("value")).toBe(true);
    expect(P.hasInspectableObjectShape(blocked)).toBe(false);
  });
});
