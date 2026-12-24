/**
 * Source: the `@beep/identity` registry (rdf namespace).
 * Pinned source: https://www.w3.org/1999/02/22-rdf-syntax-ns.ttl (retrievedSnapshot:2026-11-23).
 * License: LicenseRef-W3C-Document. The RDF Concepts Vocabulary (RDF). Copyright World Wide Web Consortium; W3C liability, trademark and document use rules apply. Curated term names projected to TypeScript.
 * Do not edit by hand.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { RegistryVocab } from "@beep/identity/Registry";

/**
 * RDF namespace IRI, read from the identity registry.
 *
 * **Example** (Read the RDF namespace IRI)
 *
 * ```ts import.meta.vitest name="Read the RDF namespace IRI"
 * import { RDF_NAMESPACE } from "@beep/rdf/Vocab/generated/Rdf.terms"
 *
 * RDF_NAMESPACE // => "http://www.w3.org/1999/02/22-rdf-syntax-ns#"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const RDF_NAMESPACE = RegistryVocab.rdf.iri;

/**
 * RDF term locals, read from the identity registry.
 *
 * **Example** (Read the RDF term inventory)
 *
 * ```ts import.meta.vitest name="Read the RDF term inventory"
 * import { RDF_TERMS } from "@beep/rdf/Vocab/generated/Rdf.terms"
 *
 * RDF_TERMS.length > 0 // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const RDF_TERMS = RegistryVocab.rdf.terms;
