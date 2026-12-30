import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Stream from "effect/Stream"
import * as Str from "effect/String"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"

import { CodegenFormatError } from "../CodegenKit.errors.ts"

interface Formatter {
  readonly content: (source: string, outputPath: string) => Effect.Effect<string, CodegenFormatError>
  readonly unifiedDiff: (currentPath: string, generated: string) => Effect.Effect<string, CodegenFormatError>
}

const formatFailure = (message: string, cause: unknown): CodegenFormatError =>
  CodegenFormatError.make({ message, cause })

// decision: formatter-reads-no-vcs-ignore-files
/**
 * Build a formatter that uses the repository configuration for the given
 * output path, even when Git ignores the file.
 *
 * @category constructors
 */
export const makeFormatter = Effect.fn("CodegenKit.makeFormatter")(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const oxfmt = path.join(import.meta.dirname, "..", "..", "..", "..", "..", "..", "node_modules", ".bin", "oxfmt")
  const repositoryRoot = path.resolve(import.meta.dirname, "..", "..", "..", "..", "..", "..")

  const content = Effect.fn("CodegenKit.formatContent")(function* (source: string, outputPath: string) {
    const [formatted, exitCode] = yield* Effect.scoped(
      Effect.gen(function* () {
        const handle = yield* spawner.spawn(
          ChildProcess.make(
            oxfmt,
            ["--no-ignore=vcs", "--config", path.join(repositoryRoot, ".oxfmtrc.json"), "--stdin-filepath", outputPath],
            {
              stdin: Stream.make(source).pipe(Stream.encodeText),
              stdout: "pipe",
              stderr: "inherit"
            }
          )
        )
        return yield* Effect.all([handle.stdout.pipe(Stream.decodeText, Stream.mkString), handle.exitCode], {
          concurrency: 2
        })
      })
    ).pipe(Effect.mapError((cause) => formatFailure(`Oxfmt could not format ${outputPath}`, cause)))
    if (exitCode !== 0) {
      return yield* formatFailure(
        `Oxfmt failed for ${outputPath} with exit code ${exitCode}`,
        `Oxfmt exit code ${exitCode}`
      )
    }
    if (Str.isEmpty(formatted)) {
      return yield* formatFailure(`Oxfmt returned empty output for ${outputPath}`, "Oxfmt returned empty output")
    }
    return formatted
  })

  const unifiedDiff = Effect.fn("CodegenKit.unifiedDiff")(function* (currentPath: string, generated: string) {
    return yield* Effect.scoped(
      Effect.gen(function* () {
        const temporaryPath = yield* fs
          .makeTempFileScoped({
            prefix: ".codegen-kit-diff-",
            suffix: ".generated.ts"
          })
          .pipe(Effect.mapError((cause) => formatFailure(`Could not stage unified diff for ${currentPath}`, cause)))
        yield* fs
          .writeFileString(temporaryPath, generated)
          .pipe(Effect.mapError((cause) => formatFailure(`Could not write unified diff for ${currentPath}`, cause)))
        const exists = yield* fs
          .exists(currentPath)
          .pipe(Effect.mapError((cause) => formatFailure(`Could not inspect ${currentPath} for a unified diff`, cause)))
        return yield* spawner
          .string(
            ChildProcess.make(
              "diff",
              ["-u", "--label", currentPath, "--label", "generated", exists ? currentPath : "/dev/null", temporaryPath],
              { stdin: "ignore", stdout: "pipe", stderr: "inherit" }
            )
          )
          .pipe(Effect.mapError((cause) => formatFailure(`Could not render unified diff for ${currentPath}`, cause)))
      })
    )
  })

  return { content, unifiedDiff } satisfies Formatter
})
