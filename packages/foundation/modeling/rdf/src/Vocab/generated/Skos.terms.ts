/**
 * Source: the `@beep/identity` registry (skos namespace).
 * Pinned source: https://www.w3.org/2009/08/skos-reference/skos.rdf (datedSnapshot:2009-08-18).
 * License: LicenseRef-W3C-Document. SKOS Simple Knowledge Organization System Reference, W3C Recommendation 2009-08-18. Copyright World Wide Web Consortium; W3C liability, trademark and document use rules apply. Curated term names projected to TypeScript.
 * Do not edit by hand.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { RegistryVocab } from "@beep/identity/Registry";

/**
 * SKOS namespace IRI, read from the identity registry.
 *
 * **Example** (Read the SKOS namespace IRI)
 *
 * ```ts import.meta.vitest name="Read the SKOS namespace IRI"
 * import { SKOS_NAMESPACE } from "@beep/rdf/Vocab/generated/Skos.terms"
 *
 * SKOS_NAMESPACE // => "http://www.w3.org/2004/02/skos/core#"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const SKOS_NAMESPACE = RegistryVocab.skos.iri;

/**
 * SKOS term locals, read from the identity registry.
 *
 * **Example** (Read the SKOS term inventory)
 *
 * ```ts import.meta.vitest name="Read the SKOS term inventory"
 * import { SKOS_TERMS } from "@beep/rdf/Vocab/generated/Skos.terms"
 *
 * SKOS_TERMS.length > 0 // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const SKOS_TERMS = RegistryVocab.skos.terms;
