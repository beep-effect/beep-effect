/**
 * Source: the `@beep/identity` registry (sh namespace).
 * Pinned source: https://www.w3.org/ns/shacl.ttl (retrievedSnapshot:2026-11-23).
 * License: LicenseRef-W3C-Document. W3C Shapes Constraint Language (SHACL) Vocabulary. Copyright World Wide Web Consortium; W3C liability, trademark and document use rules apply. Curated term names projected to TypeScript.
 * Do not edit by hand.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { RegistryVocab } from "@beep/identity/Registry";

/**
 * SHACL namespace IRI, read from the identity registry.
 *
 * **Example** (Read the SHACL namespace IRI)
 *
 * ```ts import.meta.vitest name="Read the SHACL namespace IRI"
 * import { SHACL_NAMESPACE } from "@beep/rdf/Vocab/generated/Shacl.terms"
 *
 * SHACL_NAMESPACE // => "http://www.w3.org/ns/shacl#"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const SHACL_NAMESPACE = RegistryVocab.sh.iri;

/**
 * SHACL term locals, read from the identity registry.
 *
 * **Example** (Read the SHACL term inventory)
 *
 * ```ts import.meta.vitest name="Read the SHACL term inventory"
 * import { SHACL_TERMS } from "@beep/rdf/Vocab/generated/Shacl.terms"
 *
 * SHACL_TERMS.length > 0 // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const SHACL_TERMS = RegistryVocab.sh.terms;
