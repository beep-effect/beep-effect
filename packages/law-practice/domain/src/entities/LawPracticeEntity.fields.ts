/**
 * Shared law-practice entity field schemas.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $LawPracticeDomainId } from "@beep/identity/packages";
import * as S from "effect/Schema";

const $I = $LawPracticeDomainId.create("entities/LawPracticeEntity.fields");

/**
 * **Example** (Make fixture key from string)
 *
 * ```ts
 * import { LawPracticeFixtureKey } from "@beep/law-practice-domain"
 *
 * const fixtureKey = LawPracticeFixtureKey.make("claim.1")
 * console.log(fixtureKey)
 * ```
 *
 * @category value-objects
 * @since 0.0.0
 */
export const LawPracticeFixtureKey = S.NonEmptyString.pipe(
  $I.annoteSchema("LawPracticeFixtureKey", {
    description: "Stable non-empty fixture key used to link law-practice proof entities.",
  })
);

/**
 * **Example** (Annotate typed fixture key)
 *
 * ```ts
 * import { LawPracticeFixtureKey, type LawPracticeFixtureKey as LawPracticeFixtureKeyType } from "@beep/law-practice-domain"
 *
 * const fixtureKey: LawPracticeFixtureKeyType = LawPracticeFixtureKey.make("claim.1")
 * console.log(fixtureKey)
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type LawPracticeFixtureKey = typeof LawPracticeFixtureKey.Type;

/**
 * **Example** (Make non-empty legal text)
 *
 * ```ts
 * import { LawPracticeText } from "@beep/law-practice-domain"
 *
 * const text = LawPracticeText.make("A widget comprising a hinge.")
 * console.log(text)
 * ```
 *
 * @category value-objects
 * @since 0.0.0
 */
export const LawPracticeText = S.NonEmptyString.pipe(
  $I.annoteSchema("LawPracticeText", {
    description: "Non-empty legal text stored on law-practice proof entities.",
  })
);

/**
 * **Example** (Annotate typed legal text)
 *
 * ```ts
 * import { LawPracticeText, type LawPracticeText as LawPracticeTextType } from "@beep/law-practice-domain"
 *
 * const text: LawPracticeTextType = LawPracticeText.make("A widget comprising a hinge.")
 * console.log(text)
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type LawPracticeText = typeof LawPracticeText.Type;
