/**
 * The push guard: what the Claude Code `PreToolUse` hook on Bash refuses of
 * `git push`, so an agent pushes its own branch without a prompt while `main`
 * stays PR-only.
 *
 * **Details**
 *
 * Refused: a force push (`--force`, `-f`, `--force-with-lease`, a `+`
 * refspec), a push of every branch or tag (`--mirror`, `--all`, `--branches`,
 * `--tags`, `--follow-tags`, `--prune`), a push to or deletion of `main`, a
 * push of any `refs/tags/…`, and a push that names no destination
 * (`git push`, `git push origin`, `git push origin HEAD`) when the branch
 * checked out in its folder is `main` or cannot be named. Every other push
 * runs.
 *
 * The command is split into simple commands the way a shell would at `;`,
 * `&&`, `||`, `|`, `&`, a line break and parentheses, and each into words with
 * its quotes taken off, so `git commit -m "git push origin main"` is not
 * refused. A simple command is a push when its program (after `VAR=value`
 * assignments and `env`, `command`, `exec`, `time` or `nohup`) is `git` or a
 * path ending in `/git`, read past `-C <dir>`, `-c <key=value>` and other
 * global flags, and its verb is `push`. The folder starts as the payload's
 * `cwd` and follows `cd` and `git -C` in order; the checked-out branch is asked
 * of the `Git` driver.
 *
 * Not caught: a command inside a string another program runs (`bash -c`,
 * `eval`, `ssh`), backticks, aliases, functions, scripts, `xargs`, a variable
 * holding `git`, a subshell's `cd` read as lasting, a remote's configured push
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

interface Lexing {
  readonly ampersand: boolean;
  readonly commands: ReadonlyArray<Words>;
  readonly comment: boolean;
  readonly escaped: boolean;
  readonly quote: O.Option<"'" | '"'>;
  readonly word: O.Option<string>;
  readonly words: Words;
}

const started: Lexing = {
  commands: [],
  words: [],
  word: O.none(),
  quote: O.none(),
  escaped: false,
  comment: false,
  ampersand: false,
};

const append = (word: O.Option<string>, character: string): O.Option<string> =>
  O.some(`${O.getOrElse(word, () => "")}${character}`);

const endWord = (state: Lexing): Lexing =>
  O.match(state.word, {
    onNone: () => state,
    onSome: (word) => ({ ...state, words: A.append(state.words, word), word: O.none() }),
  });

const endCommand = (state: Lexing): Lexing => {
  const ended = endWord(state);
  return A.isReadonlyArrayNonEmpty(ended.words)
    ? { ...ended, commands: A.append(ended.commands, ended.words), words: [] }
    : ended;
};

const separators = ";&|\n()";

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

const unquoted = (state: Lexing, character: string): Lexing => {
  if (character === "\\") return { ...state, escaped: true };
  if (opensComment(state, character)) return { ...state, comment: true };
  if (opensQuote(character)) return { ...state, quote: O.some(character), word: append(state.word, "") };
  if (character === "&") return ampersand(state);
  if (Str.includes(character)(separators)) return endCommand(state);
  if (isBlank(character)) return endWord(state);
  if (startsRedirection(state, character)) return { ...endWord(state), word: O.some(character) };
  return { ...state, word: append(state.word, character) };
};

const escapedBy = (state: Lexing, character: string): Lexing =>
  character === "\n" ? { ...state, escaped: false } : { ...state, word: append(state.word, character), escaped: false };

const afterAmpersand = (state: Lexing, character: string): Lexing =>
  character === ">"
    ? { ...state, ampersand: false, word: O.some("&>") }
    : { ...endCommand({ ...state, ampersand: false }), ampersand: false };

const step = (state: Lexing, character: string): Lexing => {
  if (state.ampersand && character === ">") return afterAmpersand(state, character);
  if (state.ampersand) return step(afterAmpersand(state, character), character);
  if (state.comment) return character === "\n" ? endCommand({ ...state, comment: false }) : state;
  if (state.escaped) return escapedBy(state, character);
  return O.match(state.quote, {
    onNone: () => unquoted(state, character),
    onSome: (quote) => quoted(state, quote, character),
  });
};

const simpleCommands = (command: string): ReadonlyArray<Words> =>
  endCommand(A.reduce(A.fromIterable(command), started, step)).commands;

const redirection = /^(?:\d+|&)?(?:<<<|<<-|<<|>>|>&|<&|>\||<>|>|<)/;

const withoutRedirections = (words: Words): Words =>
  A.reduce(words, { kept: A.empty<string>(), target: false }, (state, word) => {
    if (state.target) return { ...state, target: false };
    return O.match(Str.match(redirection)(word), {
      onNone: () => ({ ...state, kept: A.append(state.kept, word) }),
      onSome: (operator) => ({ ...state, target: Str.length(operator[0]) === Str.length(word) }),
    });
  }).kept;

const wrappers = ["env", "command", "exec", "time", "nohup"];

const wrapperValued = ["-u", "--unset", "-C", "--chdir", "-a"];

const isAssignment = (word: string): boolean => O.isSome(Str.match(/^[A-Za-z_][A-Za-z0-9_]*=/)(word));

interface Program {
  readonly moved: boolean;
  readonly words: Words;
}

const movesFolder = (word: string): boolean => Str.startsWith("-C")(word) || Str.startsWith("--chdir")(word);

const unwrap = (words: Words, wrapped: boolean, moved: boolean): Program =>
  O.match(A.head(words), {
    onNone: () => ({ words, moved }),
    onSome: (word) => {
      if (A.contains(wrappers, word)) return unwrap(A.drop(words, 1), true, moved);
      if (isAssignment(word)) return unwrap(A.drop(words, 1), wrapped, moved);
      if (wrapped && A.contains(wrapperValued, word)) return unwrap(A.drop(words, 2), true, moved || movesFolder(word));
      if (wrapped && Str.startsWith("-")(word)) return unwrap(A.drop(words, 1), true, moved || movesFolder(word));
      return { words, moved };
    },
  });

const program = (words: Words): Program => unwrap(words, false, false);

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

const readGit = (words: Words, directory: O.Option<string>, home: O.Option<string>): O.Option<GitRun> =>
  O.flatMap(A.head(words), (word) => {
    if (word === "-C")
      return O.flatMap(A.get(words, 1), (target) => readGit(A.drop(words, 2), into(directory, home)(target), home));
    if (A.contains(elsewhere, word)) return readGit(A.drop(words, 2), O.none(), home);
    if (movesRepository(word)) return readGit(A.drop(words, 1), O.none(), home);
    if (A.contains(gitValued, word)) return readGit(A.drop(words, 2), directory, home);
    if (Str.startsWith("-")(word)) return readGit(A.drop(words, 1), directory, home);
    return O.some({ subcommand: word, directory, args: A.drop(words, 1) });
  });

const switches = ["switch", "checkout"];

const isGit = (word: string) => word === "git" || Str.endsWith("/git")(word);

interface Reading {
  readonly directory: O.Option<string>;
  readonly pushes: ReadonlyArray<GitPush>;
  readonly ran: boolean;
  readonly switched: boolean;
}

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
    { directory: cwd, pushes: A.empty<GitPush>(), ran: false, switched: false } satisfies Reading,
    (state: Reading, words): Reading => {
      const { words: run, moved } = program(withoutRedirections(words));
      const folder = moved ? O.none<string>() : state.directory;
      return O.match(A.head(run), {
        onNone: () => state,
        onSome: (first) => {
          if (first === "cd" || first === "pushd") return changedFolder(state, A.drop(run, 1), home);
          const ran = { ...state, ran: true };
          if (!isGit(first)) return ran;
          return O.match(readGit(A.drop(run, 1), folder, home), {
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

const kept = (name: string): O.Option<string> => {
  if (A.some(["main", "refs/heads/main"], (protectedName) => reaches(name, protectedName)))
    return O.some(`\`main\`, through the pattern \`${name}\``);
  const branch = Str.startsWith("refs/heads/")(name) ? Str.slice(Str.length("refs/heads/"))(name) : name;
  if (branch === "main") return O.some("`main`");
  if (Str.startsWith("refs/tags/")(name)) return O.some(`the tag \`${Str.slice(Str.length("refs/tags/"))(name)}\``);
  return O.none();
};

const isHead = (name: string) => name === "HEAD" || name === "@";

const destination = (refspec: string): O.Option<string> => {
  const plain = Str.startsWith("+")(refspec) ? Str.slice(1)(refspec) : refspec;
  const name = O.match(Str.indexOf(":")(plain), {
    onNone: () => plain,
    onSome: (at) => (at === Str.length(plain) - 1 ? Str.slice(0, at)(plain) : Str.slice(at + 1)(plain)),
  });
  return isHead(name) ? O.none() : O.some(name);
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
  "a push that names no destination, from a folder whose branch cannot be named (after `cd` into a variable or `-`, a `git switch` or `git checkout` earlier in the command, `--git-dir` or `--work-tree`, a detached head, or a folder that is not a checkout). Name the branch: `git push origin <branch>`";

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
