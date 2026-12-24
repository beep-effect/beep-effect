/**
 * Source: the `@beep/identity` registry (xsd namespace).
 * Pinned source: https://www.w3.org/TR/2014/REC-rdf11-concepts-20140225/ (datedSnapshot:2014-02-25).
 * License: LicenseRef-W3C-Document. RDF 1.1 Concepts and Abstract Syntax, W3C Recommendation 2014-02-25, section 5.1 (RDF-compatible XSD datatypes). Copyright World Wide Web Consortium; W3C liability, trademark and document use rules apply. Curated term names projected to TypeScript.
 * Do not edit by hand.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { RegistryVocab } from "@beep/identity/Registry";

/**
 * XSD namespace IRI, read from the identity registry.
 *
 * **Example** (Read the XSD namespace IRI)
 *
 * ```ts import.meta.vitest name="Read the XSD namespace IRI"
 * import { XSD_NAMESPACE } from "@beep/rdf/Vocab/generated/Xsd.terms"
 *
 * XSD_NAMESPACE // => "http://www.w3.org/2001/XMLSchema#"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const XSD_NAMESPACE = RegistryVocab.xsd.iri;

/**
 * XSD term locals, read from the identity registry.
 *
 * **Example** (Read the XSD term inventory)
 *
 * ```ts import.meta.vitest name="Read the XSD term inventory"
 * import { XSD_TERMS } from "@beep/rdf/Vocab/generated/Xsd.terms"
 *
 * XSD_TERMS.length > 0 // => true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const XSD_TERMS = RegistryVocab.xsd.terms;
