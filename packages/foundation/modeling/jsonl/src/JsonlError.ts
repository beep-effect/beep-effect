/**
 * Recoverable failures for JSONL decoding.
 * @packageDocumentation
 * @since 0.0.0
 */
// decision: jsonlerror-message-field-initializer

import * as S from "effect/Schema"

import { LineSlice } from "./LineSlice.ts"
import { $JsonlId } from "./internal/JsonlId.ts"

const $I = $JsonlId.create("JsonlError")

/**
 * **Details**
 *
 * A terminated malformed line is a permanent hole in history. An unterminated
 * final line may still be completed by its writer.
 *
 * **Example** (Construct a MalformedLine failure)
 * ```ts import.meta.vitest name="Construct a MalformedLine failure"
 * import { LineSlice } from "@beep/jsonl/LineSlice";
 * const line = LineSlice.make({ offset: 0, end: 1, length: 1, text: "{", terminated: false });
 * import { MalformedLine } from "@beep/jsonl/JsonlError";
 * MalformedLine.make({ line }).message // => "JSONL unterminated final line at byte offset 0"
 * ```
 *
 * @category errors
 */
export class MalformedLine extends S.TaggedError<MalformedLine, { readonly brand: unique symbol }>($I`MalformedLine`)(
  "MalformedLine",
  {
    /** The offending line, with its byte offsets into the source. */
    line: LineSlice.pipe(
      $I.annoteKey("MalformedLine.line", {
        description: "The offending line, with its byte offsets into the source."
      })
    )
  },
  $I.annoteError<MalformedLine>("MalformedLine", {
    description: "A textual line that is not valid JSON.",
    documentation:
      "A terminated malformed line is a permanent hole in history. An unterminated final line may still be completed by its writer."
  })
) {
  /**
   * Human-readable context for this failure; structured fields retain its details.
   *
   * **Example** (Read the malformed-line message)
   * ```ts import.meta.vitest name="Read the malformed-line message"
   * import { LineSlice } from "@beep/jsonl/LineSlice";
   * const line = LineSlice.make({ offset: 0, end: 1, length: 1, text: "{", terminated: false });
   * import { MalformedLine } from "@beep/jsonl/JsonlError";
   * MalformedLine.make({ line }).message // => "JSONL unterminated final line at byte offset 0"
   * ```
   *
   * @category error-handling
   */
  override readonly message = `JSONL ${this.line.terminated ? "malformed line" : "unterminated final line"} at byte offset ${this.line.offset}`
}
