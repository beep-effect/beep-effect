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

import * as A from "effect/Array";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as Str from "effect/String";
import { characterAt, indexFrom, lineEnd } from "./SourceText.ts";

/**
 * One shell word with its quotes taken off. Each expansion in `text` is one
 * {@link EXPANSION} character. A `loose` word may become several words, and a `glob` word
 * becomes file names.
 *
 * @internal
 * @category models
 * @since 0.0.0
 */
export interface ShellWord {
  readonly glob: boolean;
  readonly loose: boolean;
  readonly text: string;
}

/**
 * One simple command: its words, the files it writes, the text of its
 * here-document, and whether anything else feeds it or may take its input away.
 *
 * @internal
 * @category models
 * @since 0.0.0
 */
export interface SimpleCommand {
  readonly body: O.Option<string>;
  readonly otherInput: boolean;
  readonly words: ReadonlyArray<ShellWord>;
  readonly writes: ReadonlyArray<ShellWord>;
}

/**
 * The character that stands for an expansion in a word's text.
 *
 * @internal
 * @category constants
 * @since 0.0.0
 */
export const EXPANSION = "\uFFFC";

type Reading<Value> = Result.Result<Value, string>;

interface CommandList {
  readonly commands: ReadonlyArray<SimpleCommand>;
  readonly next: number;
}

interface WordRead extends CommandList {
  readonly word: ShellWord;
}

const DEEPEST = 8;

const PLAIN = /[^\s'"\\$`(){}*?[<>;&|\uFFFC]+/y;
const QUOTED_PLAIN = /[^"\\$`\uFFFC]+/y;
const LITERAL_DOLLAR = /\$(?=\s|$)/y;
const QUOTED_LITERAL_DOLLAR = /\$(?![\w({@*#?$!~=+^[-])/y;
const NAMED = /\$(?:[A-Za-z_]\w*(?![\w[])|[0-9@*#?$!-](?!\[))/y;
const BRACED = /\$\{#?[A-Za-z_]\w*(?:(?:%%?|##?|:?[-+])[\w./*-]*)?\}/y;
const REDIRECTION = /(?:&>>?|\d*(?:<<<|<<-|<<|<>|<&|<\(|<|>>|>\||>&|>\(|>))/y;
const QUOTED_DELIMITER = /[ \t]*(['"])([A-Za-z_]\w*)\1(?=[\s;&|)]|$)/y;
const BLANKS = /[ \t]*/y;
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

const readWord = (source: string, from: number, depth: number): Reading<WordRead> =>
  Result.gen(function* () {
    const commands: Array<SimpleCommand> = [];
    let at = from;
    let text = "";
    let loose = false;
    let glob = source[at] === "~";
    let quoted = false;
    while (at < source.length && (quoted || !Str.includes(characterAt(at)(source))(WORD_END))) {
      const character = characterAt(at)(source);
      const plain =
        lengthAt(quoted ? QUOTED_PLAIN : PLAIN, source, at) ||
        lengthAt(quoted ? QUOTED_LITERAL_DOLLAR : LITERAL_DOLLAR, source, at);
      if (plain > 0) {
        text += Str.slice(at, at + plain)(source);
        at += plain;
      } else if (character === '"') {
        quoted = !quoted;
        at += 1;
      } else if (character === "\\") {
        const escaped = characterAt(at + 1)(source);
        const kept = quoted && !Str.includes(escaped)('$`"\\\n') ? "\\" : "";
        text += escaped === "\n" ? "" : `${kept}${escaped}`;
        at += 2;
      } else if (character === "$" || character === "`") {
        const read = yield* readExpansion(source, at, depth);
        loose = loose || !quoted || Str.startsWith("$@", at)(source);
        commands.push(...read.commands);
        text += EXPANSION;
        at = read.next;
      } else if (character === "'") {
        const end = yield* Result.fromOption(indexFrom("'")(at + 1)(source), () => "a quote that never closes");
        text += Str.slice(at + 1, end)(source);
        at = end + 1;
      } else if (character === "(" || character === "\r" || character === EXPANSION) {
        return yield* Result.fail("a `(` inside a word (a function, an array or a pattern) or a control character");
      } else {
        glob = glob || Str.includes(character)("*?[");
        loose = loose || Str.includes(character)("{}");
        text += character;
        at += 1;
      }
    }
    if (quoted) return yield* Result.fail("a quote that never closes");
    const lone = A.contains(["{", "}", "{}", "["], text);
    return { commands, next: at, word: { text, loose: loose && !lone, glob: glob && !lone } };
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

function readCommands(source: string, from: number, nested: boolean, depth: number): Reading<CommandList> {
  return Result.gen(function* () {
    if (depth > DEEPEST) return yield* Result.fail("substitutions nested too deeply");
    const own: Array<SimpleCommand> = [];
    const inner: Array<SimpleCommand> = [];
    let at = from;
    let words: Array<ShellWord> = [];
    let writes: Array<ShellWord> = [];
    let otherInput = false;
    let pending = O.none<Pending>();

    const finish = (pipes: boolean): void => {
      if (words.length + writes.length > 0 || O.exists(pending, ({ reader }) => reader === own.length)) {
        own.push({ words, writes, otherInput, body: O.none() });
      }
      words = [];
      writes = [];
      otherInput = pipes;
    };
    const take = <Read extends CommandList>(reading: Reading<Read>): Reading<Read> =>
      Result.flatMap(reading, (read) => {
        if (O.isSome(pending) && Str.includes("\n")(Str.slice(at, read.next)(source))) {
          return Result.fail("a line break between a here-document and its text");
        }
        inner.push(...read.commands);
        at = read.next;
        return Result.succeed(read);
      });
    const takeHereDocument = (): Reading<void> =>
      O.match(matchAt(QUOTED_DELIMITER, source, at), {
        onNone: () => Result.fail("a here-document the shell expands; quote its delimiter (`<<'EOF'`)"),
        onSome: ([matched, , delimiter = ""]) => {
          if (O.isSome(pending)) return Result.fail("a second here-document on one line");
          pending = O.some({ delimiter, reader: own.length });
          at += matched.length;
          return Result.void;
        },
      });
    const takeFile = (operator: string, descriptor: string): Reading<void> => {
      at += lengthAt(BLANKS, source, at);
      if (operator === "<" && Str.startsWith("<(", at)(source)) {
        otherInput = true;
        at += 2;
        return Result.map(take(readCommands(source, at, true, depth + 1)), () => undefined);
      }
      const start = at;
      return Result.flatMap(take(readWord(source, at, depth)), ({ word }) => {
        if (at === start) return Result.fail(`a \`${operator}\` that names no plain file`);
        const reads = A.contains(READING, operator);
        otherInput =
          otherInput ||
          reads ||
          operator === "<>" ||
          !OUTPUT_DESCRIPTOR.test(descriptor) ||
          (operator === ">&" && MOVED_DESCRIPTOR.test(word.text));
        if (!reads && !DESCRIPTOR.test(word.text)) writes.push(word);
        return Result.void;
      });
    };
    const takeRedirection = (redirection: string): Reading<void> => {
      const operator = Str.replace(/^\d+/, "")(redirection);
      const descriptor = Str.slice(0, Str.length(redirection) - Str.length(operator))(redirection);
      if (operator === "<<" && descriptor !== "") return Result.fail("a here-document on a numbered descriptor");
      if (operator === "<<") return takeHereDocument();
      if (operator === "<<-") return Result.fail("a `<<-` here-document; use `<<'EOF'`");
      if (operator !== "<(" && operator !== ">(") return takeFile(operator, descriptor);
      words.push({ text: `/${EXPANSION}`, loose: false, glob: false });
      return Result.map(take(readCommands(source, at, true, depth + 1)), () => undefined);
    };

    while (at < source.length) {
      const character = characterAt(at)(source);
      const redirection = matchAt(REDIRECTION, source, at);
      const separator = matchAt(SEPARATOR, source, at);
      if (character === " " || character === "\t") {
        at += 1;
      } else if (Str.startsWith("\\\n", at)(source)) {
        at += 2;
      } else if (character === "#") {
        at = lineEnd(at)(source);
      } else if (O.isSome(redirection)) {
        at += redirection.value[0].length;
        yield* takeRedirection(redirection.value[0]);
      } else if (character === "\n") {
        finish(false);
        at += 1;
        if (O.isSome(pending)) {
          const { delimiter, reader } = pending.value;
          const { body, next } = yield* readBody(source, at, delimiter);
          own.splice(reader, 1, ...A.map(own.slice(reader, reader + 1), (read) => ({ ...read, body: O.some(body) })));
          pending = O.none();
          at = next;
        }
      } else if (O.isSome(separator)) {
        finish(separator.value[0] === "|" || separator.value[0] === "|&");
        at += separator.value[0].length;
      } else if (character === "(") {
        if (words.length > 0 || Str.startsWith("((", at)(source)) {
          return yield* Result.fail("a function, an array or an arithmetic command");
        }
        at += 1;
        yield* take(readCommands(source, at, true, depth + 1));
      } else if (character === ")") {
        if (!nested || O.isSome(pending)) return yield* Result.fail("a `)` that closes nothing");
        finish(false);
        return { commands: A.appendAll(own, inner), next: at + 1 };
      } else {
        words.push((yield* take(readWord(source, at, depth))).word);
      }
    }
    if (nested) return yield* Result.fail("a `(` that never closes");
    if (O.isSome(pending)) return yield* Result.fail("a here-document with no text");
    finish(false);
    return { commands: A.appendAll(own, inner), next: at };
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
