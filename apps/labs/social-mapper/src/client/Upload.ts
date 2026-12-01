/**
 * Reads a picture the operator chose into the bytes an operation carries.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { flow } from "effect/Function";
import * as O from "effect/Option";
import * as S from "effect/Schema";

const $I = $SocialMapperId.create("client/Upload");

/**
 * **Example** (Say a chosen file could not be read)
 *
 * ```ts import.meta.vitest name="Say a chosen file could not be read"
 * import { PictureUnreadable } from "@/client/Upload"
 *
 * PictureUnreadable.make({ file: "dana.png" }).file // => "dana.png"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class PictureUnreadable extends S.TaggedError<PictureUnreadable, { readonly brand: unique symbol }>(
  $I`PictureUnreadable`
)(
  "PictureUnreadable",
  { file: S.String },
  $I.annoteError<PictureUnreadable>("PictureUnreadable", {
    description: "The browser could not read the file the operator chose.",
  })
) {}

/**
 * Reads a chosen file whole.
 *
 * **Details**
 *
 * Whether the bytes are a picture is the server's to say: it answers a file
 * it cannot keep with `UnsupportedMedia`.
 *
 * **Example** (Read a chosen picture)
 *
 * ```ts import.meta.vitest name="Read a chosen picture"
 * import { readPicture } from "@/client/Upload"
 * import * as Effect from "effect/Effect"
 *
 * const bytes = readPicture(new File([new Uint8Array([0x89, 0x50])], "dana.png"))
 * Effect.map(bytes, (read) => read.length)
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const readPicture = Effect.fn("Upload.readPicture")((file: File) =>
  Effect.tryPromise({
    try: () => file.arrayBuffer(),
    catch: () => PictureUnreadable.make({ file: file.name }),
  }).pipe(Effect.map((buffer) => new Uint8Array(buffer)))
);

/**
 * The first file a file input holds, if it holds any.
 *
 * **Example** (Read nothing from an empty input)
 *
 * ```ts import.meta.vitest name="Read nothing from an empty input"
 * import { firstFile } from "@/client/Upload"
 * import * as O from "effect/Option"
 *
 * O.isNone(firstFile(null)) // => true
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const firstFile = (files: Iterable<File> | null): O.Option<File> =>
  O.flatMap(O.fromNullOr(files), flow(A.fromIterable, A.head));
