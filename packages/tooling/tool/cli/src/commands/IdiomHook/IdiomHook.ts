/**
 * The shared Claude Code `PostToolUse` hook program for idiom hints: decode
 * the hook input from stdin, read and parse the edited file once, run every
 * scanner that accepts its path, drop hints this session already saw, and
 * print the rest as `hookSpecificOutput.additionalContext`.
 *
 * **Details**
 *
 * The program never fails and prints nothing when there is no new hint, when
 * the input does not decode, or on any error: hints are advisory. Only an
 * `Edit` or `Write` payload with a non-empty `session_id` decodes; a
 * `MultiEdit` payload does not, because a new string found in the final file
 * does not prove which occurrence an earlier edit of the same call wrote.
 * Plain stdout from a `PostToolUse` hook reaches only the debug log, which is
 * why the message travels as `additionalContext` (see
 * `.claude/hooks/law-pulse.sh`). The state file holds only SHA-256 digests of
 * the `(session, file, ...key parts)` keys, at most 2000 of them, and is
 * written owner-only.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { Sha256Hex } from "@beep/schema/Sha256";
import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { constFalse, dual } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { parseSync } from "oxc-parser";
import { IdiomHookInput, IdiomHookOutput, IdiomScanSource } from "./IdiomHook.model.ts";
import type { ParseResult } from "oxc-parser";

const $I = $RepoCliId.create("commands/IdiomHook/IdiomHook");

const STATE_LIMIT = 2000;

const STATE_FILE_MODE = 0o600;

/**
 * One idiom scanner the hook runs: which files it reads, the hints it finds in
 * one file, the parts of the key each hint is remembered by, and the advisory
 * message for the hints not yet shown.
 *
 * **Details**
 *
 * The hook remembers a shown hint by the SHA-256 digest of the JSON array
 * `[session, file, ...keyParts(hint)]`, so a scanner's key parts must name the
 * hint uniquely within one file. A scanner added after the first one leads its
 * key parts with its own `id`, so its keys cannot collide with another
 * scanner's. `render` receives only the hints that are new to the session, in
 * the order `hints` returned them, and lists at most `detailLimit` of them; the
 * hook remembers only those, so a hint folded into a count is shown on a later
 * edit that writes it.
 *
 * **Example** (Declare a scanner that hints nothing)
 *
 * ```ts
 * import type { IdiomScanner } from "@beep/repo-cli/commands/IdiomHook"
 * import * as A from "effect/Array"
 * import * as Str from "effect/String"
 *
 * const silent: IdiomScanner<string> = {
 *   id: "silent",
 *   accepts: Str.endsWith(".ts"),
 *   hints: () => A.empty(),
 *   keyParts: (hint) => ["silent", hint],
 *   detailLimit: 8,
 *   render: (hints) => A.join(hints, "\n"),
 * }
 * console.log(silent.accepts("src/a.ts")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export interface IdiomScanner<H = unknown> {
  accepts(file: string): boolean;
  readonly detailLimit: number;
  hints(source: IdiomScanSource, parsed: ParseResult): ReadonlyArray<H>;
  readonly id: string;
  keyParts(hint: H): A.NonEmptyReadonlyArray<string>;
  render(hints: A.NonEmptyReadonlyArray<H>): string;
}

const decodeHookInput = S.decodeUnknownEffect(S.fromJsonString(IdiomHookInput));

const encodeHookOutput = S.encodeEffect(S.fromJsonString(IdiomHookOutput));

const SeenHints = S.Array(S.String).pipe(
  $I.annoteSchema("SeenHints", {
    description: "Entries of the hint state file, oldest first; only SHA-256 digest entries are kept.",
  })
);

const SeenHintsJson = S.fromJsonString(SeenHints);

const HintKey = S.NonEmptyArray(S.String).pipe(
  $I.annoteSchema("IdiomHintKey", {
    description: "The (session, file, ...key parts) array a shown hint is remembered by, before it is digested.",
  })
);

const encodeHintKey = S.encodeEffect(S.fromJsonString(HintKey));

const isSeenDigest = S.is(Sha256Hex);

type KeyedHint = {
  readonly scanner: IdiomScanner;
  readonly hint: unknown;
  readonly key: string;
};

/**
 * Parse a TypeScript source file once for every scanner, as a module, in TSX
 * mode for a `.tsx` file.
 *
 * **Example** (Parse a small module)
 *
 * ```ts import.meta.vitest name="Parse a small module"
 * import { parseIdiomSource } from "@beep/repo-cli/commands/IdiomHook"
 *
 * const parsed = parseIdiomSource("src/a.ts", "export const a = 1\n")
 * parsed.errors.length // => 0
 * ```
 *
 * @param file - The file path; only its extension is read.
 * @param text - The file's full text.
 * @returns The `oxc-parser` result, errors included.
 * @category parsing
 * @since 0.0.0
 */
export const parseIdiomSource: {
  (text: string): (file: string) => ParseResult;
  (file: string, text: string): ParseResult;
} = dual(
  2,
  (file: string, text: string): ParseResult =>
    parseSync(file, text, { sourceType: "module", lang: Str.endsWith(".tsx")(file) ? "tsx" : "ts" })
);

const writtenFragments = (input: IdiomHookInput): O.Option<A.NonEmptyReadonlyArray<string>> =>
  IdiomHookInput.match(input, {
    Edit: (edit) => O.some(A.of(edit.tool_input.new_string)),
    Write: () => O.none(),
  });

const hintKey = Effect.fn("IdiomHook.hintKey")(function* (
  session: string,
  file: string,
  parts: A.NonEmptyReadonlyArray<string>
) {
  const digest = yield* Digest.Digest;
  const key = yield* encodeHintKey([session, file, ...parts]);
  return yield* digest.digestHex(Digest.sha256, new TextEncoder().encode(key));
});

const isSymbolicLinkState = Effect.fn("IdiomHook.isSymbolicLinkState")(function* (statePath: O.Option<string>) {
  const fs = yield* FileSystem.FileSystem;
  return yield* O.match(statePath, {
    onNone: () => Effect.succeed(false),
    onSome: (file) =>
      fs.lstat(file).pipe(
        Effect.map((info) => info.type === "SymbolicLink"),
        Effect.orElseSucceed(constFalse)
      ),
  });
});

const readSeen = Effect.fn("IdiomHook.readSeenHints")(function* (statePath: O.Option<string>) {
  const fs = yield* FileSystem.FileSystem;
  return yield* O.match(statePath, {
    onNone: () => Effect.succeed(A.empty<string>()),
    onSome: (file) =>
      fs
        .readFileString(file)
        .pipe(
          Effect.flatMap(S.decodeUnknownEffect(SeenHintsJson)),
          Effect.map(A.filter(isSeenDigest)),
          Effect.orElseSucceed(A.empty<string>)
        ),
  });
});

const writeSeen = Effect.fn("IdiomHook.writeSeenHints")(function* (
  statePath: O.Option<string>,
  seen: ReadonlyArray<string>
) {
  const fs = yield* FileSystem.FileSystem;
  yield* O.match(statePath, {
    onNone: () => Effect.void,
    onSome: (file) =>
      S.encodeEffect(SeenHintsJson)(A.takeRight(seen, STATE_LIMIT)).pipe(
        Effect.flatMap((text) => fs.writeFileString(file, text, { mode: STATE_FILE_MODE })),
        Effect.andThen(fs.chmod(file, STATE_FILE_MODE)),
        Effect.ignore
      ),
  });
});

const keyedHints = Effect.fn("IdiomHook.keyedHints")(function* (
  scanners: A.NonEmptyReadonlyArray<IdiomScanner>,
  input: IdiomHookInput,
  text: string
) {
  const file = input.tool_input.file_path;
  const source = IdiomScanSource.make({ file, text, written: writtenFragments(input) });
  const parsed = parseIdiomSource(file, text);
  const found = A.flatMap(scanners, (scanner) => A.map(scanner.hints(source, parsed), (hint) => ({ scanner, hint })));
  return yield* Effect.forEach(
    found,
    ({ scanner, hint }) =>
      Effect.map(hintKey(input.session_id, file, scanner.keyParts(hint)), (key): KeyedHint => ({ scanner, hint, key })),
    { concurrency: 1 }
  );
});

const renderFresh = (scanners: ReadonlyArray<IdiomScanner>, fresh: ReadonlyArray<KeyedHint>): string =>
  A.join(
    A.getSomes(
      A.map(scanners, (scanner) =>
        A.match(
          A.map(
            A.filter(fresh, (keyed) => keyed.scanner === scanner),
            (keyed) => keyed.hint
          ),
          { onEmpty: O.none, onNonEmpty: (hints) => O.some(scanner.render(hints)) }
        )
      )
    ),
    "\n"
  );

const listedKeys = (scanners: ReadonlyArray<IdiomScanner>, fresh: ReadonlyArray<KeyedHint>): ReadonlyArray<string> =>
  A.flatMap(scanners, (scanner) =>
    A.map(
      A.take(
        A.filter(fresh, (keyed) => keyed.scanner === scanner),
        scanner.detailLimit
      ),
      (keyed) => keyed.key
    )
  );

/**
 * Compute the hook's stdout for one `PostToolUse` payload and a list of
 * scanners.
 *
 * **Details**
 *
 * Runs only the scanners whose `accepts` takes the edited file, and reads and
 * parses that file once for all of them. With a state file, each hint is shown
 * once per `(session, file, ...key parts)` key, remembered there as a SHA-256
 * digest; a hint that is not listed in detail consumes no key. A state path that is a
 * symbolic link is refused: nothing is printed and its target is not written.
 * Each scanner with new hints contributes one message, in scanner order,
 * joined by newlines.
 *
 * **Example** (Ignore a payload that does not decode)
 *
 * ```ts import.meta.vitest name="Ignore a payload that does not decode"
 * import { idiomHookOutput } from "@beep/repo-cli/commands/IdiomHook"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * const program = idiomHookOutput([], "not json", O.none())
 * Effect.isEffect(program) // => true
 * ```
 *
 * @param scanners - The scanners to run, in message order.
 * @param stdin - The raw hook payload.
 * @param statePath - The file that remembers hints already shown, if any.
 * @returns The JSON line to print, or none.
 * @category use-cases
 * @since 0.0.0
 */
export const idiomHookOutput = Effect.fn("IdiomHook.idiomHookOutput")(
  function* (scanners: ReadonlyArray<IdiomScanner>, stdin: string, statePath: O.Option<string>) {
    const fs = yield* FileSystem.FileSystem;
    const input = yield* decodeHookInput(stdin);
    const file = input.tool_input.file_path;
    const refusedState = yield* isSymbolicLinkState(statePath);
    const accepting = A.filter(scanners, (scanner) => scanner.accepts(file));
    if (refusedState || !A.isReadonlyArrayNonEmpty(accepting)) {
      return O.none<string>();
    }
    yield* Effect.annotateCurrentSpan(
      "idiomHook.scanners",
      A.map(accepting, (scanner) => scanner.id)
    );
    const text = yield* fs.readFileString(file);
    const keyed = yield* keyedHints(accepting, input, text);
    if (!A.isReadonlyArrayNonEmpty(keyed)) {
      return O.none<string>();
    }
    const seen = yield* readSeen(statePath);
    const seenSet = HashSet.fromIterable(seen);
    const fresh = A.filter(keyed, (entry) => !HashSet.has(seenSet, entry.key));
    if (!A.isReadonlyArrayNonEmpty(fresh)) {
      return O.none<string>();
    }
    const output = yield* encodeHookOutput(
      IdiomHookOutput.make({
        hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: renderFresh(accepting, fresh) },
      })
    );
    yield* writeSeen(statePath, A.appendAll(seen, listedKeys(accepting, fresh)));
    return O.some(output);
  },
  Effect.catchCause(() => Effect.succeed(O.none<string>()))
);

/**
 * The hook program: read the payload from stdin and the state file path from
 * the named environment variable, run the scanners, then print the output line
 * when there is one.
 *
 * **Details**
 *
 * An unset or empty state variable means no state file, so every hint is
 * shown. The program never fails.
 *
 * **Example** (Build the program for no scanners)
 *
 * ```ts import.meta.vitest name="Build the program for no scanners"
 * import { idiomHookMain } from "@beep/repo-cli/commands/IdiomHook"
 * import * as Effect from "effect/Effect"
 *
 * Effect.isEffect(idiomHookMain([], "BEEP_IDIOM_STATE")) // => true
 * ```
 *
 * @param scanners - The scanners to run, in message order.
 * @param stateEnv - Environment variable naming the state file.
 * @returns A program that prints at most one line.
 * @category use-cases
 * @since 0.0.0
 */
export const idiomHookMain = Effect.fn("IdiomHook.idiomHookMain")(function* (
  scanners: ReadonlyArray<IdiomScanner>,
  stateEnv: string
) {
  const stdio = yield* Stdio.Stdio;
  const stdin = yield* stdio.stdin.pipe(Stream.decodeText(), Stream.mkString);
  const statePath = yield* Config.option(Config.String(stateEnv)).pipe(Config.map(O.filter(Str.isNonEmpty)));
  const output = yield* idiomHookOutput(scanners, stdin, statePath);
  yield* O.match(output, {
    onNone: () => Effect.void,
    onSome: (line) => Stream.run(Stream.make(`${line}\n`), stdio.stdout()),
  });
}, Effect.ignoreCause());
