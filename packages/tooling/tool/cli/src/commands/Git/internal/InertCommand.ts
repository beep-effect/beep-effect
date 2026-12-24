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
import { constant } from "effect/Function";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as Str from "effect/String";
import { pythonDoubt } from "./InertPython.ts";
import { EXPANSION, leadingWords, readShell } from "./ShellReader.ts";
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

const streamPath = /^\/dev\/(?:null|stdout|stderr)$/;

const textPath = /^(?!(?:.*\/)?\.git\/).*\.(?:csv|diff|log|md|out|patch|tsv|txt)$/;

const jsonPath = /^(?!(?:.*\/)?\.(?!\.?\/))[^\uFFFC]*\.jsonl?$/;

const isText = (word: ShellWord): boolean =>
  !word.loose && !word.glob && A.some([streamPath, textPath, jsonPath], (path) => path.test(word.text));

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

const shellVariables = Str.split(" ")(
  "aliases argv auto_resume builtins cdpath commands dirstack dis_aliases dis_builtins dis_functions " +
    "dis_functions_source dis_galiases dis_patchars dis_reswords dis_saliases fignore fpath funcfiletrace " +
    "funcsourcetrace funcstack functions functions_source functrace galiases histchars history historywords " +
    "jobdirs jobstates jobtexts keymaps mailpath manpath module_path modules nameddirs options parameters patchars " +
    "path pipestatus prompt psvar reswords saliases signals status termcap terminfo userdirs usergroups watch " +
    "widgets zle_bracketed_paste zsh_eval_context zsh_scheduled_events"
);

const ownVariable = /^(?:[a-z_][a-z0-9_]*|[A-Z]|IFS)$/;

const isSafeVariable = (name: string): boolean => ownVariable.test(name) && !A.contains(shellVariables, name);

const judgeRead: Judge = doubtUnless((word) => isLiteral(word) && (word.text === "-r" || isSafeVariable(word.text)));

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

const judgeAny: Judge = () => noDoubt;

const gitVerbs: Readonly<Record<string, Judge>> = {
  ...R.fromIterableWith(gitReaders, (verb) => [verb, settledExcept(/^--(?:ext|ou)/)]),
  commit: judgeAny,
  fetch: literalMatching(/^(?:-q|--quiet|-p|--prune|--no-tags|[A-Za-z][\w./-]*)$/),
};

const gitOptionLength = (args: Words): number => {
  const [first, second] = args;
  if (first?.text === "--no-pager") return 1;
  return first?.text === "-C" && second !== undefined && isSettled(second) ? 2 : 0;
};

const judgeGitVerb = (first: ShellWord, rest: Words): Doubt => {
  const verb = `git ${shown(first)}`;
  if (!isLiteral(first)) return O.some(`\`${verb}\`, whose subcommand is built by an expansion`);
  return O.match(R.get(gitVerbs, first.text), {
    onNone: () => O.some(`\`${verb}\`, which is not on the guard's list of git commands that cannot push`),
    onSome: (judge) => judge(verb, rest),
  });
};

const judgeGit: Judge = (program, args) => {
  const options = gitOptionLength(args);
  return options > 0
    ? judgeGit(program, A.drop(args, options))
    : O.flatMap(A.head(args), (first) => judgeGitVerb(first, A.drop(args, 1)));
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
  "false",
  "fold",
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

const searchers = ["egrep", "fgrep", "grep"];

const searcherRunsProgram = /^-(?:.*-)?(?:conf|filt|pag|save|view)|^---|^-@/;

const judgeSearcher: Judge = doubtUnless((word) => !searcherRunsProgram.test(word.text));

const xargsPrograms = [...anyArguments, ...searchers];

const xargsOption = /^-(?:0|r|t|[nP]\d+|I\{\}|0r|r0)$/;

const isXargsValue = (option: ShellWord, value: ShellWord): boolean =>
  option.text === "-I" ? value.text === "{}" : /^-[nP]$/.test(option.text) && isLiteral(value);

const xargsOptionLength = (args: Words): number => {
  const [first, second] = args;
  if (first === undefined || xargsOption.test(first.text)) return 1;
  return second !== undefined && isXargsValue(first, second) ? 2 : 0;
};

const judgeXargs: Judge = (program, args) =>
  O.flatMap(A.head(args), (first) => {
    if (isLiteral(first) && A.contains(xargsPrograms, first.text)) {
      return O.flatMap(R.get(judges, first.text), (judge) => judge(first.text, A.drop(args, 1)));
    }
    const options = xargsOptionLength(args);
    return options > 0
      ? judgeXargs(program, A.drop(args, options))
      : O.some(`\`xargs ${shown(first)}\`, which hands text the guard cannot see to a program that could run it`);
  });

const judges: Readonly<Record<string, Judge>> = {
  ...R.fromIterableWith(anyArguments, (program) => [program, judgeAny]),
  ...R.fromIterableWith(searchers, (program) => [program, judgeSearcher]),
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

const closing = ["done", "fi", "}"];

const assignment = /^([A-Za-z_]\w*)=/;

const variableOf = (word: ShellWord): O.Option<string> => O.fromNullishOr(assignment.exec(word.text)?.[1]);

const programDoubt = (words: Words): Doubt => {
  const [, named] = A.span(
    words,
    (word) => A.contains(leadingWords, word.text) || O.exists(variableOf(word), isSafeVariable)
  );
  const rest = A.drop(named, 1);
  return O.flatMap(A.head(named), (first) => {
    const variable = variableOf(first);
    if (O.isSome(variable)) return O.some(`the variable \`${variable.value}\`, which it sets`);
    if (A.contains(closing, first.text)) return doubtUnless(() => false)(first.text, rest);
    if (first.text === "for") {
      const [name, list] = rest;
      const plain = list === undefined || list.text === "in";
      if (!plain) return O.some("a `for` loop with its body on the same line as its name");
      return O.map(
        O.filter(O.fromNullishOr(name), (word) => !isLiteral(word) || !isSafeVariable(word.text)),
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

const configReaders = ["bun", "cd", "git"];

const configDoubt = (commands: ReadonlyArray<SimpleCommand>): Doubt => {
  const words = A.flatMap(commands, (command) => command.words);
  const written = A.flatMap(commands, (command) =>
    A.some(command.words, ({ text }) => text === "tee") ? [...command.writes, ...command.words] : command.writes
  );
  return A.some(words, ({ text }) => A.contains(configReaders, text))
    ? O.map(
        A.findFirst(written, ({ text }) => /\.jsonl?$/.test(text)),
        (word) => `a write to \`${shown(word)}\` beside \`git\`, \`bun\` or \`cd\`, which can make it a settings file`
      )
    : noDoubt;
};

const commandDoubt =
  (mentions: CommandMentions) =>
  (command: SimpleCommand): Doubt =>
    O.orElse(
      O.map(
        A.findFirst(command.writes, (word) => !isText(word)),
        (word) => `a write to \`${shown(word)}\`, which is not plainly a text file (\`.md\`, \`.txt\`, \`.log\`)`
      ),
      () => O.getOrElse(scriptDoubt(command, mentions), () => programDoubt(command.words))
    );

/**
 * The first part of a command that the guard cannot prove harmless, or none
 * when nothing in it can push.
 *
 * **Details**
 *
 * An error thrown on the way is a doubt too. The guard's program prints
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
    Result.getOrElse(
      Result.try(() =>
        Result.match(readShell(command), {
          onFailure: O.some,
          onSuccess: (commands) =>
            O.firstSomeOf([
              ...A.map(commands, commandDoubt(mentions)),
              repeatedScriptDoubt(commands),
              configDoubt(commands),
            ]),
        })
      ),
      constant(O.some("a command the guard failed on"))
    );
