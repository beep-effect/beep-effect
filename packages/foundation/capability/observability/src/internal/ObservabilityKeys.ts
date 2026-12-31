/**
 * Shared ownership and label names for the observability catalog.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { AttributeKeyName, PackageName } from "../catalog/Catalog.names.ts"

/**
 * Owner shared by the refusal counter and the kernel attributes.
 *
 * **Example** (Check the package name)
 *
 * ```ts
 * import { owner } from "./ObservabilityKeys.ts"
 * console.log(owner) // "@beep/observability"
 * ```
 *
 * @category constants
 */
export const owner = PackageName.make("@beep/observability")

/**
 * Attribute key that labels `TelemetryRefused` with a
 * `TelemetryRefusalTag`.
 *
 * **Example** (Read the refusal label key)
 *
 * ```ts import.meta.vitest name="Read the refusal label key"
 * import { SchemaFailureTagKey } from "@beep/observability/catalog"
 *
 * SchemaFailureTagKey // => "beep.schema_failure_tag"
 * ```
 *
 * @category constants
 */
export const SchemaFailureTagKey = AttributeKeyName.make("beep.schema_failure_tag")
