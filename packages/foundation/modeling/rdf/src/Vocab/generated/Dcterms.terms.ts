/**
 * Source: the `@beep/identity` registry (dcterms namespace).
 * Pinned source: https://www.dublincore.org/specifications/dublin-core/dcmi-terms/dublin_core_terms.ttl (retrievedSnapshot:2026-11-23).
 * License: CC-BY-4.0. DCMI Metadata Terms. Copyright 2012 Dublin Core Metadata Initiative, http://dublincore.org/about/copyright/. CC BY 4.0, https://creativecommons.org/licenses/by/4.0/. Curated term names projected to TypeScript.
 * Do not edit by hand.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { RegistryVocab } from "@beep/identity/Registry";

/**
 * DCMI Terms namespace IRI, read from the identity registry.
 *
 * **Example** (Read the DCMI Terms namespace IRI)
 *
 * ```ts import.meta.vitest name="Read the DCMI Terms namespace IRI"
 * import { DCTERMS_NAMESPACE } from "@beep/rdf/Vocab/generated/Dcterms.terms"
 *
 * DCTERMS_NAMESPACE // => "http://purl.org/dc/terms/"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const DCTERMS_NAMESPACE = RegistryVocab.dcterms.iri;

/**
 * DCMI Terms term locals, read from the identity registry.
 *
 * **Example** (Read the DCMI Terms term inventory)
 *
 * ```ts import.meta.vitest name="Read the DCMI Terms term inventory"
 * import { DCTERMS_TERMS } from "@beep/rdf/Vocab/generated/Dcterms.terms"
 *
 * DCTERMS_TERMS.length > 0 // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const DCTERMS_TERMS = RegistryVocab.dcterms.terms;
