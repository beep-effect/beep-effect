import { afterAll, beforeAll, describe, expect, layer, vi } from "@effect/vitest"
import * as A from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { pipe } from "effect/Function"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as R from "effect/Record"
import * as Ref from "effect/Ref"
import * as Result from "effect/Result"
import type { SchemaError } from "effect/Schema"
import * as Str from "effect/String"
import * as Tar from "effect/encoding/Tar"
import * as TestConsole from "effect/testing/TestConsole"

import { Pin, PinnedPackage, ProxyAsked } from "@beep/repo-cli/commands/Vendor"
import type { ArchiveEntry, VendorRun } from "@beep/repo-cli/test/Vendor"
import {
  RefusingProxy,
  VendorRuns,
  alchemyRepin,
  installWithoutRegistry,
  lockKey,
  manifestEdit,
  noticeOf,
  pinSection,
  pinState,
  problems,
  readArchive,
  readJsonObject,
  readPin,
  siblingSpec,
  wireRoot,
  writeArchive,
  writeJson
} from "@beep/repo-cli/test/Vendor"
import { DomainError } from "@beep/repo-utils"

import { NodeTestLayer } from "./support/CommandTest.ts"
import type { Build, InstallBehaviour, Served } from "./support/VendorAlchemy.ts"
import {
  DISTILLED,
  PINNED,
  awsFile,
  commit7,
  committed,
  editFile,
  encodeAddress,
  encoder,
  failureMessage,
  fakeRuns,
  fakeUpstream,
  fixture,
  git,
  isRecord,
  isText,
  lockText,
  pinnedFixture,
  problemsIn,
  repinIn,
  servedOf,
  status,
  upstreamBuilds,
  writeFile
} from "./support/VendorAlchemy.ts"

beforeAll(() => {
  vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null")
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1")
})
afterAll(() => {
  vi.unstubAllEnvs()
})

type Manifest = R.ReadonlyRecord<string, unknown>
type Packages = ReadonlyArray<PinnedPackage>

const withConsole = Effect.provideServiceEffect(Console.Console, TestConsole.make)

const textLines = (lines: ReadonlyArray<unknown>): ReadonlyArray<string> => A.filter(lines, isText)

const sectionOf = (manifest: Manifest, key: string): Manifest =>
  pipe(
    R.get(manifest, key),
    O.filter(isRecord),
    O.getOrElse(() => R.empty<string, unknown>())
  )

const withSection =
  (key: string, change: (section: Manifest) => Manifest) =>
  (manifest: Manifest): Manifest =>
    R.set(manifest, key, change(sectionOf(manifest, key)))

const editedJson =
  (edit: (manifest: Manifest) => Manifest) =>
  (text: string): string =>
    writeJson(edit(O.getOrThrow(readJsonObject(text))))

const problemsWith = Effect.fn("VendorAlchemyEdges.problemsWith")(function* (
  root: string,
  edit: (packages: Packages) => Packages
) {
  const pin = yield* readPin(root)
  const state = yield* pinState({ root, pin: Pin.make({ ...pin, packages: edit(pin.packages) }) })
  return problems(state)
})

const awsOnly =
  (change: (kept: PinnedPackage) => PinnedPackage) =>
  (packages: Packages): Packages =>
    A.map(packages, (kept) => (kept.package === "@alchemy.run/aws" ? change(kept) : kept))

const awsBuild: Build = {
  name: "@alchemy.run/aws",
  commit: PINNED,
  manifest: { name: "@alchemy.run/aws", version: "2.0.0-beta.2", license: "Apache-2.0" },
  links: []
}

const alchemyBuild = (manifest: Manifest): Build => ({
  name: "alchemy",
  commit: PINNED,
  manifest: { name: "alchemy", version: "2.0.0-beta.2", ...manifest },
  links: []
})

const vercelOf = Effect.fn("VendorAlchemyEdges.vercelOf")(function* () {
  const served = yield* upstreamBuilds()
  return A.filter(served, (one) => one.name === "@distilled.cloud/vercel")
})

const servedWith = Effect.fn("VendorAlchemyEdges.servedWith")(function* (
  alchemyOf: (aws: Served) => Effect.Effect<Manifest, SchemaError>
) {
  const aws = yield* servedOf(awsBuild)
  const manifest = yield* alchemyOf(aws)
  const alchemy = yield* servedOf(alchemyBuild(manifest))
  const vercel = yield* vercelOf()
  return [aws, ...vercel, alchemy]
})

const repinFails = Effect.fn("VendorAlchemyEdges.repinFails")(function* ({
  root,
  served,
  behaviour = "installs",
  target = "main",
  distilled = O.some(DISTILLED)
}: {
  readonly root: string
  readonly served: ReadonlyArray<Served>
  readonly behaviour?: InstallBehaviour
  readonly target?: string
  readonly distilled?: O.Option<string>
}) {
  const { exit } = yield* repinIn({ root, target, behaviour, upstream: { served, tampered: [], distilled } })
  const errors = yield* TestConsole.errorLines
  return { message: failureMessage(exit), errors: textLines(errors) }
}, withConsole)

const bareRepo = Effect.fn("VendorAlchemyEdges.bareRepo")(function* (manifest: Manifest) {
  const fs = yield* FileSystem.FileSystem
  const root = yield* fs.makeTempDirectoryScoped()
  yield* writeFile({ root, file: "package.json", text: writeJson({ name: "bare", private: true, ...manifest }) })
  yield* writeFile({ root, file: "bun.lock", text: lockText([]) })
  yield* git(root, ["init", "-q", "-b", "main"])
  yield* git(root, ["config", "user.email", "vendor@example.test"])
  yield* git(root, ["config", "user.name", "Vendor Test"])
  yield* git(root, ["config", "commit.gpgsign", "false"])
  yield* committed(root, "bare")
  return root
})

const fileEntry = (path: string, text: string): ArchiveEntry => {
  const body = encoder.encode(text)
  return { header: Tar.file(path, body).header, body }
}

const readFails = Effect.fn("VendorAlchemyEdges.readFails")(function* (entries: ReadonlyArray<ArchiveEntry>) {
  const bytes = yield* writeArchive(entries)
  const error = yield* Effect.flip(readArchive(bytes))
  return error.message
})

const keptOne = PinnedPackage.make({
  package: "alchemy",
  version: "2.0.0-beta.2",
  license: null,
  commit: PINNED,
  file: "alchemy-2222222.tgz",
  bytes: 1,
  sha256: Str.repeat(64)("a"),
  registryAddress: "https://pkg.alchemy.run/alchemy",
  registryBytes: 1,
  registrySha256: Str.repeat(64)("a"),
  addressesRewritten: 0,
  linksLeftOut: []
})

const pinOfOne = Pin.make({ commit: PINNED, distilledCommit: O.none(), pinnedOn: "2026-12-29", packages: [keptOne] })

const editOf = (raw: string) =>
  manifestEdit({ name: "alchemy", raw, commit7, builtFrom: commit7, versionOf: () => "2.0.0-beta.2", linksLeftOut: [] })

type Installed = R.ReadonlyRecord<string, Manifest>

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

const npm = ProxyAsked.make({ verdict: "Reached", host: "registry.npmjs.org" })
const github = ProxyAsked.make({ verdict: "Reached", host: "github.com" })

const proxyAnswering = (asked: ReadonlyArray<ProxyAsked>) =>
  RefusingProxy.of({ open: Effect.succeed({ port: 4873, asked: Effect.succeed(asked) }) })

const provedAt = Effect.fn("VendorAlchemyEdges.provedAt")(function* ({
  root,
  asked,
  installed = keptInstall
}: {
  readonly root: string
  readonly asked: ReadonlyArray<ProxyAsked>
  readonly installed?: Installed
}) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const pin = yield* readPin(root)
  const work = yield* fs.makeTempDirectoryScoped()
  const tree = yield* Ref.make<ReadonlyArray<string>>([])
  const linked = yield* Ref.make(O.none<string>())
  const run = Effect.fn("VendorAlchemyEdges.run")(
    function* (one: VendorRun) {
      const listed = yield* fs.readDirectory(one.cwd, { recursive: true })
      const link = yield* Effect.option(fs.readLink(path.join(one.cwd, "linked.json")))
      yield* Ref.set(tree, listed)
      yield* Ref.set(linked, link)
      yield* Effect.forEach(
        R.toEntries(installed),
        Effect.fnUntraced(function* ([name, manifest]) {
          const folder = path.join(one.cwd, "node_modules", name)
          yield* fs.makeDirectory(folder, { recursive: true })
          yield* fs.writeFileString(path.join(folder, "package.json"), writeJson(manifest))
        }),
        { concurrency: 1, discard: true }
      )
      return 0
    },
    Effect.mapError(DomainError.newCauseMessage("The fake install failed"))
  )
  const exit = yield* installWithoutRegistry({ root, pin, work }).pipe(
    Effect.provideService(RefusingProxy, proxyAnswering(asked)),
    Effect.provideService(VendorRuns, VendorRuns.of({ run })),
    Effect.exit
  )
  const logs = yield* TestConsole.logLines
  const errors = yield* TestConsole.errorLines
  return {
    message: failureMessage(exit),
    tree: yield* Ref.get(tree),
    linked: yield* Ref.get(linked),
    logs: textLines(logs),
    wrong: A.filter(textLines(errors), Str.startsWith("  wrong: "))
  }
}, withConsole)

const provingRuns = (runs: Ref.Ref<ReadonlyArray<VendorRun>>) =>
  Layer.effect(
    VendorRuns,
    Effect.gen(function* () {
      const inner = yield* VendorRuns
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const installKept = Effect.fn("VendorAlchemyEdges.installKept")(
        function* (tree: string) {
          const pin = yield* readPin(tree)
          yield* Effect.forEach(
            pin.packages,
            Effect.fnUntraced(function* (kept) {
              const bytes = yield* fs.readFile(path.join(tree, "vendor/alchemy", kept.file))
              const archive = yield* readArchive(bytes)
              const folder = path.join(tree, "node_modules", kept.package)
              yield* fs.makeDirectory(folder, { recursive: true })
              yield* fs.writeFileString(path.join(folder, "package.json"), archive.manifestRaw)
            }),
            { concurrency: 1, discard: true }
          )
        },
        Effect.orDie,
        Effect.provideService(FileSystem.FileSystem, fs),
        Effect.provideService(Path.Path, path)
      )
      const run = (asked: VendorRun) =>
        A.contains(asked.args, "--ignore-scripts")
          ? Effect.andThen(installKept(asked.cwd), inner.run(asked))
          : inner.run(asked)
      return VendorRuns.of({ run })
    })
  ).pipe(Layer.provide(fakeRuns({ runs, behaviour: "installs" })))

layer(Layer.mergeAll(NodeTestLayer, TestConsole.layer), { timeout: "60 seconds" })("vendor alchemy edges", (it) => {
  describe("check", () => {
    const pinEdits: ReadonlyArray<{
      readonly title: string
      readonly edit: (packages: Packages) => Packages
      readonly wrong: string
    }> = [
      {
        title: "a package sources.json lists twice",
        edit: (packages) => A.appendAll(packages, A.take(packages, 1)),
        wrong: "vendor/alchemy/sources.json: lists @alchemy.run/aws more than once"
      },
      {
        title: "an archive kept under another name",
        edit: awsOnly((kept) => PinnedPackage.make({ ...kept, file: "aws.tgz" })),
        wrong: `vendor/alchemy/sources.json: @alchemy.run/aws is kept as aws.tgz, not ${awsFile}`
      },
      {
        title: "an address that is not a build address",
        edit: awsOnly((kept) => PinnedPackage.make({ ...kept, registryAddress: "https://example.test/x.tgz" })),
        wrong:
          "vendor/alchemy/sources.json: @alchemy.run/aws names https://example.test/x.tgz, which is not a build address"
      },
      {
        title: "a count of replaced addresses that does not fit the digests",
        edit: awsOnly((kept) => PinnedPackage.make({ ...kept, addressesRewritten: 1 })),
        wrong:
          "vendor/alchemy/sources.json: @alchemy.run/aws says 1 address(es) replaced and 0 link(s) left out, which does not fit its two digests"
      }
    ]

    for (const { title, edit, wrong } of pinEdits) {
      it.effect(`finds ${title}`, () =>
        Effect.gen(function* () {
          const root = yield* pinnedFixture()
          const found = yield* problemsWith(root, edit)
          expect(found).toContain(wrong)
        })
      )
    }

    const fileEdits: ReadonlyArray<{
      readonly title: string
      readonly file: string
      readonly edit: (text: string) => string
      readonly wrong: ReadonlyArray<string>
    }> = [
      {
        title: "an override the pin writes that is missing",
        file: "package.json",
        edit: editedJson(withSection("overrides", (overrides) => R.remove(overrides, "alchemy"))),
        wrong: ['package.json: overrides["alchemy"] is missing, not "file:vendor/alchemy/alchemy-2222222.tgz"']
      },
      {
        title: "an override naming a file of a package that is not pinned",
        file: "package.json",
        edit: editedJson(withSection("overrides", R.set("@fixture/ghost", "file:vendor/alchemy/ghost-2222222.tgz"))),
        wrong: ['package.json: overrides["@fixture/ghost"] names a file of a package that is not pinned']
      },
      {
        title: "a patch key naming a vendored file that is not pinned",
        file: "package.json",
        edit: editedJson(
          withSection("patchedDependencies", (patched) =>
            R.union(
              patched,
              {
                "left-pad@1.3.0": "patches/left-pad.patch",
                "other@vendor/alchemy/alchemy-2222222.tgz": "patches/other.patch",
                "ghost@vendor/alchemy/ghost.tgz": "patches/ghost.patch"
              },
              (_, added) => added
            )
          )
        ),
        wrong: [
          "package.json: patchedDependencies names ghost@vendor/alchemy/ghost.tgz, which is not a pinned file: bun installs it unpatched"
        ]
      },
      {
        title: "a workspace asking for a package of the family that is not pinned",
        file: "packages/runners/package.json",
        edit: editedJson(
          withSection("devDependencies", (section) =>
            R.union(section, { "@alchemy.run/ghost": "1.0.0", "left-pad": "1.3.0" }, (_, added) => added)
          )
        ),
        wrong: [
          "packages/runners/package.json: devDependencies asks for @alchemy.run/ghost, a package of the family that is not pinned"
        ]
      },
      {
        title: "a lock that is not a Bun lockfile",
        file: "bun.lock",
        edit: () => "[]",
        wrong: ["bun.lock: is not a Bun lockfile with a packages section"]
      },
      {
        title: "lock entries resolving to an unpinned file or to another version",
        file: "bun.lock",
        edit: Str.replace(
          '"packages": {',
          A.join(
            [
              '"packages": {',
              '    "odd": [42],',
              '    "bare": ["bare"],',
              '    "ghost": ["ghost@vendor/alchemy/ghost.tgz", {}, "sha512-x"],',
              '    "alchemy/again": ["alchemy@1.0.0", {}, "sha512-x"],'
            ],
            "\n"
          )
        ),
        wrong: [
          "bun.lock: ghost resolves to vendor/alchemy/ghost.tgz, which is not a pinned file",
          "bun.lock: alchemy/again resolves to alchemy@1.0.0, not alchemy@vendor/alchemy/alchemy-2222222.tgz"
        ]
      },
      {
        title: "a README without the part that names the pin",
        file: "vendor/alchemy/README.md",
        edit: () => "# Vendored Alchemy\n",
        wrong: ["vendor/alchemy/README.md: the part between pin:start and pin:end is missing"]
      }
    ]

    for (const { title, file, edit, wrong } of fileEdits) {
      it.effect(`finds ${title}, and nothing else`, () =>
        Effect.gen(function* () {
          const root = yield* pinnedFixture()
          yield* editFile({ root, file, edit })
          const found = yield* problemsIn(root)
          expect(found).toEqual(wrong)
        })
      )
    }

    it.effect("refuses a root package.json that is not a JSON object", () =>
      Effect.gen(function* () {
        const root = yield* pinnedFixture()
        yield* writeFile({ root, file: "package.json", text: "[]\n" })
        const error = yield* Effect.flip(problemsIn(root))
        expect(error.message).toBe("package.json is not a JSON object")
      })
    )
  })

  describe("archives", () => {
    it.effect("refuses an archive with no entries", () =>
      Effect.gen(function* () {
        const message = yield* readFails([])
        expect(message).toBe("The archive is empty")
      })
    )

    it.effect("refuses an archive with an entry outside its top folder", () =>
      Effect.gen(function* () {
        const message = yield* readFails([fileEntry("package/package.json", "{}"), fileEntry("other/x", "x")])
        expect(message).toBe("The archive holds other/x (File), which a repin does not keep")
      })
    )

    it.effect("refuses an archive without a package.json in its top folder", () =>
      Effect.gen(function* () {
        const message = yield* readFails([fileEntry("package/index.js", "export {}\n")])
        expect(message).toBe("The archive has no package/package.json")
      })
    )

    it.effect("writes directories and links without a target as they were read", () =>
      Effect.gen(function* () {
        const link = Tar.symlink("package/link", "index.js").header
        const bytes = yield* writeArchive([
          { header: Tar.directory("package/").header, body: new Uint8Array(0) },
          fileEntry("package/package.json", '{"name":"x","version":"1.0.0"}'),
          { header: { ...link, linkTarget: undefined }, body: new Uint8Array(0) }
        ])
        const archive = yield* readArchive(bytes)
        expect(A.map(archive.entries, ({ header }) => [header.path, header.type])).toEqual([
          ["package/", "Directory"],
          ["package/package.json", "File"],
          ["package/link", "Symlink"]
        ])
        expect(archive.links).toEqual(["link"])
        expect(archive.manifestRaw).toBe('{"name":"x","version":"1.0.0"}')
      })
    )
  })

  describe("rules", () => {
    it("refuses a manifest that is not JSON", () => {
      expect(Result.getFailure(editOf("not json"))).toEqual(
        O.some("alchemy: its package.json is not a package manifest")
      )
    })

    it("refuses a manifest that still names the build registry", () => {
      const raw = writeJson({ name: "alchemy", version: "2.0.0-beta.2", homepage: "https://pkg.alchemy.run" })
      expect(Result.getFailure(editOf(raw))).toEqual(O.some("alchemy: its package.json still names the build registry"))
    })

    it.effect("refuses a manifest that is no package manifest once the notice is added", () =>
      Effect.gen(function* () {
        const address = yield* encodeAddress({ package: "@alchemy.run/aws", sha256: Str.repeat(64)("a") })
        const raw = writeJson({ dependencies: { "@alchemy.run/aws": address } })
        expect(Result.getFailure(editOf(raw))).toEqual(
          O.some("alchemy: its package.json is not a manifest once the notice is added")
        )
      })
    )

    it("keeps the patch key of a package the pin does not keep", () => {
      const wired = wireRoot(pinOfOne)({ patchedDependencies: { "left-pad@1.3.0": "patches/left-pad.patch" } })
      expect(wired.patchedDependencies).toEqual({ "left-pad@1.3.0": "patches/left-pad.patch" })
    })

    it("names no Distilled commit and a package without a licence in the README part", () => {
      const section = pinSection(pinOfOne)
      expect(section).toContain("| none stated |")
      expect(section).not.toContain("Distilled commit")
    })
  })

  describe("repin", () => {
    it.effect("fails when an address names another package", () =>
      Effect.gen(function* () {
        const root = yield* fixture()
        const served = yield* servedWith((aws) =>
          Effect.succeed({ dependencies: { "@alchemy.run/aws": aws.address, "@alchemy.run/extra": aws.address } })
        )
        const { message, errors } = yield* repinFails({ root, served })
        expect(message).toBe("The repin failed; the files it changed are back as they were.")
        expect(errors).toContain("@alchemy.run/extra: its address names @alchemy.run/aws")
        const after = yield* status(root)
        expect(after).toBe("")
      })
    )

    it.effect("fails when a build's package.json names another package", () =>
      Effect.gen(function* () {
        const root = yield* fixture()
        const aws = yield* servedOf({
          ...awsBuild,
          manifest: { name: "@alchemy.run/wrong", version: "2.0.0-beta.2" }
        })
        const alchemy = yield* servedOf(alchemyBuild({ dependencies: { "@alchemy.run/aws": aws.address } }))
        const vercel = yield* vercelOf()
        const { errors } = yield* repinFails({ root, served: [aws, ...vercel, alchemy] })
        expect(errors).toContain("@alchemy.run/aws: its package.json names @alchemy.run/wrong")
      })
    )

    it.effect("fails when two packages name two builds of one package", () =>
      Effect.gen(function* () {
        const root = yield* fixture()
        const served = yield* servedWith(
          Effect.fnUntraced(function* () {
            const other = yield* encodeAddress({ package: "@alchemy.run/aws", sha256: Str.repeat(64)("e") })
            return { dependencies: { "@alchemy.run/aws": other } }
          })
        )
        const { errors } = yield* repinFails({ root, served })
        expect(errors).toContain("@alchemy.run/aws: two packages name two builds of it")
      })
    )

    it.effect("fails when a package has no build and the commit pins no Distilled submodule", () =>
      Effect.gen(function* () {
        const root = yield* fixture()
        const served = yield* upstreamBuilds()
        const { errors } = yield* repinFails({ root, served, distilled: O.none() })
        expect(errors).toContain(
          "@distilled.cloud/vercel: no build of commit 2222222, and that commit pins no Distilled submodule"
        )
      })
    )

    it.effect("fails when neither the commit nor its Distilled commit has a build of a package", () =>
      Effect.gen(function* () {
        const root = yield* fixture()
        const served = yield* upstreamBuilds()
        const { errors } = yield* repinFails({
          root,
          served: A.filter(served, (one) => one.name !== "@distilled.cloud/vercel")
        })
        expect(errors).toContain("@distilled.cloud/vercel: no build of commit 2222222 or of Distilled commit 3333333")
      })
    )

    it.effect("fails when a kept manifest still names the build registry", () =>
      Effect.gen(function* () {
        const root = yield* fixture()
        const served = yield* servedWith((aws) =>
          Effect.succeed({ dependencies: { "@alchemy.run/aws": aws.address }, homepage: "https://pkg.alchemy.run" })
        )
        const { errors } = yield* repinFails({ root, served })
        expect(errors).toContain("alchemy: its package.json still names the build registry")
      })
    )

    it.effect("names its own version for a sibling address the closure does not keep and keeps no licence", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const root = yield* fixture()
        const served = yield* servedWith(
          Effect.fnUntraced(function* (aws) {
            const dev = yield* encodeAddress({ package: "@alchemy.run/dev", sha256: Str.repeat(64)("d") })
            return { dependencies: { "@alchemy.run/aws": aws.address }, devDependencies: { "@alchemy.run/dev": dev } }
          })
        )
        const { message } = yield* repinFails({ root, served })
        expect(message).toBe("succeeded")
        const pin = yield* readPin(root)
        const alchemy = O.getOrThrow(A.findFirst(pin.packages, (kept) => kept.package === "alchemy"))
        expect(alchemy.license).toBeNull()
        expect(alchemy.addressesRewritten).toBe(2)
        const bytes = yield* fs.readFile(path.join(root, "vendor/alchemy", alchemy.file))
        const archive = yield* readArchive(bytes)
        expect(archive.manifestRaw).toContain(
          `"@alchemy.run/dev": "${siblingSpec({ version: "2.0.0-beta.2", commit7 })}"`
        )
      })
    )

    it.effect("pins a repository that names Alchemy only in its own dependencies, with no Distilled commit", () =>
      Effect.gen(function* () {
        const root = yield* bareRepo({ dependencies: { alchemy: "2.0.0-beta.1" } })
        const served = yield* upstreamBuilds()
        const { message } = yield* repinFails({ root, served })
        expect(message).toBe("succeeded")
        const pin = yield* readPin(root)
        expect(pin.distilledCommit).toEqual(O.none())
        expect(A.map(pin.packages, (kept) => kept.package)).toEqual(["@alchemy.run/aws", "alchemy"])
        const problemsFound = yield* problemsIn(root)
        expect(problemsFound).toEqual([])
      })
    )

    it.effect("refuses a repository that names no Alchemy package", () =>
      Effect.gen(function* () {
        const root = yield* bareRepo({ dependencies: { "left-pad": "1.3.0" } })
        const served = yield* upstreamBuilds()
        const { message, errors } = yield* repinFails({ root, served })
        expect(message).toBe("The repin failed; the files it changed are back as they were.")
        expect(errors).toContain("Nothing in package.json or the workspaces names an Alchemy package.")
      })
    )

    it.effect("prints a package the new pin no longer keeps", () =>
      Effect.gen(function* () {
        const root = yield* pinnedFixture()
        const drop = (section: Manifest) => R.remove(section, "@distilled.cloud/vercel")
        yield* editFile({
          root,
          file: "package.json",
          edit: editedJson((manifest) => withSection("overrides", drop)(withSection("catalog", drop)(manifest)))
        })
        yield* editFile({
          root,
          file: "packages/infra/package.json",
          edit: editedJson(withSection("dependencies", drop))
        })
        yield* committed(root, "no vercel")
        const served = yield* upstreamBuilds()
        const { message, errors } = yield* repinFails({ root, served })
        expect(message).toBe("succeeded")
        expect(errors).toContain("  gone since the last pin: @distilled.cloud/vercel")
        const pin = yield* readPin(root)
        expect(A.map(pin.packages, (kept) => kept.package)).toEqual(["@alchemy.run/aws", "alchemy"])
      })
    )

    it.effect("passes when the install names none of the archives and says so", () =>
      Effect.gen(function* () {
        const root = yield* fixture()
        const served = yield* upstreamBuilds()
        const { message, errors } = yield* repinFails({ root, served, behaviour: "names none of the archives" })
        expect(message).toBe("succeeded")
        expect(errors).toContain("  @alchemy.run/aws: nothing installs it, so bun.lock does not name it")
      })
    )

    it.effect("fails when the install writes no hash bun.lock can carry", () =>
      Effect.gen(function* () {
        const root = yield* fixture()
        const served = yield* upstreamBuilds()
        const { message, errors } = yield* repinFails({ root, served, behaviour: "writes no hashes" })
        expect(message).toBe("The repin failed; the files it changed are back as they were.")
        expect(errors).toContain(
          `bun.lock has no entry with an integrity for ${lockKey({ name: "@alchemy.run/aws", file: awsFile })}`
        )
        const after = yield* status(root)
        expect(after).toBe("")
      })
    )

    it.effect("leaves a new file outside vendor/alchemy that a failed install wrote", () =>
      Effect.gen(function* () {
        const root = yield* fixture()
        const served = yield* upstreamBuilds()
        const { message } = yield* repinFails({ root, served, behaviour: "fails and leaves a new patch" })
        expect(message).toBe("The repin failed; the files it changed are back as they were.")
        const after = yield* status(root)
        expect(after).toBe("?? patches/new.patch")
      })
    )

    it.effect("prints the cause of an install that died and puts the files back", () =>
      Effect.gen(function* () {
        const root = yield* fixture()
        const served = yield* upstreamBuilds()
        const { message, errors } = yield* repinFails({ root, served, behaviour: "dies" })
        expect(message).toBe("The repin failed; the files it changed are back as they were.")
        expect(A.some(errors, Str.includes("The fake install died"))).toBe(true)
        const after = yield* status(root)
        expect(after).toBe("")
      })
    )

    it.effect("fails on a README without the pin markers", () =>
      Effect.gen(function* () {
        const root = yield* pinnedFixture()
        yield* writeFile({ root, file: "vendor/alchemy/README.md", text: "# Vendored Alchemy\n" })
        yield* committed(root, "plain README")
        const served = yield* upstreamBuilds()
        const { message, errors } = yield* repinFails({ root, served })
        expect(message).toBe("The repin failed; the files it changed are back as they were.")
        expect(errors).toContain("vendor/alchemy/README.md has no <!-- pin:start --> and <!-- pin:end --> markers")
        const after = yield* status(root)
        expect(after).toBe("")
      })
    )

    it.effect("pins the commit asked for when a pull request's head moved on", () =>
      Effect.gen(function* () {
        const root = yield* fixture()
        const served = yield* upstreamBuilds()
        const { message, errors } = yield* repinFails({ root, served, target: "pr:12:2222222" })
        expect(message).toBe("succeeded")
        expect(errors).toContain(
          "Pull request #12's head is now 5555555; pinning 2222222, as asked. https://github.com/alchemy-run/alchemy/pull/12"
        )
        const pin = yield* readPin(root)
        expect(pin.commit).toBe(PINNED)
        expect(pin.pullRequest).toEqual(O.some(12))
      })
    )

    it.effect(
      "proves the install without the build registry when asked to",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem
        const root = yield* fixture()
        const work = yield* fs.makeTempDirectoryScoped()
        const served = yield* upstreamBuilds()
        const runs = yield* Ref.make<ReadonlyArray<VendorRun>>([])
        const exit = yield* alchemyRepin({ root, target: "main", install: O.some(work) }).pipe(
          Effect.provide([
            fakeUpstream({ served, tampered: [] }),
            provingRuns(runs),
            Layer.succeed(RefusingProxy, proxyAnswering([npm]))
          ]),
          Effect.exit
        )
        expect(failureMessage(exit)).toBe("succeeded")
        const errors = yield* TestConsole.errorLines
        expect(errors).toContain(
          "7. An install of a copy of this tree, frozen, from an empty cache, refused the build registry"
        )
        const logs = yield* TestConsole.logLines
        expect(
          A.some(
            textLines(logs),
            Str.startsWith("  installed from an empty cache without the build registry: 3 pinned")
          )
        ).toBe(true)
        const asked = yield* Ref.get(runs)
        expect(A.map(asked, (run) => run.args)).toEqual([
          ["install"],
          ["install", "--frozen-lockfile", "--ignore-scripts"]
        ])
      }, withConsole)
    )
  })

  describe("install proof", () => {
    it.effect("copies what git lists: links as links, and neither deleted files nor folders", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const root = yield* pinnedFixture()
        yield* writeFile({ root, file: "gone.txt", text: "gone\n" })
        yield* writeFile({ root, file: "swapped", text: "a file now\n" })
        yield* fs.symlink("package.json", path.join(root, "linked.json"))
        yield* committed(root, "extra files")
        yield* fs.remove(path.join(root, "gone.txt"))
        yield* fs.remove(path.join(root, "swapped"))
        yield* fs.makeDirectory(path.join(root, "swapped"))
        yield* writeFile({ root, file: "notes/untracked.txt", text: "not tracked\n" })
        yield* editFile({
          root,
          file: "patches/@alchemy.run%2Faws@2.0.0-beta.1.patch",
          edit: (text) => `${text}diff --git a/z b/z\n`
        })
        const { message, tree, linked } = yield* provedAt({ root, asked: [npm] })
        expect(message).toBe("succeeded")
        expect(tree).toEqual(
          expect.arrayContaining([
            "linked.json",
            "notes/untracked.txt",
            "patches/@alchemy.run%2Faws@2.0.0-beta.1.patch"
          ])
        )
        expect(tree).not.toContain("gone.txt")
        expect(tree).not.toContain("swapped")
        expect(linked).toEqual(O.some("package.json"))
      })
    )

    it.effect("counts each host the install reached once per request, by host", () =>
      Effect.gen(function* () {
        const root = yield* pinnedFixture()
        const { message, logs } = yield* provedAt({ root, asked: [npm, github, npm] })
        expect(message).toBe("succeeded")
        expect(A.filter(logs, Str.startsWith("  passed through: "))).toEqual([
          "  passed through: github.com (1)",
          "  passed through: registry.npmjs.org (2)"
        ])
      })
    )

    it.effect("fails on an installed package.json that is not a manifest", () =>
      Effect.gen(function* () {
        const root = yield* pinnedFixture()
        const { message, wrong } = yield* provedAt({
          root,
          asked: [npm],
          installed: R.set(keptInstall, "alchemy", { name: "alchemy" })
        })
        expect(message).toBe("The install without the build registry failed.")
        expect(wrong).toEqual(["  wrong: alchemy: its installed package.json is not a manifest"])
      })
    )
  })
})
