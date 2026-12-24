/**
 * Source: the `@beep/identity` registry (cito namespace).
 * Pinned source: https://raw.githubusercontent.com/SPAROntologies/cito/d34b42e8d4d1c9d45bc530599328897805116994/docs/2026-09-03/cito.ttl (gitCommit:https%3A%2F%2Fgithub.com%2FSPAROntologies%2Fcito#d34b42e8d4d1c9d45bc530599328897805116994).
 * License: CC-BY-4.0. Cito by David Shotton and Silvio Peroni. Contributors: Paolo Ciccarese, Sebastian Barzaghi and Tim Clark. CC BY 4.0. Curated term names projected to TypeScript.
 * Do not edit by hand.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { RegistryVocab } from "@beep/identity/Registry";

/**
 * CiTO namespace IRI, read from the identity registry.
 *
 * **Example** (Read the CiTO namespace IRI)
 *
 * ```ts import.meta.vitest name="Read the CiTO namespace IRI"
 * import { CITO_NAMESPACE } from "@beep/rdf/Vocab/generated/Cito.terms"
 *
 * CITO_NAMESPACE // => "http://purl.org/spar/cito/"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CITO_NAMESPACE = RegistryVocab.cito.iri;

/**
 * CiTO term locals, read from the identity registry.
 *
 * **Example** (Read the CiTO term inventory)
 *
 * ```ts import.meta.vitest name="Read the CiTO term inventory"
 * import { CITO_TERMS } from "@beep/rdf/Vocab/generated/Cito.terms"
 *
 * CITO_TERMS.length > 0 // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const CITO_TERMS = RegistryVocab.cito.terms;
