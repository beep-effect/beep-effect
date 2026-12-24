/**
 * Source: the `@beep/identity` registry (schema namespace).
 * Pinned source: https://raw.githubusercontent.com/schemaorg/schemaorg/5f2d8cdec99b7329459ef6584e94b6a840f88471/data/releases/30.1/schemaorg-current-https.ttl (gitCommit:https%3A%2F%2Fgithub.com%2Fschemaorg%2Fschemaorg#5f2d8cdec99b7329459ef6584e94b6a840f88471).
 * License: CC-BY-SA-3.0. Schema.org vocabulary, release 30.1. Schema.org schemas are made available under CC BY-SA 3.0, https://schema.org/docs/terms.html. Curated term names projected to TypeScript.
 * Do not edit by hand.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { RegistryVocab } from "@beep/identity/Registry";

/**
 * Schema.org namespace IRI, read from the identity registry.
 *
 * **Example** (Read the Schema.org namespace IRI)
 *
 * ```ts import.meta.vitest name="Read the Schema.org namespace IRI"
 * import { SCHEMA_ORG_NAMESPACE } from "@beep/rdf/Vocab/generated/SchemaOrg.terms"
 *
 * SCHEMA_ORG_NAMESPACE // => "https://schema.org/"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const SCHEMA_ORG_NAMESPACE = RegistryVocab.schema.iri;

/**
 * Schema.org term locals, read from the identity registry.
 *
 * **Example** (Read the Schema.org term inventory)
 *
 * ```ts import.meta.vitest name="Read the Schema.org term inventory"
 * import { SCHEMA_ORG_TERMS } from "@beep/rdf/Vocab/generated/SchemaOrg.terms"
 *
 * SCHEMA_ORG_TERMS.length > 0 // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const SCHEMA_ORG_TERMS = RegistryVocab.schema.terms;
