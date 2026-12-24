/**
 * The push guard's proof that a Python script can edit text but start no
 * program.
 *
 * **Details**
 *
 * The proof is an allowlist, because Python reaches a module through any
 * attribute that leads to one. The script may import `json`, `pathlib` and
 * `re`, before anything else runs, and may name only the attributes listed
 * here. Every other name is one the script binds itself or a builtin that runs
 * no code. Text in quotes is data, except what an f-string holds in braces.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as Str from "effect/String";
import { characterAt, lineEnd } from "./SourceText.ts";

type Reading<Value> = Result.Result<Value, string>;

const attributes = HashSet.fromIterable(
  Str.split(" ")(
    "DOTALL I IGNORECASE M MULTILINE Path S VERBOSE X add append as_posix close compile count cwd dump dumps endswith " +
      "escape exists extend find findall finditer fullmatch get glob group groupdict groups index insert is_dir " +
      "is_file isdigit items iterdir join keys ljust load loads lower lstrip match mkdir name parent parents " +
      "partition pop read read_text readline readlines relative_to remove removeprefix removesuffix replace resolve " +
      "reverse rfind rglob rindex rjust rpartition rstrip search setdefault sort span split splitlines start " +
      "startswith stem strip sub subn suffix title update upper values write write_text writelines zfill"
  )
);

const runsCode = HashSet.fromIterable(
  Str.split(" ")(
    "breakpoint class classmethod compile delattr dir eval exec getattr globals help import input locals memoryview " +
      "object property setattr staticmethod super type vars"
  )
);

const COOKIE = /^(?:[^\n]*\n)?[ \t\f]*#[^\n]*coding[:=]/;
const NAME = /[A-Za-z_]\w*/y;
const STRING_PREFIX = /^(?:[bfrtu]|[bft]r|r[bft])$/i;
const STRING_SPECIAL = /["'\\\n]/g;
const IMPORT = /^import (?:json|pathlib|re)(?: as \w+)?(?:, ?(?:json|pathlib|re)(?: as \w+)?)*$/;
const FROM_IMPORT = /^from (?:json|pathlib|re) import (\w+(?:, ?\w+)*)$/;
const FIELD = /\{([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*(?:\([\w., ]*\))?=?)(?:![ars])?(?::[\w<>^+., %-]*)?\}/;
const NAMES = /(\.\s*)?([A-Za-z_]\w*)/g;

const stringEnd = (source: string, from: number, quote: string): O.Option<number> => {
  STRING_SPECIAL.lastIndex = from;
  let found = STRING_SPECIAL.exec(source);
  while (found !== null) {
    if (Str.startsWith(quote, found.index)(source)) return O.some(found.index);
    if (found[0] === "\n" && quote.length === 1) return O.none();
    if (found[0] === "\\") STRING_SPECIAL.lastIndex = found.index + 2;
    found = STRING_SPECIAL.exec(source);
  }
  return O.none();
};

const interpolated = (text: string): Reading<string> => {
  const fields = Str.split(FIELD)(text);
  const parts = A.filter(fields, (_, index) => index % 2 === 1);
  const isReadable = A.every(fields, (field, index) => index % 2 === 1 || !/[{}]/.test(field));
  return isReadable
    ? Result.map(codeOf(A.join(parts, "\n")), (code) => `(${code})`)
    : Result.fail("an f-string that interpolates more than a name, an attribute or a simple call");
};

interface Token {
  readonly code: string;
  readonly next: number;
}

const stringToken = (source: string, at: number, quoteAt: number): Reading<Token> => {
  const mark = characterAt(quoteAt)(source);
  const triple = Str.repeat(3)(mark);
  const quote = Str.startsWith(triple, quoteAt)(source) ? triple : mark;
  const start = quoteAt + quote.length;
  return Result.flatMap(
    Result.fromOption(stringEnd(source, start, quote), () => "a string that never closes"),
    (end) => {
      const text = /[ft]/i.test(Str.slice(at, quoteAt)(source))
        ? interpolated(Str.slice(start, end)(source))
        : Result.succeed('""');
      return Result.map(text, (code) => ({ code, next: end + quote.length }));
    }
  );
};

const markToken = (source: string, at: number): Reading<Token> => {
  const character = characterAt(at)(source);
  if (Str.startsWith("\\\n", at)(source)) return Result.succeed({ code: " ", next: at + 2 });
  if (character === "#") return Result.succeed({ code: "", next: lineEnd(at)(source) });
  return /[^\n\t -~]/.test(character)
    ? Result.fail("a character outside plain ASCII in the code")
    : Result.succeed({ code: character, next: at + 1 });
};

const nameAt = (source: string, at: number): string => {
  NAME.lastIndex = at;
  return O.match(O.fromNullishOr(NAME.exec(source)), { onNone: () => "", onSome: ([name]) => name });
};

const tokenAt = (source: string, at: number): Reading<Token> => {
  const name = nameAt(source, at);
  const quoteAt = STRING_PREFIX.test(name) ? at + name.length : at;
  if (/["']/.test(characterAt(quoteAt)(source))) return stringToken(source, at, quoteAt);
  return name === "" ? markToken(source, at) : Result.succeed({ code: name, next: at + name.length });
};

function codeOf(source: string): Reading<string> {
  return Result.gen(function* () {
    let at = 0;
    let code = "";
    while (at < source.length) {
      const token = yield* tokenAt(source, at);
      code += token.code;
      at = token.next;
    }
    return code;
  });
}

const isHeader = (statement: string): boolean =>
  statement === "" ||
  statement === '""' ||
  IMPORT.test(statement) ||
  O.exists(O.fromNullishOr(FROM_IMPORT.exec(statement)), ([, names = ""]) =>
    A.every(Str.split(/, ?/)(names), (name) => HashSet.has(attributes, name))
  );

const refusedName = (code: string): O.Option<string> =>
  A.findFirst(Str.matchAll(NAMES)(code), ([, dot, name = ""]) =>
    Str.includes("__")(name) || (dot === undefined ? HashSet.has(runsCode, name) : !HashSet.has(attributes, name))
      ? O.some(name)
      : O.none()
  );

/**
 * What a Python script holds that could start a program, or none when it can
 * only read, change and write text.
 *
 * @internal
 * @param script - The script, as Python reads it.
 * @returns The first part that is not proven harmless.
 * @category use-cases
 * @since 0.0.0
 */
export const pythonDoubt = (script: string): O.Option<string> => {
  if (COOKIE.test(script)) return O.some("a Python script that names its own encoding");
  if (Str.includes("\r")(script)) return O.some("a Python script with a carriage return, which ends a comment");
  return Result.match(codeOf(script), {
    onFailure: (part) => O.some(`a Python script with ${part}`),
    onSuccess: (code) =>
      O.map(
        refusedName(A.join(A.dropWhile(A.map(Str.split(/[\n;]/)(code), Str.trim), isHeader), "\n")),
        (name) => `a Python script that uses \`${name}\`, which may start a program`
      ),
  });
};
