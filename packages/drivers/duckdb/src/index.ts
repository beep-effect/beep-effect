/**
 * DuckDB driver package: the product-neutral `DuckDb` service.
 *
 * **Details**
 *
 * `DuckDb` runs SQL over `@duckdb/node-api`. Rows come back as JSON values and
 * parameters are positional arrays or named `$param` records.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Public DuckDB driver error models and normalization helpers.
 *
 * @category errors
 */
export * from "./DuckDb.errors.ts"
/**
 * Public DuckDB driver connection option and row schemas.
 *
 * @category models
 */
export * from "./DuckDb.models.ts"
/**
 * DuckDB service, adapter contract, and layers.
 *
 * @category services
 */
export * from "./DuckDb.service.ts"
