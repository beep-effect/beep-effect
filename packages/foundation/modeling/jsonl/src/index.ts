/**
 * JSON Lines text: splitting, parsing and corrupt-tail recovery with UTF-8 byte offsets.
 *
 * **Details**
 *
 * A journal only ever grows, its current state is its last valid line, and its
 * tail may be torn mid-append. The code is synchronous and `Result`-based so a
 * hook script can read the current state of a journal with no Effect runtime.
 *
 * **Example** (Read the last valid snapshot)
 * ```ts import.meta.vitest name="Read the last valid snapshot"
 * import { Line } from "@beep/jsonl/Line";
 * import * as O from "effect/Option";
 * const state = Line.lastValid('{"count":1}\n{');
 * state.pipe(O.map((parsed) => parsed.value)) // => O.some({ count: 1 })
 * ```
 *
 * @see {@link https://effect.website | Effect} for the runtime and schema library.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

export { MalformedLine } from "./JsonlError.ts";
export { Line, ParsedLine } from "./Line.ts";
export { ByteCount, LineSlice } from "./LineSlice.ts";
