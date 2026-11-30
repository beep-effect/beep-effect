/**
 * UTF-8 bytes of text, as the digests of this package hash them.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

const encoder = new TextEncoder();

/**
 * The UTF-8 bytes of a string in a `Uint8Array` of the current realm.
 *
 * **Details**
 *
 * The bytes are copied out of the `TextEncoder` result because under jsdom the
 * encoder returns an array of another realm, which `S.Uint8Array` rejects.
 *
 * **Example** (Encode text)
 *
 * ```ts
 * import { utf8Bytes } from "@/domain/Utf8"
 *
 * console.log(utf8Bytes("é").length) // 2
 * ```
 *
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const utf8Bytes = (text: string): Uint8Array => Uint8Array.from(encoder.encode(text));
