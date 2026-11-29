/**
 * Schemas for the shared idiom `PostToolUse` hook: the Claude Code payloads it
 * reads, the output it prints, and the source a scanner reads.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("commands/IdiomHook/IdiomHook.model");

/**
 * **Example** (Decode an Edit payload)
 *
 * ```ts
 * import { IdiomEditHookInput } from "@beep/repo-cli/commands/IdiomHook"
 * import * as S from "effect/Schema"
 *
 * const input = S.decodeUnknownOption(IdiomEditHookInput)({
 *   session_id: "s1",
 *   tool_name: "Edit",
 *   tool_input: { file_path: "src/a.ts", old_string: "a", new_string: "b" },
 * })
 * console.log(input._tag) // "Some"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class IdiomEditHookInput extends S.Opaque<IdiomEditHookInput, { readonly brand: unique symbol }>()(
  S.Struct({
    session_id: S.NonEmptyString,
    tool_name: S.tag("Edit"),
    tool_input: S.Struct({ file_path: S.String, new_string: S.String }),
  }).pipe(
    $I.annoteSchema("IdiomEditHookInput", {
      description:
        "A PostToolUse payload for a Claude Code Edit call: the session, the edited file and the new string.",
    })
  )
) {}

/**
 * **Example** (Decode a Write payload)
 *
 * ```ts
 * import { IdiomWriteHookInput } from "@beep/repo-cli/commands/IdiomHook"
 * import * as S from "effect/Schema"
 *
 * const input = S.decodeUnknownOption(IdiomWriteHookInput)({
 *   session_id: "s1",
 *   tool_name: "Write",
 *   tool_input: { file_path: "src/a.ts", content: "x" },
 * })
 * console.log(input._tag) // "Some"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class IdiomWriteHookInput extends S.Opaque<IdiomWriteHookInput, { readonly brand: unique symbol }>()(
  S.Struct({
    session_id: S.NonEmptyString,
    tool_name: S.tag("Write"),
    tool_input: S.Struct({ file_path: S.String, content: S.String }),
  }).pipe(
    $I.annoteSchema("IdiomWriteHookInput", {
      description: "A PostToolUse payload for a Claude Code Write call: the session, the written file and its content.",
    })
  )
) {}

/**
 * **Example** (Refuse a payload from another tool)
 *
 * ```ts
 * import { IdiomHookInput } from "@beep/repo-cli/commands/IdiomHook"
 * import * as S from "effect/Schema"
 *
 * const decode = S.decodeUnknownOption(IdiomHookInput)
 * console.log(decode({ session_id: "s1", tool_name: "Write", tool_input: { file_path: "a.ts", content: "x" } })._tag) // "Some"
 * console.log(decode({ session_id: "s1", tool_name: "Read", tool_input: { file_path: "a.ts" } })._tag) // "None"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const IdiomHookInput = S.Union([IdiomEditHookInput, IdiomWriteHookInput]).pipe(
  S.toTaggedUnion("tool_name"),
  $I.annoteSchema("IdiomHookInput", {
    description: "The Claude Code PostToolUse payloads the idiom hook reads, keyed by tool_name: Edit or Write.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type IdiomHookInput = typeof IdiomHookInput.Type;

/**
 * **Example** (Build the hook output)
 *
 * ```ts
 * import { IdiomHookOutput } from "@beep/repo-cli/commands/IdiomHook"
 *
 * const output = IdiomHookOutput.make({
 *   hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: "[schema-idiom] Advisory: ..." },
 * })
 * console.log(output.hookSpecificOutput.hookEventName) // "PostToolUse"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class IdiomHookOutput extends S.Opaque<IdiomHookOutput, { readonly brand: unique symbol }>()(
  S.Struct({
    hookSpecificOutput: S.Struct({
      hookEventName: S.tag("PostToolUse"),
      additionalContext: S.String,
    }),
  }).pipe(
    $I.annoteSchema("IdiomHookOutput", {
      description: "The PostToolUse hook output that injects the advisory message into the model's context.",
    })
  )
) {}

/**
 * **Example** (Describe a just-edited file)
 *
 * ```ts
 * import { IdiomScanSource } from "@beep/repo-cli/commands/IdiomHook"
 * import * as O from "effect/Option"
 *
 * const source = IdiomScanSource.make({
 *   file: "src/Fleet.ts",
 *   text: "export const port = 1\n",
 *   written: O.some(["export const port = 1"]),
 * })
 * console.log(source.file) // "src/Fleet.ts"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class IdiomScanSource extends S.Opaque<IdiomScanSource, { readonly brand: unique symbol }>()(
  S.Struct({
    file: S.String,
    text: S.String,
    written: S.String.pipe(S.NonEmptyArray, S.Option),
  }).pipe(
    $I.annoteSchema("IdiomScanSource", {
      description:
        "What every idiom scanner reads: the edited file's path and full text, and for an Edit the new string it wrote; a Write leaves `written` empty, so the whole file is scanned.",
    })
  )
) {}
