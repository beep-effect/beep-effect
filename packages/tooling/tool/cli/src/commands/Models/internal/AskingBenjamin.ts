import { A, O, Str } from "@beep/utils";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual } from "effect/Function";
import * as Path from "effect/Path";
import { ModelsCommandError, ModelsLocatorError } from "../Models.errors.ts";
import { ModelSyncTarget, ModelsWriteSpan, TargetId } from "../Models.manifest.schemas.ts";

const packet = "goals/agent-pool-doctrine";
const begins = /^<!-- BEGIN asking-benjamin\b/gm;
const ends = /^<!-- END asking-benjamin\b/gm;
const beginMarker = /^<!-- BEGIN asking-benjamin[ \t](?:(?!-->)[^\r\n])*(?:\r?\n[ \t]+(?:(?!-->)[^\r\n])*)*-->\r?\n/;
const endMarker = "<!-- END asking-benjamin -->";
const mirrorMarker = /^<!-- Junie mirror of ~\/\.claude\/CLAUDE\.md,/gm;
const offsets = (text: string, pattern: RegExp) =>
  A.getSomes(A.map(A.fromIterable(Str.matchAll(pattern)(text)), (match) => O.fromNullishOr(match.index)));

const invalidBlock = (message: string) => ModelsLocatorError.make({ message });

const wellFormed = (text: string, start: number, close: number, end: number, block: string): boolean => {
  const opening = beginMarker.exec(block);
  if (opening === null || start + Str.length(opening[0]) > close) return false;
  return Str.endsWith(endMarker)(block) && (end === Str.length(text) || /^\r?\n/.test(Str.slice(end)(text)));
};

const blockBounds = Effect.fnUntraced(function* (text: string) {
  const opens = offsets(text, begins);
  const closes = offsets(text, ends);
  if (A.isReadonlyArrayEmpty(opens) && A.isReadonlyArrayEmpty(closes)) return O.none();
  if (A.length(opens) !== 1 || A.length(closes) !== 1)
    return yield* invalidBlock("Expected one complete Asking Benjamin block.");
  const start = O.getOrThrow(A.head(opens));
  const close = O.getOrThrow(A.head(closes));
  const end = close + Str.length(endMarker);
  const block = Str.slice(start, end)(text);
  if (!wellFormed(text, start, close, end, block)) return yield* invalidBlock("Malformed Asking Benjamin markers.");
  return O.some({ start, end, block });
});

const junieBoundary = Effect.fnUntraced(function* (text: string) {
  const markers = offsets(text, mirrorMarker);
  if (A.length(markers) !== 1) return yield* invalidBlock("Expected one Junie mirror marker.");
  const marker = O.getOrThrow(A.head(markers));
  return Str.endsWith("\n\n")(Str.slice(0, marker)(text)) ? marker - 1 : marker;
});

const ownedBlock = Effect.fnUntraced(function* (text: string, junieMirror: boolean) {
  const block = yield* blockBounds(text);
  const boundary = junieMirror ? yield* junieBoundary(text) : Str.length(text);
  if (O.exists(block, ({ end }) => end > boundary))
    return yield* invalidBlock("Asking Benjamin must precede the Junie mirror marker.");
  return { block, boundary };
});

const target = (seat: string, root: "home" | "repo", path: string, junieMirror = false) =>
  ModelSyncTarget.make({
    id: TargetId.make(`asking-benjamin.${seat}`),
    root,
    path,
    optional: root === "home",
    locators: [{ _tag: "asking-benjamin-block", junieMirror }],
  });

/**
 * List the governed instruction files in publication order, with Claude before Junie.
 *
 * **Example** (Count the instruction projections)
 *
 * ```ts
 * import { askingBenjaminTargets } from "@beep/repo-cli/commands/Models/internal/AskingBenjamin"
 *
 * console.log(askingBenjaminTargets.length) // 6
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const askingBenjaminTargets = [
  target("repo", "repo", "AGENTS.md"),
  target("claude", "home", "$HOME/.claude/CLAUDE.md"),
  target("junie", "home", "$HOME/.junie/AGENTS.md", true),
  target("codex", "home", "$HOME/.codex/AGENTS.md"),
  target("gemini", "home", "$HOME/.gemini/GEMINI.md"),
  target("opencode", "home", "$HOME/.config/opencode/AGENTS.md"),
];

/**
 * Load the one complete marked range from the checkout's doctrine packet.
 *
 * **Example** (Load policy from a checkout)
 *
 * ```ts
 * import { readAskingBenjaminSource } from "@beep/repo-cli/commands/Models/internal/AskingBenjamin"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(readAskingBenjaminSource("/checkout"))) // true
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const readAskingBenjaminSource = Effect.fnUntraced(function* (repo: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = path.join(repo, packet);
  const file = path.join(directory, "asking-benjamin.block.md");
  const onError = ModelsCommandError.mapError(`Cannot load Asking Benjamin source at ${file}.`);
  if (!(yield* fs.exists(directory).pipe(onError))) return O.none();
  const content = yield* fs.readFileString(file).pipe(onError);
  const block = yield* blockBounds(content).pipe(onError);
  if (O.isNone(block) || content !== `${block.value.block}\n`)
    return yield* ModelsCommandError.make({ message: `Expected one complete Asking Benjamin block in ${file}.` });
  return O.some(block.value.block);
});

/**
 * Read a uniquely marked projection, with the Junie mirror boundary when applicable.
 *
 * **Example** (Describe a read of an unprojected file)
 *
 * ```ts
 * import { readAskingBenjaminBlock } from "@beep/repo-cli/commands/Models/internal/AskingBenjamin"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(readAskingBenjaminBlock("# Instructions", false))) // true
 * ```
 *
 * @category parsing
 * @since 0.0.0
 */
export const readAskingBenjaminBlock: {
  (text: string, junieMirror: boolean): Effect.Effect<O.Option<string>>;
  (junieMirror: boolean): (text: string) => Effect.Effect<O.Option<string>>;
} = dual(2, (text: string, junieMirror: boolean) =>
  ownedBlock(text, junieMirror).pipe(
    Effect.map(({ block }) => O.map(block, ({ block }) => block)),
    Effect.orElseSucceed(() => O.none<string>())
  )
);

/**
 * Plan the replacement or insertion without claiming neighboring instruction bytes.
 *
 * **Example** (Plan an insertion for a synthetic target)
 *
 * ```ts
 * import { askingBenjaminSpans } from "@beep/repo-cli/commands/Models/internal/AskingBenjamin"
 * import * as Effect from "effect/Effect"
 *
 * const block = "<!-- BEGIN asking-benjamin -->\n## Asking Benjamin\n<!-- END asking-benjamin -->"
 * console.log(Effect.isEffect(askingBenjaminSpans("# Instructions\n", block, false))) // true
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const askingBenjaminSpans = Effect.fnUntraced(function* (text: string, expected: string, junieMirror: boolean) {
  const { block, boundary } = yield* ownedBlock(text, junieMirror);
  if (O.isSome(block)) {
    const { start, end, block: before } = block.value;
    return before === expected ? [] : [ModelsWriteSpan.make({ start, end, before, after: expected })];
  }
  const prefix = Str.slice(0, boundary)(text);
  const separator = Str.isEmpty(prefix) ? "" : Str.endsWith("\n")(prefix) ? "\n" : "\n\n";
  const after = `${separator}${expected}\n${junieMirror && !Str.startsWith("\n")(Str.slice(boundary)(text)) ? "\n" : ""}`;
  return [ModelsWriteSpan.make({ start: boundary, end: boundary, before: "", after })];
});
