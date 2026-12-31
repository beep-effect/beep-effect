import * as S from "effect/Schema"

import { $CliKitId } from "./CliKitId.ts"

const $I = $CliKitId.create("internal/isExitCode")

const ExitCode = S.Int.check(S.isBetween({ minimum: 0, maximum: 255 })).pipe(
  $I.annoteSchema("ExitCode", { description: "A POSIX process exit status: an integer from 0 through 255." })
)

/**
 * Whether `code` is an exit status a POSIX process can carry: an integer in
 * `0..255`. `NaN`, fractions and out-of-range values all fail — a relational
 * check alone would admit `NaN`.
 *
 * **Example** (Validate POSIX exit status bounds)
 *
 * ```ts import.meta.vitest name="Validate POSIX exit status bounds"
 * import { isExitCode } from "./isExitCode.ts"
 *
 * isExitCode(255) // => true
 * isExitCode(256) // => false
 * isExitCode(Number.NaN) // => false
 * ```
 *
 * @category predicates
 */
export const isExitCode: (code: number) => boolean = S.is(ExitCode)
