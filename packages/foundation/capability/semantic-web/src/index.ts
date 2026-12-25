/**
 * RDF capability service contracts: SPARQL query and SHACL validation. Value
 * models, vocabularies, and interop DTOs live in `@beep/rdf`; live
 * implementations live in the driver packages and their consumers.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Identity registry RDF binding exports.
 *
 * @category codecs
 * @since 0.0.0
 */
export * from "./identity/index.ts";
/**
 * @category services
 * @since 0.0.0
 */
export * from "./services/shacl-validation.ts";
/**
 * @category services
 * @since 0.0.0
 */
export * from "./services/sparql-query.ts";
