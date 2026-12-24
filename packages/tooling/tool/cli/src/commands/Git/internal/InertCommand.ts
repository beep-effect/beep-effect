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

import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import { constant } from "effect/Function";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { pythonDoubt } from "./InertPython.ts";
import { EXPANSION, leadingWords, readShell } from "./ShellReader.ts";
import type { ShellWord, SimpleCommand } from "./ShellReader.ts";

const $I = $RepoCliId.create("commands/Git/internal/InertCommand");

type Words = ReadonlyArray<ShellWord>;
type Doubt = O.Option<string>;

/**
 * @internal
 * @category models
 * @since 0.0.0
 */
export class CommandMentions extends S.Opaque<CommandMentions, { readonly brand: unique symbol }>()(
  S.Struct({
    callsPushOnly: S.Boolean.pipe(
      S.annotateKey({ description: "Whether every mention of push in it is a method call of that name." })
    ),
    git: S.Boolean.pipe(S.annotateKey({ description: "Whether it mentions git." })),
  }).pipe(
    $I.annoteSchema("CommandMentions", {
      description: "What a whole command's text mentions, which decides whether a script in it may be let past.",
    })
  )
) {}

const noDoubt: Doubt = O.none();

const shown = (word: ShellWord): string => Str.replaceAll(EXPANSION, "…")(word.text);

const isLiteral = (word: ShellWord): boolean => !word.loose && !word.glob && !Str.includes(EXPANSION)(word.text);

const isOperand = (word: ShellWord): boolean => !word.loose && !/^[-*?[\uFFFC]/.test(word.text);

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
    "path pipestatus prompt psvar reswords saliases signals status termcap terminfo userdirs usergroups watch widgets"
);

const shellNamespace = /^(?:zle|zsh)|_functions$/;

const ownVariable = /^(?:[a-z_][a-z0-9_]*|[A-Z]|IFS)$/;

const isSafeVariable = (name: string): boolean =>
  ownVariable.test(name) && !shellNamespace.test(name) && !A.contains(shellVariables, name);

const judgeRead: Judge = doubtUnless((word) => isLiteral(word) && (word.text === "-r" || isSafeVariable(word.text)));

const judgeAny: Judge = () => noDoubt;

interface OptionGrammar {
  readonly attached: RegExp;
  readonly flag: RegExp;
  readonly valued: RegExp;
}

const isSingle = (word: ShellWord | undefined): word is ShellWord => word !== undefined && !word.loose && !word.glob;

const standsAlone = ({ attached, flag }: OptionGrammar, word: ShellWord): boolean =>
  isOperand(word) ||
  (isSingle(word) && attached.test(word.text)) ||
  (isLiteral(word) && (!Str.startsWith("-")(word.text) || flag.test(word.text)));

const optionLength = (grammar: OptionGrammar, [first, second]: Words): number => {
  if (first === undefined) return 0;
  if (isLiteral(first) && grammar.valued.test(first.text)) return isSingle(second) ? 2 : 0;
  return standsAlone(grammar, first) ? 1 : 0;
};

const optionPositions = (grammar: OptionGrammar, args: Words): { readonly read: Words; readonly unread: Words } => {
  const read: Array<ShellWord> = [];
  let unread = args;
  let length = optionLength(grammar, unread);
  while (length > 0) {
    read.push(...A.take(unread, 1));
    unread = A.drop(unread, length);
    length = optionLength(grammar, unread);
  }
  return { read, unread };
};

const judgeListed =
  (grammar: OptionGrammar): Judge =>
  (program, args) =>
    doubtUnless(() => false)(program, optionPositions(grammar, args).unread);

const judgeOptions =
  (grammar: OptionGrammar, needed: RegExp, lacking = "no text of its own, which can open an editor"): Judge =>
  (program, args) =>
    O.orElse(judgeListed(grammar)(program, args), () =>
      A.some(optionPositions(grammar, args).read, ({ text }) => needed.test(text))
        ? noDoubt
        : O.some(`\`${program}\` with ${lacking}`)
    );

const judgeCommit = judgeOptions(
  {
    attached: /^(?:-[aqsvn]*[mF][\s\S]|--(?:message|file|author|date)=)/,
    flag: /^(?:-[aqsvn]+|--(?:all|allow-empty|allow-empty-message|amend|dry-run|no-edit|no-gpg-sign|no-verify|quiet|signoff|verbose))$/,
    valued: /^(?:-[aqsvn]*[mF]|--(?:message|file|author|date))$/,
  },
  /^(?:-[aqsvn]*[mF]|--(?:message|file)(?:=|$)|--no-edit$)/
);

const gitAddFlag = /^(?:-[ANfnuv]+|--(?:all|dry-run|force|intent-to-add|update|verbose)|--)$/;

const gitField =
  "(?:HEAD|authordate|authorname|committerdate|committername|contents|creatordate|objectname|objecttype|refname|subject|" +
  "upstream|worktreepath)(?::[\\w=,.-]*)?";

const gitPlaceholder = `%(?:[%BDHNPSTbdefhmnpst]|x[0-9A-Fa-f]{2}|[ac][DEILNdehilnrst]|C\\([\\w #,-]*\\)|\\(${gitField}\\))`;

const gitAttached = new RegExp(
  "^(?:-n?\\d+$|--(?:abbrev|after|author|before|branches|color|committer|date|decorate|diff-filter|exclude|grep|ignored|" +
    "match|max-count|porcelain|remotes|short|since|skip|stat|tags|until|untracked-files)=|" +
    `--sort=-?${gitField}$|--(?:batch-check|format|pretty)=(?:[^%\uFFFC]|${gitPlaceholder})*$)`
);

const gitLong =
  "abbrev-commit|abbrev-ref|absolute-git-dir|all|always|author|batch-check|branch|branches|cached|contains|count|date-order|" +
  "decorate|deleted|dirty|error-unmatch|exact-match|exclude-standard|first-parent|follow|fork-point|full-name|git-common-dir|" +
  "git-dir|graph|grep|ignored|is-ancestor|is-inside-work-tree|left-right|list|long|max-count|merge-base|merged|merges|modified|" +
  "name-only|name-status|no-color|no-decorate|no-merged|no-merges|no-patch|no-renames|numstat|objects|octopus|oneline|others|" +
  "porcelain|raw|remotes|reverse|short|shortstat|show-current|show-prefix|show-stash|show-toplevel|since|stage|staged|stat|" +
  "summary|symbolic-full-name|tags|topo-order|unmerged|until|verify";

const gitGrammar = (short: string): OptionGrammar => ({
  attached: gitAttached,
  flag: new RegExp(`^(?:--|--(?:${gitLong})|-(?:${short}))$`),
  valued: /(?!)/,
});

const judgePatch = judgeOptions(
  gitGrammar("[MRsz]"),
  /^(?:-s|--(?:name-only|name-status|no-patch|numstat|raw|shortstat|stat|summary)(?:=|$))/,
  "no option such as `--stat` or `--name-only`, so it prints a patch and can run a configured diff program"
);

const gitReaders: Readonly<Record<string, string>> = {
  branch: "[arv]+",
  "cat-file": "[epst]",
  describe: "-",
  "for-each-ref": "-",
  log: "[EFMinsz]",
  "ls-files": "[cdmostuz]+",
  "merge-base": "a",
  "rev-list": "n",
  "rev-parse": "q|-quiet",
  status: "[bsz]+|u(?:no|all|normal)?",
};

const gitVerbs: Readonly<Record<string, Judge>> = {
  ...R.map(gitReaders, (short) => judgeListed(gitGrammar(short))),
  add: doubtUnless((word) => isOperand(word) || (isLiteral(word) && gitAddFlag.test(word.text))),
  commit: judgeCommit,
  diff: judgePatch,
  fetch: literalMatching(/^(?:-q|--quiet|-p|--prune|--no-tags|[A-Za-z][\w./-]*)$/),
  show: judgePatch,
};

const gitOptionLength = (args: Words): number => {
  const [first, second] = args;
  if (first?.text === "--no-pager") return 1;
  return first?.text === "-C" && second !== undefined && isLiteral(second) ? 2 : 0;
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

const ghValued =
  "add-assignee|add-label|add-project|add-reviewer|assignee|author|base|body|body-file|branch|color|commit|created|event|head|" +
  "interval|job|jq|json|label|limit|milestone|remove-assignee|remove-label|remove-project|remove-reviewer|repo|search|state|" +
  "status|title|user|workflow";

const ghGrammar: OptionGrammar = {
  attached: new RegExp(`^--(?:${ghValued})=`),
  flag: /^(?:-[cdv]|--(?:all|comments|draft|edit-last|exit-status|fail-fast|log|log-failed|name-only|patch|required|verbose|watch))$/,
  valued: new RegExp(`^(?:-[AaBbFHjLlmqRSstu]|--(?:${ghValued}))$`),
};

const judgeGhReader = judgeListed(ghGrammar);

const judgeGhWriter = judgeOptions(ghGrammar, /^(?:-[bF]$|--body(?:-file)?(?:=|$))/);

const judgeGhEditor = judgeOptions(
  ghGrammar,
  /^(?:-[BbFmt]$|--(?:(?:add|remove)-\w+|base|body|body-file|milestone|title)(?:=|$))/
);

const ghVerbs: Readonly<Record<string, Judge>> = {
  ...R.fromIterableWith(
    ["issue list", "issue view", "pr checks", "pr diff", "pr list", "pr view", "run list", "run view"],
    (verb) => [verb, judgeGhReader]
  ),
  "issue comment": judgeGhWriter,
  "issue create": judgeGhWriter,
  "issue edit": judgeGhEditor,
  "pr comment": judgeGhWriter,
  "pr edit": judgeGhEditor,
};

const judgeGh: Judge = (program, args) => {
  const verb = A.take(args, 2);
  const named = A.join(A.map(verb, shown), " ");
  return O.match(
    O.filter(R.get(ghVerbs, named), () => A.every(verb, isLiteral)),
    {
      onNone: () => O.some(`\`${program} ${named}\`, which is not on the guard's list of gh commands that cannot push`),
      onSome: (judge) => judge(`${program} ${named}`, A.drop(args, 2)),
    }
  );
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

const searchGrammar = (short: string, takesValue: string, long: string): OptionGrammar => ({
  attached: new RegExp(`^(?:-\\d+$|-[${short}]*[${takesValue}][\\s\\S]|--(?:${long})=)`),
  flag: new RegExp(`^(?:--|-[${short}]*[${takesValue}]?|--(?:${long}))$`),
  valued: new RegExp(`^(?:-[${short}]*e|--regexp)$`),
});

const judgeSearcher = judgeListed(
  searchGrammar(
    "EFGHILPRTZabchilnoqrsvwxy",
    "ABCDdefm",
    "after-context|basic-regexp|before-context|binary-files|byte-offset|color|colour|context|count|dereference-recursive|" +
      "devices|directories|exclude|exclude-dir|exclude-from|extended-regexp|file|files-with-matches|files-without-match|" +
      "fixed-strings|ignore-case|include|initial-tab|invert-match|label|line-buffered|line-number|line-regexp|max-count|" +
      "no-filename|no-ignore-case|no-messages|null|only-matching|perl-regexp|quiet|recursive|regexp|silent|text|" +
      "with-filename|word-regexp"
  )
);

const judgeRipgrep = judgeListed(
  searchGrammar(
    "FHILNPSUabcilnopqsuvwx0.",
    "ABCEMTdefgjmrt",
    "after-context|before-context|byte-offset|case-sensitive|color|colors|column|context|count|count-matches|encoding|engine|" +
      "file|files|files-with-matches|files-without-match|fixed-strings|follow|glob|heading|hidden|iglob|ignore-case|" +
      "ignore-file|invert-match|json|line-number|line-regexp|max-columns|max-count|max-depth|max-filesize|multiline|" +
      "multiline-dotall|no-config|no-filename|no-heading|no-ignore|no-ignore-vcs|no-line-number|no-messages|null|" +
      "one-file-system|only-matching|pcre2|pretty|quiet|regexp|replace|smart-case|sort|sortr|stats|text|threads|trim|type|" +
      "type-not|unrestricted|vimgrep|with-filename|word-regexp"
  )
);

const judgeFind = judgeListed({
  attached: /(?!)/,
  flag: new RegExp(
    "^-(?:[HLP]|\\d+\\w?|a|amin|and|atime|cmin|ctime|depth|empty|executable|false|follow|group|iname|ipath|iregex|links|" +
      "maxdepth|mindepth|mmin|mount|mtime|name|newer(?:[aBcm][aBcmt])?|not|o|or|path|perm|print|print0|printf|prune|quit|" +
      "readable|regex|regextype|samefile|size|true|type|user|wholename|writable|xdev|xtype)$"
  ),
  valued: /(?!)/,
});

const comparesNumbers = /^-(?:eq|ge|gt|le|lt|ne)$/;

const testOperator = /^-(?:[LSabcdefghknoprsuwxz]|ef|[no]t)$/;

const isDigits = (word: ShellWord): boolean => /^\d+$/.test(word.text);

const isTestWord = (args: Words, word: ShellWord, at: number): boolean => {
  if (!isLiteral(word)) return false;
  if (comparesNumbers.test(word.text)) {
    return O.exists(A.get(args, at - 1), isDigits) && O.exists(A.get(args, at + 1), isDigits);
  }
  return Str.startsWith("-")(word.text) ? testOperator.test(word.text) : !Str.includes("[")(word.text);
};

const judgeTest: Judge = (program, args) =>
  doubtUnless(() => false)(
    program,
    A.filter(args, (word, at) => !isTestWord(args, word, at))
  );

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
  "[": judgeTest,
  find: judgeFind,
  gh: judgeGh,
  git: judgeGit,
  printf: judgePrintf,
  read: judgeRead,
  rg: judgeRipgrep,
  sed: judgeSed,
  sort: judgeSort,
  tee: judgeTee,
  test: judgeTest,
  uniq: literalMatching(/^-[cdiu]+$/),
  xargs: judgeXargs,
};

const pythonReaders = ["python", "python -", "python3", "python3 -"];

const nodeReaders = ["node", "node -", "bun -", "bun run -"];

const nodeDoubt = (named: string, { callsPushOnly }: CommandMentions): Doubt =>
  O.some(
    callsPushOnly
      ? `a script for \`${named}\` that is not the whole command`
      : `a script for \`${named}\` in a command that mentions \`push\` as more than a \`.push(\` call`
  );

const scriptDoubt = (command: SimpleCommand, mentions: CommandMentions): O.Option<Doubt> => {
  const named = A.join(A.map(command.words, shown), " ");
  const isPython = A.contains(pythonReaders, named);
  if (!isPython && !A.contains(nodeReaders, named)) return O.none();
  return O.map(command.body, (body) => {
    if (command.otherInput) return O.some(`a script for \`${named}\` whose input is not only the here-document`);
    if (mentions.git) return O.some(`a script for \`${named}\` in a command that mentions \`git\``);
    return isPython ? pythonDoubt(body) : nodeDoubt(named, mentions);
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

const unlessFailing =
  <Value>(fallback: Value) =>
  (run: () => Value): Value =>
    Result.getOrElse(Result.try(run), constant(fallback));

/**
 * Whether a command is one program fed by nothing but its here-document.
 *
 * @internal
 * @param command - The command, as the shell reads it.
 * @returns False too for a command the strict reader cannot read.
 * @category predicates
 * @since 0.0.0
 */
export const readsOnlyItsBody = (command: string): boolean =>
  unlessFailing(false)(() =>
    Result.match(readShell(command), {
      onFailure: constant(false),
      onSuccess: (commands) =>
        A.length(commands) === 1 && A.every(commands, ({ body, otherInput }) => O.isSome(body) && !otherInput),
    })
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
    unlessFailing<Doubt>(O.some("a command the guard failed on"))(() =>
      Result.match(readShell(command), {
        onFailure: O.some,
        onSuccess: (commands) =>
          O.firstSomeOf([
            ...A.map(commands, commandDoubt(mentions)),
            repeatedScriptDoubt(commands),
            configDoubt(commands),
          ]),
      })
    );
