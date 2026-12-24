import * as Effect from "effect/Effect";
import * as R from "effect/Record";

type EnvironmentValues = Readonly<Record<string, string | undefined>>;

const assignEnvironment = (values: EnvironmentValues): void => {
  for (const [name, value] of R.toEntries(values)) {
    if (value === undefined) {
      delete Bun.env[name];
    } else {
      Bun.env[name] = value;
    }
  }
};

/**
 * Sets environment variables, or unsets those given as `undefined`, until the caller's scope closes.
 *
 * **Gotchas**
 *
 * The process environment is shared. Consume this only from sequential test bodies.
 *
 * **Example** (Unset a variable for one test)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { holdEnvironment } from "./ProcessEnvironment.ts"
 *
 * const reading = Effect.gen(function* () {
 *   yield* holdEnvironment({ BEEP_EXAMPLE: undefined })
 *   return Bun.env.BEEP_EXAMPLE === undefined
 * })
 * Effect.runPromise(Effect.scoped(reading)).then(console.log) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const holdEnvironment = Effect.fn("ProcessEnvironment.holdEnvironment")(function* (values: EnvironmentValues) {
  yield* Effect.acquireRelease(
    Effect.sync((): EnvironmentValues => {
      const previous = R.map(values, (_value, name) => Bun.env[name]);
      assignEnvironment(values);
      return previous;
    }),
    (previous) => Effect.sync(() => assignEnvironment(previous))
  );
});
