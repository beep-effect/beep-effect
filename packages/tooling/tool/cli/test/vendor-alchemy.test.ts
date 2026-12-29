import * as BunSocket from "@effect/platform-bun/BunSocket"
import { afterAll, beforeAll, describe, expect, layer, vi } from "@effect/vitest"
import * as A from "effect/Array"
import * as Cause from "effect/Cause"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import { flow } from "effect/Function"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as R from "effect/Record"
import * as Ref from "effect/Ref"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as Tar from "effect/encoding/Tar"
import * as TestConsole from "effect/testing/TestConsole"

import {
  PackageManifest,
  Pin,
  PinTarget,
  PinnedPackage,
  ProxyAsked,
  RegistryAddress,
  RegistryFile
} from "@beep/repo-cli/commands/Vendor"
import { runRepoCommandCapture } from "@beep/repo-cli/test/RepoRun"
import type { ArchiveEntry, VendorRun } from "@beep/repo-cli/test/Vendor"
import {
  AlchemyUpstream,
  RefusingProxy,
  VendorRuns,
  alchemyCheck,
  alchemyRepin,
  installWithoutRegistry,
  isRegistryHost,
  keptArchive,
  lockKey,
  lockWithIntegrity,
  manifestEdit,
  namesRegistry,
  needs,
  noticeOf,
  parseTarget,
  pinSection,
  pinState,
  problems,
  quoteJson,
  readArchive,
  readJsonObject,
  readPin,
  registryHosts,
  sha256Hex,
  sha512Integrity,
  siblingSpec,
  wireRoot,
  wireWorkspace,
  withPinSection,
  writeArchive,
  writeJson
} from "@beep/repo-cli/test/Vendor"
import { DomainError } from "@beep/repo-utils"

import { NodeTestLayer } from "./support/CommandTest.ts"

beforeAll(() => {
  vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null")
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1")
})
afterAll(() => {
  vi.unstubAllEnvs()
})

const PINNED = "2222222222222222222222222222222222222222"
const DISTILLED = "3333333333333333333333333333333333333333"
const STRANGER = "4444444444444444444444444444444444444444"
const PULL_HEAD = "5555555555555555555555555555555555555555"
const commit7 = "2222222"
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const encodeAddress = flow(RegistryFile.make, S.encodeEffect(RegistryAddress))

interface Build {
  readonly name: string
  readonly commit: string
  readonly manifest: R.ReadonlyRecord<string, unknown>
  readonly links: ReadonlyArray<string>
}

interface Served {
  readonly name: string
  readonly commit: string
  readonly address: string
  readonly bytes: Uint8Array
}

interface Upstream {
  readonly served: ReadonlyArray<Served>
  readonly tampered: ReadonlyArray<string>
}

type InstallBehaviour = "installs" | "fails" | "fails and blocks the way back" | "names the registry"

const archiveOf = ({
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

const servedOf = Effect.fn("VendorAlchemyTest.servedOf")(function* (build: Build) {
  const bytes = yield* archiveOf(build)
  const sha256 = yield* sha256Hex(bytes)
  const address = yield* encodeAddress({ package: build.name, sha256 })
  const served: Served = { name: build.name, commit: build.commit, address, bytes }
  return served
})

const upstreamBuilds = Effect.fn("VendorAlchemyTest.upstreamBuilds")(function* () {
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

const fakeUpstream = (upstream: Upstream) => {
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
        return commit === PINNED || commit === PULL_HEAD ? O.some(DISTILLED) : O.none()
      })
    })
  )
}

const lockText = (entries: ReadonlyArray<readonly [string, string, string]>): string =>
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

const isText = S.is(S.String)
const isRecord = S.is(S.Record(S.String, S.Unknown))

const fakeRuns = ({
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
      const installed = Effect.fn("VendorAlchemyTest.installed")(function* (root: string) {
        const text = yield* fs.readFileString(path.join(root, "package.json"))
        const manifest = O.getOrElse(readJsonObject(text), () => R.empty<string, unknown>())
        const overrides = R.toEntries(
          O.getOrElse(O.filter(O.some(manifest["overrides"]), isRecord), () => R.empty<string, unknown>())
        )
        const entries = A.map(overrides, ([name, spec]): readonly [string, string, string] =>
          isText(spec) && Str.startsWith("file:")(spec)
            ? [name, `${name}@${Str.slice(5)(spec)}`, "sha512-stale"]
            : [name, `${name}@1.0.0`, "sha512-registry"]
        )
        const named: ReadonlyArray<readonly [string, string, string]> =
          behaviour === "names the registry"
            ? [...entries, ["stray", "stray@https://pkg.alchemy.run/stray/-/0.tgz", "sha512-registry"]]
            : entries
        yield* fs.writeFileString(path.join(root, "bun.lock"), lockText(named))
      })
      const blocked = Effect.fn("VendorAlchemyTest.blocked")(function* (root: string) {
        yield* fs.remove(path.join(root, "package.json"))
        yield* fs.makeDirectory(path.join(root, "package.json"))
        return 1
      })
      const run = (asked: VendorRun) =>
        Ref.update(runs, A.append(asked)).pipe(
          Effect.andThen(
            behaviour === "fails"
              ? Effect.succeed(1)
              : behaviour === "fails and blocks the way back"
                ? blocked(asked.cwd).pipe(Effect.mapError(DomainError.newCauseMessage("The fake install failed")))
                : A.contains(asked.args, "--frozen-lockfile")
                  ? Effect.succeed(0)
                  : installed(asked.cwd).pipe(
                      Effect.as(0),
                      Effect.mapError(DomainError.newCauseMessage("The fake install failed"))
                    )
          )
        )
      return VendorRuns.of({ run })
    })
  )

const git = (root: string, args: ReadonlyArray<string>) =>
  runRepoCommandCapture("git", args, root).pipe(
    Effect.flatMap((captured) =>
      captured.exitCode === 0
        ? Effect.succeed(Str.trim(captured.output))
        : Effect.die(new Error(`git ${A.join(args, " ")} exited with ${captured.exitCode}: ${captured.output}`))
    )
  )

const committed = (root: string, message: string) =>
  git(root, ["add", "-A"]).pipe(Effect.andThen(git(root, ["commit", "-q", "--no-verify", "-m", message])))

const writeFile = Effect.fn("VendorAlchemyTest.writeFile")(function* ({
  root,
  file,
  text
}: {
  readonly root: string
  readonly file: string
  readonly text: string
}) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true })
  yield* fs.writeFileString(path.join(root, file), text)
})

const editFile = Effect.fn("VendorAlchemyTest.editFile")(function* ({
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

const fixture = Effect.fn("VendorAlchemyTest.fixture")(function* (catalogExtra: R.ReadonlyRecord<string, string> = {}) {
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

const repinIn = Effect.fn("VendorAlchemyTest.repinIn")(function* ({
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

const pinnedFixture = Effect.fn("VendorAlchemyTest.pinnedFixture")(function* () {
  const served = yield* upstreamBuilds()
  const root = yield* fixture()
  const { exit } = yield* repinIn({ root, target: "main", behaviour: "installs", upstream: { served, tampered: [] } })
  expect(Exit.isSuccess(exit)).toBe(true)
  yield* committed(root, "pin")
  return root
})

const problemsIn = Effect.fn("VendorAlchemyTest.problemsIn")(function* (root: string) {
  const pin = yield* readPin(root)
  const state = yield* pinState({ root, pin })
  return problems(state)
})

const failureMessage = <A>(exit: Exit.Exit<A, DomainError>): string =>
  Exit.match(exit, {
    onSuccess: () => "succeeded",
    onFailure: (cause) =>
      O.match(Cause.findErrorOption(cause), { onNone: () => "died", onSome: (error) => error.message })
  })

const status = (root: string) => git(root, ["status", "--porcelain", "--untracked-files=all"])

const awsFile = "alchemy.run-aws-2222222.tgz"
const alchemyFile = "alchemy-2222222.tgz"

layer(Layer.mergeAll(NodeTestLayer, TestConsole.layer), { timeout: "60 seconds" })("vendor alchemy", (it) => {
  describe("repin", () => {
    it.effect("keeps the closure the repository asks for and wires every manifest, the lock and the README", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const served = yield* upstreamBuilds()
        const root = yield* fixture()
        const { exit, runs } = yield* repinIn({
          root,
          target: "main",
          behaviour: "installs",
          upstream: { served, tampered: [] }
        })
        expect(failureMessage(exit)).toBe("succeeded")
        const progress = yield* TestConsole.errorLines
        expect(progress).toContain(
          "  @distilled.cloud/vercel: commit 2222222 has no build of it; taken from Distilled commit 3333333"
        )
        const pin = yield* readPin(root)
        expect(pin.commit).toBe(PINNED)
        expect(O.getOrUndefined(pin.distilledCommit)).toBe(DISTILLED)
        expect(A.map(pin.packages, (kept) => kept.package)).toEqual([
          "@alchemy.run/aws",
          "@distilled.cloud/vercel",
          "alchemy"
        ])
        const [aws, vercel, alchemy] = pin.packages
        expect(aws?.sha256).toBe(aws?.registrySha256)
        expect(aws?.addressesRewritten).toBe(0)
        expect(vercel?.commit).toBe(DISTILLED)
        expect(vercel?.linksLeftOut).toEqual(["bin/vercel"])
        expect(vercel?.sha256).not.toBe(vercel?.registrySha256)
        expect(alchemy?.addressesRewritten).toBe(1)
        expect(alchemy?.file).toBe(alchemyFile)
        const keptAlchemy = yield* fs.readFile(path.join(root, "vendor/alchemy", alchemyFile))
        const archive = yield* readArchive(keptAlchemy)
        expect(archive.manifestRaw).toContain(
          `"@alchemy.run/aws": "${siblingSpec({ version: "2.0.0-beta.2", commit7 })}"`
        )
        expect(archive.manifestRaw).toContain(`"//": "Changed from the build of commit ${commit7}`)
        expect(archive.manifestRaw).not.toContain("/-/")
        const keptVercelBytes = yield* fs.readFile(
          path.join(root, "vendor/alchemy", "distilled.cloud-vercel-2222222.tgz")
        )
        const keptVercel = yield* readArchive(keptVercelBytes)
        expect(keptVercel.manifestRaw, "a package taken from the Distilled commit names that build").toContain(
          `"//": "Changed from the build of commit 3333333`
        )
        expect(keptVercel.manifestRaw).toContain(`'<version>-${commit7}'`)
        const rootText = yield* fs.readFileString(path.join(root, "package.json"))
        const rootManifest = O.getOrThrow(readJsonObject(rootText))
        expect(rootManifest["overrides"]).toEqual({
          "left-pad": "1.3.0",
          "@alchemy.run/aws": `file:vendor/alchemy/${awsFile}`,
          "@distilled.cloud/vercel": "file:vendor/alchemy/distilled.cloud-vercel-2222222.tgz",
          alchemy: `file:vendor/alchemy/${alchemyFile}`
        })
        expect(rootManifest["catalog"]).toEqual({
          alchemy: "2.0.0-beta.2-2222222",
          "@alchemy.run/aws": "2.0.0-beta.2-2222222",
          "@distilled.cloud/vercel": "1.0.0-rc.2-2222222",
          effect: "4.2.2"
        })
        expect(rootManifest["patchedDependencies"]).toEqual({
          [lockKey({ name: "@alchemy.run/aws", file: awsFile })]: "patches/@alchemy.run%2Faws@2.0.0-beta.1.patch"
        })
        const runners = yield* fs.readFileString(path.join(root, "packages/runners/package.json"))
        expect(runners).toContain(`"@alchemy.run/aws": "2.0.0-beta.2-2222222"`)
        const lock = yield* fs.readFileString(path.join(root, "bun.lock"))
        const integrity = yield* sha512Integrity(keptAlchemy)
        expect(lock).toContain(
          `[${quoteJson(lockKey({ name: "alchemy", file: alchemyFile }))}, {}, ${quoteJson(integrity)}]`
        )
        expect(lock).not.toContain("sha512-stale")
        const readme = yield* fs.readFileString(path.join(root, "vendor/alchemy/README.md"))
        expect(readme).toContain(pinSection(pin))
        expect(readme).toContain(
          `Commit [\`${commit7}\`](https://github.com/alchemy-run/alchemy/commit/${PINNED}), pinned on ${pin.pinnedOn}.`
        )
        expect(A.map(runs, (run) => run.args)).toEqual([["install"]])
        const found = yield* problemsIn(root)
        expect(found).toEqual([])
      })
    )

    it.effect("writes the same bytes when it repins the commit it is already on", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const served = yield* upstreamBuilds()
        const root = yield* pinnedFixture()
        const pin = yield* readPin(root)
        const earlier = Pin.make({ ...pin, pinnedOn: "2026-01-02" })
        const json = yield* Pin.encodeJson(earlier)
        yield* fs.writeFileString(path.join(root, "vendor/alchemy/sources.json"), `${json}\n`)
        yield* editFile({
          root,
          file: "vendor/alchemy/README.md",
          edit: (readme) => O.getOrThrow(withPinSection(earlier)(readme))
        })
        yield* committed(root, "a pin made earlier")
        const { exit } = yield* repinIn({
          root,
          target: commit7,
          behaviour: "installs",
          upstream: { served, tampered: [] }
        })
        expect(failureMessage(exit)).toBe("succeeded")
        const changed = yield* status(root)
        expect(changed).toBe("")
        const after = yield* readPin(root)
        expect(after.pinnedOn).toBe("2026-01-02")
      })
    )

    it.effect("names the pull request a pin came from", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const served = yield* upstreamBuilds()
        const fromPull = A.map(served, (one) => (one.commit === PINNED ? { ...one, commit: PULL_HEAD } : one))
        const root = yield* fixture()
        const { exit } = yield* repinIn({
          root,
          target: "pr:7",
          behaviour: "installs",
          upstream: { served: fromPull, tampered: [] }
        })
        expect(failureMessage(exit)).toBe("succeeded")
        const pin = yield* readPin(root)
        expect(O.getOrUndefined(pin.pullRequest)).toBe(7)
        expect(pin.commit).toBe(PULL_HEAD)
        const readme = yield* fs.readFileString(path.join(root, "vendor/alchemy/README.md"))
        expect(readme).toContain("of pull request [#7]")
      })
    )

    it.effect("refuses to start while a file it rewrites holds uncommitted changes", () =>
      Effect.gen(function* () {
        const served = yield* upstreamBuilds()
        const root = yield* fixture()
        yield* editFile({
          root,
          file: "packages/runners/package.json",
          edit: Str.replace('"version": "0.0.0"', '"version": "0.0.1"')
        })
        const { exit, runs } = yield* repinIn({
          root,
          target: "main",
          behaviour: "installs",
          upstream: { served, tampered: [] }
        })
        expect(failureMessage(exit)).toContain("packages/runners/package.json")
        expect(failureMessage(exit)).toContain("not committed")
        expect(runs).toEqual([])
        const changed = yield* status(root)
        expect(changed).toBe("M packages/runners/package.json")
      })
    )

    it.effect("puts every file back and installs again when bun install fails", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const served = yield* upstreamBuilds()
        const root = yield* fixture()
        const { exit, runs } = yield* repinIn({
          root,
          target: "main",
          behaviour: "fails",
          upstream: { served, tampered: [] }
        })
        expect(failureMessage(exit)).toBe("The repin failed; the files it changed are back as they were.")
        expect(A.map(runs, (run) => run.args)).toEqual([["install"], ["install", "--frozen-lockfile"]])
        const changed = yield* status(root)
        expect(changed).toBe("")
        const vendorLeft = yield* fs.exists(path.join(root, "vendor"))
        expect(vendorLeft).toBe(false)
      })
    )

    it.effect("says the files are not back when putting them back fails", () =>
      Effect.gen(function* () {
        const served = yield* upstreamBuilds()
        const root = yield* fixture()
        const { exit, runs } = yield* repinIn({
          root,
          target: "main",
          behaviour: "fails and blocks the way back",
          upstream: { served, tampered: [] }
        })
        expect(failureMessage(exit)).toBe(
          "The repin failed, and putting its files back failed too: restore them from git as printed above."
        )
        expect(A.map(runs, (run) => run.args)).toEqual([["install"]])
        const errors = yield* TestConsole.errorLines
        expect(A.some(errors, (line) => Str.includes("restore them from git: git checkout HEAD --")(`${line}`))).toBe(
          true
        )
      })
    )

    it.effect("puts every file back when the check after the install fails", () =>
      Effect.gen(function* () {
        const served = yield* upstreamBuilds()
        const root = yield* pinnedFixture()
        const before = yield* readPin(root)
        const moved = A.map(served, (one) => (one.commit === PINNED ? { ...one, commit: PULL_HEAD } : one))
        const { exit } = yield* repinIn({
          root,
          target: "pr:7",
          behaviour: "names the registry",
          upstream: { served: moved, tampered: [] }
        })
        expect(failureMessage(exit)).toBe("The repin failed; the files it changed are back as they were.")
        const changed = yield* status(root)
        expect(changed).toBe("")
        const after = yield* readPin(root)
        expect(after.commit).toBe(before.commit)
        const errors = yield* TestConsole.errorLines
        expect(A.some(errors, (line) => Str.includes("bun.lock: names pkg.alchemy.run")(`${line}`))).toBe(true)
      })
    )

    it.effect("refuses an archive whose bytes are not the ones its address names", () =>
      Effect.gen(function* () {
        const served = yield* upstreamBuilds()
        const root = yield* fixture()
        const { exit, runs } = yield* repinIn({
          root,
          target: "main",
          behaviour: "installs",
          upstream: { served, tampered: ["@alchemy.run/aws"] }
        })
        expect(failureMessage(exit)).toBe("The repin failed; the files it changed are back as they were.")
        expect(runs).toEqual([])
        const changed = yield* status(root)
        expect(changed).toBe("")
        const errors = yield* TestConsole.errorLines
        expect(A.some(errors, (line) => Str.includes("the bytes are not the ones its address names")(`${line}`))).toBe(
          true
        )
      })
    )

    it.effect("refuses a package of the family that neither commit built", () =>
      Effect.gen(function* () {
        const served = yield* upstreamBuilds()
        const root = yield* fixture({ "@alchemy.run/ghost": "2.0.0-beta.1" })
        const { exit } = yield* repinIn({
          root,
          target: "main",
          behaviour: "installs",
          upstream: { served, tampered: [] }
        })
        expect(failureMessage(exit)).toBe("The repin failed; the files it changed are back as they were.")
        const changed = yield* status(root)
        expect(changed).toBe("")
        const errors = yield* TestConsole.errorLines
        expect(
          A.some(errors, (line) => Str.includes("@alchemy.run/ghost: no build of commit 2222222")(`${line}`))
        ).toBe(true)
      })
    )

    it.effect("refuses a target that is not main, a commit or a pull request", () =>
      Effect.gen(function* () {
        const served = yield* upstreamBuilds()
        const root = yield* fixture()
        const { exit } = yield* repinIn({
          root,
          target: "latest",
          behaviour: "installs",
          upstream: { served, tampered: [] }
        })
        expect(failureMessage(exit)).toContain("latest is not a target")
      })
    )
  })

  describe("check", () => {
    it.effect("passes on a repository that agrees with its pin", () =>
      Effect.gen(function* () {
        const root = yield* pinnedFixture()
        const pin = yield* alchemyCheck(root)
        expect(A.length(pin.packages)).toBe(3)
      })
    )

    const tampers: ReadonlyArray<{
      readonly title: string
      readonly change: (root: string) => Effect.Effect<void, Error, FileSystem.FileSystem | Path.Path>
      readonly wrong: string
    }> = [
      {
        title: "an archive whose bytes changed",
        change: (root) => writeFile({ root, file: `vendor/alchemy/${alchemyFile}`, text: "tampered" }),
        wrong: `vendor/alchemy/${alchemyFile}: its bytes are not the ones sources.json names`
      },
      {
        title: "a missing archive",
        change: Effect.fn("VendorAlchemyTest.removeArchive")(function* (root: string) {
          const fs = yield* FileSystem.FileSystem
          yield* fs.remove(`${root}/vendor/alchemy/${awsFile}`)
        }),
        wrong: `vendor/alchemy/${awsFile}: listed in sources.json and missing`
      },
      {
        title: "an archive sources.json does not list",
        change: (root) => writeFile({ root, file: "vendor/alchemy/stray-2222222.tgz", text: "stray" }),
        wrong: "vendor/alchemy/stray-2222222.tgz: a file sources.json does not list"
      },
      {
        title: "a package from a commit the pin does not name",
        change: Effect.fn("VendorAlchemyTest.mixCommits")(function* (root: string) {
          const fs = yield* FileSystem.FileSystem
          const pin = yield* readPin(root)
          const mixed = Pin.make({
            ...pin,
            packages: A.map(pin.packages, (kept) =>
              kept.package === "@alchemy.run/aws" ? PinnedPackage.make({ ...kept, commit: STRANGER }) : kept
            )
          })
          const json = yield* Pin.encodeJson(mixed)
          yield* fs.writeFileString(`${root}/vendor/alchemy/sources.json`, `${json}\n`)
        }),
        wrong: `vendor/alchemy/sources.json: @alchemy.run/aws comes from commit ${STRANGER}, which is neither the pin's commit nor the Distilled commit it pins`
      },
      {
        title: "a build registry address in bun.lock",
        change: (root) =>
          editFile({
            root,
            file: "bun.lock",
            edit: Str.replace(
              '"lockfileVersion": 1,',
              '"lockfileVersion": 1,\n  "note": "https://pkg.alchemy.run/alchemy/-/0.tgz",'
            )
          }),
        wrong: "bun.lock: names pkg.alchemy.run, so an install would fetch from the build registry"
      },
      {
        title: "a build registry address in bun.lock in capitals",
        change: (root) =>
          editFile({
            root,
            file: "bun.lock",
            edit: Str.replace(
              '"lockfileVersion": 1,',
              '"lockfileVersion": 1,\n  "note": "https://PKG.Distilled.Cloud./alchemy/-/0.tgz",'
            )
          }),
        wrong: "bun.lock: names pkg.distilled.cloud, so an install would fetch from the build registry"
      },
      {
        title: "an archive size sources.json does not name",
        change: Effect.fn("VendorAlchemyTest.resize")(function* (root: string) {
          const fs = yield* FileSystem.FileSystem
          const pin = yield* readPin(root)
          const resized = Pin.make({
            ...pin,
            packages: A.map(pin.packages, (kept) =>
              kept.package === "@alchemy.run/aws" ? PinnedPackage.make({ ...kept, bytes: kept.bytes + 1 }) : kept
            )
          })
          const json = yield* Pin.encodeJson(resized)
          yield* fs.writeFileString(`${root}/vendor/alchemy/sources.json`, `${json}\n`)
        }),
        wrong: `vendor/alchemy/${awsFile}: its bytes are not the ones sources.json names`
      },
      {
        title: "a build address of another package",
        change: Effect.fn("VendorAlchemyTest.otherPackage")(function* (root: string) {
          const fs = yield* FileSystem.FileSystem
          const pin = yield* readPin(root)
          const aws = yield* Effect.fromOption(
            A.findFirst(pin.packages, (kept) => kept.package === "@alchemy.run/aws"),
            () => DomainError.newMessage("the pin keeps no @alchemy.run/aws")
          )
          const registryAddress = yield* encodeAddress({ package: "alchemy", sha256: aws.registrySha256 })
          const moved = Pin.make({
            ...pin,
            packages: A.map(pin.packages, (kept) =>
              kept.package === "@alchemy.run/aws" ? PinnedPackage.make({ ...kept, registryAddress }) : kept
            )
          })
          const json = yield* Pin.encodeJson(moved)
          yield* fs.writeFileString(`${root}/vendor/alchemy/sources.json`, `${json}\n`)
        }),
        wrong: "vendor/alchemy/sources.json: @alchemy.run/aws names the build of alchemy"
      },
      {
        title: "a build address whose digest is not the one served",
        change: Effect.fn("VendorAlchemyTest.otherDigest")(function* (root: string) {
          const fs = yield* FileSystem.FileSystem
          const pin = yield* readPin(root)
          const registryAddress = yield* encodeAddress({
            package: "@alchemy.run/aws",
            sha256: A.join(A.replicate("e", 64), "")
          })
          const moved = Pin.make({
            ...pin,
            packages: A.map(pin.packages, (kept) =>
              kept.package === "@alchemy.run/aws" ? PinnedPackage.make({ ...kept, registryAddress }) : kept
            )
          })
          const json = yield* Pin.encodeJson(moved)
          yield* fs.writeFileString(`${root}/vendor/alchemy/sources.json`, `${json}\n`)
        }),
        wrong:
          "vendor/alchemy/sources.json: @alchemy.run/aws names a build address whose digest is not its registrySha256"
      },
      {
        title: "a workspace that takes a package of the family from a named catalog",
        change: (root) =>
          editFile({
            root,
            file: "packages/infra/package.json",
            edit: Str.replace('"alchemy": "catalog:"', '"alchemy": "catalog:infra"')
          }),
        wrong:
          'packages/infra/package.json: dependencies asks for alchemy from "catalog:infra", a catalog the pin does not write'
      },
      {
        title: "an override that names another file",
        change: (root) =>
          editFile({
            root,
            file: "package.json",
            edit: Str.replace(
              `"alchemy": "file:vendor/alchemy/${alchemyFile}"`,
              '"alchemy": "file:vendor/alchemy/alchemy-1111111.tgz"'
            )
          }),
        wrong: `package.json: overrides["alchemy"] is "file:vendor/alchemy/alchemy-1111111.tgz", not "file:vendor/alchemy/${alchemyFile}"`
      },
      {
        title: "a catalog entry of another build",
        change: (root) =>
          editFile({
            root,
            file: "package.json",
            edit: Str.replace('"alchemy": "2.0.0-beta.2-2222222"', '"alchemy": "2.0.0-beta.1"')
          }),
        wrong: 'package.json: catalog["alchemy"] is "2.0.0-beta.1", not "2.0.0-beta.2-2222222"'
      },
      {
        title: "a workspace that asks for another build",
        change: (root) =>
          editFile({
            root,
            file: "packages/runners/package.json",
            edit: Str.replace('"@alchemy.run/aws": "2.0.0-beta.2-2222222"', '"@alchemy.run/aws": "2.0.0-beta.1"')
          }),
        wrong:
          'packages/runners/package.json: devDependencies asks for @alchemy.run/aws "2.0.0-beta.1", not "2.0.0-beta.2-2222222"'
      },
      {
        title: "a stale hash in bun.lock",
        change: (root) =>
          editFile({
            root,
            file: "bun.lock",
            edit: (lock) =>
              Result.getOrThrow(
                lockWithIntegrity([
                  { key: lockKey({ name: "alchemy", file: alchemyFile }), integrity: "sha512-stale" }
                ])(lock)
              )
          }),
        wrong: "bun.lock: the hash of alchemy is not its file's"
      },
      {
        title: "a patch key that names the registry version",
        change: (root) =>
          editFile({
            root,
            file: "package.json",
            edit: Str.replace(
              `"${lockKey({ name: "@alchemy.run/aws", file: awsFile })}"`,
              '"@alchemy.run/aws@2.0.0-beta.1"'
            )
          }),
        wrong: `package.json: patchedDependencies names @alchemy.run/aws@2.0.0-beta.1, not ${lockKey({ name: "@alchemy.run/aws", file: awsFile })}: bun installs @alchemy.run/aws unpatched`
      },
      {
        title: "a README that names another pin",
        change: (root) =>
          editFile({ root, file: "vendor/alchemy/README.md", edit: Str.replace("pinned on", "pinned before") }),
        wrong: "vendor/alchemy/README.md: the part that names the pin is not what sources.json says"
      },
      {
        title: "a package of the family nothing pins",
        change: (root) =>
          editFile({
            root,
            file: "package.json",
            edit: Str.replace('"effect": "4.2.2"', '"effect": "4.2.2",\n    "@alchemy.run/ghost": "1.0.0"')
          }),
        wrong: 'package.json: catalog["@alchemy.run/ghost"] names a package of the family that is not pinned'
      }
    ]

    it.effect("accepts any peer range for a pinned package", () =>
      Effect.gen(function* () {
        const root = yield* pinnedFixture()
        yield* editFile({
          root,
          file: "packages/runners/package.json",
          edit: Str.replace(
            '"version": "0.0.0",',
            '"version": "0.0.0",\n  "peerDependencies": { "alchemy": "^2.0.0" },'
          )
        })
        const found = yield* problemsIn(root)
        expect(found).toEqual([])
      })
    )

    A.forEach(tampers, ({ title, change, wrong }) =>
      it.effect(`finds ${title}`, () =>
        Effect.gen(function* () {
          const root = yield* pinnedFixture()
          const before = yield* problemsIn(root)
          expect(before).toEqual([])
          yield* change(root)
          const after = yield* problemsIn(root)
          expect(after).toContain(wrong)
          const exit = yield* Effect.exit(alchemyCheck(root))
          expect(failureMessage(exit)).toContain("The pin is not consistent")
        })
      )
    )
  })

  describe("archives and manifests", () => {
    it.effect("writes an archive the same way twice and keeps an unchanged one byte for byte", () =>
      Effect.gen(function* () {
        const manifest = { name: "@alchemy.run/aws", version: "2.0.0-beta.2" }
        const once = yield* archiveOf({ manifest, links: [] })
        const twice = yield* archiveOf({ manifest, links: [] })
        expect(twice).toEqual(once)
        const archive = yield* readArchive(once)
        const kept = yield* keptArchive(archive.manifestRaw)(archive)
        expect(kept).toEqual(once)
      })
    )

    it.effect("leaves symbolic links out of a kept archive and records them", () =>
      Effect.gen(function* () {
        const linked = yield* archiveOf({ manifest: { name: "x", version: "1.0.0" }, links: ["bin/x"] })
        const withLink = yield* readArchive(linked)
        expect(withLink.links).toEqual(["bin/x"])
        const keptBytes = yield* keptArchive(withLink.manifestRaw)(withLink)
        const kept = yield* readArchive(keptBytes)
        expect(kept.links).toEqual([])
        expect(A.map(kept.entries, (entry) => entry.header.path)).toEqual(["package/package.json", "package/index.js"])
      })
    )

    it.effect("replaces sibling addresses with versions of the pinned commit and adds the notice", () =>
      Effect.gen(function* () {
        const address = yield* encodeAddress({ package: "@alchemy.run/aws", sha256: A.join(A.replicate("a", 64), "") })
        const raw = writeJson({
          name: "alchemy",
          version: "2.0.0-beta.2",
          dependencies: { "@alchemy.run/aws": address }
        })
        const edit = Result.getOrThrow(
          manifestEdit({
            name: "alchemy",
            raw,
            commit7,
            builtFrom: "3333333",
            versionOf: () => "2.0.0-beta.2",
            linksLeftOut: []
          })
        )
        expect(edit.rewritten).toBe(1)
        expect(edit.raw).toContain('"@alchemy.run/aws": "2.0.0-beta.2-2222222"')
        expect(edit.raw).toContain('"//": "Changed from the build of commit 3333333')
        expect(edit.raw).toContain("'<version>-2222222'")
        expect(edit.raw).not.toContain("/-/")
        const plain = writeJson({ name: "x", version: "1.0.0" })
        expect(
          Result.getOrThrow(
            manifestEdit({
              name: "x",
              raw: plain,
              commit7,
              builtFrom: commit7,
              versionOf: () => "1.0.0",
              linksLeftOut: []
            })
          )
        ).toEqual({
          raw: plain,
          rewritten: 0
        })
      })
    )

    it.effect("reads a build address and a registry host in any case and with a final dot", () =>
      Effect.gen(function* () {
        const shouted = `https://PKG.Distilled.Cloud./@distilled.cloud/core/-/${A.join(A.replicate("A", 64), "")}.tgz`
        const file = yield* S.decodeEffect(RegistryAddress)(shouted)
        expect(file.package).toBe("@distilled.cloud/core")
        expect(file.sha256).toBe(A.join(A.replicate("a", 64), ""))
        expect(isRegistryHost("PKG.Alchemy.Run.")).toBe(true)
        expect(isRegistryHost("cdn.PKG.distilled.cloud")).toBe(true)
        expect(isRegistryHost("pkg.alchemy.run.example.test")).toBe(false)
        expect(namesRegistry('{"x":"https://Pkg.Alchemy.Run/x/-/0.tgz"}')).toBe(true)
        expect(namesRegistry('{"x":"https://registry.npmjs.org/x/-/x-1.0.0.tgz"}')).toBe(false)
      })
    )

    it.effect("fetches the siblings a package names as optional dependencies", () =>
      Effect.gen(function* () {
        const address = yield* encodeAddress({ package: "@alchemy.run/aws", sha256: A.join(A.replicate("b", 64), "") })
        const optionalPeer = yield* encodeAddress({ package: "alchemy", sha256: A.join(A.replicate("c", 64), "") })
        const manifest = PackageManifest.make({
          name: "@alchemy.run/test",
          version: "2.0.0-beta.2",
          optionalDependencies: { "@alchemy.run/aws": address },
          peerDependencies: { alchemy: optionalPeer },
          peerDependenciesMeta: { alchemy: { optional: true } }
        })
        expect(A.map(needs(manifest), ([name]) => name)).toEqual(["@alchemy.run/aws"])
      })
    )

    it("sets the integrity on every lock entry of a kept file", () => {
      const key = lockKey({ name: "alchemy", file: alchemyFile })
      const lock = lockText([
        ["alchemy", key, "sha512-old"],
        ["@fixture/infra/alchemy", key, "sha512-old"],
        ["effect", "effect@4.2.2", "sha512-registry"]
      ])
      const written = Result.getOrThrow(lockWithIntegrity([{ key, integrity: "sha512-new" }])(lock))
      expect(written).not.toContain("sha512-old")
      expect(A.length(Str.split(written, "sha512-new"))).toBe(3)
      expect(written).toContain("sha512-registry")
      expect(Result.isFailure(lockWithIntegrity([{ key: "absent@vendor/alchemy/x.tgz", integrity: "x" }])(lock))).toBe(
        true
      )
    })

    it("adds the overrides a root lacks, wires its own dependencies and leaves peer ranges and named catalogs as written", () => {
      const kept = PinnedPackage.make({
        package: "alchemy",
        version: "2.0.0-beta.2",
        license: "Apache-2.0",
        commit: PINNED,
        file: alchemyFile,
        bytes: 10,
        sha256: A.join(A.replicate("d", 64), ""),
        registryAddress: `https://pkg.alchemy.run/alchemy/-/${A.join(A.replicate("d", 64), "")}.tgz`,
        registryBytes: 10,
        registrySha256: A.join(A.replicate("d", 64), ""),
        addressesRewritten: 0,
        linksLeftOut: []
      })
      const pin = Pin.make({
        commit: PINNED,
        distilledCommit: O.none(),
        pinnedOn: "2026-12-29",
        packages: [kept]
      })
      expect(wireRoot(pin)({ name: "root" })).toEqual({
        name: "root",
        overrides: { alchemy: `file:vendor/alchemy/${alchemyFile}` }
      })
      expect(
        wireRoot(pin)({
          name: "root",
          devDependencies: { alchemy: "2.0.0-beta.1", effect: "4.2.2" },
          peerDependencies: { alchemy: "^2.0.0" },
          optionalDependencies: { alchemy: "catalog:" },
          overrides: {}
        }),
        "the root's own dependency sections are wired as a workspace's, which the check compares"
      ).toEqual({
        name: "root",
        devDependencies: { alchemy: "2.0.0-beta.2-2222222", effect: "4.2.2" },
        peerDependencies: { alchemy: "^2.0.0" },
        optionalDependencies: { alchemy: "catalog:" },
        overrides: { alchemy: `file:vendor/alchemy/${alchemyFile}` }
      })
      expect(
        wireWorkspace(pin)({
          name: "app",
          dependencies: { alchemy: "catalog:infra" },
          devDependencies: { alchemy: "2.0.0-beta.1" },
          peerDependencies: { alchemy: "^2.0.0" }
        })
      ).toEqual({
        name: "app",
        dependencies: { alchemy: "catalog:infra" },
        devDependencies: { alchemy: "2.0.0-beta.2-2222222" },
        peerDependencies: { alchemy: "^2.0.0" }
      })
    })

    it("reads main, a commit and a pull request as targets and nothing else", () => {
      expect(parseTarget("main")).toEqual(O.some(PinTarget.Main()))
      expect(parseTarget("abc1234")).toEqual(O.some(PinTarget.Commit({ commit: "abc1234" })))
      expect(parseTarget("pr:12")).toEqual(O.some(PinTarget.PullRequest({ number: 12, commit: O.none() })))
      expect(parseTarget("pr:12:abc1234")).toEqual(
        O.some(PinTarget.PullRequest({ number: 12, commit: O.some("abc1234") }))
      )
      expect(parseTarget("pr:0")).toEqual(O.none())
      expect(parseTarget("ABC1234")).toEqual(O.none())
      expect(parseTarget("latest")).toEqual(O.none())
    })
  })

  describe("install proof", () => {
    type Installed = R.ReadonlyRecord<string, R.ReadonlyRecord<string, unknown>>

    const keptInstall: Installed = {
      "@alchemy.run/aws": { name: "@alchemy.run/aws", version: "2.0.0-beta.2" },
      "@distilled.cloud/vercel": {
        name: "@distilled.cloud/vercel",
        version: "1.0.0-rc.2",
        "//": noticeOf({ builtFrom: "3333333", commit: commit7, linksLeftOut: ["bin/vercel"] })
      },
      alchemy: {
        name: "alchemy",
        version: "2.0.0-beta.2",
        "//": noticeOf({ builtFrom: commit7, commit: commit7, linksLeftOut: [] })
      }
    }

    interface ProofCase {
      readonly asked: ReadonlyArray<ProxyAsked>
      readonly code?: number
      readonly installed?: Installed
      readonly lockChanged?: boolean
    }

    const npm = ProxyAsked.make({ verdict: "Reached", host: "registry.npmjs.org" })

    const proveIn = Effect.fn("VendorAlchemyTest.proveIn")(
      function* ({ asked, code = 0, installed = keptInstall, lockChanged = false }: ProofCase) {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const root = yield* pinnedFixture()
        const pin = yield* readPin(root)
        const work = yield* fs.makeTempDirectoryScoped()
        const runs = yield* Ref.make<ReadonlyArray<VendorRun>>([])
        const install = Effect.fn("VendorAlchemyTest.install")(function* (tree: string) {
          yield* Effect.forEach(
            R.toEntries(installed),
            Effect.fnUntraced(function* ([name, manifest]) {
              const folder = path.join(tree, "node_modules", name)
              yield* fs.makeDirectory(folder, { recursive: true })
              yield* fs.writeFileString(path.join(folder, "package.json"), writeJson(manifest))
            }),
            { concurrency: 1, discard: true }
          )
          if (lockChanged) {
            const lock = path.join(tree, "bun.lock")
            const text = yield* fs.readFileString(lock)
            yield* fs.writeFileString(lock, `${text}\n`)
          }
        })
        const run = Effect.fn("VendorAlchemyTest.run")(
          function* (one: VendorRun) {
            yield* Ref.update(runs, A.append(one))
            yield* install(one.cwd)
            return code
          },
          Effect.mapError(DomainError.newCauseMessage("The fake install failed"))
        )
        const exit = yield* installWithoutRegistry({ root, pin, work }).pipe(
          Effect.provideService(
            RefusingProxy,
            RefusingProxy.of({ open: Effect.succeed({ port: 4873, asked: Effect.succeed(asked) }) })
          ),
          Effect.provideService(VendorRuns, VendorRuns.of({ run })),
          Effect.exit
        )
        const errors = yield* TestConsole.errorLines
        const wrong = A.filter(A.filter(errors, isText), Str.startsWith("  wrong: "))
        return { exit, root, work, runs: yield* Ref.get(runs), wrong }
      },
      Effect.provideServiceEffect(Console.Console, TestConsole.make)
    )

    it.effect(
      "passes when a frozen install from an empty cache reaches only other hosts and installs every kept archive",
      () =>
        Effect.gen(function* () {
          const { exit, root, work, runs, wrong } = yield* proveIn({ asked: [npm] })
          expect(failureMessage(exit)).toBe("succeeded")
          expect(wrong).toEqual([])
          expect(A.map(runs, (run) => run.args)).toEqual([["install", "--frozen-lockfile", "--ignore-scripts"]])
          const [run] = runs
          expect(run?.cwd).not.toBe(root)
          expect(Str.startsWith(work)(run?.cwd ?? "")).toBe(true)
          expect(run?.env?.["HTTPS_PROXY"]).toBe("http://127.0.0.1:4873")
          expect(run?.env?.["NO_PROXY"]).toBe("")
          expect(Str.startsWith(work)(run?.env?.["BUN_INSTALL_CACHE_DIR"] ?? "")).toBe(true)
        })
    )

    const refused: ReadonlyArray<readonly [string, ProofCase, string]> = [
      [
        "a request for the build registry",
        { asked: [npm, ProxyAsked.make({ verdict: "Refused", host: "pkg.alchemy.run" })] },
        `the install asked for ${A.join(registryHosts, " or ")}`
      ],
      [
        "a plain HTTP request",
        { asked: [npm, ProxyAsked.make({ verdict: "RefusedPlainHttp", host: "http://example.test/" })] },
        "the install sent a plain HTTP request, which the proxy refused without knowing where it went"
      ],
      [
        "an install that sent nothing through the proxy",
        { asked: [] },
        "the install sent nothing through the proxy, so the proxy proved nothing"
      ],
      ["an install that failed", { asked: [npm], code: 1 }, "bun install --frozen-lockfile ended with 1"],
      ["an install that changed the lock", { asked: [npm], lockChanged: true }, "the install changed bun.lock"],
      [
        "a package from the lock that is not installed",
        { asked: [npm], installed: R.remove(keptInstall, "alchemy") },
        "alchemy: in bun.lock and not installed"
      ],
      [
        "a package installed at another version",
        {
          asked: [npm],
          installed: R.set(keptInstall, "@alchemy.run/aws", { name: "@alchemy.run/aws", version: "2.0.0-beta.1" })
        },
        "@alchemy.run/aws: installed 2.0.0-beta.1, not 2.0.0-beta.2"
      ],
      [
        "a Distilled package whose notice names the pinned commit instead of its build",
        {
          asked: [npm],
          installed: R.set(keptInstall, "@distilled.cloud/vercel", {
            name: "@distilled.cloud/vercel",
            version: "1.0.0-rc.2",
            "//": noticeOf({ builtFrom: commit7, commit: commit7, linksLeftOut: ["bin/vercel"] })
          })
        },
        "@distilled.cloud/vercel: what is installed is not the archive kept here"
      ]
    ]

    for (const [title, proof, line] of refused) {
      it.effect(`fails on ${title}`, () =>
        Effect.gen(function* () {
          const { exit, wrong } = yield* proveIn(proof)
          expect(failureMessage(exit)).toBe("The install without the build registry failed.")
          expect(wrong).toEqual([`  wrong: ${line}`])
        })
      )
    }
  })

  it.layer(RefusingProxy.layer)("refusing proxy", (it) => {
    const asked = Effect.fn("VendorAlchemyTest.asked")(function* ({
      port,
      request
    }: {
      readonly port: number
      readonly request: string
    }) {
      const socket = yield* BunSocket.makeNet({ host: "127.0.0.1", port })
      const writer = yield* socket.writer
      const reader = yield* socket.reader
      yield* writer.write(request)
      const chunks = yield* reader.pull
      return A.join(
        A.map(chunks, (chunk) => (isText(chunk) ? chunk : decoder.decode(chunk))),
        ""
      )
    })

    it.effect("refuses the build registry and plain requests and records each", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const proxy = yield* RefusingProxy.use((service) => service.open)
          const registryAnswer = yield* Effect.scoped(
            asked({
              port: proxy.port,
              request: "CONNECT pkg.alchemy.run:443 HTTP/1.1\r\nHost: pkg.alchemy.run:443\r\n\r\n"
            })
          )
          expect(registryAnswer).toContain("HTTP/1.1 403")
          const plainAnswer = yield* Effect.scoped(
            asked({ port: proxy.port, request: "GET http://example.test/ HTTP/1.1\r\nHost: example.test\r\n\r\n" })
          )
          expect(plainAnswer).toContain("HTTP/1.1 403")
          const seen = yield* proxy.asked
          expect(A.map(seen, (one) => [one.verdict, one.host])).toEqual([
            ["Refused", "pkg.alchemy.run"],
            ["RefusedPlainHttp", "http://example.test/"]
          ])
        })
      )
    )

    it.effect("refuses the other registry host and either host in any case", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const proxy = yield* RefusingProxy.use((service) => service.open)
          const hosts = ["pkg.distilled.cloud", "PKG.Alchemy.Run.", "cdn.PKG.DISTILLED.CLOUD"]
          const answers = yield* Effect.forEach(
            hosts,
            (host) =>
              Effect.scoped(
                asked({ port: proxy.port, request: `CONNECT ${host}:443 HTTP/1.1\r\nHost: ${host}:443\r\n\r\n` })
              ),
            { concurrency: 1 }
          )
          expect(A.every(answers, Str.includes("HTTP/1.1 403"))).toBe(true)
          const seen = yield* proxy.asked
          expect(A.map(seen, (one) => [one.verdict, one.host])).toEqual(A.map(hosts, (host) => ["Refused", host]))
        })
      )
    )
  })
})
