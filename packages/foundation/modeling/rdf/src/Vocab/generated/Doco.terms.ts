/**
 * Source: the `@beep/identity` registry (doco namespace).
 * Pinned source: https://raw.githubusercontent.com/SPAROntologies/doco/4c4109a64148c207f80d48a611a79a2d996a44b4/docs/2026-06-25/doco.ttl (gitCommit:https%3A%2F%2Fgithub.com%2FSPAROntologies%2Fdoco#4c4109a64148c207f80d48a611a79a2d996a44b4).
 * License: CC-BY-4.0. Doco by David Shotton and Silvio Peroni. Contributors: Sebastian Barzaghi. CC BY 4.0. Curated term names projected to TypeScript.
 * Do not edit by hand.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { RegistryVocab } from "@beep/identity/Registry";

/**
 * DoCO namespace IRI, read from the identity registry.
 *
 * **Example** (Read the DoCO namespace IRI)
 *
 * ```ts import.meta.vitest name="Read the DoCO namespace IRI"
 * import { DOCO_NAMESPACE } from "@beep/rdf/Vocab/generated/Doco.terms"
 *
 * DOCO_NAMESPACE // => "http://purl.org/spar/doco/"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const DOCO_NAMESPACE = RegistryVocab.doco.iri;

/**
 * DoCO term locals, read from the identity registry.
 *
 * **Example** (Read the DoCO term inventory)
 *
 * ```ts import.meta.vitest name="Read the DoCO term inventory"
 * import { DOCO_TERMS } from "@beep/rdf/Vocab/generated/Doco.terms"
 *
 * DOCO_TERMS.length > 0 // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const DOCO_TERMS = RegistryVocab.doco.terms;
