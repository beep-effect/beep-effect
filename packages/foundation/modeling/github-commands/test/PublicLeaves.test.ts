import * as NodeServices from "@effect/platform-node/NodeServices"
import { describe, expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as R from "effect/Record"
import * as S from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Str from "effect/String"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"

import * as CommandNeutralizerLeaf from "@beep/github-commands/CommandNeutralizer"
import * as WorkflowCommandLeaf from "@beep/github-commands/WorkflowCommand"

import { LEAF_EXPORTS } from "./helpers/LeafImportRewrite.ts"

const FIXTURE_TYPECHECK_TIMEOUT = 300_000

const ExportMap = S.Record(S.String, S.NullOr(S.String))

const Manifest = S.Struct({
  exports: ExportMap,
  publishConfig: S.Struct({ exports: ExportMap })
})

const decodeManifest = S.decodeUnknownEffect(S.fromJsonString(Manifest))

class LeafLoadError extends S.TaggedError<LeafLoadError, { readonly brand: unique symbol }>()("LeafLoadError", {
  specifier: S.String,
  message: S.String
}) {}

const roots = Effect.gen(function* () {
  const path = yield* Path.Path
  return {
    packageRoot: path.resolve(import.meta.dirname, ".."),
    repoRoot: path.resolve(import.meta.dirname, "../../../../..")
  }
})

const manifest = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { packageRoot } = yield* roots
  const text = yield* fs.readFileString(path.join(packageRoot, "package.json"))
  return yield* decodeManifest(text)
})

const typecheckFixture = Effect.fn("PublicLeaves.typecheckFixture")(function* (tsconfig: string) {
  const path = yield* Path.Path
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const { packageRoot, repoRoot: cwd } = yield* roots
  const project = path.relative(cwd, path.join(packageRoot, "test/fixtures", tsconfig))
  const child = yield* spawner.spawn(
    ChildProcess.make(path.join(cwd, "node_modules/.bin/tsc"), ["--pretty", "false", "--noEmit", "-p", project], {
      cwd,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe"
    })
  )
  const [exitCode, stdout, stderr] = yield* Effect.all(
    [
      child.exitCode,
      Stream.mkString(Stream.decodeText(child.stdout)),
      Stream.mkString(Stream.decodeText(child.stderr))
    ],
    { concurrency: "unbounded" }
  )
  return {
    exitCode,
    diagnostics: A.filter(A.map(Str.split(stdout, "\n"), Str.trimEnd), Str.isNonEmpty),
    stderr
  }
}, Effect.scoped)

const loadSpecifier = (specifier: string) =>
  Effect.match(
    Effect.tryPromise({
      try: (): Promise<unknown> => import(specifier),
      catch: (cause) => LeafLoadError.make({ specifier, message: String(cause) })
    }),
    {
      onFailure: ({ message }) => ({ specifier, loaded: false, message }),
      onSuccess: () => ({ specifier, loaded: true, message: "" })
    }
  )

describe("@beep/github-commands public leaves", () => {
  it.layer(NodeServices.layer)((it) => {
    it.effect("declares the two leaves and closes the root, the wildcard and internal/*", () =>
      Effect.gen(function* () {
        const { exports, publishConfig } = yield* manifest
        expect(exports).toStrictEqual({
          "./CommandNeutralizer": "./src/CommandNeutralizer.ts",
          "./WorkflowCommand": "./src/WorkflowCommand.ts",
          "./internal/*": null,
          "./package.json": "./package.json"
        })
        expect(publishConfig.exports).toStrictEqual({
          "./CommandNeutralizer": "./dist/CommandNeutralizer.js",
          "./WorkflowCommand": "./dist/WorkflowCommand.js",
          "./internal/*": null,
          "./package.json": "./package.json"
        })
      })
    )

    it.effect("maps every runtime leaf export, and nothing else, in the import rewrite table", () =>
      Effect.gen(function* () {
        const { exports } = yield* manifest
        expect(
          A.sort(
            A.map(
              A.filter(R.keys(exports), (key) => !Str.startsWith("./internal/")(key) && key !== "./package.json"),
              (key) => `@beep/github-commands${Str.slice(1)(key)}`
            ),
            Str.Order
          )
        ).toStrictEqual(A.sort(R.keys(LEAF_EXPORTS), Str.Order))
        expect({
          "@beep/github-commands/CommandNeutralizer": A.sort(R.keys(CommandNeutralizerLeaf), Str.Order),
          "@beep/github-commands/WorkflowCommand": A.sort(R.keys(WorkflowCommandLeaf), Str.Order)
        }).toStrictEqual(LEAF_EXPORTS)
      })
    )

    it.effect("fails to load the obsolete root and every internal path at runtime", () =>
      Effect.gen(function* () {
        const outcomes = yield* Effect.forEach(
          [
            "@beep/github-commands",
            "@beep/github-commands/internal/GithubCommandsId",
            "@beep/github-commands/internal/GithubCommandsId.ts"
          ],
          loadSpecifier,
          { concurrency: 1 }
        )
        expect(
          A.map(outcomes, ({ specifier, loaded, message }) => ({
            specifier,
            loaded,
            closedByExports: Str.includes(`"${Str.replace("@beep/github-commands", ".")(specifier)}" is not exported`)(
              message
            )
          }))
        ).toStrictEqual([
          { specifier: "@beep/github-commands", loaded: false, closedByExports: true },
          { specifier: "@beep/github-commands/internal/GithubCommandsId", loaded: false, closedByExports: true },
          { specifier: "@beep/github-commands/internal/GithubCommandsId.ts", loaded: false, closedByExports: true }
        ])
      })
    )

    it.effect(
      "type-checks a consumer that imports both leaves",
      () =>
        Effect.gen(function* () {
          const result = yield* typecheckFixture("tsconfig.leaves.json")
          expect(result).toStrictEqual({ exitCode: 0, diagnostics: [], stderr: "" })
        }),
      { timeout: FIXTURE_TYPECHECK_TIMEOUT }
    )

    it.effect(
      "rejects the obsolete root and internal specifiers in a type-checked consumer",
      () =>
        Effect.gen(function* () {
          const result = yield* typecheckFixture("tsconfig.root.json")
          expect(result).toStrictEqual({
            exitCode: 2,
            diagnostics: [
              "packages/foundation/modeling/github-commands/test/fixtures/root-import.ts(1,36): error TS2307: Cannot find module '@beep/github-commands' or its corresponding type declarations.",
              "packages/foundation/modeling/github-commands/test/fixtures/root-import.ts(2,35): error TS2307: Cannot find module '@beep/github-commands/internal/GithubCommandsId' or its corresponding type declarations."
            ],
            stderr: ""
          })
        }),
      { timeout: FIXTURE_TYPECHECK_TIMEOUT }
    )
  })
})
