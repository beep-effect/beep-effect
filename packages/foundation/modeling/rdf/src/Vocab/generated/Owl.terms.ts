/**
 * Source: the `@beep/identity` registry (owl namespace).
 * Pinned source: https://www.w3.org/2002/07/owl.ttl (retrievedSnapshot:2026-11-23).
 * License: LicenseRef-W3C-Document. The OWL 2 Schema vocabulary (OWL 2). Copyright World Wide Web Consortium; W3C liability, trademark and document use rules apply. Curated term names projected to TypeScript.
 * Do not edit by hand.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { RegistryVocab } from "@beep/identity/Registry";

/**
 * OWL namespace IRI, read from the identity registry.
 *
 * **Example** (Read the OWL namespace IRI)
 *
 * ```ts import.meta.vitest name="Read the OWL namespace IRI"
 * import { OWL_NAMESPACE } from "@beep/rdf/Vocab/generated/Owl.terms"
 *
 * OWL_NAMESPACE // => "http://www.w3.org/2002/07/owl#"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const OWL_NAMESPACE = RegistryVocab.owl.iri;

/**
 * OWL term locals, read from the identity registry.
 *
 * **Example** (Read the OWL term inventory)
 *
 * ```ts import.meta.vitest name="Read the OWL term inventory"
 * import { OWL_TERMS } from "@beep/rdf/Vocab/generated/Owl.terms"
 *
 * OWL_TERMS.length > 0 // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const OWL_TERMS = RegistryVocab.owl.terms;
