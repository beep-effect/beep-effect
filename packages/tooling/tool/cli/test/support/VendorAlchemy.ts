import { expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import { flow, identity } from "effect/Function"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as R from "effect/Record"
import * as Ref from "effect/Ref"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as Tar from "effect/encoding/Tar"

import { RegistryAddress, RegistryFile } from "@beep/repo-cli/commands/Vendor"
import { runRepoCommandCapture } from "@beep/repo-cli/test/RepoRun"
import type { ArchiveEntry, VendorRun } from "@beep/repo-cli/test/Vendor"
import {
  AlchemyUpstream,
  RefusingProxy,
  VendorRuns,
  alchemyRepin,
  pinState,
  problems,
  quoteJson,
  readJsonObject,
  readPin,
  sha256Hex,
  writeArchive,
  writeJson
} from "@beep/repo-cli/test/Vendor"
import { DomainError } from "@beep/repo-utils"
import { LiteralKit } from "@beep/schema/LiteralKit"

import { writeFixtureFile } from "./EffectReviewFixture.ts"

export const PINNED = "2222222222222222222222222222222222222222"
export const DISTILLED = "3333333333333333333333333333333333333333"
export const STRANGER = "4444444444444444444444444444444444444444"
export const PULL_HEAD = "5555555555555555555555555555555555555555"
export const commit7 = "2222222"
export const encoder = new TextEncoder()
export const decoder = new TextDecoder()
export const encodeAddress = flow(RegistryFile.make, S.encodeEffect(RegistryAddress))

export interface Build {
  readonly name: string
  readonly commit: string
  readonly manifest: R.ReadonlyRecord<string, unknown>
  readonly links: ReadonlyArray<string>
}

export interface Served {
  readonly name: string
  readonly commit: string
  readonly address: string
  readonly bytes: Uint8Array
}

export interface Upstream {
  readonly served: ReadonlyArray<Served>
  readonly tampered: ReadonlyArray<string>
  readonly distilled?: O.Option<string>
}

const InstallBehaviour = LiteralKit([
  "installs",
  "fails",
  "fails and blocks the way back",
  "names the registry",
  "names none of the archives",
  "writes no hashes",
  "fails and leaves a new patch",
  "dies"
])
export type InstallBehaviour = typeof InstallBehaviour.Type

export const archiveOf = ({
  manifest,
  links
}: {
  readonly manifest: R.ReadonlyRecord<string, unknown>
  readonly links: ReadonlyArray<string>
}): Effect.Effect<Uint8Array, DomainError> => {
  const manifestBody = encoder.encode(writeJson(manifest))
  const indexBody = encoder.encode("export {}\n")
  const entries: ReadonlyArray<ArchiveEntry> = [
    { header: Tar.file("package/package.json", manifestBody).header, body: manifestBody },
    { header: Tar.file("package/index.js", indexBody).header, body: indexBody },
    ...A.map(links, (link) => ({
      header: Tar.symlink(`package/${link}`, "../index.js").header,
      body: new Uint8Array(0)
    }))
  ]
  return writeArchive(entries)
}

export const servedOf = Effect.fn("VendorAlchemyTest.servedOf")(function* (build: Build) {
  const bytes = yield* archiveOf(build)
  const sha256 = yield* sha256Hex(bytes)
  const address = yield* encodeAddress({ package: build.name, sha256 })
  const served: Served = { name: build.name, commit: build.commit, address, bytes }
  return served
})

export const upstreamBuilds = Effect.fn("VendorAlchemyTest.upstreamBuilds")(function* () {
  const aws = yield* servedOf({
    name: "@alchemy.run/aws",
    commit: PINNED,
    manifest: {
      name: "@alchemy.run/aws",
      version: "2.0.0-beta.2",
      license: "Apache-2.0",
      dependencies: { effect: "^4.2.0" }
    },
    links: []
  })
  const vercel = yield* servedOf({
    name: "@distilled.cloud/vercel",
    commit: DISTILLED,
    manifest: { name: "@distilled.cloud/vercel", version: "1.0.0-rc.2", license: "Apache-2.0" },
    links: ["bin/vercel"]
  })
  const alchemy = yield* servedOf({
    name: "alchemy",
    commit: PINNED,
    manifest: {
      name: "alchemy",
      version: "2.0.0-beta.2",
      license: "Apache-2.0",
      dependencies: { "@alchemy.run/aws": aws.address, effect: "^4.2.0" }
    },
    links: []
  })
  return [aws, vercel, alchemy]
})

export const fakeUpstream = ({ distilled = O.some(DISTILLED), ...upstream }: Upstream) => {
  const served = HashMap.fromIterable(A.map(upstream.served, (one) => [`${one.name}@${one.commit}`, one] as const))
  const byAddress = HashMap.fromIterable(A.map(upstream.served, (one) => [one.address, one] as const))
  const commits = [PINNED, DISTILLED, PULL_HEAD]
  return Layer.succeed(
    AlchemyUpstream,
    AlchemyUpstream.of({
      buildAddress: Effect.fn("VendorAlchemyTest.buildAddress")(function* ({ name, commit }) {
        return O.map(HashMap.get(served, `${name}@${commit}`), (one) => one.address)
      }),
      download: Effect.fn("VendorAlchemyTest.download")(function* ({ address, name }) {
        const one = yield* Effect.fromOption(HashMap.get(byAddress, address), () =>
          DomainError.newMessage(`${name}: ${address} is not served`)
        )
        return A.contains(upstream.tampered, one.name) ? encoder.encode("not the archive") : one.bytes
      }),
      mainCommit: Effect.succeed(PINNED),
      pullRequestHead: Effect.fn("VendorAlchemyTest.pullRequestHead")(function* () {
        return PULL_HEAD
      }),
      fullCommit: Effect.fn("VendorAlchemyTest.fullCommit")(function* (commit) {
        return yield* Effect.fromOption(A.findFirst(commits, Str.startsWith(commit)), () =>
          DomainError.newMessage(`${commit} is unknown`)
        )
      }),
      distilledCommit: Effect.fn("VendorAlchemyTest.distilledCommit")(function* (commit) {
        return commit === PINNED || commit === PULL_HEAD ? distilled : O.none()
      })
    })
  )
}

export type LockEntry = readonly [name: string, resolution: string, integrity: string]

const strayRegistryEntry: LockEntry = ["stray", "stray@https://pkg.alchemy.run/stray/-/0.tgz", "sha512-registry"]

export const lockText = (entries: ReadonlyArray<LockEntry>): string =>
  A.join(
    [
      "{",
      '  "lockfileVersion": 1,',
      '  "packages": {',
      A.join(
        A.map(
          entries,
          ([name, resolution, integrity]) =>
            `    ${quoteJson(name)}: [${quoteJson(resolution)}, {}, ${quoteJson(integrity)}]`
        ),
        ",\n"
      ),
      "  }",
      "}",
      ""
    ],
    "\n"
  )

export const isText = S.is(S.String)
export const isRecord = S.is(S.Record(S.String, S.Unknown))

export const fakeRuns = ({
  runs,
  behaviour
}: {
  readonly runs: Ref.Ref<ReadonlyArray<VendorRun>>
  readonly behaviour: InstallBehaviour
}) =>
  Layer.effect(
    VendorRuns,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const installed = Effect.fn("VendorAlchemyTest.installed")(function* (
        root: string,
        shape: (entries: ReadonlyArray<LockEntry>) => ReadonlyArray<LockEntry>
      ) {
        const text = yield* fs.readFileString(path.join(root, "package.json"))
        const manifest = O.getOrElse(readJsonObject(text), () => R.empty<string, unknown>())
        const overrides = R.toEntries(
          O.getOrElse(O.filter(O.some(manifest.overrides), isRecord), () => R.empty<string, unknown>())
        )
        const entries = A.map(overrides, ([name, spec]): LockEntry =>
          isText(spec) && Str.startsWith("file:")(spec)
            ? [name, `${name}@${Str.slice(5)(spec)}`, "sha512-stale"]
            : [name, `${name}@1.0.0`, "sha512-registry"]
        )
        yield* fs.writeFileString(path.join(root, "bun.lock"), lockText(shape(entries)))
      })
      const blocked = Effect.fn("VendorAlchemyTest.blocked")(function* (root: string) {
        yield* fs.remove(path.join(root, "package.json"))
        yield* fs.makeDirectory(path.join(root, "package.json"))
        return 1
      })
      const patched = Effect.fn("VendorAlchemyTest.patched")(function* (root: string) {
        yield* fs.writeFileString(path.join(root, "patches", "new.patch"), "diff --git a/y b/y\n")
        return 1
      })
      const fakeFailure = Effect.mapError(DomainError.newCauseMessage("The fake install failed"))
      const run = (asked: VendorRun) => {
        const frozen = A.contains(asked.args, "--frozen-lockfile")
        const wrote = (shape: (entries: ReadonlyArray<LockEntry>) => ReadonlyArray<LockEntry>) =>
          frozen ? Effect.succeed(0) : installed(asked.cwd, shape).pipe(Effect.as(0), fakeFailure)
        const unlessFrozen = (outcome: Effect.Effect<number, DomainError>) => (frozen ? Effect.succeed(0) : outcome)
        const outcome = InstallBehaviour.match(behaviour, {
          installs: () => wrote(identity),
          fails: () => Effect.succeed(1),
          "fails and blocks the way back": () => blocked(asked.cwd).pipe(fakeFailure),
          "names the registry": () => wrote(A.append(strayRegistryEntry)),
          "names none of the archives": () =>
            wrote(A.filter(([, resolution]) => !Str.includes("@vendor/")(resolution))),
          "writes no hashes": () => wrote(A.map(([name, resolution]): LockEntry => [name, resolution, "sha1-old"])),
          "fails and leaves a new patch": () => unlessFrozen(patched(asked.cwd).pipe(fakeFailure)),
          dies: () => unlessFrozen(Effect.die(new Error("The fake install died")))
        })
        return Ref.update(runs, A.append(asked)).pipe(Effect.andThen(outcome))
      }
      return VendorRuns.of({ run })
    })
  )

export const git = Effect.fn("VendorAlchemyTest.git")(function* (root: string, args: ReadonlyArray<string>) {
  const captured = yield* runRepoCommandCapture("git", args, root)
  if (captured.exitCode !== 0) {
    return yield* Effect.die(new Error(`git ${A.join(args, " ")} exited with ${captured.exitCode}: ${captured.output}`))
  }
  return Str.trim(captured.output)
})

export const committed = Effect.fn("VendorAlchemyTest.committed")(function* (root: string, message: string) {
  yield* git(root, ["add", "-A"])
  return yield* git(root, ["commit", "-q", "--no-verify", "-m", message])
})

export const writeFile = ({
  root,
  file,
  text
}: {
  readonly root: string
  readonly file: string
  readonly text: string
}) => writeFixtureFile(root, file, text)

export const editFile = Effect.fn("VendorAlchemyTest.editFile")(function* ({
  root,
  file,
  edit
}: {
  readonly root: string
  readonly file: string
  readonly edit: (text: string) => string
}) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const text = yield* fs.readFileString(path.join(root, file))
  const next = edit(text)
  if (next === text) return yield* Effect.die(new Error(`${file}: the edit changed nothing`))
  yield* fs.writeFileString(path.join(root, file), next)
})

export const fixture = Effect.fn("VendorAlchemyTest.fixture")(function* (
  catalogExtra: R.ReadonlyRecord<string, string> = {}
) {
  const fs = yield* FileSystem.FileSystem
  const root = yield* fs.makeTempDirectoryScoped()
  yield* writeFile({
    root,
    file: "package.json",
    text: writeJson({
      name: "vendor-fixture",
      private: true,
      workspaces: ["packages/*"],
      catalog: {
        alchemy: "2.0.0-beta.1",
        "@alchemy.run/aws": "2.0.0-beta.1",
        "@distilled.cloud/vercel": "1.0.0-rc.1",
        effect: "4.2.2",
        ...catalogExtra
      },
      overrides: { "left-pad": "1.3.0" },
      patchedDependencies: { "@alchemy.run/aws@2.0.0-beta.1": "patches/@alchemy.run%2Faws@2.0.0-beta.1.patch" }
    })
  })
  yield* writeFile({
    root,
    file: "packages/infra/package.json",
    text: writeJson({
      name: "@fixture/infra",
      version: "0.0.0",
      dependencies: { alchemy: "catalog:", "@distilled.cloud/vercel": "catalog:", effect: "catalog:" }
    })
  })
  yield* writeFile({
    root,
    file: "packages/runners/package.json",
    text: writeJson({
      name: "@fixture/runners",
      version: "0.0.0",
      devDependencies: { "@alchemy.run/aws": "2.0.0-beta.1" }
    })
  })
  yield* writeFile({ root, file: "patches/@alchemy.run%2Faws@2.0.0-beta.1.patch", text: "diff --git a/x b/x\n" })
  yield* writeFile({
    root,
    file: "bun.lock",
    text: lockText([
      ["alchemy", "alchemy@2.0.0-beta.1", "sha512-registry"],
      ["@alchemy.run/aws", "@alchemy.run/aws@2.0.0-beta.1", "sha512-registry"]
    ])
  })
  yield* git(root, ["init", "-q", "-b", "main"])
  yield* git(root, ["config", "user.email", "vendor@example.test"])
  yield* git(root, ["config", "user.name", "Vendor Test"])
  yield* git(root, ["config", "commit.gpgsign", "false"])
  yield* committed(root, "fixture")
  return root
})

export const repinIn = Effect.fn("VendorAlchemyTest.repinIn")(function* ({
  root,
  target,
  behaviour,
  upstream
}: {
  readonly root: string
  readonly target: string
  readonly behaviour: InstallBehaviour
  readonly upstream: Upstream
}) {
  const runs = yield* Ref.make<ReadonlyArray<VendorRun>>([])
  const exit = yield* alchemyRepin({ root, target, install: O.none() }).pipe(
    Effect.provide([fakeUpstream(upstream), fakeRuns({ runs, behaviour }), RefusingProxy.layer]),
    Effect.exit
  )
  return { exit, runs: yield* Ref.get(runs) }
})

export const pinnedFixture = Effect.fn("VendorAlchemyTest.pinnedFixture")(function* () {
  const served = yield* upstreamBuilds()
  const root = yield* fixture()
  const { exit } = yield* repinIn({ root, target: "main", behaviour: "installs", upstream: { served, tampered: [] } })
  expect(Exit.isSuccess(exit)).toBe(true)
  yield* committed(root, "pin")
  return root
})

export const problemsIn = Effect.fn("VendorAlchemyTest.problemsIn")(function* (root: string) {
  const pin = yield* readPin(root)
  const state = yield* pinState({ root, pin })
  return problems(state)
})

export const failureMessage = <A>(exit: Exit.Exit<A, DomainError>): string =>
  Exit.match(exit, {
    onSuccess: () => "succeeded",
    onFailure: (cause) =>
      O.match(Cause.findErrorOption(cause), { onNone: () => "died", onSome: (error) => error.message })
  })

export const status = (root: string) => git(root, ["status", "--porcelain", "--untracked-files=all"])

export const awsFile = "alchemy.run-aws-2222222.tgz"
export const alchemyFile = "alchemy-2222222.tgz"
