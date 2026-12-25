/**
 * Source: the `@beep/identity` registry (fabio namespace).
 * Pinned source: https://raw.githubusercontent.com/SPAROntologies/fabio/ea5b2cd49a7a8f4dc695d633c76bb05608c085db/docs/2026-09-03/fabio.ttl (gitCommit:https%3A%2F%2Fgithub.com%2FSPAROntologies%2Ffabio#ea5b2cd49a7a8f4dc695d633c76bb05608c085db).
 * License: CC-BY-4.0. Fabio by David Shotton and Silvio Peroni. Contributors: Paolo Ciccarese, Sebastian Barzaghi and Tim Clark. CC BY 4.0. Curated term names projected to TypeScript.
 * Do not edit by hand.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { RegistryVocab } from "@beep/identity/Registry";

/**
 * FaBiO namespace IRI, read from the identity registry.
 *
 * **Example** (Read the FaBiO namespace IRI)
 *
 * ```ts import.meta.vitest name="Read the FaBiO namespace IRI"
 * import { FABIO_NAMESPACE } from "@beep/rdf/Vocab/generated/Fabio.terms"
 *
 * FABIO_NAMESPACE // => "http://purl.org/spar/fabio/"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const FABIO_NAMESPACE = RegistryVocab.fabio.iri;

/**
 * FaBiO term locals, read from the identity registry.
 *
 * **Example** (Read the FaBiO term inventory)
 *
 * ```ts import.meta.vitest name="Read the FaBiO term inventory"
 * import { FABIO_TERMS } from "@beep/rdf/Vocab/generated/Fabio.terms"
 *
 * FABIO_TERMS.length > 0 // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const FABIO_TERMS = RegistryVocab.fabio.terms;
