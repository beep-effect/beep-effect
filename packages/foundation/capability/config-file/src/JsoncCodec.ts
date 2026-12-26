/**
 * The JSONC config codec (JSON with comments and trailing commas), built on `@beep/jsonc`.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { Jsonc } from "@beep/jsonc";
import * as Effect from "effect/Effect";
import { ConfigCodecError } from "./ConfigCodec.ts";
import type { ConfigCodec } from "./ConfigCodec.ts";

/**
 * A `ConfigCodec` backed by `@beep/jsonc`: JSON with comments and
 * trailing commas.
 *
 * **Details**
 *
 * Both directions use the module's own parse and stringify operations;
 * comments never survive a round-trip encode. Stringify uses two-space
 * indentation. Plain JSON parses too.
 * Both directions preserve the underlying failure structurally in `cause` —
 * never stringified.
 *
 * **Example** (Parse comments and a trailing comma)
 *
 * ```ts
 * import { JsoncCodec } from "@beep/config-file/JsoncCodec";
 * import * as Effect from "effect/Effect";
 *
 * const value = Effect.runSync(JsoncCodec.parse('{ // HTTP port\n"port": 3000, }'));
 * console.log(JSON.stringify(value)) // {"port":3000}
 * ```
 *
 * @public
 * @category codecs
 * @since 0.0.0
 */
export const JsoncCodec: ConfigCodec = {
  name: "jsonc",
  parse: (raw) =>
    Jsonc.parse(raw).pipe(
      Effect.mapError((cause) => ConfigCodecError.make({ codec: "jsonc", operation: "parse", cause }))
    ),
  stringify: (value) =>
    Jsonc.stringify(value).pipe(
      Effect.mapError((cause) => ConfigCodecError.make({ codec: "jsonc", operation: "stringify", cause }))
    ),
};
