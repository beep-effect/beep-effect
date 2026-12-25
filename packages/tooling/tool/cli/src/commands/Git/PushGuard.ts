/**
 * The push guard: what the Claude Code `PreToolUse` hook on Bash refuses of
 * `git push`, so an agent pushes its own branch without a prompt while `main`
 * stays PR-only.
 *
 * **Details**
 *
 * Refused: a force push (`--force`, `-f`, `--force-with-lease`, a `+`
 * refspec), a push of every branch or tag (`--mirror`, `--all`, `--branches`,
 * `--tags`, `--follow-tags`, `--prune`), a push to or deletion of `main`
 * (also as `heads/main` or `refs/heads/main`), a push to or deletion of any
 * `refs/tags/…` or `tags/…`, and a push that names no destination
 * (`git push`, `git push origin`, `git push origin HEAD`) when the branch
 * checked out in its folder is `main` or cannot be named. Every other push
 * runs. So does one push to `main`: `git push origin main` as the whole
 * command, after `cd <dir> &&` or `git -C <dir>` at most, from a checkout
 * whose `origin` pushes to `beep-effect-private` only, a repository that has
 * no pull requests.
 *
 * The guard fails closed. A command whose text mentions `push` (with quotes,
 * backslashes, `$`, brackets, separators and blanks taken out) is refused
 * outright when it holds anything the guard cannot read: a here-document or
 * here-string, a command or process substitution, backticks, a backslash line
 * continuation, `eval`, a shell run on a string (`sh -c`), an alias, `xargs`,
 * ANSI-C or locale quoting (`$'…'`), an expansion the shell evaluates again
 * (`${(e)x}`, `${~x}`, `${x@P}`), or a zsh glob qualifier, which can run code
 * (`*(e:'…':)`), or a `{` joined to a word; such a construct is refused even
 * without `push` when the command spells text with escape codes (`\x70`).
 * A command so held is let past when `internal/InertCommand.ts` proves it
 * harmless: a strict reader reads all of it, and every program it runs, the
 * nested ones included, is a literal name on a short list, with arguments that
 * make it run nothing else. The refusal names the first part it cannot prove.
 * Two texts that push nothing are let past that rule as well, both of which
 * the shell hands over unexpanded. A `.push(` method call is no mention of `push` in a
 * script for `node` or `bun` that never mentions `git` and is either the
 * single-quoted text after `-e` or `-p`, ending the command, or a
 * here-document that ends the command and is its only input. The body of one
 * here-document with a quoted delimiter is data when it never mentions `git`,
 * ends the command, and feeds a lone `cat`,
 * `tee` or `git commit`. A backreference such as `\1` reads as an escape
 * code, because a substitution can run the word it builds.
 * A command that mentions `push` or `git` is then read: a simple command whose
 * program is an expansion (`$GIT push`), or whose words hold `push` behind a
 * program other than `git` that also names `git` (`nice git push`,
 * `ssh host git push`), is refused, and so is a git subcommand built by an
 * expansion (`git $verb`). The refusal names the construct and asks for the
 * push as its own plain command. Any other command is let through unread.
 * Long push options are matched in any abbreviation Git accepts
 * (`--force-with-leas`, `--mirr`).
 *
 * Otherwise the command is a flat list, split into simple commands the way a
 * shell would at `;`, `&&`, `||`, `|`, `&`, a line break, parentheses and
 * braces, and each into words with its quotes taken off, so
 * `git commit -m "git push origin main"` is not refused. A simple command is
 * a push when its program (after the shell words `!`, `if`, `then`, `elif`,
 * `else`, `do`, `while`, `until` and `{`, `VAR=value` assignments, and `env`,
 * `command`, `exec`, `time` or `nohup`) is `git` or a path ending in `/git`,
 * read past `-C <dir>`, `-c <key=value>` and other global flags, and its verb
 * is `push`. A destination built by an expansion is read as the checked-out
 * branch, unless it is a tag path. The folder starts as the payload's `cwd`
 * and follows `cd` and `git -C` in order; the checked-out branch is asked of
 * the `Git` driver. A `cd` that may not run, or runs in a subshell (after
 * `||`, an earlier command, a conditional word, inside `(…)`, beside a `|`, or
 * in a list that a `&` puts in the background), leaves the folder unknown.
 * Once a command opens a group (`{`, `if`, `while`, `until`, `for`, `case`,
 * `select`), a `&` is read as backgrounding every command since the last
 * list began outside it. After `--git-dir`, `--work-tree`, or a `GIT_DIR` or
 * `GIT_WORK_TREE` assignment or `export`, the branch cannot be named, whatever
 * `-C` follows.
 *
 * Not caught: a push whose words a program builds at run time without escape
 * codes (`base64 -d`), a script, a function, a Git alias defined earlier, a
 * remote's configured push refspecs or `push.default=matching`, and a tag
 * pushed by its bare name. Pushes made by Yeet run inside its own process,
 * not through Bash, and are not seen.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { CommandMentions, commandDoubtOf, readsOnlyItsBody } from "./internal/InertCommand.ts";
import { PushGuardInput } from "./PushGuard.schemas.ts";

type Words = ReadonlyArray<string>;

interface Lexing {
  readonly ampersand: boolean;
  readonly commands: ReadonlyArray<Words>;
  readonly comment: boolean;
  readonly conditional: boolean;
  readonly escaped: boolean;
  readonly grouped: boolean;
  readonly listStart: number;
  readonly openings: number;
  readonly piped: boolean;
  readonly quote: O.Option<"'" | '"'>;
  readonly word: O.Option<string>;
  readonly words: Words;
}

const started: Lexing = {
  ampersand: false,
  commands: [],
  comment: false,
  conditional: false,
  escaped: false,
  grouped: false,
  listStart: 0,
  openings: 0,
  piped: false,
  quote: O.none(),
  word: O.none(),
  words: [],
};

const append = (word: O.Option<string>, character: string): O.Option<string> =>
  O.some(`${O.getOrElse(word, () => "")}${character}`);

const endWord = (state: Lexing): Lexing =>
  O.match(state.word, {
    onNone: () => state,
    onSome: (word) => ({ ...state, words: A.append(state.words, word), word: O.none() }),
  });

const conditionalMarker = "||";

const inSubshell = (state: Lexing): boolean => state.conditional || state.openings > 0;

const groupOpeners = ["{", "if", "while", "until", "for", "case", "select"];

const leadingWords = [...groupOpeners, "!", "then", "do", "else", "elif"];

const opensGroup = (words: Words): boolean =>
  A.some(
    A.takeWhile(words, (word) => A.contains(leadingWords, word)),
    (word) => A.contains(groupOpeners, word)
  );

const endCommand = (state: Lexing): Lexing => {
  const ended = endWord(state);
  return A.isReadonlyArrayNonEmpty(ended.words)
    ? {
        ...ended,
        commands: A.append(ended.commands, inSubshell(ended) ? A.prepend(ended.words, conditionalMarker) : ended.words),
        grouped: ended.grouped || opensGroup(ended.words),
        words: [],
        conditional: false,
      }
    : ended;
};

const newList = (state: Lexing): Lexing =>
  !state.grouped && state.openings === 0 ? { ...state, listStart: A.length(state.commands) } : state;

const endList = (state: Lexing): Lexing => newList(endCommand(state));

const pipe = (state: Lexing): Lexing =>
  state.piped ? { ...state, piped: false, conditional: true } : { ...endCommand(state), piped: true };

const separators = ";&|";

const opened = (state: Lexing): Lexing => {
  const ended = endCommand(state);
  return { ...ended, openings: ended.openings + 1 };
};

const closing = (state: Lexing): Lexing => {
  const ended = endCommand(state);
  return ended.openings > 0 ? { ...ended, openings: ended.openings - 1 } : ended;
};

const quoted = (state: Lexing, quote: "'" | '"', character: string): Lexing => {
  if (character === quote) return { ...state, quote: O.none() };
  if (character === "\\" && quote === '"') return { ...state, escaped: true };
  return { ...state, word: append(state.word, character) };
};

const opensQuote = (character: string): character is "'" | '"' => character === "'" || character === '"';

const opensComment = (state: Lexing, character: string): boolean => character === "#" && O.isNone(state.word);

const endsRedirection = (word: string): boolean => Str.endsWith(">")(word) || Str.endsWith("<")(word);

const ampersand = (state: Lexing): Lexing =>
  O.exists(state.word, endsRedirection)
    ? { ...state, word: append(state.word, "&") }
    : { ...endWord(state), ampersand: true };

const isBlank = (character: string): boolean => character === " " || character === "\t";

const redirectionPrefix = /^(?:\d+|\d*[<>&].*)$/;

const startsRedirection = (state: Lexing, character: string): boolean =>
  (character === ">" || character === "<") &&
  O.exists(state.word, (word) => O.isNone(Str.match(redirectionPrefix)(word)));

const separated = (state: Lexing, character: string): O.Option<Lexing> => {
  if (character === "&") return O.some(ampersand(state));
  if (character === "|") return O.some(pipe(state));
  if (character === "\n") return O.some(endList(state));
  if (character === "(") return O.some(opened(state));
  if (character === ")") return O.some(closing(state));
  return Str.includes(character)(separators) ? O.some(endList(state)) : O.none();
};

const inWord = (state: Lexing, character: string): Lexing => {
  if (isBlank(character)) return endWord(state);
  if (startsRedirection(state, character)) return { ...endWord(state), word: O.some(character) };
  return { ...state, word: append(state.word, character) };
};

const unquoted = (state: Lexing, character: string): Lexing => {
  if (character === "\\") return { ...state, escaped: true };
  if (opensComment(state, character)) return { ...state, comment: true };
  if (opensQuote(character)) return { ...state, quote: O.some(character), word: append(state.word, "") };
  return O.getOrElse(separated(state, character), () => inWord(state, character));
};

const marked = (words: Words): Words =>
  A.head(words).pipe(O.contains(conditionalMarker)) ? words : A.prepend(words, conditionalMarker);

const backgrounded = (state: Lexing): Lexing => {
  const ended = endCommand({ ...state, conditional: true });
  const [before, list] = A.splitAt(ended.commands, ended.listStart);
  return newList({ ...ended, commands: A.appendAll(before, A.map(list, marked)) });
};

const afterAmpersand = (state: Lexing, character: string): Lexing => {
  if (character === ">") return { ...state, ampersand: false, word: O.some("&>") };
  const next = { ...state, ampersand: false };
  return character === "&" ? endCommand(next) : backgrounded(next);
};

const consumesAmpersand = (character: string): boolean => character === ">" || character === "&";

const stepped = (state: Lexing, character: string): Lexing => {
  if (state.ampersand && consumesAmpersand(character)) return afterAmpersand(state, character);
  if (state.ampersand) return stepped(afterAmpersand(state, character), character);
  if (state.comment) return character === "\n" ? endList({ ...state, comment: false }) : state;
  if (state.escaped) return { ...state, word: append(state.word, character), escaped: false };
  return O.match(state.quote, {
    onNone: () => unquoted(state, character),
    onSome: (quote) => quoted(state, quote, character),
  });
};

const markedLast = (commands: ReadonlyArray<Words>): ReadonlyArray<Words> =>
  O.match(A.last(commands), {
    onNone: () => commands,
    onSome: (last) => A.append(A.dropRight(commands, 1), A.prepend(last, conditionalMarker)),
  });

const pipelined = (state: Lexing): Lexing => ({
  ...state,
  piped: false,
  conditional: true,
  commands: markedLast(state.commands),
});

const step = (state: Lexing, character: string): Lexing =>
  stepped(state.piped && character !== "|" ? pipelined(state) : state, character);

function simpleCommands(command: string): ReadonlyArray<Words> {
  return endCommand(A.reduce(A.fromIterable(command), started, step)).commands;
}

const squeezed = Str.replace(/['"\\$(){}`;&|\s]/g, "");

const mentions =
  (word: string) =>
  (command: string): boolean =>
    Str.includes(word)(squeezed(command));

const mentionsPush = mentions("push");

const mentionsGit = mentions("git");

const matches =
  (pattern: RegExp) =>
  (text: string): boolean =>
    O.isSome(Str.match(pattern)(text));

const withoutMethodCalls = Str.replace(/\.push\(/g, ".(");

const onlyCallsPush = (text: string): boolean => !mentionsGit(text) && !mentionsPush(withoutMethodCalls(text));

const inlineScript = /^[ \t]*(?:node|bun)(?:[ \t]+--?[\w=-]+)*[ \t]+(?:-e|-p|--eval|--print)[ \t]+'[^']*'\s*$/;

// decision: push-guard-inert-text
const isInlineScript = (command: string): boolean => matches(inlineScript)(command) && onlyCallsPush(command);

const escapeCode = /\\(?:[xuU][0-9A-Fa-f]|[0-7])/;

interface Construct {
  readonly name: string;
  readonly pattern: RegExp;
}

// decision: push-guard-fails-closed
const unreadable: ReadonlyArray<Construct> = [
  { name: "a here-document or here-string (`<<`)", pattern: /<</ },
  { name: "a command substitution (`$(…)`)", pattern: /\$\(/ },
  { name: "a backtick substitution", pattern: /`/ },
  { name: "a process substitution (`<(…)` or `>(…)`)", pattern: /[<>]\(/ },
  { name: "a backslash line continuation", pattern: /\\\r?\n/ },
  { name: "`eval`", pattern: /(?:^|[^\w./-])eval\b/ },
  {
    name: "a shell run on a string (`sh -c`)",
    pattern: /(?:^|[^\w.-])(?:\S*\/)?(?:ba|da|k|z)?sh\s+(?:-\S*\s+)*-[A-Za-z]*c/,
  },
  { name: "an alias (`alias` or `alias.<name>`)", pattern: /\balias\b/ },
  { name: "`xargs`", pattern: /\bxargs\b/ },
  { name: "ANSI-C or locale quoting (`$'…'` or `$\"…\"`)", pattern: /\$['"]/ },
];

const unreadableOutsideSingleQuotes: ReadonlyArray<Construct> = [
  {
    name: "an expansion the shell evaluates again (`${(e)x}`, `${~x}` or `${x@P}`)",
    pattern: /\$\{\(|\$\{?[\^=]*~|^[^$]*(?:\$(?!\{)[^$]*)*\$\{[\s\S]*@P\}/,
  },
];

const outsideQuotes =
  (quotes: string) =>
  (command: string): string =>
    A.reduce(A.fromIterable(command), { state: started, text: "" }, ({ state, text }, character) => {
      const next = step(state, character);
      const isQuoted = A.some([state, next], ({ escaped, quote }) => escaped || O.exists(quote, isIn(quotes)));
      return { state: next, text: `${text}${next.comment || isQuoted ? "_" : character}` };
    }).text;

const isIn =
  (quotes: string) =>
  (quote: string): boolean =>
    Str.includes(quote)(quotes);

const unreadableOutsideQuotes: ReadonlyArray<Construct> = [
  {
    name: "a `(` inside a word (a zsh glob qualifier such as `*(e:…:)` runs code)",
    pattern: /[^\s;&|()<>$={!]\((?!\))|[^\s\w+]\+?=\((?!\))|=\([^\s()]*e\W[_$]/,
  },
  { name: "a `{` joined to a word, which zsh reads as a group", pattern: /(?:^|[\s;&|(){}])\{[^\s{},]+\s/ },
];

const firstIn =
  (constructs: ReadonlyArray<Construct>) =>
  (text: string): O.Option<string> =>
    O.map(
      A.findFirst(constructs, ({ pattern }) => matches(pattern)(text)),
      ({ name }) => name
    );

const unreadableIn = (command: string): O.Option<string> =>
  firstIn(unreadable)(command).pipe(
    O.orElse(() => firstIn(unreadableOutsideSingleQuotes)(outsideQuotes("'")(command))),
    O.orElse(() => firstIn(unreadableOutsideQuotes)(outsideQuotes("'\"")(command)))
  );

const redirection = /^(?:\d+|&)?(?:<<<|<<-|<<|>>|>&|<&|>\||<>|>|<)/;

const withoutRedirections = (words: Words): Words =>
  A.reduce(words, { kept: A.empty<string>(), target: false }, (state, word) => {
    if (state.target) return { ...state, target: false };
    return O.match(Str.match(redirection)(word), {
      onNone: () => ({ ...state, kept: A.append(state.kept, word) }),
      onSome: (operator) => ({ ...state, target: Str.length(operator[0]) === Str.length(word) }),
    });
  }).kept;

const conditionals = [conditionalMarker, "if", "then", "elif", "else", "do", "while", "until"];

const keywords = ["!", "{", ...conditionals];

const wrappers = ["env", "command", "exec", "time", "nohup"];

const wrapperValued = ["-u", "--unset", "-C", "--chdir", "-a"];

const isAssignment = (word: string): boolean => O.isSome(Str.match(/^[A-Za-z_][A-Za-z0-9_]*=/)(word));

interface Program {
  readonly conditional: boolean;
  readonly moved: boolean;
  readonly relocated: boolean;
  readonly words: Words;
}

const movesFolder = (word: string): boolean => Str.startsWith("-C")(word) || Str.startsWith("--chdir")(word);

const relocates = (word: string): boolean => O.isSome(Str.match(/^GIT_(?:DIR|WORK_TREE)=/)(word));

const past = (program: Program, count: number, word: string): Program => ({
  words: A.drop(program.words, count),
  conditional: program.conditional || A.contains(conditionals, word),
  moved: program.moved || movesFolder(word),
  relocated: program.relocated || relocates(word),
});

const unwrap = (program: Program, wrapped: boolean): Program =>
  O.match(A.head(program.words), {
    onNone: () => program,
    onSome: (word) => {
      if (A.contains(keywords, word)) return unwrap(past(program, 1, word), wrapped);
      if (A.contains(wrappers, word)) return unwrap(past(program, 1, word), true);
      if (isAssignment(word)) return unwrap(past(program, 1, word), wrapped);
      if (wrapped && A.contains(wrapperValued, word)) return unwrap(past(program, 2, word), true);
      if (wrapped && Str.startsWith("-")(word)) return unwrap(past(program, 1, word), true);
      return program;
    },
  });

const program = (words: Words): Program => unwrap({ words, conditional: false, moved: false, relocated: false }, false);

interface GitPush {
  readonly args: Words;
  readonly directory: O.Option<string>;
}

interface GitRun extends GitPush {
  readonly subcommand: string;
}

const into =
  (from: O.Option<string>, home: O.Option<string>) =>
  (target: string): O.Option<string> => {
    if (target === "-" || Str.includes("$")(target)) return O.none();
    if (target === "~") return home;
    if (Str.startsWith("~/")(target)) return O.map(home, (dir) => `${dir}${Str.slice(1)(target)}`);
    if (Str.startsWith("~")(target)) return O.none();
    if (Str.startsWith("/")(target)) return O.some(target);
    return O.map(from, (dir) => `${dir}/${target}`);
  };

const changedTo = (args: Words, from: O.Option<string>, home: O.Option<string>): O.Option<string> =>
  O.match(
    A.findFirst(args, (word) => !Str.startsWith("-")(word) || word === "-"),
    { onNone: () => home, onSome: into(from, home) }
  );

const gitValued = ["-c", "--namespace", "--super-prefix", "--config-env"];

const elsewhere = ["--git-dir", "--work-tree"];

const movesRepository = (word: string): boolean => A.some(elsewhere, (flag) => Str.startsWith(`${flag}=`)(word));

const readGit = (
  words: Words,
  directory: O.Option<string>,
  home: O.Option<string>,
  relocated: boolean
): O.Option<GitRun> =>
  O.flatMap(A.head(words), (word) => {
    if (word === "-C")
      return O.flatMap(A.get(words, 1), (target) =>
        readGit(A.drop(words, 2), into(directory, home)(target), home, relocated)
      );
    if (A.contains(elsewhere, word)) return readGit(A.drop(words, 2), directory, home, true);
    if (movesRepository(word)) return readGit(A.drop(words, 1), directory, home, true);
    if (A.contains(gitValued, word)) return readGit(A.drop(words, 2), directory, home, relocated);
    if (Str.startsWith("-")(word)) return readGit(A.drop(words, 1), directory, home, relocated);
    return O.some({ subcommand: word, directory: relocated ? O.none() : directory, args: A.drop(words, 1) });
  });

const switches = ["switch", "checkout"];

const isGit = (word: string) => word === "git" || Str.endsWith("/git")(word);

interface Reading {
  readonly directory: O.Option<string>;
  readonly hidden: O.Option<string>;
  readonly pushes: ReadonlyArray<GitPush>;
  readonly ran: boolean;
  readonly relocated: boolean;
  readonly switched: boolean;
}

const exported = (state: Reading, args: Words): Reading => ({
  ...state,
  ran: true,
  relocated: state.relocated || A.some(args, relocates),
});

const changedFolder = (state: Reading, args: Words, home: O.Option<string>): Reading => ({
  ...state,
  directory: state.ran ? O.none() : changedTo(args, state.directory, home),
});

const hides = (first: string, words: Words): boolean =>
  Str.includes("$")(first) || (A.contains(words, "push") && A.some(words, isGit));

const hidden = (state: Reading, refusal: string): Reading => ({
  ...state,
  hidden: O.orElse(state.hidden, () => O.some(refusal)),
});

const ranOther = (state: Reading, first: string, words: Words): Reading =>
  hides(first, words) ? hidden(state, hiddenRefusal(first)) : state;

const readRun = (state: Reading, run: GitRun): Reading => {
  if (matches(/[$*?[]/)(run.subcommand)) return hidden(state, expandedVerbRefusal(run.subcommand));
  if (A.contains(switches, run.subcommand)) return { ...state, switched: true };
  if (run.subcommand !== "push") return state;
  const directory = state.switched ? O.none<string>() : run.directory;
  return { ...state, pushes: A.append(state.pushes, { directory, args: run.args }) };
};

const readingOf = (command: string, cwd: O.Option<string>, home: O.Option<string>): Reading =>
  A.reduce(
    simpleCommands(command),
    {
      directory: cwd,
      hidden: O.none(),
      pushes: A.empty<GitPush>(),
      ran: false,
      relocated: false,
      switched: false,
    } satisfies Reading,
    (read: Reading, words): Reading => {
      const { words: run, conditional, moved, relocated } = program(withoutRedirections(words));
      const state = conditional ? { ...read, ran: true } : read;
      const folder = moved ? O.none<string>() : state.directory;
      return O.match(A.head(run), {
        onNone: () => ({ ...state, relocated: state.relocated || relocated }),
        onSome: (first) => {
          if (first === "cd" || first === "pushd") return changedFolder(state, A.drop(run, 1), home);
          if (first === "export") return exported(state, A.drop(run, 1));
          const ran = { ...state, ran: true };
          if (!isGit(first)) return ranOther(ran, first, run);
          return O.match(readGit(A.drop(run, 1), folder, home, state.relocated || relocated), {
            onNone: () => ran,
            onSome: (git) => readRun(ran, git),
          });
        },
      });
    }
  );

const quotedHereDocument = /^([^\n]*[^<\n])<<[ \t]*(['"])([A-Za-z_]\w*)\2(?=[\s>])([^\n]*)\n([\s\S]*)$/;

const readsBodyAsData = (words: Words): boolean =>
  O.exists(A.head(words), (first) => first === "cat" || first === "tee" || (first === "git" && words[1] === "commit"));

const scriptReaders = ["node", "node -", "bun -", "bun run -"];

const readsBodyAsScript = (words: Words): boolean => A.contains(scriptReaders, A.join(words, " "));

const isInertBody =
  (command: string) =>
  (reader: Words, body: string): boolean =>
    (readsBodyAsData(reader) && !mentionsGit(body)) ||
    (readsBodyAsScript(reader) && onlyCallsPush(body) && readsOnlyItsBody(command));

const endsUnquoted = (text: string): boolean => {
  const { comment, escaped, quote } = A.reduce(A.fromIterable(text), started, step);
  return !comment && !escaped && O.isNone(quote);
};

const loneReader = (head: string): O.Option<Words> => {
  const commands = simpleCommands(head);
  const readable = O.isNone(unreadableIn(head)) && !matches(/\$[{[]/)(head) && endsUnquoted(head);
  return readable && A.length(commands) === 1 ? O.map(A.head(commands), withoutRedirections) : O.none();
};

const bodyEndingCommand = (text: string, delimiter: string): O.Option<string> => {
  const lines = Str.split("\n")(text);
  return A.findFirstIndex(lines, (line) => line === delimiter).pipe(
    O.filter((end) => A.every(A.drop(lines, end + 1), (line) => Str.isEmpty(Str.trim(line)))),
    O.map((end) => A.join(A.take(lines, end), "\n"))
  );
};

const aroundInertBody = (command: string): O.Option<string> =>
  O.flatMap(Str.match(quotedHereDocument)(command), ([, before = "", , delimiter = "", after = "", rest = ""]) => {
    const head = `${before} ${after}`;
    const inert = O.zipWith(loneReader(head), bodyEndingCommand(rest, delimiter), isInertBody(command));
    return endsUnquoted(before) && O.contains(inert, true) ? O.some(head) : O.none();
  });

const abbreviates =
  (word: string) =>
  (full: string): boolean => {
    const name = Str.replace(/=.*$/s, "")(word);
    return Str.length(name) > 2 && Str.startsWith("--")(name) && Str.startsWith(name)(full);
  };

const spells = (word: string, flags: Words): boolean => A.some(flags, abbreviates(word));

const valued = ["--repo", "--receive-pack", "--exec", "--push-option"];

const takesNext = (word: string): boolean =>
  (spells(word, valued) && !Str.includes("=")(word)) || O.isSome(Str.match(/^-[A-Za-np-z]*o$/)(word));

const parts = (args: Words): { readonly options: Words; readonly positionals: Words } =>
  A.reduce(
    args,
    { options: A.empty<string>(), positionals: A.empty<string>(), skip: false, ended: false },
    (state, word) => {
      if (state.skip) return { ...state, skip: false };
      if (state.ended || !Str.startsWith("-")(word))
        return { ...state, positionals: A.append(state.positionals, word) };
      if (word === "--") return { ...state, ended: true };
      return { ...state, options: A.append(state.options, word), skip: takesNext(word) };
    }
  );

const shortFlags = (word: string): string =>
  O.getOrElse(
    O.flatMap(Str.match(/^-([A-Za-np-z]*)[A-Za-z]*$/)(word), (match) => A.get(match, 1)),
    () => ""
  );

const holds = (word: string, letter: string): boolean => Str.includes(letter)(shortFlags(word));

const forceFlags = ["--force", "--force-with-lease", "--force-if-includes"];

const forces = (word: string): boolean => spells(word, forceFlags) || holds(word, "f");

const wholesale = ["--mirror", "--all", "--branches", "--tags", "--follow-tags", "--prune"];

const deletes = (word: string): boolean => spells(word, ["--delete"]) || holds(word, "d");

const reaches = (pattern: string, name: string): boolean =>
  O.exists(Str.indexOf("*")(pattern), (at) => {
    const prefix = Str.slice(0, at)(pattern);
    const suffix = Str.slice(at + 1)(pattern);
    return Str.startsWith(prefix)(name) && Str.endsWith(suffix)(name) && Str.length(name) >= at + Str.length(suffix);
  });

const withoutPrefix =
  (prefixes: Words) =>
  (name: string): O.Option<string> =>
    O.firstSomeOf(
      A.map(prefixes, (prefix) =>
        Str.startsWith(prefix)(name) ? O.some(Str.slice(Str.length(prefix))(name)) : O.none<string>()
      )
    );

const branchOf = withoutPrefix(["refs/heads/", "heads/"]);

const tagOf = withoutPrefix(["refs/tags/", "tags/"]);

const kept = (name: string): O.Option<string> => {
  if (A.some(["main", "heads/main", "refs/heads/main"], (protectedName) => reaches(name, protectedName)))
    return O.some(`\`main\`, through the pattern \`${name}\``);
  if (O.getOrElse(branchOf(name), () => name) === "main") return O.some("`main`");
  return O.map(tagOf(name), (tag) => `the tag \`${tag}\``);
};

const isHead = (name: string) => name === "HEAD" || name === "@";

const destination = (refspec: string): O.Option<string> => {
  const plain = Str.startsWith("+")(refspec) ? Str.slice(1)(refspec) : refspec;
  const name = O.match(Str.indexOf(":")(plain), {
    onNone: () => plain,
    onSome: (at) => (at === Str.length(plain) - 1 ? Str.slice(0, at)(plain) : Str.slice(at + 1)(plain)),
  });
  const expanded = Str.includes("$")(name) && O.isNone(tagOf(name));
  return isHead(name) || expanded ? O.none() : O.some(name);
};

const tagShorthand = (words: Words): Words =>
  A.reduce(words, { out: A.empty<string>(), tag: false }, (state, word) => {
    if (state.tag) return { out: A.append(state.out, `refs/tags/${word}`), tag: false };
    if (word === "tag") return { ...state, tag: true };
    return { ...state, out: A.append(state.out, word) };
  }).out;

const refspecsOf = (push: GitPush): Words => tagShorthand(A.drop(parts(push.args).positionals, 1));

const matching = (refspec: string): boolean => refspec === ":" || refspec === "+:";

const dryRunSetting = (word: string): O.Option<boolean> => {
  if (word === "--no-dry-run") return O.some(false);
  if (word === "--dry-run" || holds(word, "n")) return O.some(true);
  return O.none();
};

const isDryRun = (options: Words): boolean =>
  O.getOrElse(
    O.flatMap(
      A.findLast(options, (word) => O.isSome(dryRunSetting(word))),
      dryRunSetting
    ),
    () => false
  );

const needsBranch = (push: GitPush): boolean => {
  const refspecs = refspecsOf(push);
  return !A.isReadonlyArrayNonEmpty(refspecs) || A.some(refspecs, (refspec) => O.isNone(destination(refspec)));
};

const unnamed =
  "a push that names no destination, from a folder whose branch cannot be named (after `cd` into a variable or `-`, a `git switch` or `git checkout` earlier in the command, `--git-dir`, `--work-tree`, `GIT_DIR` or `GIT_WORK_TREE`, a detached head, or a folder that is not a checkout). Name the branch: `git push origin <branch>`";

const why =
  "`main` is PR-only (CLAUDE.md, Quality Operator), and force pushes and tag pushes are the operator's; he runs such a push himself when he asks for it. Only a checkout of `beep-effect-private` takes a push to `main`, with `git push origin main` as the whole command.";

const instead =
  "Push the lane's own branch instead (`git push -u origin <branch>`, or `bun run beep yeet publish`), and let the merge gate land it.";

const pushRefusal = (push: GitPush, branch: O.Option<string>): O.Option<string> => {
  const { options } = parts(push.args);
  if (isDryRun(options)) return O.none();
  const refspecs = refspecsOf(push);
  const named = A.isReadonlyArrayNonEmpty(refspecs) ? A.map(refspecs, destination) : [O.none<string>()];
  const target = A.findFirst(named, (name) =>
    O.flatMap(
      O.orElse(name, () => branch),
      kept
    ).pipe(O.map((what) => (O.isNone(name) ? `the checked-out branch, ${what}` : what)))
  );
  const said = O.firstSomeOf([
    O.map(A.findFirst(options, forces), (flag) => `a force push (\`${flag}\`)`),
    O.map(A.findFirst(refspecs, Str.startsWith("+")), (refspec) => `a force push (\`${refspec}\`)`),
    O.map(
      A.findFirst(options, (word) => spells(word, wholesale)),
      (flag) => `a push of every branch or tag (\`${flag}\`)`
    ),
    O.map(A.findFirst(refspecs, matching), (refspec) => `a push of every matching branch (\`${refspec}\`)`),
    O.isNone(branch) && needsBranch(push) ? O.some(unnamed) : O.none<string>(),
    O.map(target, (what) =>
      A.some(options, deletes) || A.some(refspecs, Str.startsWith(":")) ? `a deletion of ${what}` : `a push to ${what}`
    ),
  ]);
  return O.map(said, (what) => `Refused: ${what}. ${why}\n${instead}`);
};

const plainPushToMain =
  /^\s*(?:cd[ \t]+(?!\S*\.\.)(?:~|\.)?\/[\w./~-]*[ \t]+&&[ \t]+)?git(?:[ \t]+-C[ \t]+(?!\S*\.\.)[\w./~-]+)?[ \t]+push(?:[ \t]+(?:--no-verify|--quiet|-q|--verbose|-v|--set-upstream|-u))*[ \t]+origin[ \t]+main\s*$/;

const isPrivateRepository = matches(/[/:](?:beep-effect|elpresidank)\/beep-effect-private(?:\.git)?\/?$/);

const settingsThatWidenAPush = ["push.followTags", "push.recurseSubmodules", "submodule.recurse", "remote.origin.push"];

// decision: push-guard-private-main
const pushesToPrivateOnly = Effect.fn("Git.pushesToPrivateOnly")(
  function* (directory: string) {
    const git = yield* Git;
    const pushUrls = yield* git.configGetAll(directory, "remote.origin.pushurl");
    const urls = A.isReadonlyArrayNonEmpty(pushUrls)
      ? pushUrls
      : yield* git.configGetAll(directory, "remote.origin.url");
    const resolved = yield* git.remoteUrl(directory, { remote: "origin", push: true });
    const widened = yield* Effect.forEach(settingsThatWidenAPush, (key) => git.configGetAll(directory, key), {
      concurrency: 1,
    });
    return (
      O.exists(resolved, isPrivateRepository) &&
      A.every(urls, isPrivateRepository) &&
      A.every(A.flatten(widened), (value) => value === "false")
    );
  },
  Effect.orElseSucceed(() => false)
);

const unlessPrivateMain = Effect.fn("Git.unlessPrivateMain")(function* (
  refusal: O.Option<string>,
  command: string,
  pushes: ReadonlyArray<GitPush>
) {
  if (O.isNone(refusal) || !matches(plainPushToMain)(command)) return refusal;
  const allowed = yield* O.match(
    O.flatMap(A.head(pushes), ({ directory }) => directory),
    { onNone: () => Effect.succeed(false), onSome: pushesToPrivateOnly }
  );
  return allowed ? O.none<string>() : refusal;
});

const plainly =
  "Run the push as its own plain command (`git push -u origin <branch>`), with no here-document, substitution, `eval`, `sh -c`, line continuation, alias or wrapper program around it.";

const fromFile =
  "If the command pushes nothing, write its text or script to a file with the file tools and pass it that file (`git commit -F <file>`, `node <file>`, `sed -f <file>`).";

const unproven = (doubt: string): string => `What it could not prove harmless: ${doubt}.`;

const unreadableRefusal = (construct: string, doubt: string): string =>
  `Refused: ${construct} in a command that mentions \`push\` or spells text with escape codes. The push guard cannot see what it runs, so it fails closed. ${unproven(doubt)} ${plainly}\n${fromFile}`;

const expandedVerbRefusal = (verb: string): string =>
  `Refused: the git subcommand \`${verb}\` is built by an expansion, which the push guard cannot read, so it fails closed. Name the subcommand plainly. ${plainly}`;

const hiddenRefusal = (program: string): string =>
  `Refused: a git command run through \`${program}\`, which the push guard cannot read, so it fails closed. ${plainly}`;

// decision: push-guard-proven-inert
const doubtOf = (command: string): O.Option<string> =>
  matches(escapeCode)(command)
    ? O.some("an escape code (`\\x70`, `\\160`, `\\1`), which can spell a word the guard does not see")
    : commandDoubtOf(CommandMentions.make({ callsPushOnly: onlyCallsPush(command), git: mentionsGit(command) }))(
        command
      );

const decodeInput = S.decodeUnknownOption(S.fromJsonString(PushGuardInput));

/**
 * The push guard's refusal for one `PreToolUse` payload, or none.
 *
 * **Details**
 *
 * A command that mentions `push` and holds a construct the guard cannot read
 * is refused before it is parsed, unless every program in it is proven harmless
 * or the mention sits in a quoted script or here-document body that pushes
 * nothing. Each push of a readable command is read in its folder; the `Git` driver is asked for the checked-out branch only when
 * a push names no destination, and for the addresses of `origin` and the
 * settings that widen a push only when the whole command is a plain push to
 * `main`. A payload that does not decode, or a Bash
 * call with no push, gives none.
 *
 * **Example** (Refuse a push to main)
 *
 * ```ts import.meta.vitest name="Refuse a push to main"
 * import { pushGuardOutput } from "@beep/repo-cli/commands/Git"
 * import { Git } from "@beep/git/Git"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * const payload = JSON.stringify({ tool_name: "Bash", tool_input: { command: "git push origin main" } })
 * const refusal = Effect.runSync(pushGuardOutput(payload, O.none()).pipe(Effect.provide(Git.layerTest())))
 * O.isSome(refusal) // => true
 * ```
 *
 * @param stdin - The raw hook payload.
 * @param home - The folder `~` names, when known.
 * @returns The refusal to print, or none.
 * @category use-cases
 * @since 0.0.0
 */
export const pushGuardOutput = Effect.fn("Git.pushGuardOutput")(function* (stdin: string, home: O.Option<string>) {
  const input = decodeInput(stdin);
  if (O.isNone(input)) return O.none<string>();
  const { command } = input.value.tool_input;
  const aroundBody = aroundInertBody(command);
  const isInert = O.isSome(aroundBody) || isInlineScript(command);
  const construct = O.filter(
    unreadableIn(command),
    () => (!isInert && mentionsPush(command)) || matches(escapeCode)(command)
  );
  if (O.isSome(construct)) {
    return O.map(doubtOf(command), (doubt) => unreadableRefusal(construct.value, doubt));
  }
  if (!mentionsPush(command) && !mentionsGit(command)) return O.none<string>();
  const reading = readingOf(
    O.getOrElse(aroundBody, () => command),
    input.value.cwd,
    home
  );
  const { hidden: unread } = reading;
  if (O.isSome(unread)) return O.map(doubtOf(command), (doubt) => `${unread.value} ${unproven(doubt)}`);
  const git = yield* Git;
  const refusals = yield* Effect.forEach(
    reading.pushes,
    (push) =>
      O.match(
        O.filter(push.directory, () => needsBranch(push)),
        {
          onNone: () => Effect.succeed(pushRefusal(push, O.none())),
          onSome: (directory) =>
            git.currentBranch(directory, { mode: "show-current" }).pipe(
              Effect.orElseSucceed(() => O.none<string>()),
              Effect.map((branch) => pushRefusal(push, branch))
            ),
        }
      ),
    { concurrency: 1 }
  );
  return yield* unlessPrivateMain(A.head(A.getSomes(refusals)), command, reading.pushes);
});

/**
 * The push guard program: read the payload from stdin and print the refusal
 * when there is one. Any failure prints nothing, so the guard never stops a
 * command it cannot read.
 *
 * **Example** (Build the program)
 *
 * ```ts import.meta.vitest name="Build the program"
 * import { pushGuardMain } from "@beep/repo-cli/commands/Git"
 * import * as Effect from "effect/Effect"
 *
 * Effect.isEffect(pushGuardMain) // => true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const pushGuardMain: Effect.Effect<void, never, Stdio.Stdio | Git> = Effect.gen(function* () {
  const stdio = yield* Stdio.Stdio;
  const stdin = yield* stdio.stdin.pipe(Stream.decodeText(), Stream.mkString);
  const home = yield* Config.option(Config.String("HOME")).pipe(Config.map(O.filter(Str.isNonEmpty)));
  const refusal = yield* pushGuardOutput(stdin, home);
  yield* O.match(refusal, {
    onNone: () => Effect.void,
    onSome: (said) => Stream.run(Stream.make(`${said}\n`), stdio.stdout()),
  });
}).pipe(Effect.ignoreCause, Effect.withSpan("Git.pushGuardMain"));
