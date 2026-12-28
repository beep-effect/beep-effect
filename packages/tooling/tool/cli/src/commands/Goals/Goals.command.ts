/**
 * `beep goals done <slug>`: whether a goal is finished, read from `main` and from GitHub.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { printLines } from "@beep/repo-cli-kit/cli/Printer";
import * as A from "effect/Array";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Str from "effect/String";
import { GithubRest } from "../../internal/github/GithubRest.ts";
import { layerPrGithub, orRefuse } from "../Pr/internal/MergeRead.ts";
import { goalFilesLeft, HELD_GOALS } from "./GoalFile.ts";
import type { GithubPullRequestRecord } from "../../internal/github/GithubRest.ts";

const openPullRequestsOf = Effect.fn("Goals.openPullRequestsOf")(function* (slug: string) {
  const rest = yield* GithubRest;
  const pulls = yield* rest.openPullRequests.pipe(orRefuse("The open pull requests could not be read:"));
  const belongs = Effect.fnUntraced(function* ({ body, headRef, number, title }: GithubPullRequestRecord) {
    if (A.some([title, body, headRef], Str.includes(slug))) return true;
    const files = yield* rest.pullRequestFiles(number).pipe(orRefuse(`The files of #${number} could not be read:`));
    return A.some(files, Str.startsWith(`goals/${slug}/`));
  });
  const own = yield* Effect.filter(pulls, belongs, { concurrency: 4 });
  return A.map(own, ({ number, title }) => `#${number} is still open: ${title}`);
});

const goalLeft = Effect.fn("Goals.goalLeft")(function* (cwd: string, slug: string) {
  if (A.contains(HELD_GOALS, slug)) return ["it is held until the merged deadlines goal replaces it"];
  const git = yield* Git;
  yield* git.fetch(cwd, { ref: "main" });
  const spec = yield* git.show(cwd, "origin/main", `goals/${slug}/SPEC.md`);
  if (O.isNone(spec)) return [`main has no goals/${slug}/SPEC.md`];
  const plan = yield* git.show(cwd, "origin/main", `goals/${slug}/PLAN.md`);
  const pulls = yield* openPullRequestsOf(slug);
  return [...goalFilesLeft({ spec: spec.value, plan }), ...pulls];
});

const doneCommand = Command.make(
  "done",
  { slug: Argument.String("slug").pipe(Argument.withDescription("The goal's folder name under goals/")) },
  Effect.fn("Goals.done")(function* ({ slug }) {
    const left = yield* goalLeft(process.cwd(), slug);
    if (A.isReadonlyArrayNonEmpty(left)) {
      yield* printLines(A.map(left, (line) => `goals/${slug}: ${line}`));
      return yield* failWithReportedExit(`beep goals done: goals/${slug} is not finished.`);
    }
    return yield* printLines([`goals/${slug} is finished on main. Delete its folder and its row in docs/ROADMAP.md.`]);
  })
).pipe(
  Command.withDescription(
    "Refuse a goal that main does not show as finished, or that an open pull request still names or touches"
  ),
  Command.provide(() => layerPrGithub(process.cwd()))
);

/**
 * The `beep goals` group.
 *
 * **Example** (Read the subcommands)
 *
 * ```ts import.meta.vitest name="Read the subcommands"
 * import { goalsCommand } from "@beep/repo-cli/commands/Goals"
 * import * as A from "effect/Array"
 *
 * A.flatMap(goalsCommand.subcommands, (group) => A.map(group.commands, (command) => command.name)) // => ["done"]
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const goalsCommand = Command.make("goals", {}, () =>
  printLines([
    "A goal is a folder: goals/<slug>/ with SPEC.md, PLAN.md, decisions/ and history/ (goals/README.md).",
    "Write a decision by hand: goals/<slug>/decisions/<YYYY-MM-DD>-<topic>.md. `bun run beep decisions check` reads it.",
    "- bun run beep goals done <slug>",
  ])
).pipe(Command.withDescription("Whether a goal is finished on main"), Command.withSubcommands([doneCommand]));
