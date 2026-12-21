/**
 * The JSON form of the SCIP documents consumed by the local resolver.
 * @packageDocumentation
 * @since 0.0.0
 */
import { $AgentMemoryStoreId } from "@beep/identity/packages";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import { ScipSymbol } from "./Scip.models.ts";

const $I = $AgentMemoryStoreId.create("ScipIndex.models");

/**
 * **Example** (Check a globally qualified symbol)
 * ```ts
 * import { GlobalScipSymbol } from "@beep/agent-memory-store"
 * import * as S from "effect/Schema"
 * console.log(S.is(GlobalScipSymbol)("goal")) // false
 * ```
 * @category schemas
 * @since 0.0.0
 */
export const GlobalScipSymbol = ScipSymbol.check(
  S.isPattern(/^(?!local)(?:[^ ]| {2})+ (?! )(?:[^ ]| {2})+ (?! )(?:[^ ]| {2})+ (?! )(?:[^ ]| {2})+ (?! ).+$/u)
).pipe(
  $I.annoteSchema("GlobalScipSymbol", {
    description:
      "A global SCIP symbol with scheme, manager, package, version and descriptor; bare and document-local names are excluded.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type GlobalScipSymbol = typeof GlobalScipSymbol.Type;

const RelativeDocumentPath = S.NonEmptyString.check(S.isPattern(/^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\\]+$/)).pipe(
  $I.annoteSchema("RelativeDocumentPath", {
    description: "SCIP document path inside the source root, without traversal or backslashes.",
  })
);
const ScipNatural = S.Natural.check(S.isInt32()).pipe(
  $I.annoteSchema("ScipNatural", { description: "Nonnegative int32 used by SCIP ranges and role masks." })
);
const OccurrenceRange = S.Union([
  S.Tuple([ScipNatural, ScipNatural, ScipNatural]),
  S.Tuple([ScipNatural, ScipNatural, ScipNatural, ScipNatural]),
]).pipe(
  $I.annoteSchema("OccurrenceRange", {
    description: "SCIP zero-based UTF-16 range in its three- or four-integer wire form.",
  })
);
const ScipOccurrence = S.Struct({
  symbol: S.String.pipe(S.withDecodingDefaultKey(Effect.succeed(""))),
  range: OccurrenceRange,
  symbolRoles: ScipNatural.pipe(S.withDecodingDefaultKey(Effect.succeed(0))),
});
const ScipDocument = S.Struct({
  relativePath: RelativeDocumentPath,
  occurrences: S.Array(ScipOccurrence),
  positionEncoding: S.Literals([0, 2, "UnspecifiedPositionEncoding", "UTF16CodeUnitOffsetFromLineStart"]).pipe(
    S.withConstructorDefault(Effect.succeed(0)),
    S.withDecodingDefaultKey(Effect.succeed<0>(0))
  ),
});

/**
 * **Details**
 * Decode the JSON representation of an existing SCIP index. A definition is an
 * occurrence with the Definition role bit set. No bare-name or path fallback
 * is performed; ambiguous definitions stay unresolved.
 * **Example** (Construct an empty index)
 * ```ts
 * import { ScipIndex } from "@beep/agent-memory-store"
 * console.log(ScipIndex.make({ documents: [] }).documents.length)
 * ```
 * @category models
 * @since 0.0.0
 */
export class ScipIndex extends S.Opaque<ScipIndex, { readonly brand: unique symbol }>()(
  S.Struct({ documents: S.Array(ScipDocument) }).pipe(
    $I.annoteSchema("ScipIndex", {
      description: "Decoded SCIP JSON document index owned by the symbol resolver layer.",
    })
  )
) {}
