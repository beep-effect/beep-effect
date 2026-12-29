/**
 * Shared JSONC editing helpers for the repo CLI.
 *
 * **Details**
 *
 * Edits follow the first indented line and fall back to two spaces.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliKitId } from "@beep/identity/packages";
import * as S from "effect/Schema";
import { applyEdits, modify } from "jsonc-parser";
import type { FormattingOptions } from "jsonc-parser";

const $I = $RepoCliKitId.create("cli/Jsonc");

/**
 * The repo's canonical 2-space JSONC formatting options.
 *
 * **Example** (Access tabSize option)
 *
 * ```ts
 * import { JSONC_FORMATTING_OPTIONS } from "@beep/repo-cli-kit/cli/Jsonc"
 *
 * console.log(JSONC_FORMATTING_OPTIONS.tabSize)
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const JSONC_FORMATTING_OPTIONS: FormattingOptions = {
  tabSize: 2,
  insertSpaces: true,
};

/**
 * **Details**
 *
 * `path` is a JSON path (string keys and natural-number indices);
 * `value` is the arbitrary JSON value to write, `undefined` deleting it;
 * `isArrayInsertion` inserts at an array index.
 *
 * **Example** (Create modification request)
 *
 * ```ts
 * import { JsoncModification } from "@beep/repo-cli-kit/cli/Jsonc"
 *
 * const request = JsoncModification.make({ content: '{ "a": 1 }', path: ["a"], value: 2 })
 * console.log(request.path)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class JsoncModification extends S.Opaque<JsoncModification, { readonly brand: unique symbol }>()(
  S.Struct({
    content: S.String,
    path: S.Array(S.Union([S.String, S.Natural])),
    value: S.Unknown,
    isArrayInsertion: S.optionalKey(S.Boolean),
  }).pipe(
    $I.annoteSchema("JsoncModification", {
      description: "A comment-preserving JSONC modification request (content, JSON path, value, array-insertion flag).",
    })
  )
) {}

/**
 * Apply a comment-preserving modification at a JSON path, using the document indentation.
 *
 * **Example** (Update value at path)
 *
 * ```ts
 * import { applyJsoncModification, JsoncModification } from "@beep/repo-cli-kit/cli/Jsonc"
 *
 * const next = applyJsoncModification(JsoncModification.make({ content: '{\n  "a": 1\n}', path: ["a"], value: 2 }))
 * console.log(next.includes('"a": 2'))
 * ```
 *
 * @param request - The content, JSON path, value, and optional array-insertion flag.
 * @returns The edited JSONC text with comments and unrelated formatting preserved.
 * @throws When the path cannot be edited or the value encoded.
 * @category utilities
 * @since 0.0.0
 */
export const applyJsoncModification = (request: JsoncModification): string => {
  const indent = /^[ \t]+(?=\S)/m.exec(request.content)?.[0];
  const formattingOptions =
    indent === undefined
      ? JSONC_FORMATTING_OPTIONS
      : {
          insertSpaces: indent[0] !== "\t",
          tabSize: indent.length,
        };
  return applyEdits(
    request.content,
    modify(request.content, [...request.path], request.value, {
      formattingOptions,
      ...(request.isArrayInsertion === true ? { isArrayInsertion: true } : {}),
    })
  );
};
