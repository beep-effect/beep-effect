import { Fn } from "@beep/schema/Fn";
import { it } from "@beep/test-runner";
import { Str } from "@beep/utils";
import { describe, expect } from "@effect/vitest";
import { assertExitFailure, assertTrue } from "@effect/vitest/utils";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { pipe } from "effect/Function";
import * as S from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";

describe("Fn schema", () => {
  it.effect(
    "decodes and encodes runtime functions without wrapping them",
    Effect.fnUntraced(function* () {
      const schema = Fn({
        input: S.FiniteFromString,
        output: S.FiniteFromString,
      });
      const handler = (count: number) => count + 1;

      const value = yield* S.decodeEffect(schema)(handler);
      expect(value).toBe(handler);
      const value1 = yield* S.encodeEffect(schema)(handler);
      expect(value1).toBe(handler);
    })
  );

  it.effect(
    "rejects non-function inputs",
    Effect.fnUntraced(function* () {
      const schema = Fn({ output: S.String });

      const failure1 = yield* Effect.exit(S.decodeUnknownEffect(schema)(null));
      pipe(failure1, Exit.isFailure, assertTrue);
      if (Exit.isFailure(failure1)) {
        expect(Cause.pretty(failure1.cause)).toContain("Expected @beep/schema/Fn/Fn");
      }
    })
  );

  it("defaults errorSchema to Schema.Never", () => {
    const schema = Fn({ output: S.String });

    expect(schema.errorSchema).toBe(S.Never);
  });
});

describe("Fn thunks", () => {
  it.effect("validates transformed failures against the schema type side", () =>
    Effect.gen(function* () {
      const schema = Fn({
        output: S.String,
        error: S.FiniteFromString,
      });
      const impl = schema.implementEffect(() => Effect.fail(2));
      const result = yield* Effect.exit(impl());

      assertExitFailure(result, Cause.fail(2));
      expect(schema.errorSchema).toBe(S.FiniteFromString);
    })
  );

  it.effect("validates transformed outputs against the schema type side", () =>
    Effect.gen(function* () {
      const schema = Fn({ output: S.FiniteFromString });
      const impl = schema.implement(() => 2);

      const impl2 = yield* impl();
      expect(impl2).toBe(2);
      expect(schema.inputSchema).toBe(S.Never);
      expect(schema.outputSchema).toBe(S.FiniteFromString);
    })
  );

  it.effect("preserves handler failures for implementEffect", () =>
    Effect.gen(function* () {
      const schema = Fn({
        output: S.String,
        error: S.String,
      });
      const impl = schema.implementEffect(() => Effect.fail("boom" as const));
      const result = yield* Effect.exit(impl());

      assertExitFailure(result, Cause.fail("boom"));
    })
  );

  it.effect("passes the outcome of a handler through when no error schema is given", () =>
    Effect.gen(function* () {
      const schema = Fn({ output: S.NonEmptyString });
      const failed = yield* Effect.exit(schema.implementEffect(() => Effect.fail("boom" as const))());
      const succeeded = yield* schema.implementEffect(() => Effect.succeed("hello"))();
      const refused = yield* Effect.exit(schema.implementEffect(() => Effect.succeed(""))());

      assertExitFailure(failed, Cause.fail("boom"));
      expect(succeeded).toBe("hello");
      pipe(refused, Exit.isFailure, assertTrue);
    })
  );

  it.effect("validates the output of a handler that declares an error schema", () =>
    Effect.gen(function* () {
      const schema = Fn({ output: S.NonEmptyString, error: S.String });
      const succeeded = yield* schema.implementEffect(() => Effect.succeed("hello"))();
      const refused = yield* Effect.exit(schema.implementEffect(() => Effect.succeed(""))());

      expect(succeeded).toBe("hello");
      pipe(refused, Exit.isFailure, assertTrue);
    })
  );

  it("treats explicit Never and Void inputs as thunks", () => {
    const never = Fn({ input: S.Never, output: S.String });
    const nothing = Fn({ input: S.Void, output: S.String });

    expect(never.inputSchema).toBe(S.Never);
    expect(nothing.inputSchema).toBe(S.Void);
    expect(nothing.implementSync(() => "hello")()).toBe("hello");
  });

  it("provides a synchronous helper for service-free schemas", () => {
    const schema = Fn({ output: S.String });
    const impl = schema.implementSync(() => "hello");

    expect(impl()).toBe("hello");
  });

  it.effect("preserves defects without validating them against errorSchema", () =>
    Effect.gen(function* () {
      const schema = Fn({
        output: S.String,
        error: S.String,
      });
      const impl = schema.implementEffect(() => Effect.die("boom"));
      const cause = yield* impl().pipe(Effect.sandbox, Effect.flip);

      expect(Cause.hasDies(cause)).toBe(true);
      expect(Cause.hasFails(cause)).toBe(false);
    })
  );
});

describe("Fn unary functions", () => {
  it.effect("decodes transformed inputs before running the handler", () =>
    Effect.gen(function* () {
      const schema = Fn({
        input: S.FiniteFromString,
        output: S.String,
      });
      const impl = schema.implement((count) => `${count + 1}`);

      const impl3 = yield* impl("1");
      expect(impl3).toBe("2");
    })
  );

  it.effect("validates input before calling the handler", () =>
    Effect.gen(function* () {
      const schema = Fn({
        input: S.Finite,
        output: S.String,
      });

      let called = false;
      const impl = schema.implementEffect((count) => {
        called = true;
        return Effect.succeed(`${count}`);
      });
      const result = yield* Effect.exit(impl("nope"));

      expect(called).toBe(false);
      pipe(result, Exit.isFailure, assertTrue);
      if (Exit.isFailure(result)) {
        pipe(result.cause, Cause.hasFails, assertTrue);
      }
    })
  );

  it.effect("validates output values from implement", () =>
    Effect.gen(function* () {
      const schema = Fn({
        input: S.Finite,
        output: S.NonEmptyString,
      });
      const impl = schema.implement(() => "");
      const result = yield* Effect.exit(impl(1));

      pipe(result, Exit.isFailure, assertTrue);
      if (Exit.isFailure(result)) {
        pipe(result.cause, Cause.hasFails, assertTrue);
      }
    })
  );

  it.effect("validates failure values from implementEffect", () =>
    Effect.gen(function* () {
      const schema = Fn({
        input: S.Finite,
        output: S.String,
        error: S.NonEmptyString,
      });
      const impl = schema.implementEffect(() => Effect.fail(""));
      const result = yield* Effect.exit(impl(1));

      pipe(result, Exit.isFailure, assertTrue);
      if (Exit.isFailure(result)) {
        pipe(result.cause, Cause.hasFails, assertTrue);
      }
      if (Exit.isFailure(result)) {
        expect(SchemaIssue.isIssue(Cause.squash(result.cause))).toBe(true);
      }
    })
  );

  it.effect("passes the outcome of a unary handler through when no error schema is given", () =>
    Effect.gen(function* () {
      const schema = Fn({ input: S.FiniteFromString, output: S.String });
      const succeeded = yield* schema.implementEffect((count) => Effect.succeed(`${count + 1}`))("1");
      const failed = yield* Effect.exit(schema.implementEffect(() => Effect.fail("boom" as const))("1"));

      expect(succeeded).toBe("2");
      assertExitFailure(failed, Cause.fail("boom"));
    })
  );

  it("throws a schema error from implementSync when the input does not decode", () => {
    const schema = Fn({ input: S.Finite, output: S.String });
    const impl = schema.implementSync((count) => `${count}`);

    expect(() => impl("nope")).toThrow(S.SchemaError);
  });

  it("supports implementSync for transformed input schemas", () => {
    const schema = Fn({
      input: S.FiniteFromString,
      output: S.FiniteFromString,
    });
    const impl = schema.implementSync((count) => count + 1);

    expect(impl("1")).toBe(2);
  });

  it("supports void outputs", () => {
    const schema = Fn({
      input: S.String,
      output: S.Void,
    });
    const impl = schema.implementSync(() => undefined);

    expect(impl("beep")).toBeUndefined();
  });

  it.effect("handles structured payloads", () =>
    Effect.gen(function* () {
      const schema = Fn({
        input: S.Struct({
          name: S.String,
          age: S.FiniteFromString,
        }),
        output: S.Struct({
          id: S.String,
          label: S.NonEmptyString,
        }),
      });
      const impl = schema.implement(({ name, age }) => ({
        id: `${Str.toLowerCase(name)}-${age}`,
        label: `${name} (${age})`,
      }));

      const impl4 = yield* impl({ name: "Ada", age: "10" });
      expect(impl4).toEqual({
        id: "ada-10",
        label: "Ada (10)",
      });
    })
  );
});

describe("Fn convenience exports", () => {
  it("preserves explicit undefined thunk semantics and statics across annotate", () => {
    const schema = Fn({
      input: S.Undefined,
      output: S.String,
      error: S.Finite,
    });
    const annotated = schema.annotate({
      description: "Annotated thunk",
    });

    expect(schema.inputSchema).toBe(S.Undefined);
    expect(annotated.inputSchema).toBe(S.Undefined);
    expect(schema.errorSchema).toBe(S.Finite);
    expect(annotated.errorSchema).toBe(S.Finite);
    expect(annotated.implementSync(() => "hello")()).toBe("hello");
  });

  it("derives formatter and equivalence instances", () => {
    const schema = Fn({
      input: S.String,
      output: S.String,
    });
    const formatter = S.toFormatter(schema);
    const equivalence = S.toEquivalence(schema);
    const handler = () => "hello";

    expect(formatter(handler)).toBe("[Function]");
    expect(equivalence(handler, handler)).toBe(true);
    expect(equivalence(handler, () => "hello")).toBe(false);
  });
});
