import { it } from "@beep/test-runner";
import { throwInTest } from "@beep/test-throw";
import { P } from "@beep/utils";
import { describe, expect } from "@effect/vitest";

describe("Predicate utilities", () => {
  it("checks required properties in data-first and data-last forms", () => {
    expect(P.hasProperties({ foo: 1, bar: 2 }, ["foo", "bar"] as const)).toBe(true);
    expect(P.hasProperties("foo", "bar")({ foo: 1, bar: 2 })).toBe(true);
    expect(P.hasProperties({ foo: 1 }, ["foo", "bar"] as const)).toBe(false);
    expect(P.hasProperties(null, ["foo"] as const)).toBe(false);
  });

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
