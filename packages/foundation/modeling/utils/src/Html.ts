/**
 * A module containing utilities for escaping HTML text.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { flow } from "effect/Function";
import * as Str from "effect/String";

/**
 * Escapes the HTML-sensitive characters in `text`.
 *
 * **Details**
 *
 * Replaces `&`, `<`, `>`, `"`, and `'` with their corresponding HTML
 * entities.
 *
 * **Example** (Escape HTML-sensitive characters)
 *
 * ```typescript
 * import { escapeHtml } from "@beep/utils/Html"
 *
 * const value = escapeHtml(`<div class="note">it's fine</div>`)
 * console.log(value)
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const escapeHtml = flow(
  Str.replaceAll("&", "&amp;"),
  Str.replaceAll("<", "&lt;"),
  Str.replaceAll(">", "&gt;"),
  Str.replaceAll('"', "&quot;"),
  Str.replaceAll("'", "&#39;")
);
