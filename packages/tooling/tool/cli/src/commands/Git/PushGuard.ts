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
 * runs.
 *
 * The command is split into simple commands the way a shell would at `;`,
 * `&&`, `||`, `|`, `&`, a line break and parentheses, and each into words with
 * its quotes taken off, so `git commit -m "git push origin main"` is not
 * refused. The body of a here-document whose delimiter is quoted
 * (`<<'EOF'`) is literal text and is skipped; in an unquoted body only the
 * `$(…)` substitutions are read, since they run. There a line ending in an
 * unescaped `\` runs on into the next, so the delimiter after it does not
 * end the body, and `\\` is one backslash, so `\\$(…)` runs and `\$(…)` does
 * not. A substitution stays a word of the command around it, and a
 * destination built by an expansion is read as the checked-out branch,
 * unless it is a tag path. A
 * simple command is a push when its
 * program (after the shell words `!`, `if`, `then`, `elif`, `else`, `do`,
 * `while`, `until` and `{`, `VAR=value` assignments, and `env`, `command`,
 * `exec`, `time` or `nohup`) is `git` or a path ending in `/git`, read past
 * `-C <dir>`, `-c <key=value>` and other global flags, and its verb is
 * `push`. The folder starts as the payload's `cwd` and follows `cd` and
 * `git -C` in order; the checked-out branch is asked of the `Git` driver. A
 * `cd` that may not run, or runs in a subshell (after `||`, an earlier
 * command, a conditional word, inside `(…)` or `$(…)`, beside a `|`, or
 * in a list or group that a `&` puts in the background), leaves the folder
 * unknown.
 * After `--git-dir`, `--work-tree`, or a `GIT_DIR` or `GIT_WORK_TREE`
 * assignment or `export`, the branch cannot be named, whatever `-C` follows.
 *
 * Not caught: a command inside a string another program runs (`bash -c`,
 * `eval`, `ssh`), backticks, aliases, functions, scripts, `xargs`, a variable
 * holding `git`, a remote's configured push
 * refspecs or `push.default=matching`, and a tag pushed by its bare name.
 * Pushes made by Yeet run inside its own process, not through Bash, and are
 * not seen.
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
import { PushGuardInput } from "./PushGuard.schemas.ts";

type Words = ReadonlyArray<string>;

interface Heredoc {
  readonly delimiter: string;
  readonly literal: boolean;
  readonly strip: boolean;
}

interface Body {
  readonly heredoc: Heredoc;
  readonly line: string;
}

interface Lexing {
  readonly ampersand: boolean;
  readonly awaiting: O.Option<boolean>;
  readonly body: O.Option<Body>;
  readonly bodyText: string;
  readonly commands: ReadonlyArray<Words>;
  readonly comment: boolean;
  readonly conditional: boolean;
  readonly depth: number;
  readonly dollar: boolean;
  readonly escaped: boolean;
  readonly heredocs: ReadonlyArray<Heredoc>;
  readonly listStart: number;
  readonly literalFrom: O.Option<number>;
  readonly openings: ReadonlyArray<Opening>;
  readonly piped: boolean;
  readonly quote: O.Option<"'" | '"'>;
  readonly word: O.Option<string>;
  readonly words: Words;
}

interface Opening {
  readonly awaiting: O.Option<boolean>;
  readonly heredocs: ReadonlyArray<Heredoc>;
  readonly literalFrom: O.Option<number>;
  readonly quoted: boolean;
  readonly substitution: boolean;
  readonly word: O.Option<string>;
  readonly words: Words;
}

const started: Lexing = {
  depth: 0,
  listStart: 0,
  openings: [],
  dollar: false,
  commands: [],
  words: [],
  word: O.none(),
  quote: O.none(),
  escaped: false,
  conditional: false,
  piped: false,
  comment: false,
  ampersand: false,
  awaiting: O.none(),
  body: O.none(),
  bodyText: "",
  heredocs: [],
  literalFrom: O.none(),
};

const append = (word: O.Option<string>, character: string): O.Option<string> =>
  O.some(`${O.getOrElse(word, () => "")}${character}`);

const literally = (state: Lexing): Lexing =>
  O.isSome(state.literalFrom)
    ? state
    : {
        ...state,
        literalFrom: state.word.pipe(
          O.getOrElse(() => ""),
          Str.length,
          O.some
        ),
      };

const heredocOperator = /^\d*<<(?!<)-?/;

const heredocOf = (state: Lexing, word: string, literalFrom: O.Option<number>): Lexing =>
  O.match(state.awaiting, {
    onSome: (strip) => ({
      ...state,
      awaiting: O.none(),
      heredocs: A.append(state.heredocs, { delimiter: word, literal: O.isSome(literalFrom), strip }),
    }),
    onNone: () =>
      O.match(
        O.filter(Str.match(heredocOperator)(word), ([operator]) =>
          O.getOrElse(
            O.map(literalFrom, (from) => from >= Str.length(operator)),
            () => true
          )
        ),
        {
          onNone: () => state,
          onSome: ([operator]) => {
            const strip = Str.endsWith("-")(operator);
            const delimiter = Str.slice(Str.length(operator))(word);
            return Str.isEmpty(delimiter)
              ? { ...state, awaiting: O.some(strip) }
              : {
                  ...state,
                  heredocs: A.append(state.heredocs, { delimiter, literal: O.isSome(literalFrom), strip }),
                };
          },
        }
      ),
  });

const endWord = (state: Lexing): Lexing =>
  O.match(state.word, {
    onNone: () => state,
    onSome: (word) =>
      heredocOf(
        { ...state, words: A.append(state.words, word), word: O.none(), literalFrom: O.none() },
        word,
        state.literalFrom
      ),
  });

const conditionalMarker = "||";

const inSubshell = (state: Lexing): boolean => state.conditional || A.isReadonlyArrayNonEmpty(state.openings);

const groupOpeners = ["{", "if", "while", "until", "for", "case", "select"];

const groupClosers = ["}", "fi", "done", "esac"];

const nesting = (words: Words): number => {
  if (A.some(A.take(words, 1), (word) => A.contains(groupOpeners, word))) return 1;
  return A.some(A.take(words, 1), (word) => A.contains(groupClosers, word)) ? -1 : 0;
};

const endCommand = (state: Lexing): Lexing => {
  const ended = endWord(state);
  return A.isReadonlyArrayNonEmpty(ended.words)
    ? {
        ...ended,
        commands: A.append(ended.commands, inSubshell(ended) ? A.prepend(ended.words, conditionalMarker) : ended.words),
        depth: ended.depth + nesting(ended.words),
        words: [],
        conditional: false,
      }
    : ended;
};

const newList = (state: Lexing): Lexing =>
  state.depth <= 0 && A.isReadonlyArrayEmpty(state.openings)
    ? { ...state, listStart: A.length(state.commands) }
    : state;

const endList = (state: Lexing): Lexing => newList(endCommand(state));

const pipe = (state: Lexing): Lexing =>
  state.piped ? { ...state, piped: false, conditional: true } : { ...endCommand(state), piped: true };

const nextBody = (state: Lexing): Lexing =>
  O.match(A.head(state.heredocs), {
    onNone: () => ({ ...state, body: O.none() }),
    onSome: (heredoc) => ({ ...state, heredocs: A.drop(state.heredocs, 1), body: O.some({ heredoc, line: "" }) }),
  });

const endLine = (state: Lexing): Lexing => nextBody(endList(state));

const stripTabs = Str.replace(/^\t+/, "");

const flushedBody = (state: Lexing): Lexing => ({
  ...state,
  bodyText: "",
  commands: A.appendAll(state.commands, substitutionsIn(state.bodyText)),
});

const withLine = (state: Lexing, { heredoc, line }: Body): Lexing => ({
  ...state,
  body: O.some({ heredoc, line: "" }),
  bodyText: heredoc.literal ? state.bodyText : `${state.bodyText}${line}\n`,
});

const continuedLine = /(?<=(?:^|[^\\])(?:\\\\)*)\\$/;

const continues = ({ heredoc, line }: Body): boolean => !heredoc.literal && O.isSome(Str.match(continuedLine)(line));

const endBodyLine = (state: Lexing, body: Body): Lexing => {
  if (continues(body)) return { ...state, body: O.some({ ...body, line: Str.slice(0, -1)(body.line) }) };
  const { heredoc, line } = body;
  return (heredoc.strip ? stripTabs(line) : line) === heredoc.delimiter
    ? nextBody(flushedBody(state))
    : withLine(state, body);
};

const inBody = (state: Lexing, body: Body, character: string): Lexing =>
  character === "\n"
    ? endBodyLine(state, body)
    : { ...state, body: O.some({ ...body, line: `${body.line}${character}` }) };

const separators = ";&|";

const opensSubstitution = (state: Lexing, quote: "'" | '"', character: string): boolean =>
  quote === '"' && character === "(" && state.dollar;

const opened = (state: Lexing, quoted: boolean): Lexing => {
  const opening: Opening = {
    awaiting: state.awaiting,
    heredocs: state.heredocs,
    literalFrom: state.literalFrom,
    quoted,
    substitution: state.dollar,
    word: append(state.word, "("),
    words: state.words,
  };
  const deferred = state.dollar ? { heredocs: [], awaiting: O.none<boolean>() } : {};
  return {
    ...state,
    ...deferred,
    openings: A.append(state.openings, opening),
    dollar: false,
    quote: O.none(),
    word: O.none(),
    words: [],
    literalFrom: O.none(),
  };
};

const reopened = (state: Lexing, opening: Opening): Lexing => {
  const popped = { ...state, openings: A.dropRight(state.openings, 1) };
  return opening.substitution
    ? {
        ...popped,
        awaiting: opening.awaiting,
        heredocs: opening.heredocs,
        literalFrom: opening.literalFrom,
        quote: opening.quoted ? O.some('"') : O.none(),
        word: append(opening.word, ")"),
        words: opening.words,
      }
    : popped;
};

const closing = (state: Lexing): Lexing =>
  O.match(A.last(state.openings), {
    onNone: () => endCommand(state),
    onSome: (opening) => reopened(endCommand(state), opening),
  });

const quoted = (state: Lexing, quote: "'" | '"', character: string): Lexing => {
  if (character === quote) return { ...state, quote: O.none() };
  if (character === "\\" && quote === '"') return { ...state, escaped: true };
  if (opensSubstitution(state, quote, character)) return opened(state, true);
  return { ...state, word: append(state.word, character), dollar: quote === '"' && character === "$" };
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
  if (character === "\n") return O.some(endLine(state));
  if (character === "(") return O.some(opened(state.dollar ? state : endCommand(state), false));
  if (character === ")") return O.some(closing(state));
  return Str.includes(character)(separators) ? O.some(endList(state)) : O.none();
};

const inWord = (state: Lexing, character: string): Lexing => {
  if (isBlank(character)) return endWord(state);
  if (startsRedirection(state, character)) return { ...endWord(state), word: O.some(character) };
  return { ...state, word: append(state.word, character), dollar: character === "$" };
};

const unquoted = (state: Lexing, character: string): Lexing => {
  if (character === "\\") return { ...state, escaped: true };
  if (opensComment(state, character)) return { ...state, comment: true };
  if (opensQuote(character)) return { ...literally(state), quote: O.some(character), word: append(state.word, "") };
  return O.getOrElse(separated(state, character), () => inWord(state, character));
};

const escapedBy = (state: Lexing, character: string): Lexing =>
  character === "\n"
    ? { ...state, escaped: false }
    : { ...literally(state), word: append(state.word, character), escaped: false, dollar: false };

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
  if (O.isSome(state.body)) return inBody(state, state.body.value, character);
  if (state.ampersand && consumesAmpersand(character)) return afterAmpersand(state, character);
  if (state.ampersand) return stepped(afterAmpersand(state, character), character);
  if (state.comment) return character === "\n" ? endLine({ ...state, comment: false }) : state;
  if (state.escaped) return escapedBy(state, character);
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

const endsPipe = (state: Lexing, character: string): boolean =>
  state.piped && character !== "|" && character !== "\\" && !(state.escaped && character === "\n");

const step = (state: Lexing, character: string): Lexing => {
  const next = stepped(endsPipe(state, character) ? pipelined(state) : state, character);
  return character === "$" ? next : { ...next, dollar: false };
};

const lexed = (state: Lexing): Lexing =>
  endCommand(O.isSome(state.body) ? flushedBody(withLine(state, state.body.value)) : state);

function simpleCommands(command: string): ReadonlyArray<Words> {
  return lexed(A.reduce(A.fromIterable(command), started, step)).commands;
}

interface Scan {
  readonly closedAt: O.Option<number>;
  readonly lexing: Lexing;
}

const substitutionStart = /(?<=(?:^|[^\\])(?:\\\\)*)\$\(/;

const scanned = (characters: ReadonlyArray<string>): Scan =>
  A.reduce(
    characters,
    { closedAt: O.none(), lexing: opened({ ...started, dollar: true }, false) } satisfies Scan,
    (scan: Scan, character, index): Scan => {
      if (O.isSome(scan.closedAt)) return scan;
      const lexing = step(scan.lexing, character);
      return { lexing, closedAt: A.isReadonlyArrayEmpty(lexing.openings) ? O.some(index + 1) : O.none() };
    }
  );

function substitutionsIn(text: string): ReadonlyArray<Words> {
  return O.match(Str.search(substitutionStart)(text), {
    onNone: () => [],
    onSome: (at) => {
      const rest = A.fromIterable(Str.slice(at + 2)(text));
      const scan = scanned(rest);
      const commands = lexed(scan.lexing).commands;
      return O.match(scan.closedAt, {
        onNone: () => commands,
        onSome: (end) => A.appendAll(commands, substitutionsIn(A.join(A.drop(rest, end), ""))),
      });
    },
  });
}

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

const readRun = (state: Reading, run: GitRun): Reading => {
  if (A.contains(switches, run.subcommand)) return { ...state, switched: true };
  if (run.subcommand !== "push") return state;
  const directory = state.switched ? O.none<string>() : run.directory;
  return { ...state, pushes: A.append(state.pushes, { directory, args: run.args }) };
};

const pushesOf = (command: string, cwd: O.Option<string>, home: O.Option<string>): ReadonlyArray<GitPush> =>
  A.reduce(
    simpleCommands(command),
    { directory: cwd, pushes: A.empty<GitPush>(), ran: false, relocated: false, switched: false } satisfies Reading,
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
          if (!isGit(first)) return ran;
          return O.match(readGit(A.drop(run, 1), folder, home, state.relocated || relocated), {
            onNone: () => ran,
            onSome: (git) => readRun(ran, git),
          });
        },
      });
    }
  ).pushes;

const valued = ["--repo", "--receive-pack", "--exec", "-o", "--push-option"];

const takesNext = (word: string): boolean => A.contains(valued, word) || O.isSome(Str.match(/^-[A-Za-np-z]*o$/)(word));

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

const forces = (word: string): boolean =>
  word === "--force" ||
  Str.startsWith("--force-with-lease")(word) ||
  word === "--force-if-includes" ||
  holds(word, "f");

const wholesale = ["--mirror", "--all", "--branches", "--tags", "--follow-tags", "--prune"];

const deletes = (word: string): boolean => word === "--delete" || holds(word, "d");

const reaches = (pattern: string, name: string): boolean =>
  O.match(Str.indexOf("*")(pattern), {
    onNone: () => false,
    onSome: (at) => {
      const prefix = Str.slice(0, at)(pattern);
      const suffix = Str.slice(at + 1)(pattern);
      return Str.startsWith(prefix)(name) && Str.endsWith(suffix)(name) && Str.length(name) >= at + Str.length(suffix);
    },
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
  "`main` is PR-only (CLAUDE.md, Quality Operator), and force pushes and tag pushes are the operator's; he runs such a push himself when he asks for it.";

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
      A.findFirst(options, (word) => A.contains(wholesale, word)),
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

const decodeInput = S.decodeUnknownOption(S.fromJsonString(PushGuardInput));

/**
 * The push guard's refusal for one `PreToolUse` payload, or none.
 *
 * **Details**
 *
 * Each push of the payload's command is read in its folder; the `Git` driver
 * is asked for the checked-out branch only when a push names no destination.
 * A payload that does not decode, or a Bash call with no push, gives none.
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
  const git = yield* Git;
  const pushes = pushesOf(input.value.tool_input.command, input.value.cwd, home);
  const refusals = yield* Effect.forEach(
    pushes,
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
  return A.head(A.getSomes(refusals));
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
