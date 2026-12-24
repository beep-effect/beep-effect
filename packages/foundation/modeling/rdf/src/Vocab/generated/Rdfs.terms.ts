/**
 * Source: the `@beep/identity` registry (rdfs namespace).
 * Pinned source: https://www.w3.org/2000/01/rdf-schema.ttl (retrievedSnapshot:2026-11-23).
 * License: LicenseRef-W3C-Document. The RDF Schema vocabulary (RDFS). Copyright World Wide Web Consortium; W3C liability, trademark and document use rules apply. Curated term names projected to TypeScript.
 * Do not edit by hand.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { RegistryVocab } from "@beep/identity/Registry";

/**
 * RDFS namespace IRI, read from the identity registry.
 *
 * **Example** (Read the RDFS namespace IRI)
 *
 * ```ts import.meta.vitest name="Read the RDFS namespace IRI"
 * import { RDFS_NAMESPACE } from "@beep/rdf/Vocab/generated/Rdfs.terms"
 *
 * RDFS_NAMESPACE // => "http://www.w3.org/2000/01/rdf-schema#"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const RDFS_NAMESPACE = RegistryVocab.rdfs.iri;

/**
 * RDFS term locals, read from the identity registry.
 *
 * **Example** (Read the RDFS term inventory)
 *
 * ```ts import.meta.vitest name="Read the RDFS term inventory"
 * import { RDFS_TERMS } from "@beep/rdf/Vocab/generated/Rdfs.terms"
 *
 * RDFS_TERMS.length > 0 // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const RDFS_TERMS = RegistryVocab.rdfs.terms;
