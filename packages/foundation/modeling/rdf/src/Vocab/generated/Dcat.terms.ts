/**
 * Source: the `@beep/identity` registry (dcat namespace).
 * Pinned source: https://www.w3.org/ns/dcat3.ttl (retrievedSnapshot:2026-11-23).
 * License: CC-BY-4.0. Data Catalog Vocabulary (DCAT) - Version 3, World Wide Web Consortium. CC BY 4.0. Curated term names projected to TypeScript.
 * Do not edit by hand.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { RegistryVocab } from "@beep/identity/Registry";

/**
 * DCAT namespace IRI, read from the identity registry.
 *
 * **Example** (Read the DCAT namespace IRI)
 *
 * ```ts import.meta.vitest name="Read the DCAT namespace IRI"
 * import { DCAT_NAMESPACE } from "@beep/rdf/Vocab/generated/Dcat.terms"
 *
 * DCAT_NAMESPACE // => "http://www.w3.org/ns/dcat#"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const DCAT_NAMESPACE = RegistryVocab.dcat.iri;

/**
 * DCAT term locals, read from the identity registry.
 *
 * **Example** (Read the DCAT term inventory)
 *
 * ```ts import.meta.vitest name="Read the DCAT term inventory"
 * import { DCAT_TERMS } from "@beep/rdf/Vocab/generated/Dcat.terms"
 *
 * DCAT_TERMS.length > 0 // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const DCAT_TERMS = RegistryVocab.dcat.terms;
