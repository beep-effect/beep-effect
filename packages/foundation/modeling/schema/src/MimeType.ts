/**
 * MIME type literal schemas derived from the `mime-db` package, which merges the IANA, Apache and nginx lists.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import * as Fn from "effect/Function";
import { pipe } from "effect/Function";
import * as Str from "effect/String";
import * as Struct from "effect/Struct";
import mimeDb from "mime-db";
import { $SchemaId } from "./internal/SchemaId.ts";
import { LiteralKit } from "./LiteralKit/index.ts";
import type { LiteralKit as LiteralKitSchema } from "./LiteralKit/index.ts";

const $I = $SchemaId.create("MimeType");

type MimeTypeNames = A.NonEmptyReadonlyArray<string>;

const mimeTypeNames = Struct.keys(mimeDb);
const namedKinds = ["application/", "video/", "text/", "image/", "audio/"] as const;

const kitOf = (names: ReadonlyArray<string>): LiteralKitSchema<MimeTypeNames> =>
  LiteralKit(Fn.cast<ReadonlyArray<string>, MimeTypeNames>(names));

const kindOf = (prefix: (typeof namedKinds)[number]) => kitOf(A.filter(mimeTypeNames, Str.startsWith(prefix)));

const mimeTypeKinds = {
  Application: kindOf("application/"),
  Video: kindOf("video/"),
  Text: kindOf("text/"),
  Image: kindOf("image/"),
  Audio: kindOf("audio/"),
  Misc: kitOf(A.filter(mimeTypeNames, (name) => !A.some(namedKinds, (prefix) => Str.startsWith(prefix)(name)))),
} as const;

type MimeTypeSchema = LiteralKitSchema<MimeTypeNames> & {
  readonly kinds: typeof mimeTypeKinds;
};

/**
 * Schema kit that covers the media types of `mime-db` with per-category sub-schemas.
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
  const base = kitOf(mimeTypeNames).pipe(
    $I.annoteSchema("MimeType", {
      description: "A media type known to the IANA, Apache or nginx lists.",
    })
  );
  Reflect.set(base, "kinds", kinds);
  return Fn.cast(base);
});

/**
 * A media type that {@link MimeType} accepts.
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
