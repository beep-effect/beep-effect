/**
 * Source: the `@beep/identity` registry (deo namespace).
 * Pinned source: https://raw.githubusercontent.com/SPAROntologies/deo/dfaa0904b1b7905cd8293dc2f1b9992c2871d0d4/docs/2026-08-14/deo.ttl (gitCommit:https%3A%2F%2Fgithub.com%2FSPAROntologies%2Fdeo#dfaa0904b1b7905cd8293dc2f1b9992c2871d0d4).
 * License: CC-BY-4.0. Deo by David Shotton and Silvio Peroni. Contributors: Sebastian Barzaghi. CC BY 4.0. Curated term names projected to TypeScript.
 * Do not edit by hand.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { RegistryVocab } from "@beep/identity/Registry";

/**
 * DEO namespace IRI, read from the identity registry.
 *
 * **Example** (Read the DEO namespace IRI)
 *
 * ```ts import.meta.vitest name="Read the DEO namespace IRI"
 * import { DEO_NAMESPACE } from "@beep/rdf/Vocab/generated/Deo.terms"
 *
 * DEO_NAMESPACE // => "http://purl.org/spar/deo/"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const DEO_NAMESPACE = RegistryVocab.deo.iri;

/**
 * DEO term locals, read from the identity registry.
 *
 * **Example** (Read the DEO term inventory)
 *
 * ```ts import.meta.vitest name="Read the DEO term inventory"
 * import { DEO_TERMS } from "@beep/rdf/Vocab/generated/Deo.terms"
 *
 * DEO_TERMS.length > 0 // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const DEO_TERMS = RegistryVocab.deo.terms;
