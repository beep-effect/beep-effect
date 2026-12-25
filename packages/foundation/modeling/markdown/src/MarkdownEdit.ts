/**
 * The source span shared by the document queries: {@link MarkdownRange}.
 *
 * **Details**
 *
 * A range has the same field names, types and semantics as its `Jsonc*`,
 * `Yaml*` and `Toml*` counterparts, so consumer code can be written once over
 * "a document codec's Range".
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $MarkdownId } from "@beep/identity/packages";
import * as S from "effect/Schema";

const $I = $MarkdownId.create("MarkdownEdit");

/**
 * **Example** (Select a source region)
 *
 * ```ts
 * import { MarkdownRange } from "@beep/markdown/MarkdownEdit";
 *
 * const range = MarkdownRange.make({ offset: 3, length: 5 });
 * console.log(range.offset + range.length) // 8
 * ```
 *
 * @public
 * @category models
 * @since 0.0.0
 */
export class MarkdownRange extends S.Opaque<MarkdownRange, { readonly brand: unique symbol }>()(
  S.Struct({
    offset: S.Finite.pipe(
      $I.annoteKey("MarkdownRange.offset", {
        description: "Zero-based start of the region in the source string, measured in UTF-16 code units",
      })
    ),
    length: S.Finite.pipe(
      $I.annoteKey("MarkdownRange.length", {
        description: "Extent of the region in UTF-16 code units",
      })
    ),
  }).pipe(
    $I.annoteSchema("MarkdownRange", {
      description:
        "A range within a markdown document, expressed as a zero-based character `offset` and a `length` in UTF-16 code units.",
    })
  )
) {}
