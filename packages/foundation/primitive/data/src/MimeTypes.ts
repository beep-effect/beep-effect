/**
 * Edge-compatible MIME type lookup utilities.
 *
 * Vendored from `mime-types`, ported to TypeScript, and adapted to avoid
 * Node-only APIs like `path.extname` so the module runs in edge runtimes
 * (Cloudflare Workers, Deno Deploy, Vercel Edge, etc.).
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as official from "./generated/iana-media-types.ts";
import * as internal from "./internal/data/mime-types/index.ts";

// -------------------------------------------------------------------------------------
// types
// -------------------------------------------------------------------------------------

/**
 * Union of all known MIME type strings derived from the vendored mime-db data.
 *
 * Each member is a full MIME type string such as `"application/json"` or `"image/png"`.
 *
 * **Example** (Use MIME type union)
 *
 * ```ts import.meta.vitest name="Use MIME type union"
 * import type { MimeType } from "@beep/data/MimeTypes"
 *
 * const contentType: MimeType = "application/json"
 * console.assert(contentType === "application/json")
 * ```
 *
 * @category type-level
 * @since 0.0.0
 */
export type MimeType = internal.MimeType;

// -------------------------------------------------------------------------------------
// data
// -------------------------------------------------------------------------------------

/**
 * Record of `application/*` MIME type definitions sourced from IANA, Apache,
 * and Nginx registries.
 *
 * **Example** (Use application MIME records)
 *
 * ```ts import.meta.vitest name="Use application MIME records"
 * import { application } from "@beep/data/MimeTypes"
 *
 * console.assert(application["application/json"].extensions.includes("json"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const application: typeof internal.application = internal.application;

/**
 * Record of `audio/*` MIME type definitions sourced from IANA, Apache,
 * and Nginx registries.
 *
 * **Example** (Use audio MIME records)
 *
 * ```ts import.meta.vitest name="Use audio MIME records"
 * import { audio } from "@beep/data/MimeTypes"
 *
 * console.assert(audio["audio/mpeg"].extensions.includes("mp3"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const audio: typeof internal.audio = internal.audio;

/**
 * Record of `image/*` MIME type definitions sourced from IANA, Apache,
 * and Nginx registries.
 *
 * **Example** (Use image MIME records)
 *
 * ```ts import.meta.vitest name="Use image MIME records"
 * import { image } from "@beep/data/MimeTypes"
 *
 * console.assert(image["image/png"].extensions.includes("png"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const image: typeof internal.image = internal.image;

/**
 * Record of miscellaneous MIME type definitions covering chemical, font,
 * message, model, and x-conference types.
 *
 * **Example** (Use miscellaneous MIME records)
 *
 * ```ts import.meta.vitest name="Use miscellaneous MIME records"
 * import { misc } from "@beep/data/MimeTypes"
 *
 * console.assert(misc["font/woff2"].extensions.includes("woff2"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const misc: typeof internal.misc = internal.misc;

/**
 * Record of `text/*` MIME type definitions sourced from IANA, Apache,
 * and Nginx registries.
 *
 * **Example** (Use text MIME records)
 *
 * ```ts import.meta.vitest name="Use text MIME records"
 * import { text } from "@beep/data/MimeTypes"
 *
 * console.assert(text["text/html"].extensions.includes("html"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const text: typeof internal.text = internal.text;

/**
 * Record of `video/*` MIME type definitions sourced from IANA, Apache,
 * and Nginx registries.
 *
 * **Example** (Use video MIME records)
 *
 * ```ts import.meta.vitest name="Use video MIME records"
 * import { video } from "@beep/data/MimeTypes"
 *
 * console.assert(video["video/mp4"].extensions.includes("mp4"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const video: typeof internal.video = internal.video;

// -------------------------------------------------------------------------------------
// constants
// -------------------------------------------------------------------------------------

/**
 * Official IANA media type literal values.
 *
 * **Example** (Inspect official MIME type values)
 *
 * ```ts import.meta.vitest name="Inspect official MIME type values"
 * import { OfficialMimeTypeDataTypeValues } from "@beep/data/MimeTypes"
 *
 * console.assert(OfficialMimeTypeDataTypeValues.includes("application/json"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const OfficialMimeTypeDataTypeValues: typeof official.OfficialMimeTypeDataTypeValues =
  official.OfficialMimeTypeDataTypeValues;

/**
 * Official IANA `application/*` media type literal values.
 *
 * **Example** (Inspect application MIME type values)
 *
 * ```ts import.meta.vitest name="Inspect application MIME type values"
 * import { ApplicationMimeTypeValues } from "@beep/data/MimeTypes"
 *
 * console.assert(ApplicationMimeTypeValues.includes("application/json"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const ApplicationMimeTypeValues: typeof official.ApplicationMimeTypeValues = official.ApplicationMimeTypeValues;

/**
 * Official IANA `audio/*` media type literal values.
 *
 * **Example** (Inspect audio MIME type values)
 *
 * ```ts import.meta.vitest name="Inspect audio MIME type values"
 * import { AudioMimeTypeValues } from "@beep/data/MimeTypes"
 *
 * console.assert(AudioMimeTypeValues.includes("audio/mpeg"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const AudioMimeTypeValues: typeof official.AudioMimeTypeValues = official.AudioMimeTypeValues;

/**
 * Official IANA `image/*` media type literal values.
 *
 * **Example** (Inspect image MIME type values)
 *
 * ```ts import.meta.vitest name="Inspect image MIME type values"
 * import { ImageMimeTypeValues } from "@beep/data/MimeTypes"
 *
 * console.assert(ImageMimeTypeValues.includes("image/png"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const ImageMimeTypeValues: typeof official.ImageMimeTypeValues = official.ImageMimeTypeValues;

/**
 * Official IANA `text/*` media type literal values.
 *
 * **Example** (Inspect text MIME type values)
 *
 * ```ts import.meta.vitest name="Inspect text MIME type values"
 * import { TextMimeTypeValues } from "@beep/data/MimeTypes"
 *
 * console.assert(TextMimeTypeValues.includes("text/plain"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const TextMimeTypeValues: typeof official.TextMimeTypeValues = official.TextMimeTypeValues;

/**
 * Official IANA `video/*` media type literal values.
 *
 * **Example** (Inspect video MIME type values)
 *
 * ```ts import.meta.vitest name="Inspect video MIME type values"
 * import { VideoMimeTypeValues } from "@beep/data/MimeTypes"
 *
 * console.assert(VideoMimeTypeValues.includes("video/mp4"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const VideoMimeTypeValues: typeof official.VideoMimeTypeValues = official.VideoMimeTypeValues;

/**
 * Official IANA media type literal values outside the primary top-level categories.
 *
 * **Example** (Inspect miscellaneous MIME type values)
 *
 * ```ts import.meta.vitest name="Inspect miscellaneous MIME type values"
 * import { MiscMimeTypeValues } from "@beep/data/MimeTypes"
 *
 * console.assert(MiscMimeTypeValues.includes("font/woff2"))
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const MiscMimeTypeValues: typeof official.MiscMimeTypeValues = official.MiscMimeTypeValues;

/**
 * Official IANA media type entries grouped for schema category helpers.
 *
 * **Example** (Group MIME types by top level)
 *
 * ```ts import.meta.vitest name="Group MIME types by top level"
 * import { OfficialMimeTypeDataByTopLevel } from "@beep/data/MimeTypes"
 *
 * console.assert(OfficialMimeTypeDataByTopLevel.application["application/json"].name === "json")
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const OfficialMimeTypeDataByTopLevel: typeof official.OfficialMimeTypeDataByTopLevel =
  official.OfficialMimeTypeDataByTopLevel;

// -------------------------------------------------------------------------------------
// lookups
// -------------------------------------------------------------------------------------

/**
 * Look up the MIME type for a file path or extension.
 *
 * Accepts a bare extension (`"json"`), a dotted extension (`".json"`), or a
 * full file path (`"path/to/file.json"`). The lookup is case-insensitive.
 * Returns the matching MIME type string, or `false` if no match is found.
 *
 * **Example** (Look up a MIME type by extension)
 *
 * ```ts import.meta.vitest name="Look up a MIME type by extension"
 * import { lookup } from "@beep/data/MimeTypes"
 *
 * console.assert(lookup("json") === "application/json")
 * console.assert(lookup("unknown.zzzzz") === false)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const lookup: (path: string) => false | MimeType = internal.lookup;
