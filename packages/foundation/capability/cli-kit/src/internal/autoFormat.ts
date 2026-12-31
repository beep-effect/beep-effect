import * as Effect from "effect/Effect"
import * as O from "effect/Option"

import type { AudienceKind } from "@beep/runtime-env"
import { CurrentRuntimeEnv } from "@beep/runtime-env"

/**
 * Whether the environment says the program runs under GitHub Actions, whose runner reads workflow commands out of
 * the log.
 *
 * **Details**
 *
 * `CurrentRuntimeEnv` is read if the environment has it and is not required: without it, the answer is no.
 *
 * **Example** (Detect a run without environment services)
 *
 * ```ts import.meta.vitest name="Detect a run without environment services"
 * import { underGithubActions } from "./autoFormat.ts"
 * import * as Effect from "effect/Effect"
 *
 * Effect.runSync(underGithubActions) // => false
 * ```
 *
 * @category predicates
 */
export const underGithubActions: Effect.Effect<boolean> = Effect.gen(function* () {
  const runtime = yield* Effect.serviceOption(CurrentRuntimeEnv)
  return O.contains(
    O.flatMap(runtime, (env) => env.ci),
    "github-actions"
  )
})

/**
 * The renderer an audience gets when nothing says otherwise: a person is painted, a machine reads plain text.
 *
 * **Details**
 *
 * A CI gets GitHub's log format only where `CurrentRuntimeEnv` says it is GitHub Actions; that service is read if the
 * environment has it and is not required. Shared by `Doc.print` and the failure report.
 *
 * **Example** (Choose plain output for an agent)
 *
 * ```ts import.meta.vitest name="Choose plain output for an agent"
 * import { autoFormat } from "./autoFormat.ts"
 * import * as Effect from "effect/Effect"
 *
 * Effect.runSync(autoFormat("agent")) // => "plain"
 * ```
 *
 * @category formatting
 */
export const autoFormat = Effect.fn("AutoFormat.autoFormat")(function* (
  audience: AudienceKind
): Effect.fn.Return<"plain" | "ansi" | "githubLog"> {
  if (audience === "human") return "ansi"
  if (audience === "agent") return "plain"
  return (yield* underGithubActions) ? "githubLog" : "plain"
})
