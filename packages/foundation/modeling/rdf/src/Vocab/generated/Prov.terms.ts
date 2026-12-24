/**
 * Source: the `@beep/identity` registry (prov namespace).
 * Pinned source: https://www.w3.org/ns/prov-o-20130430 (datedSnapshot:2013-04-30).
 * License: LicenseRef-W3C-Document. PROV-O: The PROV Ontology, W3C Recommendation 2013-04-30. Copyright World Wide Web Consortium; W3C liability, trademark and document use rules apply. Curated term names projected to TypeScript.
 * Do not edit by hand.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { RegistryVocab } from "@beep/identity/Registry";

/**
 * PROV-O namespace IRI, read from the identity registry.
 *
 * **Example** (Read the PROV-O namespace IRI)
 *
 * ```ts import.meta.vitest name="Read the PROV-O namespace IRI"
 * import { PROV_NAMESPACE } from "@beep/rdf/Vocab/generated/Prov.terms"
 *
 * PROV_NAMESPACE // => "http://www.w3.org/ns/prov#"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const PROV_NAMESPACE = RegistryVocab.prov.iri;

/**
 * PROV-O term locals, read from the identity registry.
 *
 * **Example** (Read the PROV-O term inventory)
 *
 * ```ts import.meta.vitest name="Read the PROV-O term inventory"
 * import { PROV_TERMS } from "@beep/rdf/Vocab/generated/Prov.terms"
 *
 * PROV_TERMS.length > 0 // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const PROV_TERMS = RegistryVocab.prov.terms;
