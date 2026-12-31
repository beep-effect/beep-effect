import { NodeCrypto, NodeServices } from "@effect/platform-node"
import { expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Runtime from "effect/Runtime"
import * as S from "effect/Schema"
import * as Command from "effect/cli/Command"

import { vi } from "vitest"

import { CorpusCommandError, corpusRestoreCommand } from "@beep/corpus-restore"
import { corpusRestoreMain } from "@beep/corpus-restore/CorpusRestore.main"
import { streamConsole } from "@beep/repo-cli-kit/cli/Stdout"

const platform = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)
const runCorpusRestore = Command.runWith(corpusRestoreCommand, { version: "0.0.0" })
const isCorpusCommandError = S.is(CorpusCommandError)

const ceilings = ["--max-total-elapsed-millis", "1000", "--max-total-output-bytes", "1024"]
const placeholder = "<placeholder>"
const refusals: ReadonlyArray<{
  readonly command: string
  readonly flags: ReadonlyArray<string>
  readonly message: string
}> = [
  {
    command: "restore-preserve",
    flags: [
      "--absent-recycle-tree",
      "/synthetic/absent",
      "--capacity-ceiling-bytes",
      "1024",
      "--collector-manifest",
      placeholder,
      "--minimum-free-after-bytes",
      "0",
      "--root-archive",
      placeholder,
      "--source-root",
      "."
    ],
    message: "Invalid restoration preservation options."
  },
  { command: "restore-verify", flags: [], message: "Invalid restoration verification options." },
  { command: "restore-accept", flags: [], message: "Invalid restoration acceptance options." },
  {
    command: "restore-mail",
    flags: [
      ...ceilings,
      "--expected-stores",
      "1",
      "--max-amplification-ratio",
      "10",
      "--max-elapsed-millis",
      "1000",
      "--tika-jar",
      placeholder
    ],
    message: "Invalid restoration mail options."
  },
  { command: "restore-recycle", flags: ceilings, message: "Invalid restoration recycle options." },
  {
    command: "restore-legacy-word",
    flags: [
      ...ceilings,
      "--converter",
      "/synthetic/converter",
      "--expected-converter-version",
      "LibreOffice synthetic 1.0",
      "--max-elapsed-millis",
      "1000",
      "--max-visual-rmse",
      "0",
      "--tika-jar",
      placeholder
    ],
    message: "Invalid restoration legacy-Word options."
  }
]

const makeEmptyCorpus = Effect.fn("CorpusRestoreCommandTest.makeEmptyCorpus")(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "corpus-restore-command-test-" })
  const corpusRoot = path.join(root, "corpus")
  const existingFile = path.join(root, "existing-file")
  yield* fs.makeDirectory(corpusRoot)
  yield* fs.writeFileString(existingFile, "synthetic")
  return { corpusRoot, existingFile }
})

it.layer(platform)("corpus restore command options", (it) => {
  it.effect.each(refusals)("$command refuses a run label that leaves the corpus root", ({ command, flags, message }) =>
    Effect.gen(function* () {
      const { corpusRoot, existingFile } = yield* makeEmptyCorpus()
      const error = yield* runCorpusRestore([
        command,
        "--corpus-root",
        corpusRoot,
        "--run-label",
        "../escape",
        ...A.map(flags, (flag) => (flag === placeholder ? existingFile : flag))
      ]).pipe(Effect.flip)

      expect(isCorpusCommandError(error)).toBe(true)
      expect(error.message).toBe(message)
    })
  )

  it.effect("the main effect fails when the command refuses to run", () =>
    Effect.gen(function* () {
      const { corpusRoot } = yield* makeEmptyCorpus()
      const error = yield* corpusRestoreMain({
        argv: ["restore-verify", "--corpus-root", corpusRoot, "--run-label", "synthetic-restoration"],
        platform
      }).pipe(Effect.flip)

      expect(Runtime.getErrorExitCode(error)).toBe(1)
    })
  )
})

it.effect("reports a platform failure before starting a command", () =>
  Effect.gen(function* () {
    const error = yield* corpusRestoreMain({
      argv: ["--help"],
      platform: Layer.effectContext(Effect.fail("unavailable"))
    }).pipe(Effect.flip)
    expect(error.message).toBe("Restore platform failed")
    expect(Runtime.getErrorExitCode(error)).toBe(1)
  })
)

it.effect("preserves empty and interrupted platform causes after reporting", () =>
  Effect.gen(function* () {
    const report = vi.spyOn(streamConsole, "error").mockImplementation(() => undefined)
    try {
      for (const [cause, message] of [
        [Cause.empty, "Empty cause"],
        [Cause.interrupt(), "All fibers interrupted without error"]
      ] as const) {
        report.mockClear()
        const exit = yield* corpusRestoreMain({
          argv: ["--help"],
          platform: Layer.effectContext(Effect.failCause(cause))
        }).pipe(Effect.exit)
        expect(exit).toEqual(Exit.failCause(cause))
        expect(report.mock.calls).toEqual([[message]])
      }
    } finally {
      report.mockRestore()
    }
  })
)
