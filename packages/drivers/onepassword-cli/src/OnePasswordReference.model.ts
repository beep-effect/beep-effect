/**
 * 1Password secret-reference value object.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $OnepasswordCliId } from "@beep/identity";
import * as S from "effect/Schema";

const $I = $OnepasswordCliId.create("OnePasswordReference.model");

const onePasswordReferencePattern = /^op:\/\/[^/]+\/[^/]+\/[^/]+(?:\/[^/]+)?$/;

const OnePasswordReferenceChecks = S.makeFilterGroup([
  S.isPattern(
    onePasswordReferencePattern,
    $I.annote("OnePasswordReferencePatternCheck", {
      title: "1Password reference pattern",
      description: "Requires an op://vault/item/field reference, with an optional section segment.",
      message: "OnePasswordReference must look like op://vault/item/field",
    })
  ),
]);

/**
 * **Details**
 *
 * This value is a reference only. It is safe for manifests, approvals, and
 * validators because it never contains the resolved secret value.
 *
 * **Example** (Decoding a 1Password reference)
 *
 * ```ts
 * import { OnePasswordReference } from "@beep/onepassword-cli/OnePasswordReference.model"
 * import * as S from "effect/Schema"
 *
 * const reference = S.decodeUnknownSync(OnePasswordReference)(
 *   "op://BEEP_SECRETS/OpenAI/api_key"
 * )
 *
 * console.log(reference.startsWith("op://")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const OnePasswordReference = S.String.check(OnePasswordReferenceChecks).pipe(
  S.brand("OnePasswordReference"),
  $I.annoteSchema("OnePasswordReference", {
    identifier: "OnePasswordReference",
    title: "1Password reference",
    description: "A typed reference to a 1Password item field, never the plaintext secret value.",
  })
);

/**
 * **Example** (Typing a decoded reference)
 *
 * ```ts
 * import { OnePasswordReference } from "@beep/onepassword-cli/OnePasswordReference.model"
 * import * as S from "effect/Schema"
 *
 * const reference: OnePasswordReference = S.decodeUnknownSync(OnePasswordReference)(
 *   "op://BEEP_SECRETS/OpenAI/api_key"
 * )
 *
 * console.log(reference)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type OnePasswordReference = typeof OnePasswordReference.Type;
