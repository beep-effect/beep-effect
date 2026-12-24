/**
 * A strict reader of a small part of the shell's grammar, for the push guard's
 * proof that a command is harmless.
 *
 * **Details**
 *
 * It returns every simple command a text runs, the ones inside `$(…)`,
 * backticks, `<(…)` and subshells included, or the first part it cannot read.
 * It never guesses: a construct outside the grammar fails the whole read.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { characterAt, indexFrom, lineEnd } from "./SourceText.ts";

const $I = $RepoCliId.create("commands/Git/internal/ShellReader");

/**
 * @internal
 * @category models
 * @since 0.0.0
 */
export class ShellWord extends S.Opaque<ShellWord, { readonly brand: unique symbol }>()(
  S.Struct({
    glob: S.Boolean.pipe(S.annotateKey({ description: "Whether the shell may turn the word into file names." })),
    loose: S.Boolean.pipe(S.annotateKey({ description: "Whether the word may become several words." })),
    text: S.String.pipe(
      S.annotateKey({ description: "The word's text, where one EXPANSION character stands for each expansion." })
    ),
  }).pipe($I.annoteSchema("ShellWord", { description: "One shell word with its quotes taken off." }))
) {}

/**
 * @internal
 * @category models
 * @since 0.0.0
 */
export class SimpleCommand extends S.Opaque<SimpleCommand, { readonly brand: unique symbol }>()(
  S.Struct({
    body: S.Option(S.String).pipe(S.annotateKey({ description: "The text of its here-document, when it has one." })),
    otherInput: S.Boolean.pipe(
      S.annotateKey({ description: "Whether anything else feeds the command or may take its input away." })
    ),
    words: S.Array(ShellWord).pipe(S.annotateKey({ description: "The program and its arguments." })),
    writes: S.Array(ShellWord).pipe(S.annotateKey({ description: "The files its redirections write." })),
  }).pipe($I.annoteSchema("SimpleCommand", { description: "One simple command, as the strict reader reads it." }))
) {}

/**
 * The character that stands for an expansion in a word's text.
 *
 * @internal
 * @category constants
 * @since 0.0.0
 */
export const EXPANSION = "\uFFFC";

/**
 * The shell words that may stand before a command's program.
 *
 * @internal
 * @category constants
 * @since 0.0.0
 */
export const leadingWords = ["!", "{", "if", "then", "elif", "else", "do", "while", "until"];

type Reading<Value> = Result.Result<Value, string>;

interface CommandList {
  readonly commands: ReadonlyArray<SimpleCommand>;
  readonly next: number;
}

interface WordRead extends CommandList {
  readonly hasStrayBrace: boolean;
  readonly word: ShellWord;
}

const DEEPEST = 8;
const MOST_WORDS = 1000;

const PLAIN = /[^\s'"\\$`(){}*?[<>;&|\uFFFC]+/y;
const QUOTED_PLAIN = /[^"\\$`\uFFFC]+/y;
const LITERAL_DOLLAR = /\$(?=\s|$)/y;
const QUOTED_LITERAL_DOLLAR = /\$(?![\w({@*#?$!~=+^[-])/y;
const NAMED = /\$(?:[A-Za-z_]\w*(?![\w[])|[0-9@*#?$!-](?!\[))/y;
const BRACED = /\$\{#?[A-Za-z_]\w*(?:(?:%%?|##?|:?[-+])[\w./*-]*)?\}/y;
const REDIRECTION = /(?:&>>?|\d*(?:<<<|<<-|<<|<>|<&|<\(|<|>>|>\||>&|>\(|>))/y;
const QUOTED_DELIMITER = /[ \t]*(['"])([A-Za-z_]\w*)\1(?=[\s;&|)]|$)/y;
const BLANKS = /[ \t]*/y;
const CONTINUATION = /(?<=[ \t])\\\n(?=[ \t]+[^\s\\]|[\w./'"$-])/y;
const COMMENT = /(?<=^|\s)#[^\n]*/y;
const APART = /[\s;&|)]|$/y;
const SEPARATOR = /\|\||&&|\|&|[|;&]/y;
const DESCRIPTOR = /^(?:\d+-?|-)$/;
const MOVED_DESCRIPTOR = /[^-]-$/;
const OUTPUT_DESCRIPTOR = /^[12]?$/;
const READING = ["<", "<&", "<<<"];
const WORD_END = " \t\n;&|<>)";

const matchAt = (pattern: RegExp, source: string, at: number): O.Option<RegExpExecArray> => {
  pattern.lastIndex = at;
  return O.fromNullishOr(pattern.exec(source));
};

const lengthAt = (pattern: RegExp, source: string, at: number): number =>
  O.match(matchAt(pattern, source, at), { onNone: () => 0, onSome: ([matched]) => matched.length });

const expansionOf = (pattern: RegExp, source: string, at: number, refusal: string): Reading<CommandList> => {
  const length = lengthAt(pattern, source, at);
  return length === 0 ? Result.fail(refusal) : Result.succeed({ commands: [], next: at + length });
};

const readExpansion = (source: string, at: number, depth: number): Reading<CommandList> => {
  if (source[at] === "`") {
    const end = O.getOrElse(indexFrom("`")(at + 1)(source), () => -1);
    const inner = Str.slice(at + 1, end)(source);
    return end < 0 || Str.includes("\\")(inner)
      ? Result.fail("backticks that hold a backslash or never close; use `$(…)`")
      : Result.map(readCommands(inner, 0, false, depth + 1), ({ commands }) => ({ commands, next: end + 1 }));
  }
  if (Str.startsWith("$((", at)(source)) return Result.fail("an arithmetic expansion (`$((…))`)");
  if (Str.startsWith("$(", at)(source)) return readCommands(source, at + 2, true, depth + 1);
  return Str.startsWith("${", at)(source)
    ? expansionOf(BRACED, source, at, "a `${…}` expansion that is more than a plain variable")
    : expansionOf(NAMED, source, at, "a `$` before something other than a plain variable name");
};

interface WordScan {
  readonly at: number;
  readonly braces: number;
  readonly commands: ReadonlyArray<SimpleCommand>;
  readonly glob: boolean;
  readonly hasStrayBrace: boolean;
  readonly loose: boolean;
  readonly quoted: boolean;
  readonly text: string;
}

type WordStep = (source: string, scan: WordScan, depth: number) => Reading<WordScan>;

const advanced = (scan: WordScan, length: number, text: string): WordScan => ({
  ...scan,
  at: scan.at + length,
  text: `${scan.text}${text}`,
});

const plainLength = (source: string, { at, quoted }: WordScan): number =>
  lengthAt(quoted ? QUOTED_PLAIN : PLAIN, source, at) ||
  lengthAt(quoted ? QUOTED_LITERAL_DOLLAR : LITERAL_DOLLAR, source, at);

const takeQuote: WordStep = (_source, scan) => Result.succeed({ ...scan, at: scan.at + 1, quoted: !scan.quoted });

const takeEscape: WordStep = (source, scan) => {
  const escaped = characterAt(scan.at + 1)(source);
  const kept = scan.quoted && !Str.includes(escaped)('$`"\\') ? "\\" : "";
  return escaped === "\n"
    ? Result.fail("a line continuation that does not stand between two words")
    : Result.succeed(advanced(scan, 2, `${kept}${escaped}`));
};

const takeExpansion: WordStep = (source, scan, depth) =>
  Result.map(readExpansion(source, scan.at, depth), ({ commands, next }) => ({
    ...advanced(scan, next - scan.at, EXPANSION),
    commands: A.appendAll(scan.commands, commands),
    loose: scan.loose || !scan.quoted || Str.startsWith("$@", scan.at)(source),
  }));

const takeSingleQuoted: WordStep = (source, scan) =>
  Result.map(
    Result.fromOption(indexFrom("'")(scan.at + 1)(source), () => "a quote that never closes"),
    (end) => advanced(scan, end + 1 - scan.at, Str.slice(scan.at + 1, end)(source))
  );

const takePattern: WordStep = (source, scan) =>
  Result.succeed({ ...advanced(scan, 1, characterAt(scan.at)(source)), glob: true });

const takeBrace =
  (change: number): WordStep =>
  (source, scan) => {
    const braces = scan.braces + change;
    return Result.succeed({
      ...advanced(scan, 1, characterAt(scan.at)(source)),
      braces,
      hasStrayBrace: scan.hasStrayBrace || braces < 0,
      loose: true,
    });
  };

const refuseCharacter: WordStep = () =>
  Result.fail("a `(` inside a word (a function, an array or a pattern) or a control character");

const wordSteps: Readonly<Record<string, WordStep>> = {
  '"': takeQuote,
  "\\": takeEscape,
  $: takeExpansion,
  "`": takeExpansion,
  "'": takeSingleQuoted,
  "*": takePattern,
  "?": takePattern,
  "[": takePattern,
  "{": takeBrace(1),
  "}": takeBrace(-1),
};

const takeInWord: WordStep = (source, scan, depth) => {
  const plain = plainLength(source, scan);
  return plain > 0
    ? Result.succeed(advanced(scan, plain, Str.slice(scan.at, scan.at + plain)(source)))
    : O.getOrElse(R.get(wordSteps, characterAt(scan.at)(source)), () => refuseCharacter)(source, scan, depth);
};

const inWord = (source: string, { at, quoted }: WordScan): boolean =>
  at < source.length && (quoted || !Str.includes(characterAt(at)(source))(WORD_END));

const readWord = (source: string, from: number, depth: number): Reading<WordRead> =>
  Result.gen(function* () {
    if (source[from] === "#") return yield* Result.fail("a `#` that follows no blank, so it may not start a comment");
    let scan: WordScan = {
      at: from,
      braces: 0,
      commands: [],
      glob: source[from] === "~",
      hasStrayBrace: false,
      loose: false,
      quoted: false,
      text: "",
    };
    while (inWord(source, scan)) scan = yield* takeInWord(source, scan, depth);
    if (scan.quoted) return yield* Result.fail("a quote that never closes");
    const { at, braces, commands, glob, hasStrayBrace, loose, text } = scan;
    const lone = A.contains(["{", "}", "{}", "["], text);
    return {
      commands,
      hasStrayBrace: hasStrayBrace || braces !== 0,
      next: at,
      word: ShellWord.make({ text, loose: loose && !lone, glob: glob && !lone }),
    };
  });

const readBody = (source: string, from: number, delimiter: string): Reading<{ body: string; next: number }> => {
  let at = from;
  while (at < source.length) {
    const end = lineEnd(at)(source);
    const line = Str.slice(at, end)(source);
    if (line === delimiter) return Result.succeed({ body: Str.slice(from, at)(source), next: end });
    if (Str.startsWith(delimiter)(line)) return Result.fail(`a here-document line that begins with \`${delimiter}\``);
    at = end + 1;
  }
  return Result.fail(`a here-document with no closing \`${delimiter}\` line`);
};

interface Pending {
  readonly delimiter: string;
  readonly reader: number;
}

interface Cursor {
  at: number;
  readonly depth: number;
  readonly inner: Array<SimpleCommand>;
  isClosed: boolean;
  readonly nested: boolean;
  otherInput: boolean;
  readonly own: Array<SimpleCommand>;
  pending: O.Option<Pending>;
  redirects: boolean;
  readonly source: string;
  words: Array<ShellWord>;
  writes: Array<ShellWord>;
}

type CommandStep = (cursor: Cursor) => Reading<void>;

const finish = (cursor: Cursor, pipes: boolean): void => {
  const { otherInput, own, redirects, words, writes } = cursor;
  const isCommand = words.length > 0 || redirects;
  if (isCommand) own.push(SimpleCommand.make({ words, writes, otherInput, body: O.none() }));
  cursor.words = [];
  cursor.writes = [];
  cursor.redirects = false;
  cursor.otherInput = pipes || (otherInput && !isCommand);
};

const take = <Read extends CommandList>(cursor: Cursor, reading: Reading<Read>): Reading<Read> =>
  Result.flatMap(reading, (read) => {
    if (O.isSome(cursor.pending) && Str.includes("\n")(Str.slice(cursor.at, read.next)(cursor.source))) {
      return Result.fail("a line break between a here-document and its text");
    }
    cursor.inner.push(...read.commands);
    cursor.at = read.next;
    return Result.succeed(read);
  });

const takeNested: CommandStep = (cursor) =>
  Result.map(take(cursor, readCommands(cursor.source, cursor.at, true, cursor.depth + 1)), () => undefined);

const takeProcess: CommandStep = (cursor) =>
  Result.flatMap(takeNested(cursor), () =>
    O.isSome(matchAt(APART, cursor.source, cursor.at))
      ? Result.void
      : Result.fail("a process substitution joined to other text")
  );

const takeHereDocument: CommandStep = (cursor) =>
  O.match(matchAt(QUOTED_DELIMITER, cursor.source, cursor.at), {
    onNone: () => Result.fail("a here-document the shell expands; quote its delimiter (`<<'EOF'`)"),
    onSome: ([matched, , delimiter = ""]) => {
      if (O.isSome(cursor.pending)) return Result.fail("a second here-document on one line");
      cursor.pending = O.some({ delimiter, reader: cursor.own.length });
      cursor.at += matched.length;
      return Result.void;
    },
  });

const changesInput = (operator: string, descriptor: string, target: string): boolean =>
  A.contains(READING, operator) ||
  operator === "<>" ||
  !OUTPUT_DESCRIPTOR.test(descriptor) ||
  (operator === ">&" && MOVED_DESCRIPTOR.test(target));

const takeFile = (cursor: Cursor, operator: string, descriptor: string): Reading<void> => {
  cursor.at += lengthAt(BLANKS, cursor.source, cursor.at);
  if (operator === "<" && Str.startsWith("<(", cursor.at)(cursor.source)) {
    cursor.otherInput = true;
    cursor.at += 2;
    return takeProcess(cursor);
  }
  const start = cursor.at;
  return Result.flatMap(take(cursor, readWord(cursor.source, start, cursor.depth)), ({ word }) => {
    if (cursor.at === start) return Result.fail(`a \`${operator}\` that names no plain file`);
    cursor.otherInput = cursor.otherInput || changesInput(operator, descriptor, word.text);
    if (!A.contains(READING, operator) && !DESCRIPTOR.test(word.text)) cursor.writes.push(word);
    return Result.void;
  });
};

const takeSubstitution: CommandStep = (cursor) => {
  if (/\S/.test(characterAt(cursor.at - 3)(cursor.source))) {
    return Result.fail("a process substitution joined to other text");
  }
  cursor.words.push(ShellWord.make({ text: `/${EXPANSION}`, loose: false, glob: false }));
  return takeProcess(cursor);
};

const refusedRedirection = (operator: string, descriptor: string): O.Option<string> => {
  if (operator === "<<-") return O.some("a `<<-` here-document; use `<<'EOF'`");
  return operator === "<<" && descriptor !== "" ? O.some("a here-document on a numbered descriptor") : O.none();
};

const redirectionSteps: Readonly<Record<string, CommandStep>> = {
  "<<": takeHereDocument,
  "<(": takeSubstitution,
  ">(": takeSubstitution,
};

const takeRedirection =
  (redirection: string): CommandStep =>
  (cursor) => {
    const operator = Str.replace(/^\d+/, "")(redirection);
    const descriptor = Str.slice(0, Str.length(redirection) - Str.length(operator))(redirection);
    cursor.at += redirection.length;
    cursor.redirects = true;
    return O.match(refusedRedirection(operator, descriptor), {
      onNone: () =>
        O.match(R.get(redirectionSteps, operator), {
          onNone: () => takeFile(cursor, operator, descriptor),
          onSome: (step) => step(cursor),
        }),
      onSome: (refusal) => Result.fail(refusal),
    });
  };

const takeSeparator =
  (separator: string): CommandStep =>
  (cursor) => {
    finish(cursor, separator === "|" || separator === "|&");
    cursor.at += separator.length;
    return Result.void;
  };

const takeLineBreak: CommandStep = (cursor) => {
  const { own, pending, source } = cursor;
  finish(cursor, false);
  cursor.at += 1;
  return O.match(pending, {
    onNone: () => Result.void,
    onSome: ({ delimiter, reader }) =>
      Result.map(readBody(source, cursor.at, delimiter), ({ body, next }) => {
        own.splice(
          reader,
          1,
          ...A.map(own.slice(reader, reader + 1), (read) => SimpleCommand.make({ ...read, body: O.some(body) }))
        );
        cursor.pending = O.none();
        cursor.at = next;
      }),
  });
};

const takeSubshell: CommandStep = (cursor) => {
  if (cursor.words.length > 0 || Str.startsWith("((", cursor.at)(cursor.source)) {
    return Result.fail("a function, an array or an arithmetic command");
  }
  cursor.at += 1;
  return takeNested(cursor);
};

const takeClosing: CommandStep = (cursor) => {
  if (!cursor.nested || O.isSome(cursor.pending)) return Result.fail("a `)` that closes nothing");
  finish(cursor, false);
  cursor.at += 1;
  cursor.isClosed = true;
  return Result.void;
};

const opensOrCloses = ({ text }: ShellWord, before: ReadonlyArray<ShellWord>): boolean =>
  text === "{" ? A.every(before, (word) => A.contains(leadingWords, word.text)) : text === "}" && before.length === 0;

const takeWord: CommandStep = (cursor) =>
  Result.flatMap(take(cursor, readWord(cursor.source, cursor.at, cursor.depth)), ({ hasStrayBrace, word }) => {
    if (hasStrayBrace && !opensOrCloses(word, cursor.words)) {
      return Result.fail("a `{` or `}` among a command's words, where zsh can start another command");
    }
    cursor.words.push(word);
    return cursor.words.length > MOST_WORDS ? Result.fail(`a command of more than ${MOST_WORDS} words`) : Result.void;
  });

const commandSteps: Readonly<Record<string, CommandStep>> = {
  "\n": takeLineBreak,
  "(": takeSubshell,
  ")": takeClosing,
};

const skippedLength = (source: string, at: number): number =>
  lengthAt(BLANKS, source, at) || lengthAt(COMMENT, source, at) || lengthAt(CONTINUATION, source, at);

const nextStep = ({ at, source }: Cursor): CommandStep =>
  O.map(matchAt(REDIRECTION, source, at), ([redirection]) => takeRedirection(redirection)).pipe(
    O.orElse(() => O.map(matchAt(SEPARATOR, source, at), ([separator]) => takeSeparator(separator))),
    O.orElse(() => R.get(commandSteps, characterAt(at)(source))),
    O.getOrElse(() => takeWord)
  );

const unfinished = ({ isClosed, nested, pending }: Cursor): O.Option<string> => {
  if (nested && !isClosed) return O.some("a `(` that never closes");
  return O.map(pending, () => "a here-document with no text");
};

function readCommands(source: string, from: number, nested: boolean, depth: number): Reading<CommandList> {
  return Result.gen(function* () {
    if (depth > DEEPEST) return yield* Result.fail("substitutions nested too deeply");
    const cursor: Cursor = {
      at: from,
      depth,
      inner: [],
      isClosed: false,
      nested,
      otherInput: false,
      own: [],
      pending: O.none(),
      redirects: false,
      source,
      words: [],
      writes: [],
    };
    while (cursor.at < source.length && !cursor.isClosed) {
      const skipped = skippedLength(source, cursor.at);
      cursor.at += skipped;
      if (skipped === 0) yield* nextStep(cursor)(cursor);
    }
    const refusal = unfinished(cursor);
    if (O.isSome(refusal)) return yield* Result.fail(refusal.value);
    finish(cursor, false);
    return { commands: A.appendAll(cursor.own, cursor.inner), next: cursor.at };
  });
}

/**
 * Read every simple command a shell text runs, nested ones included.
 *
 * @internal
 * @param source - The shell text.
 * @returns The commands, or the first part that cannot be read.
 * @category parsing
 * @since 0.0.0
 */
export const readShell = (source: string): Reading<ReadonlyArray<SimpleCommand>> =>
  Result.map(readCommands(source, 0, false, 0), ({ commands }) => commands);
