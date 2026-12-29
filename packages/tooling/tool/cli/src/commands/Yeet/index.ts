/**
 * Legacy names for the pull request commands.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { Git } from "@beep/git/Git";
import * as A from "effect/Array";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { GithubRest } from "../../internal/github/GithubRest.ts";
import { checkedOutBranch } from "../Pr/Checkout.ts";
import { gh } from "../Pr/Gh.ts";
import { layerPrGithub, orRefuse } from "../Pr/internal/MergeRead.ts";
import { prCommand } from "../Pr/Pr.command.ts";
import { PrError } from "../Pr/Pr.errors.ts";

const runPr = Command.runWith(prCommand, { version: "0.0.0" });
const repeated = (flag: string, values: ReadonlyArray<string>) => A.flatMap(values, (value) => [flag, value]);
const refuse = (message: string) => PrError.make({ message });
const stacks = "Stacked pull requests have ended, use beep pr open against main.";
const numberOfBranch = Effect.fnUntraced(function* () {
  const cwd = process.cwd();
  const branch = yield* checkedOutBranch(cwd);
  const number = yield* gh(cwd, ["pr", "view", branch, "--json", "number", "--jq", ".number"], "");
  return yield* S.decodeEffect(S.FiniteFromString)(number);
});

const gate = Command.make(
  "merge-gate",
  {
    pr: Argument.Int("pr"),
    sha: Argument.String("sha"),
    tolerate: Flag.String("tolerate").pipe(Flag.atMost(16)),
    dryRun: Flag.Boolean("dry-run").pipe(Flag.withDefault(false)),
    relaxed: Flag.Boolean("relaxed").pipe(Flag.withDefault(false)),
    forceWindow: Flag.Boolean("force-window").pipe(Flag.withDefault(false)),
  },
  Effect.fnUntraced(function* ({ pr, sha, tolerate, dryRun, relaxed, forceWindow }) {
    if (relaxed || forceWindow)
      return yield* refuse("Use beep pr merge after checks pass and the review window closes.");
    const rest = yield* GithubRest;
    const pull = yield* rest.pullRequest(pr).pipe(orRefuse(`#${pr}:`));
    if (O.isSome(pull.stack) || pull.baseRef !== "main") return yield* refuse(stacks);
    if (Str.length(sha) < 10 || !Str.startsWith(sha)(pull.headSha)) {
      return yield* refuse(`#${pr} is at ${pull.headSha}, not at ${sha}.`);
    }
    return yield* runPr([
      "merge",
      String(pr),
      "--head",
      pull.headSha,
      ...repeated("--allow-red", tolerate),
      ...(dryRun ? ["--dry-run"] : []),
    ]);
  })
).pipe(Command.provide(() => layerPrGithub(process.cwd())));

const merge = Command.make(
  "merge",
  {},
  Effect.fnUntraced(function* () {
    const git = yield* Git;
    const number = yield* numberOfBranch();
    const head = yield* git.revParse(process.cwd(), "HEAD");
    return yield* runPr(["merge", String(number), "--head", head]);
  })
);
const ready = Command.make(
  "ready",
  { inherited: Flag.String("inherited").pipe(Flag.atMost(16)) },
  Effect.fnUntraced(function* ({ inherited }) {
    const number = yield* numberOfBranch();
    return yield* runPr(["ready", String(number), ...repeated("--inherited", inherited)]);
  })
);
const reply = Command.make(
  "reply",
  { packetDir: Flag.String("packet-dir").pipe(Flag.withDefault(".beep/yeet")) },
  Effect.fnUntraced(function* ({ packetDir }) {
    const git = yield* Git;
    const path = yield* Path.Path;
    const root = yield* git.repoRoot(process.cwd());
    return yield* runPr(["reply", "--from", path.resolve(root, packetDir, "reply-drafts.json")]);
  })
);
const open = Command.make(
  "open",
  {
    title: Flag.String("title").pipe(Flag.withDefault("")),
    body: Flag.String("body-file").pipe(Flag.withDefault("")),
    stack: Flag.String("stack-on").pipe(Flag.optional),
  },
  Effect.fnUntraced(function* ({ title, body, stack }) {
    if (O.isSome(stack)) return yield* refuse(stacks);
    if (Str.isEmpty(title) || Str.isEmpty(body))
      return yield* refuse("Use beep pr open --title <title> --body-file <file>.");
    return yield* runPr(["open", "--title", title, "--body-file", body]);
  })
);

/**
 * Forward the five old names to the pull request commands.
 *
 * **Example** (Read the command name)
 *
 * ```ts
 * import { yeetCommand } from "@beep/repo-cli/commands/Yeet"
 * console.log(yeetCommand.name)
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const yeetCommand = Command.make("yeet", { words: Argument.String("command").pipe(Argument.variadic()) }, () =>
  Effect.fail(refuse("Use beep push to publish commits and beep pr to manage pull requests."))
).pipe(
  Command.withDescription("The old pull request commands. `beep push` and `beep pr` replace them"),
  Command.withSubcommands([gate, merge, ready, reply, open])
);
