/**
 * Source: the `@beep/identity` registry (oa namespace).
 * Pinned source: https://www.w3.org/ns/oa.ttl (retrievedSnapshot:2026-11-19).
 * License: LicenseRef-W3C-Document. Web Annotation Vocabulary, W3C Recommendation 2017-02-23. Copyright World Wide Web Consortium; W3C liability, trademark and document use rules apply. Curated term names projected to TypeScript.
 * Do not edit by hand.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { RegistryVocab } from "@beep/identity/Registry";

/**
 * Web Annotation namespace IRI, read from the identity registry.
 *
 * **Example** (Read the Web Annotation namespace IRI)
 *
 * ```ts import.meta.vitest name="Read the Web Annotation namespace IRI"
 * import { OA_NAMESPACE } from "@beep/rdf/Vocab/generated/Oa.terms"
 *
 * OA_NAMESPACE // => "http://www.w3.org/ns/oa#"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const OA_NAMESPACE = RegistryVocab.oa.iri;

/**
 * Web Annotation term locals, read from the identity registry.
 *
 * **Example** (Read the Web Annotation term inventory)
 *
 * ```ts import.meta.vitest name="Read the Web Annotation term inventory"
 * import { OA_TERMS } from "@beep/rdf/Vocab/generated/Oa.terms"
 *
 * OA_TERMS.length > 0 // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const OA_TERMS = RegistryVocab.oa.terms;
