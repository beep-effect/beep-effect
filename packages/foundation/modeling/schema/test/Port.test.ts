import { Port } from "@beep/schema/Port";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { pipe } from "effect/Function";
import * as Option from "effect/Option";
import * as S from "effect/Schema";

const decodeUnknownPort = S.decodeUnknownEffect(Port);
const decodeUnknownPortEffect = S.decodeUnknownEffect(Port);
const isPort2 = S.is(Port);

const portMinimum = 1;
const portMaximum = 65_535;
const PortArbitrary = Arbitrary.schema(Port);

describe("Port", () => {
  it.effect(
    "accepts inclusive transport port boundaries",
    Effect.fnUntraced(function* () {
      const decodedUnknownPort = yield* decodeUnknownPort(portMinimum);
      expect(decodedUnknownPort).toBe(portMinimum);
      const decodedUnknownPort1 = yield* decodeUnknownPort(443);
      expect(decodedUnknownPort1).toBe(443);
      const decodedUnknownPort2 = yield* decodeUnknownPort(portMaximum);
      expect(decodedUnknownPort2).toBe(portMaximum);
    })
  );

  it.effect(
    "rejects reserved port zero and values above the 16-bit port space",
    Effect.fnUntraced(function* () {
      const zero = yield* Effect.exit(decodeUnknownPort(0));
      const aboveMaximum = yield* Effect.exit(decodeUnknownPort(portMaximum + 1));

      pipe(zero, Exit.isFailure, assertTrue);
      pipe(aboveMaximum, Exit.isFailure, assertTrue);
    })
  );

  it.effect(
    "rejects non-integer and non-number inputs",
    Effect.fnUntraced(function* () {
      const fractional = yield* Effect.exit(decodeUnknownPort(1.5));
      const string = yield* Effect.exit(decodeUnknownPort("443"));

      pipe(fractional, Exit.isFailure, assertTrue);
      pipe(string, Exit.isFailure, assertTrue);
    })
  );

  it.effect(
    "uses the annotated range error message",
    Effect.fnUntraced(function* () {
      const failure1 = yield* Effect.exit(decodeUnknownPortEffect(0));
      pipe(failure1, Exit.hasFails, assertTrue);
      if (Exit.isFailure(failure1) && Exit.hasFails(failure1)) {
        expect(pipe(failure1.cause, Cause.findErrorOption, Option.getOrThrow).message).toContain(
          "Expected a valid transport port number between 1 and 65535"
        );
      }
    })
  );

  it.effect.prop(
    "derives arbitrary values inside the port range",
    [PortArbitrary],
    Effect.fnUntraced(function* ([value]) {
      expect(isPort2(value)).toBe(true);
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(portMinimum);
      expect(value).toBeLessThanOrEqual(portMaximum);

      return true;
    }),
    { arbitrary: fcRuns(100) }
  );
});
