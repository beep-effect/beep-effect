/**
 * The command that opens a pull request for the checked-out branch.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Console from "effect/Console"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as ChildProcess from "effect/process/ChildProcess"

import { Run } from "@beep/commands/Run"
import { Git, GitOptions } from "@beep/git/Git"

import { checkedOutBranch, remoteShows } from "./Checkout.ts"
import { gh } from "./Gh.ts"
import { PrError } from "./Pr.errors.ts"
import { OPEN_FOOTER, withFooterOf } from "./internal/BodyFooter.ts"
import { MERGE_GATE_OWNER_HOLD_LABEL } from "./internal/MergeDecision.ts"
import { labEntryFlag, labSource } from "./internal/QueueLab.ts"

const ONE_LINE_AND_NO_MERGE =
  /^(?!Merge (?:branch(?:es)? |remote-tracking branch |pull request #|commit |tag ))[^\r\n]+$/u

const mainSource = Effect.fnUntraced(function* (cwd: string) {
  const git = yield* Git
  const branch = yield* checkedOutBranch(cwd)
  const ref = `refs/heads/${branch}`
  const head = yield* git.revParse(cwd, "HEAD")
  if (!(yield* remoteShows(cwd, "origin", ref, head))) {
    return yield* PrError.make({
      message: `origin does not show ${head} on ${branch}. Push the branch first: bun run beep push`
    })
  }
  yield* git.fetch(cwd, { ref: "refs/heads/main:refs/remotes/origin/main" })
  const merge = yield* git.mergeTree(cwd, "origin/main", head)
  if (merge._tag === "conflicted") {
    return yield* PrError.make({
      message: `${branch} conflicts with origin/main. Merge origin/main and push again:\n${A.join(merge.paths, "\n")}`
    })
  }
  return { branch, target: ["--base", "main"] }
})

const openPullRequest = Effect.fn("Pr.openPullRequest")(function* (
  cwd: string,
  title: string,
  text: string,
  hold: boolean,
  labEntry: O.Option<string>
) {
  const git = yield* Git
  const root = yield* git.repoRoot(cwd)
  const squashTitle = Stream.make(`${title} (#99999)\n`).pipe(Stream.encodeText)
  yield* Run.text(ChildProcess.make("bunx", ["commitlint", "--verbose"], { cwd: root, stdin: squashTitle }), {
    timeout: "2 minutes"
  })
  const { branch, target } = yield* O.match(labEntry, {
    onNone: () => mainSource(cwd),
    onSome: (entry) => labSource(cwd, entry)
  })
  const held = hold ? ["--label", MERGE_GATE_OWNER_HOLD_LABEL] : []
  const create = gh(
    cwd,
    ["pr", "create", ...target, "--head", branch, "--title", title, "--body-file", "-", ...held],
    withFooterOf(OPEN_FOOTER)(text)
  )
  if (!hold) return yield* Effect.flatMap(create, Console.log)
  const address = yield* create.pipe(
    Effect.mapError(({ message }) =>
      PrError.make({
        message: `${message}\nIf the pull request was opened, it may have no hold. Run: gh pr edit ${branch} --add-label ${MERGE_GATE_OWNER_HOLD_LABEL}`
      })
    )
  )
  return yield* Console.log(address)
})

/**
 * Opens a pull request that is ready for review, from the checked-out branch to `main`.
 *
 * **Details**
 *
 * It prints the address of the pull request. The title must pass commitlint as
 * the title of a squash commit, the branch must be on origin at the local head,
 * and it must merge with `main` without a conflict. The body is the file and a
 * provenance footer. `--hold` adds the label `owner-merge-hold`, so that only the owner lets it
 * merge. With `--queue-lab-entry <id>`, the remote branch `queue-lab-entry-<id>` must add
 * only `.queue-lab/entries/<id>.txt` and the withdrawal workflow from `main` to `queue-lab`.
 * The CLI stays in the trusted checkout.
 *
 * **Gotchas**
 *
 * `--hold` never goes through a draft. A draft that is marked ready at once starts two runs of
 * Check, and GitHub may start the run of the draft last. That run cancels the other one, skips the
 * heavy lanes and leaves `Gate` red.
 *
 * **Example** (Read the command name)
 *
 * ```ts import.meta.vitest name="Read the command name"
 * import { openCommand } from "@beep/repo-cli/commands/Pr/Open.command"
 *
 * openCommand.name // => "open"
 * ```
 *
 * @category cli-commands
 */
export const openCommand = Command.make(
  "open",
  {
    hold: Flag.Boolean("hold").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Let nobody merge it before the owner agrees")
    ),
    labEntry: labEntryFlag,
    text: Flag.FileText("body-file").pipe(Flag.withDescription("The Markdown file with the body")),
    title: Flag.String("title").pipe(
      Flag.withSchema(
        S.Trim.check(
          S.isPattern(ONE_LINE_AND_NO_MERGE, { message: "The title must be one line and no git merge subject" })
        )
      ),
      Flag.withDescription("The title, which becomes the subject of the squash commit")
    )
  },
  ({ hold, labEntry, text, title }) =>
    openPullRequest(process.cwd(), title, text, hold, labEntry).pipe(
      Effect.provideServiceEffect(Git, Git.makeWith(GitOptions.make({ timeout: Duration.minutes(2) })))
    )
).pipe(Command.withDescription("Open a pull request that is ready for review, from the pushed branch to main."))
