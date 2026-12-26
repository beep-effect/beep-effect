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
 * @since 0.0.0
 * @category errors
 */
export * from "./DuckDb.errors.ts";
/**
 * Public DuckDB driver connection option and row schemas.
 *
 * @since 0.0.0
 * @category models
 */
export * from "./DuckDb.models.ts";
/**
 * DuckDB service, adapter contract, and layers.
 *
 * @since 0.0.0
 * @category services
 */
export * from "./DuckDb.service.ts";
