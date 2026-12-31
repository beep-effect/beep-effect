import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as Command from "effect/cli/Command"

import type { ScriptResult } from "@beep/commands/ScriptedSpawner"
import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner"
import { openCommand } from "@beep/repo-cli/commands/Pr/Open.command"
import { OPEN_FOOTER } from "@beep/repo-cli/commands/Pr/internal/BodyFooter"
import { findRepoRoot } from "@beep/repo-utils/Root"

import { NodeTestLayer } from "./support/CommandTest.ts"
import { bodyFile, printedLines, stdinOf, writesOf } from "./support/PrCommandTest.ts"
import { git } from "./support/YeetHeadMove.ts"

const HEAD = Str.repeat(40)("a")
const OLD = Str.repeat(40)("b")
const REF = "refs/heads/feat/x"
const ADDRESS = "https://github.com/beep-effect/beep-effect/pull/7"

const BRANCH = "git branch --show-current"
const COMMITLINT = "bunx commitlint --verbose"
const READ_REMOTE = `git ls-remote origin ${REF}`
const FETCH = "git fetch origin refs/heads/main:refs/remotes/origin/main"
const MERGE = `git merge-tree --write-tree -z --name-only --end-of-options origin/main ${HEAD}`
const CREATE = "gh pr create --base main --head feat/x --title feat: add x --body-file -"

const encodeComparison = S.encodeEffect(S.fromJsonString(S.Unknown))
const WORKFLOW =
  "gh api repos/beep-effect/beep-effect/contents/.github/workflows/queue-owner-hold.yml?ref=main --jq .sha"
const LAB_WORKFLOW = "9f4ce7299f0a4f31f832c93424f37486024cdb15"
const HOLD_FILE = { status: "added", filename: ".github/workflows/queue-owner-hold.yml", sha: LAB_WORKFLOW }
const COMPARE = "gh api repos/beep-effect/beep-effect/compare/queue-lab...queue-lab-entry-proof"
const LAB_CREATE =
  "gh pr create --repo beep-effect/beep-effect --base queue-lab --head queue-lab-entry-proof --title feat: add x --body-file -"
const LAB_FLAGS = ["--title", "feat: add x", "--queue-lab-entry", "proof"]
const FILE = { status: "added", filename: ".queue-lab/entries/proof.txt" }
const LAB = {
  status: "ahead",
  ahead_by: 1,
  behind_by: 0,
  commits: [{ sha: HEAD, parents: [{ sha: OLD }] }],
  files: [HOLD_FILE, FILE]
}

const HELD = `${CREATE} --label owner-merge-hold`

type Answers = Readonly<Record<string, ScriptResult.Encoded>>

const ACCEPTING: Answers = {
  [WORKFLOW]: { stdout: LAB_WORKFLOW },
  [BRANCH]: { stdout: "feat/x\n" },
  "git rev-parse --show-toplevel": { stdout: "/work/repo\n" },
  [COMMITLINT]: {},
  "git rev-parse --verify HEAD": { stdout: `${HEAD}\n` },
  [READ_REMOTE]: { stdout: `${HEAD}\t${REF}\n` },
  [FETCH]: {},
  [MERGE]: { stdout: `${OLD}\0` },
  [CREATE]: { stdout: `${ADDRESS}\n` },
  [HELD]: { stdout: `${ADDRESS}\n` }
}

const programsWith = (answers: Answers) => {
  const script: Answers = { ...ACCEPTING, ...answers }
  return ScriptedSpawner.make((command, args) => script[A.join([command, ...args], " ")] ?? { exit: 1 })
}

const runOpen = Command.runWith(openCommand, { version: "test" })

const open = Effect.fnUntraced(function* (spawner: ScriptedSpawner, text: string, flags: ReadonlyArray<string>) {
  const file = yield* bodyFile(text)
  return yield* runOpen(["--body-file", file, ...flags]).pipe(printedLines(spawner))
})

const OPENED: ReadonlyArray<{
  readonly when: string
  readonly text: string
  readonly flags: ReadonlyArray<string>
  readonly writes: ReadonlyArray<string>
}> = [
  { when: "every check passes", text: "Adds x.\n", flags: ["--title", "feat: add x"], writes: [CREATE] },
  { when: "the title has blanks around it", text: "Adds x.", flags: ["--title", " feat: add x "], writes: [CREATE] },
  {
    when: "the file has a footer already",
    text: `Adds x.\n\n${OPEN_FOOTER}\n`,
    flags: ["--title", "feat: add x"],
    writes: [CREATE]
  },
  {
    when: "it is given --hold",
    text: "Adds x.\n",
    flags: ["--title", "feat: add x", "--hold"],
    writes: [HELD]
  }
]

const REFUSED: ReadonlyArray<{ readonly when: string; readonly answers: Answers; readonly says: string }> = [
  { when: "main is checked out", answers: { [BRANCH]: { stdout: "main\n" } }, says: "main changes only through" },
  { when: "HEAD is detached", answers: { [BRANCH]: {} }, says: "HEAD is detached" },
  {
    when: "commitlint refuses the title",
    answers: { [COMMITLINT]: { exit: 1, stdout: "type may not be empty [type-empty]\n" } },
    says: "[type-empty]"
  },
  { when: "origin does not have the branch", answers: { [READ_REMOTE]: {} }, says: "bun run beep push" },
  {
    when: "origin has another commit on the branch",
    answers: { [READ_REMOTE]: { stdout: `${OLD}\t${REF}\n` } },
    says: `origin does not show ${HEAD} on feat/x`
  },
  {
    when: "only a longer name on origin has the commit",
    answers: { [READ_REMOTE]: { stdout: `${HEAD}\trefs/heads/old/${REF}\n` } },
    says: "bun run beep push"
  },
  {
    when: "main cannot be fetched",
    answers: { [FETCH]: { exit: 128, stderr: "fatal: unable to access origin\n" } },
    says: "unable to access origin"
  },
  {
    when: "the branch conflicts with main",
    answers: { [MERGE]: { exit: 1, stdout: `${OLD}\0src/a.ts\0src/b.ts\0\0` } },
    says: "feat/x conflicts with origin/main. Merge origin/main and push again:\nsrc/a.ts\nsrc/b.ts"
  }
]

it.layer(NodeTestLayer, { timeout: "60 seconds" })("beep pr open", (it) => {
  it.effect("pins the exact withdrawal workflow shipped in the checkout", () =>
    Effect.gen(function* () {
      const root = yield* findRepoRoot()
      const blob = yield* git(root, ["hash-object", "--", HOLD_FILE.filename])
      expect(blob).toBe(LAB_WORKFLOW)
    })
  )

  it.effect(
    "opens a remote marker on queue-lab without checking out its history",
    Effect.fnUntraced(function* () {
      const stdout = yield* encodeComparison(LAB)
      const spawner = programsWith({ [COMPARE]: { stdout }, [LAB_CREATE]: { stdout: ADDRESS } })
      const lines = yield* open(spawner, "Adds x.", LAB_FLAGS)
      expect(lines).toEqual([ADDRESS])
      expect(writesOf(spawner)).toEqual([WORKFLOW, COMPARE, LAB_CREATE])
      const create = A.findFirst(spawner.spawns, (spawn) => spawn.args[0] === "pr")
      const body = yield* stdinOf(O.getOrThrow(create))
      expect(body).toBe(`Adds x.\n\n${OPEN_FOOTER}`)
    })
  )

  it.effect("refuses matching main and marker workflows that only withdraw from main", () =>
    Effect.gen(function* () {
      const sha = "56f78721f9d7c8a8540963bfaeb5b45358bbb66a"
      const stdout = yield* encodeComparison({ ...LAB, files: [{ ...HOLD_FILE, sha }, FILE] })
      const spawner = programsWith({ [WORKFLOW]: { stdout: sha }, [COMPARE]: { stdout } })
      const failure = yield* Effect.flip(open(spawner, "Adds x.", LAB_FLAGS))
      expect(failure.message).toContain("reviewed queue-lab withdrawal workflow")
      expect(writesOf(spawner)).toEqual([WORKFLOW])
    })
  )

  it.effect.each([
    { behind_by: 1 },
    { ahead_by: 2 },
    { commits: [{ sha: HEAD, parents: [{ sha: OLD }, { sha: HEAD }] }] },
    { files: [FILE] },
    { files: [FILE, { ...HOLD_FILE, sha: HEAD }] },
    { files: [FILE, HOLD_FILE, FILE] },
    { files: [HOLD_FILE, { ...FILE, status: "modified" }] },
    { files: [HOLD_FILE, { ...FILE, filename: ".queue-lab/entries/other.txt" }] },
    { files: [FILE, { ...FILE, filename: ".github/workflows/queue-lab.yml" }] }
  ])("rejects a lab comparison outside the marker contract %j", (change) =>
    Effect.gen(function* () {
      const stdout = yield* encodeComparison({ ...LAB, ...change })
      const spawner = programsWith({ [COMPARE]: { stdout } })
      const failure = yield* Effect.flip(open(spawner, "Adds x.", LAB_FLAGS))
      expect(failure.message).toContain("must add only its marker")
      expect(writesOf(spawner)).toEqual([WORKFLOW, COMPARE])
    })
  )

  it.effect.each(OPENED)("opens one pull request when $when", ({ flags, text, writes }) =>
    Effect.gen(function* () {
      const spawner = programsWith({})
      const lines = yield* open(spawner, text, flags)
      expect(lines).toEqual([ADDRESS])
      expect(writesOf(spawner)).toEqual(writes)
      const [create] = A.filter(spawner.spawns, (spawn) => spawn.command === "gh")
      const body = yield* stdinOf(create)
      expect(body).toBe(`Adds x.\n\n${OPEN_FOOTER}`)
    })
  )

  it.effect(
    "gives commitlint the title of the squash commit at the root of the repository",
    Effect.fnUntraced(function* () {
      const spawner = programsWith({})
      yield* open(spawner, "Adds x.\n", ["--title", "feat: add x"])
      const [commitlint] = A.filter(spawner.spawns, (spawn) => spawn.command === "bunx")
      expect(commitlint?.cwd).toBe("/work/repo")
      const title = yield* stdinOf(commitlint)
      expect(title).toBe("feat: add x (#99999)\n")
    })
  )

  it.effect.each(REFUSED)("opens nothing when $when", ({ answers, says }) =>
    Effect.gen(function* () {
      const spawner = programsWith(answers)
      const refusal = yield* Effect.flip(open(spawner, "Adds x.\n", ["--title", "feat: add x"]))
      expect(refusal.message).toContain(says)
      expect(writesOf(spawner)).toEqual([])
    })
  )

  it.effect(
    "says how to add the hold when a held open fails",
    Effect.fnUntraced(function* () {
      const spawner = programsWith({ [HELD]: { exit: 1, stderr: "pull request update failed: HTTP 502\n" } })
      const failure = yield* Effect.flip(open(spawner, "Adds x.\n", ["--title", "feat: add x", "--hold"]))
      expect(failure.message).toContain("pull request update failed: HTTP 502")
      expect(failure.message).toContain("gh pr edit feat/x --add-label owner-merge-hold")
      expect(writesOf(spawner)).toEqual([HELD])
    })
  )

  it.effect(
    "says only what gh said when it fails without a hold",
    Effect.fnUntraced(function* () {
      const spawner = programsWith({ [CREATE]: { exit: 1, stderr: "pull request create failed: HTTP 502\n" } })
      const failure = yield* Effect.flip(open(spawner, "Adds x.\n", ["--title", "feat: add x"]))
      expect(failure.message).toContain("pull request create failed: HTTP 502")
      expect(failure.message).not.toContain("owner-merge-hold")
    })
  )

  it.effect.each(["", "  ", "feat: add x\nand y", "Merge branch 'main' into feat/x", "Merge pull request #7 from a/b"])(
    "runs no program at all with the title %j",
    (title) =>
      Effect.gen(function* () {
        const spawner = programsWith({})
        const refusal = yield* Effect.flip(open(spawner, "Adds x.\n", ["--title", title]))
        expect(refusal).toMatchObject({ _tag: "ShowHelp", errors: [{ option: "title" }] })
        expect(spawner.spawns).toEqual([])
      })
  )
})
