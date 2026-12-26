import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Str from "effect/String";
import type { ActionEnvironmentShape } from "../ActionEnvironment.ts";

/**
 * Whether `RUNNER_OS` says Windows. `false` when unset — off a runner, the
 * POSIX shape is the honest default.
 *
 * **Example** (Compose a runner-platform lookup)
 *
 * ```ts
 * import { isWindowsRunner } from "@beep/github-actions/internal/runner";
 * import { ActionEnvironment } from "@beep/github-actions/ActionEnvironment";
 * import * as Effect from "effect/Effect";
 *
 * const program = Effect.gen(function* () {
 *   const env = yield* ActionEnvironment;
 *   return yield* isWindowsRunner(env);
 * });
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @internal
 * @category predicates
 * @since 0.0.0
 */
export const isWindowsRunner = (env: ActionEnvironmentShape): Effect.Effect<boolean> =>
  Effect.map(env.getOptional("RUNNER_OS"), (found) => O.exists(found, (os) => Str.toLowerCase(os) === "windows"));
