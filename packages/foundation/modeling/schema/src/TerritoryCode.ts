/**
 * CLDR territory name schema.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Territories as TerritoriesData } from "@beep/data";
import { Struct } from "@beep/utils";
import { $SchemaId } from "./internal/SchemaId.ts";
import { LiteralKit } from "./LiteralKit/index.ts";

const $I = $SchemaId.create("TerritoryCode");

/**
 * CLDR territory display-name schema derived from generated territory data.
 *
 * **Example** (Decode United States name)
 *
 * ```ts import.meta.vitest name="Decode United States name"
 * import * as S from "effect/Schema"
 * import { TerritoryName } from "@beep/schema/TerritoryCode"
 *
 * const name = S.decodeUnknownSync(TerritoryName)("United States")
 * name // => "United States"
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const TerritoryName = LiteralKit(
  Struct.keysNonEmpty(Struct.reverse(TerritoriesData.TerritoryDataNameByCode))
).pipe(
  $I.annoteSchema("TerritoryName", {
    description: "A CLDR English territory display name.",
  })
);

/**
 * {@inheritDoc TerritoryName}
 * @category models
 * @since 0.0.0
 */
export type TerritoryName = typeof TerritoryName.Type;
