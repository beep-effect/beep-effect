/**
 * The parsed values of the four audience flags (`--audience`, `--human`, `--agent`, `--ci`).
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as S from "effect/Schema"

import { $CliKitId } from "./internal/CliKitId.ts"
import { AudienceFlagValues } from "./internal/scanAudience.ts"

const $I = $CliKitId.create("CliAudience")

/**
 * One array per flag, with one entry for every occurrence on the command line.
 *
 * **Example** (Validate shared audience flags)
 *
 * ```ts import.meta.vitest name="Validate shared audience flags"
 * import { AudienceFlagInput } from "@beep/cli-kit/CliAudience";
 * import * as S from "effect/Schema";
 *
 * S.is(AudienceFlagInput)({ audience: [], human: [], agent: [true], ci: [] }) // => true
 * ```
 *
 * @category models
 */
export const AudienceFlagInput = S.Struct(AudienceFlagValues.fields).pipe(
  $I.annoteSchema("AudienceFlagInput", { description: "The four audience flag arrays shared onto a root command." })
)

/**
 * @category type-level
 */
export type AudienceFlagInput = typeof AudienceFlagInput.Type
