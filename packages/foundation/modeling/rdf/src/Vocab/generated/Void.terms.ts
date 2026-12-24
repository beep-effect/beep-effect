/**
 * Source: the `@beep/identity` registry (void namespace).
 * Pinned source: https://www.w3.org/TR/2011/NOTE-void-20110303/ (datedSnapshot:2011-03-03).
 * License: LicenseRef-W3C-Document. Describing Linked Datasets with the VoID Vocabulary, W3C Interest Group Note 2011-03-03, section 8 (Index of VoID classes and properties). Copyright World Wide Web Consortium; W3C liability, trademark and document use rules apply. Curated term names projected to TypeScript.
 * Do not edit by hand.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { RegistryVocab } from "@beep/identity/Registry";

/**
 * VoID namespace IRI, read from the identity registry.
 *
 * **Example** (Read the VoID namespace IRI)
 *
 * ```ts import.meta.vitest name="Read the VoID namespace IRI"
 * import { VOID_NAMESPACE } from "@beep/rdf/Vocab/generated/Void.terms"
 *
 * VOID_NAMESPACE // => "http://rdfs.org/ns/void#"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const VOID_NAMESPACE = RegistryVocab.void.iri;

/**
 * VoID term locals, read from the identity registry.
 *
 * **Example** (Read the VoID term inventory)
 *
 * ```ts import.meta.vitest name="Read the VoID term inventory"
 * import { VOID_TERMS } from "@beep/rdf/Vocab/generated/Void.terms"
 *
 * VOID_TERMS.length > 0 // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const VOID_TERMS = RegistryVocab.void.terms;
