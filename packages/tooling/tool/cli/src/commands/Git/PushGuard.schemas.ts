/**
 * Schemas for the push guard: the part of a Claude Code `PreToolUse` payload
 * for a Bash call that the guard reads.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("commands/Git/PushGuard.schemas");

/**
 * A `PreToolUse` payload for a Bash call, as far as the push guard reads it:
 * the command, and the folder it starts in when Claude Code gives one.
 *
 * **Example** (Decode a payload)
 *
 * ```ts import.meta.vitest name="Decode a payload"
 * import { PushGuardInput } from "@beep/repo-cli/commands/Git"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const input = S.decodeUnknownSync(PushGuardInput)({
 *   tool_name: "Bash",
 *   tool_input: { command: "git push" },
 *   cwd: "/work/repo",
 * })
 * O.getOrNull(input.cwd) // => "/work/repo"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PushGuardInput extends S.Opaque<PushGuardInput, { readonly brand: unique symbol }>()(
  S.Struct({
    tool_name: S.tag("Bash").pipe(S.annotateKey({ description: "The tool Claude Code is about to call." })),
    tool_input: S.Struct({
      command: S.String.pipe(S.annotateKey({ description: "The command it is about to run." })),
    }).pipe(S.annotateKey({ description: "The arguments of the Bash call." })),
    cwd: S.OptionFromOptionalKey(S.String).pipe(
      S.annotateKey({ description: "The folder the command starts in, when Claude Code gives it." })
    ),
  }).pipe(
    $I.annoteSchema("PushGuardInput", {
      description: "A PreToolUse payload for a Bash call: its command and the folder it starts in.",
    })
  )
) {}

/**
 * The payload as JSON carries it, where Claude Code may leave out `cwd`; decoding
 * turns that absence into an `Option`.
 *
 * @category models
 * @since 0.0.0
 */
export declare namespace PushGuardInput {
  /**
   * `PushGuardInput` as Claude Code writes it.
   *
   * @category models
   * @since 0.0.0
   */
  export interface Encoded {
    readonly cwd?: string;
    readonly tool_input: { readonly command: string };
    readonly tool_name: "Bash";
  }
}
