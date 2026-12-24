/**
 * The push guard's proof that a command cannot push, whatever its text says.
 *
 * **Details**
 *
 * The proof holds when the strict reader reads the whole command and every
 * program in it, nested ones included, is a literal name listed here with
 * arguments that make it run nothing else. Then no `git push` can start, so a
 * mention of one is text. Anything unlisted is a doubt, never a pass.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import { identity } from "effect/Function";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as Str from "effect/String";
import { pythonDoubt } from "./InertPython.ts";
import { EXPANSION, readShell } from "./ShellReader.ts";
import type { ShellWord, SimpleCommand } from "./ShellReader.ts";

type Words = ReadonlyArray<ShellWord>;
type Doubt = O.Option<string>;

/**
 * What the whole command's text mentions, which decides whether a script in it
 * may be let past.
 *
 * @internal
 * @category models
 * @since 0.0.0
 */
export interface CommandMentions {
  readonly callsPushOnly: boolean;
  readonly git: boolean;
}

const noDoubt: Doubt = O.none();

const shown = (word: ShellWord): string => Str.replaceAll(EXPANSION, "…")(word.text);

const isLiteral = (word: ShellWord): boolean => !word.loose && !word.glob && !Str.includes(EXPANSION)(word.text);

const isOperand = (word: ShellWord): boolean => !word.loose && !/^[-*?[\uFFFC]/.test(word.text);

const isSettled = (word: ShellWord): boolean => isLiteral(word) || isOperand(word);

const isText = (word: ShellWord): boolean =>
  !word.loose &&
  !word.glob &&
  (/^\/dev\/(?:null|stdout|stderr)$/.test(word.text) ||
    (/\.(?:csv|diff|json|jsonl|log|md|out|patch|tsv|txt)$/.test(word.text) && !/(?:^|\/)\.git\//.test(word.text)));

const doubtUnless =
  (allowed: (word: ShellWord) => boolean) =>
  (program: string, args: Words): Doubt =>
    O.map(
      A.findFirst(args, (word) => !allowed(word)),
      (word) => `the argument \`${shown(word)}\` of \`${program}\`, which could make it run or overwrite something`
    );

type Judge = (program: string, args: Words) => Doubt;

const settledExcept = (refused: RegExp): Judge => doubtUnless((word) => isSettled(word) && !refused.test(word.text));

const literalMatching = (allowed: RegExp): Judge => doubtUnless((word) => isLiteral(word) && allowed.test(word.text));

const sortOption = /^-(?:[bdfghiMnRrVuz]+|[kt].*)$/;

const judgeSort: Judge = doubtUnless((word) => isOperand(word) || (isLiteral(word) && sortOption.test(word.text)));

const judgeTee: Judge = doubtUnless((word) => word.text === "-a" || (isText(word) && isOperand(word)));

const printfFormat = /^(?!-)(?:[^%\uFFFC]|%-?\d*[bs%])*$/;

const judgePrintf: Judge = (program, args) =>
  doubtUnless((word) => isLiteral(word) && printfFormat.test(word.text))(program, A.take(args, 1));

const sedAddress = String.raw`(?:\d+|\$|/(?:[^/\\\n]|\\.)*/)`;
const sedScript = new RegExp(
  String.raw`^(?:(?:${sedAddress}(?:,${sedAddress})?)?[pd]|s([/|#,])(?:(?!\1)[^\\\n]|\\.)*\1(?:(?!\1)[^\\\n]|\\.)*\1[gIip\d]*)$`
);

const judgeSed: Judge = (program, args) => {
  const [options, rest] = A.span(args, (word) => /^-(?:n|E|r|nE|En)$/.test(word.text));
  return O.firstSomeOf([
    literalMatching(sedScript)(program, A.take(rest, 1)),
    doubtUnless(isOperand)(program, A.drop(rest, 1)),
    A.isReadonlyArrayNonEmpty(rest) ? noDoubt : doubtUnless(() => false)(program, options),
  ]);
};

const safeVariable = /^(?!(?:\w*path|argv|fignore|prompt|status|watch)$)(?:[a-z_][a-z0-9_]*|[A-Z]|IFS)$/;

const judgeRead: Judge = doubtUnless((word) => isLiteral(word) && (word.text === "-r" || safeVariable.test(word.text)));

const gitReaders = [
  "add",
  "blame",
  "branch",
  "cat-file",
  "describe",
  "diff",
  "for-each-ref",
  "log",
  "ls-files",
  "merge-base",
  "rev-list",
  "rev-parse",
  "show",
  "status",
];

const judgeGit: Judge = (program, args) => {
  const [first, second] = args;
  if (first === undefined) return noDoubt;
  if (first.text === "--no-pager") return judgeGit(program, A.drop(args, 1));
  if (first.text === "-C" && second !== undefined && isSettled(second)) return judgeGit(program, A.drop(args, 2));
  const verb = `git ${shown(first)}`;
  const rest = A.drop(args, 1);
  if (!isLiteral(first)) return O.some(`\`${verb}\`, whose subcommand is built by an expansion`);
  if (first.text === "commit") return noDoubt;
  if (first.text === "fetch") {
    return literalMatching(/^(?:-q|--quiet|-p|--prune|--no-tags|[A-Za-z][\w./-]*)$/)(verb, rest);
  }
  return A.contains(gitReaders, first.text)
    ? settledExcept(/^--(?:ext|ou)/)(verb, rest)
    : O.some(`\`${verb}\`, which is not on the guard's list of git commands that cannot push`);
};

const ghVerbs =
  /^(?:issue (?:comment|create|edit|list|view)|pr (?:checks|comment|diff|edit|list|view)|run (?:list|view))$/;

const judgeGh: Judge = (program, args) => {
  const verb = A.take(args, 2);
  const named = A.join(A.map(verb, shown), " ");
  return A.every(verb, isLiteral) && ghVerbs.test(named)
    ? noDoubt
    : O.some(`\`${program} ${named}\`, which is not on the guard's list of gh commands that cannot push`);
};

const anyArguments = [
  ":",
  "basename",
  "cat",
  "cd",
  "cmp",
  "comm",
  "cut",
  "date",
  "diff",
  "dirname",
  "du",
  "echo",
  "egrep",
  "false",
  "fgrep",
  "fold",
  "grep",
  "head",
  "jq",
  "ls",
  "mkdir",
  "mktemp",
  "nl",
  "paste",
  "pwd",
  "readlink",
  "realpath",
  "rev",
  "seq",
  "sha256sum",
  "sleep",
  "stat",
  "tac",
  "tail",
  "tr",
  "true",
  "wc",
];

const judgeAny: Judge = () => noDoubt;

const xargsOption = /^-(?:0|r|t|[nP]\d+|I\{\}|0r|r0)$/;

const judgeXargs: Judge = (program, args) => {
  const [first, second] = args;
  if (first === undefined) return noDoubt;
  if (isLiteral(first) && A.contains(anyArguments, first.text)) return noDoubt;
  if (xargsOption.test(first.text)) return judgeXargs(program, A.drop(args, 1));
  const takesValue = first.text === "-I" ? second?.text === "{}" : /^-[nP]$/.test(first.text) && second !== undefined;
  return takesValue && second !== undefined && isLiteral(second)
    ? judgeXargs(program, A.drop(args, 2))
    : O.some(`\`xargs ${shown(first)}\`, which hands text the guard cannot see to a program that could run it`);
};

const judges: Readonly<Record<string, Judge>> = {
  ...R.fromIterableWith(anyArguments, (program) => [program, judgeAny]),
  "[": literalMatching(/^(?!-v$)[^[]*$/),
  find: settledExcept(/^-(?:delete|exec|fls|fprint|ok)/),
  gh: judgeGh,
  git: judgeGit,
  printf: judgePrintf,
  read: judgeRead,
  rg: settledExcept(/^--(?:hostname-bin|pre)/),
  sed: judgeSed,
  sort: judgeSort,
  tee: judgeTee,
  test: literalMatching(/^(?!-v$)[^[]*$/),
  uniq: literalMatching(/^-[cdiu]+$/),
  xargs: judgeXargs,
};

const pythonReaders = ["python", "python -", "python3", "python3 -"];

const nodeReaders = ["node", "node -", "bun -", "bun run -"];

const scriptDoubt = (command: SimpleCommand, mentions: CommandMentions): O.Option<Doubt> => {
  const named = A.join(A.map(command.words, shown), " ");
  const isPython = A.contains(pythonReaders, named);
  if (!isPython && !A.contains(nodeReaders, named)) return O.none();
  return O.map(command.body, (body) => {
    if (command.otherInput) return O.some(`a script for \`${named}\` whose input is not only the here-document`);
    if (mentions.git) return O.some(`a script for \`${named}\` in a command that mentions \`git\``);
    if (isPython) return pythonDoubt(body);
    return mentions.callsPushOnly
      ? noDoubt
      : O.some(`a script for \`${named}\` in a command that mentions \`push\` as more than a \`.push(\` call`);
  });
};

const leading = ["!", "{", "if", "then", "elif", "else", "do", "while", "until"];

const closing = ["done", "fi", "}"];

const assignment = /^([A-Za-z_]\w*)=/;

const variableOf = (word: ShellWord): O.Option<string> => O.fromNullishOr(assignment.exec(word.text)?.[1]);

const programDoubt = (words: Words): Doubt => {
  const [, named] = A.span(
    words,
    (word) => A.contains(leading, word.text) || O.exists(variableOf(word), (variable) => safeVariable.test(variable))
  );
  const rest = A.drop(named, 1);
  return O.flatMap(A.head(named), (first) => {
    const variable = variableOf(first);
    if (O.isSome(variable)) return O.some(`the variable \`${variable.value}\`, which it sets`);
    if (A.contains(closing, first.text)) return doubtUnless(() => false)(first.text, rest);
    if (first.text === "for") {
      const [name, list] = rest;
      const plain = list === undefined || (list.text === "in" && !A.some(rest, (word) => word.text === "{"));
      if (!plain) return O.some("a `for` loop with its body on the same line as its name");
      return O.map(
        O.filter(O.fromNullishOr(name), (word) => !isLiteral(word) || !safeVariable.test(word.text)),
        (word) => `the loop variable \`${shown(word)}\``
      );
    }
    if (!isLiteral(first)) return O.some(`the program \`${shown(first)}\`, which an expansion names`);
    return O.match(R.get(judges, first.text), {
      onNone: () => O.some(`\`${shown(first)}\`, which could run another program`),
      onSome: (judge) => judge(first.text, rest),
    });
  });
};

const loops = ["for", "while", "until"];

const repeatedScriptDoubt = (commands: ReadonlyArray<SimpleCommand>): Doubt => {
  const scripts = A.filter(commands, ({ words }) =>
    O.exists(A.head(words), ({ text }) => /^(?:python|node|bun)/.test(text))
  );
  const looped = A.some(commands, ({ words }) => A.some(words, ({ text }) => A.contains(loops, text)));
  return A.length(scripts) > 1 || (looped && A.isReadonlyArrayNonEmpty(scripts))
    ? O.some("a second script or a loop around one, which can run what the first wrote")
    : noDoubt;
};

const commandDoubt =
  (mentions: CommandMentions) =>
  (command: SimpleCommand): Doubt =>
    O.orElse(
      O.map(
        A.findFirst(command.writes, (word) => !isText(word)),
        (word) =>
          `a write to \`${shown(word)}\`, whose name does not end like a text file's (\`.md\`, \`.txt\`, \`.log\`)`
      ),
      () => O.getOrElse(scriptDoubt(command, mentions), () => programDoubt(command.words))
    );

/**
 * The first part of a command that the guard cannot prove harmless, or none
 * when nothing in it can push.
 *
 * **Details**
 *
 * A reader that runs out of stack is a doubt too. The guard's program prints
 * nothing when it fails, so a thrown error would let the command run.
 *
 * @internal
 * @param mentions - What the whole command's text mentions.
 * @returns A function from the command, as the shell reads it, to the doubt, worded to follow "it could not prove harmless:".
 * @category use-cases
 * @since 0.0.0
 */
export const commandDoubtOf =
  (mentions: CommandMentions) =>
  (command: string): Doubt =>
    Result.match(
      Result.try({
        try: () =>
          Result.match(readShell(command), {
            onFailure: O.some,
            onSuccess: (commands) =>
              O.firstSomeOf([...A.map(commands, commandDoubt(mentions)), repeatedScriptDoubt(commands)]),
          }),
        catch: () => "a command too tangled to read to its end",
      }),
      { onFailure: O.some, onSuccess: identity }
    );
