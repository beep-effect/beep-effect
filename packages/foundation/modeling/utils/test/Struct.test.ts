import { it } from "@beep/test-runner";
import { Struct } from "@beep/utils";
import { describe, expect, expectTypeOf } from "@effect/vitest";
import * as A from "effect/Array";
import * as R from "effect/Record";

describe("@beep/utils Struct.entries", () => {
  it("returns key-value pairs for string keys", () => {
    const source = { a: "foo", b: 1 };
    const result = Struct.entries(source);
    expect(result).toEqual([
      ["a", "foo"],
      ["b", 1],
    ]);
  });

  it("excludes symbol keys", () => {
    const sym = Symbol("sym");
    const source = { a: "foo", [sym]: true };
    const result = Struct.entries(source);
    expect(result).toEqual([["a", "foo"]]);
  });
});

describe("@beep/utils Struct.keys", () => {
  it("returns string keys of an object", () => {
    const source = { a: "foo", b: 1, c: true };
    const result = Struct.keys(source);
    expect(result).toEqual(["a", "b", "c"]);
  });

  it("excludes symbol keys", () => {
    const sym = Symbol("sym");
    const source = { a: "foo", [sym]: true };
    const result = Struct.keys(source);
    expect(result).toEqual(["a"]);
  });
});

describe("@beep/utils Struct.fromEntries", () => {
  it("keeps prototype-sensitive entries non-enumerable", () => {
    const result = Struct.fromEntries([["__proto__", { polluted: true }]] as const);
    const descriptor = Object.getOwnPropertyDescriptor(result, "__proto__");
    const assigned = Object.assign({}, result);

    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect(R.has<string, unknown>(result, "__proto__")).toBe(true);
    expect(descriptor?.enumerable).toBe(false);
    expect(descriptor?.value).toEqual({ polluted: true });
    expect(Object.getPrototypeOf(assigned)).toBe(Object.prototype);
    expect(R.has<string, unknown>(result, "polluted")).toBe(false);
  });

  it("creates an object from entries", () => {
    const result = Struct.fromEntries([
      ["a", 1],
      ["b", "hello"],
    ] as const);
    expect(result).toEqual({ a: 1, b: "hello" });
  });

  it("preserves a literal union in the key slot of homogeneous entries", () => {
    const keys = ["alpha", "beta"] as const;
    const result = Struct.fromEntries(A.map(keys, (key) => [key, 1] as const));

    expectTypeOf(result).toEqualTypeOf<{ alpha: 1; beta: 1 }>();
    expect(result).toEqual({ alpha: 1, beta: 1 });
  });

  it("roundtrips with entries", () => {
    const source = { x: 10, y: 20 };
    const result = Struct.fromEntries(Struct.entries(source));
    expect(result).toEqual(source);
  });

  it("last value wins for duplicate keys", () => {
    const result = Struct.fromEntries([
      ["a", 1],
      ["a", 2],
    ] as const);
    expect(result).toEqual({ a: 2 });
  });

  it("supports symbol keys", () => {
    const sym = Symbol("sym");
    const result = Struct.fromEntries([
      ["a", "alpha"],
      [sym, true],
    ] as const);

    expect(result.a).toBe("alpha");
    expect(result[sym]).toBe(true);
  });
});
