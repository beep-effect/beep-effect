/**
 * The parsed values of the four audience flags (`--audience`, `--human`, `--agent`, `--ci`).
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $CliKitId } from "@beep/identity/packages";
import * as S from "effect/Schema";
import { AudienceFlagValues } from "./internal/scanAudience.ts";

const $I = $CliKitId.create("CliAudience");

/**
 * One array per flag, with one entry for every occurrence on the command line.
 *
 * **Example** (Validate shared audience flags)
 *
 * ```ts
 * import { AudienceFlagInput } from "@beep/cli-kit/CliAudience";
 * import * as S from "effect/Schema";
 *
 * console.log(S.is(AudienceFlagInput)({ audience: [], human: [], agent: [true], ci: [] })) // true
 * ```
 *
 * @public
 * @category models
 * @since 0.0.0
 */
export const AudienceFlagInput = S.Struct(AudienceFlagValues.fields).pipe(
  $I.annoteSchema("AudienceFlagInput", { description: "The four audience flag arrays shared onto a root command." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type AudienceFlagInput = typeof AudienceFlagInput.Type;
