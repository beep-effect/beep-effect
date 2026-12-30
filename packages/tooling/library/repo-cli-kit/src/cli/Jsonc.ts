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

import * as O from "effect/Option"
import * as S from "effect/Schema"

import type { FormattingOptions } from "jsonc-parser"
import { applyEdits, modify } from "jsonc-parser"

import { A } from "@beep/utils"

import { $RepoCliKitId } from "../internal/RepoCliKitId.ts"

const $I = $RepoCliKitId.create("cli/Jsonc")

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
  insertSpaces: true
}

/**
 * **Details**
 *
 * `path` is a JSON path (string keys and natural-number indices);
 * `value` is the arbitrary JSON value to write, `undefined` deleting it;
 * `isArrayInsertion` inserts at an array index;
 * `insertAfterKey` places a new object key after that sibling. Without the
 * sibling a new key goes last, and an existing key always keeps its place.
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
    insertAfterKey: S.optionalKey(S.String)
  }).pipe(
    $I.annoteSchema("JsoncModification", {
      description:
        "A comment-preserving JSONC modification request (content, JSON path, value, and where to insert it)."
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
 * @param request - The content, JSON path, value, and optional insertion place.
 * @returns The edited JSONC text with comments and unrelated formatting preserved.
 * @throws When the path cannot be edited or the value encoded.
 * @category utilities
 * @since 0.0.0
 */
export const applyJsoncModification = (request: JsoncModification): string => {
  const indent = /^[ \t]+(?=\S)/m.exec(request.content)?.[0]
  const formattingOptions =
    indent === undefined
      ? JSONC_FORMATTING_OPTIONS
      : {
          insertSpaces: indent[0] !== "\t",
          tabSize: indent.length
        }
  return applyEdits(
    request.content,
    modify(request.content, [...request.path], request.value, {
      formattingOptions,
      ...(request.isArrayInsertion === true ? { isArrayInsertion: true } : {}),
      ...(request.insertAfterKey === undefined
        ? {}
        : {
            getInsertionIndex: (keys: ReadonlyArray<string>) =>
              O.match(
                A.findFirstIndex(keys, (key) => key === request.insertAfterKey),
                { onNone: () => keys.length, onSome: (index) => index + 1 }
              )
          })
    })
  )
}
