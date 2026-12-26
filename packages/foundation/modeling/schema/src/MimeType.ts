/**
 * MIME type literal schemas derived from the official IANA registry.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import {
  ApplicationMimeTypeValues,
  AudioMimeTypeValues,
  ImageMimeTypeValues,
  MiscMimeTypeValues,
  OfficialMimeTypeDataTypeValues,
  TextMimeTypeValues,
  VideoMimeTypeValues,
} from "@beep/data/MimeTypes";
import * as Fn from "effect/Function";
import { pipe } from "effect/Function";
import { $SchemaId } from "./internal/SchemaId.ts";
import { LiteralKit } from "./LiteralKit/index.ts";
import type { LiteralKit as LiteralKitSchema } from "./LiteralKit/index.ts";

const $I = $SchemaId.create("MimeType");

const mimeTypeKinds = {
  Application: LiteralKit(ApplicationMimeTypeValues),
  Video: LiteralKit(VideoMimeTypeValues),
  Text: LiteralKit(TextMimeTypeValues),
  Image: LiteralKit(ImageMimeTypeValues),
  Audio: LiteralKit(AudioMimeTypeValues),
  Misc: LiteralKit(MiscMimeTypeValues),
} as const;

type MimeTypeSchema = LiteralKitSchema<typeof OfficialMimeTypeDataTypeValues> & {
  readonly kinds: typeof mimeTypeKinds;
};

/**
 * Schema kit that covers official IANA media type literals with per-category sub-schemas.
 *
 * **Example** (Use MIME type schemas)
 *
 * ```ts import.meta.vitest name="Use MIME type schemas"
 * import * as S from "effect/Schema"
 * import { MimeType } from "@beep/schema/MimeType"
 *
 * const mediaType = S.decodeUnknownSync(MimeType)("application/json")
 * S.is(MimeType.kinds.Application)(mediaType) // => true
 * ```
 *
 * @since 0.0.0
 * @category schemas
 */
export const MimeType: MimeTypeSchema = pipe(mimeTypeKinds, (kinds) => {
  const base = LiteralKit(OfficialMimeTypeDataTypeValues).pipe(
    $I.annoteSchema("MimeType", {
      description: "An official IANA media type.",
    })
  );
  Reflect.set(base, "kinds", kinds);
  return Fn.cast(base);
});

/**
 * Union of official IANA media-type literals.
 *
 * **Example** (Use MIME type schemas)
 *
 * ```ts import.meta.vitest name="Use MIME type schemas"
 * import * as S from "effect/Schema"
 * import { MimeType } from "@beep/schema/MimeType"
 *
 * const mediaType: MimeType = S.decodeUnknownSync(MimeType)("text/plain")
 * mediaType // => "text/plain"
 * ```
 *
 * @since 0.0.0
 * @category models
 */
export type MimeType = typeof MimeType.Type;
