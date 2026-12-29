/**
 * The repin: the build of one Alchemy commit, fetched, checked against the hashes in its addresses, kept in
 * `vendor/alchemy`, and wired into the manifests, `bun.lock` and the README; every file it changed is put back when a
 * step fails.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Cause from "effect/Cause"
import * as Console from "effect/Console"
import type * as Data from "effect/Data"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import { pipe } from "effect/Function"
import * as HashSet from "effect/HashSet"
import * as MutableHashMap from "effect/MutableHashMap"
import * as O from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as P from "effect/Predicate"
import * as R from "effect/Record"
import * as Ref from "effect/Ref"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import type * as Digest from "effect/crypto/Digest"

import { Git } from "@beep/git/Git"
import { DomainError } from "@beep/repo-utils"

import type { PullRequestNumber } from "../Vendor.schemas.ts"
import { PackageManifest, Pin, PinTarget, PinnedPackage, RegistryAddress, RegistryFile } from "../Vendor.schemas.ts"
import { alchemyCheck, readPin, workspaceManifests } from "./AlchemyCheck.ts"
import { installWithoutRegistry } from "./AlchemyInstall.ts"
import type { Archive } from "./AlchemyTarball.ts"
import { keptArchive, readArchive, sha256Hex, sha512Integrity } from "./AlchemyTarball.ts"
import { AlchemyUpstream } from "./AlchemyUpstream.service.ts"
import {
  alchemyRepository,
  familyDependencies,
  isAlchemyFamily,
  lockKey,
  lockWithIntegrity,
  manifestEdit,
  needs,
  parseTarget,
  pinnedFile,
  readJsonObject,
  shortCommit,
  vendorFolder,
  wireRoot,
  wireWorkspace,
  withPinSection,
  writeJson
} from "./AlchemyVendor.rules.ts"
import type { RefusingProxy } from "./RefusingProxy.service.ts"
import { VendorRuns } from "./VendorRuns.service.ts"

type Needs = FileSystem.FileSystem | Path.Path | Digest.Digest | Git | AlchemyUpstream | VendorRuns | RefusingProxy

interface Fetched {
  readonly name: string
  readonly commit: string
  readonly file: RegistryFile
  readonly address: string
  readonly data: Uint8Array
  readonly archive: Archive
  readonly manifest: PackageManifest
}

interface Wanted {
  readonly name: string
  readonly file: RegistryFile
}

interface Kept {
  readonly source: PinnedPackage
  readonly bytes: Uint8Array
}

interface SavedFile {
  readonly path: string
  readonly bytes: Uint8Array
  readonly sha256: string
}

type Saved = ReadonlyArray<SavedFile>

const failed = (message: string) => DomainError.newMessage(message)
const isRecord = S.is(S.Record(S.String, S.Unknown))
const recordOf = (value: unknown): R.ReadonlyRecord<string, unknown> => (isRecord(value) ? value : {})
const decodeAddress = S.decodeUnknownEffect(RegistryAddress)
const encodeAddress = S.encodeEffect(RegistryAddress)
const byName = Order.mapInput(Order.String, (entry: Fetched) => entry.name)
const readmeSeed = `# Vendored Alchemy\n\n<!-- pin:start -->\n<!-- pin:end -->\n`
const overriddenName = (key: string): string => O.getOrElse(A.last(Str.split(key, ">")), () => key)

const rootNames = ({
  root,
  workspaces
}: {
  readonly root: R.ReadonlyRecord<string, unknown>
  readonly workspaces: ReadonlyArray<{ readonly manifest: R.ReadonlyRecord<string, unknown> }>
}): ReadonlyArray<string> =>
  A.sort(
    A.dedupe([
      ...A.filter(R.keys(recordOf(root["catalog"])), isAlchemyFamily),
      ...A.filter(A.map(R.keys(recordOf(root["overrides"])), overriddenName), isAlchemyFamily),
      ...A.map(familyDependencies(root), ([name]) => name),
      ...A.flatMap(workspaces, ({ manifest }) => A.map(familyDependencies(manifest), ([name]) => name))
    ]),
    Order.String
  )

const fetchOne = Effect.fn("RepoCli.Vendor.fetchOne")(function* ({
  name,
  file,
  commit
}: {
  readonly name: string
  readonly file: RegistryFile
  readonly commit: string
}): Effect.fn.Return<Fetched, DomainError, AlchemyUpstream | Digest.Digest> {
  const upstream = yield* AlchemyUpstream
  if (file.package !== name) return yield* failed(`${name}: its address names ${file.package}`)
  const address = yield* encodeAddress(file).pipe(Effect.mapError(DomainError.newCause(`${name}: no address`)))
  const data = yield* upstream.download({ address, name })
  const sha256 = yield* sha256Hex(data)
  if (sha256 !== file.sha256) return yield* failed(`${address}: the bytes are not the ones its address names`)
  const archive = yield* readArchive(data).pipe(Effect.mapError(DomainError.newCauseMessage(`${name}`)))
  yield* Effect.forEach(
    archive.links,
    (link) => Console.error(`  ${name}: left out the symbolic link ${link}, as npm pack does`),
    { concurrency: 1, discard: true }
  )
  const manifest = yield* PackageManifest.decodeJson(archive.manifestRaw).pipe(
    Effect.mapError(DomainError.newCause(`${name}: its package.json is not a package manifest`))
  )
  if (manifest.name !== name) return yield* failed(`${name}: its package.json names ${manifest.name}`)
  return { name, commit, file, address, data, archive, manifest }
})

const walked = Effect.fn("RepoCli.Vendor.walked")(function* ({
  start,
  found,
  commit
}: {
  readonly start: ReadonlyArray<Wanted>
  readonly found: MutableHashMap.MutableHashMap<string, Fetched>
  readonly commit: string
}): Effect.fn.Return<void, DomainError, AlchemyUpstream | Digest.Digest> {
  const waiting = [...A.reverse(start)]
  for (let next = waiting.pop(); next !== undefined; next = waiting.pop()) {
    const { name, file } = next
    const before = MutableHashMap.get(found, name)
    if (O.isSome(before)) {
      if (!RegistryFile.equivalence(before.value.file, file)) {
        return yield* failed(`${name}: two packages name two builds of it`)
      }
      continue
    }
    const one = yield* fetchOne({ name, file, commit })
    MutableHashMap.set(found, name, one)
    waiting.push(
      ...A.reverse(A.map(needs(one.manifest), ([sibling, named]): Wanted => ({ name: sibling, file: named })))
    )
  }
})

const located = Effect.fn("RepoCli.Vendor.located")(function* ({
  names,
  commit
}: {
  readonly names: ReadonlyArray<string>
  readonly commit: string
}): Effect.fn.Return<
  { readonly wanted: ReadonlyArray<Wanted>; readonly missing: ReadonlyArray<string> },
  DomainError,
  AlchemyUpstream
> {
  const upstream = yield* AlchemyUpstream
  const answers = yield* Effect.forEach(
    names,
    Effect.fnUntraced(function* (name): Effect.fn.Return<Result.Result<Wanted, string>, DomainError, AlchemyUpstream> {
      const address = yield* upstream.buildAddress({ name, commit })
      if (O.isNone(address)) return Result.fail(name)
      const file = yield* decodeAddress(address.value).pipe(
        Effect.mapError(
          DomainError.newCause(`${name}: ${address.value} is not an archive address of the build registry`)
        )
      )
      return Result.succeed({ name, file })
    }),
    { concurrency: 4 }
  )
  return { wanted: A.getSuccesses(answers), missing: A.getFailures(answers) }
})

const closure = Effect.fn("RepoCli.Vendor.closure")(function* ({
  names,
  commit
}: {
  readonly names: ReadonlyArray<string>
  readonly commit: string
}): Effect.fn.Return<
  { readonly fetched: ReadonlyArray<Fetched>; readonly distilledCommit: O.Option<string> },
  DomainError,
  AlchemyUpstream | Digest.Digest
> {
  const upstream = yield* AlchemyUpstream
  const commit7 = shortCommit(commit)
  const found = MutableHashMap.empty<string, Fetched>()
  const first = yield* located({ names, commit })
  yield* walked({ start: first.wanted, found, commit })
  const missing = A.filter(first.missing, (name) => !MutableHashMap.has(found, name))
  if (A.isReadonlyArrayEmpty(missing)) {
    return { fetched: A.sort(A.fromIterable(MutableHashMap.values(found)), byName), distilledCommit: O.none() }
  }
  const strangers = A.filter(missing, (name) => !Str.startsWith("@distilled.cloud/")(name))
  if (A.isReadonlyArrayNonEmpty(strangers)) {
    return yield* failed(`${A.join(strangers, ", ")}: no build of commit ${commit7}`)
  }
  const distilled = yield* Effect.flatMap(upstream.distilledCommit(commit), (pinned) =>
    Effect.fromOption(pinned, () =>
      failed(`${A.join(missing, ", ")}: no build of commit ${commit7}, and that commit pins no Distilled submodule`)
    )
  )
  const second = yield* located({ names: missing, commit: distilled })
  if (A.isReadonlyArrayNonEmpty(second.missing)) {
    return yield* failed(
      `${A.join(second.missing, ", ")}: no build of commit ${commit7} or of Distilled commit ${shortCommit(distilled)}`
    )
  }
  yield* Effect.forEach(
    second.wanted,
    ({ name }) =>
      Console.error(
        `  ${name}: commit ${commit7} has no build of it; taken from Distilled commit ${shortCommit(distilled)}`
      ),
    { concurrency: 1, discard: true }
  )
  yield* walked({ start: second.wanted, found, commit: distilled })
  return { fetched: A.sort(A.fromIterable(MutableHashMap.values(found)), byName), distilledCommit: O.some(distilled) }
})

const keptOf = Effect.fn("RepoCli.Vendor.keptOf")(function* ({
  fetched,
  commit
}: {
  readonly fetched: ReadonlyArray<Fetched>
  readonly commit: string
}): Effect.fn.Return<ReadonlyArray<Kept>, DomainError, Digest.Digest> {
  const commit7 = shortCommit(commit)
  return yield* Effect.forEach(
    fetched,
    Effect.fnUntraced(function* (entry): Effect.fn.Return<Kept, DomainError, Digest.Digest> {
      const versionOf = (sibling: string): string =>
        pipe(
          A.findFirst(fetched, (other) => other.name === sibling),
          O.map((other) => other.manifest.version),
          O.getOrElse(() => entry.manifest.version)
        )
      const edit = yield* Result.match(
        manifestEdit({
          name: entry.name,
          raw: entry.archive.manifestRaw,
          commit7,
          builtFrom: shortCommit(entry.commit),
          versionOf,
          linksLeftOut: entry.archive.links
        }),
        { onFailure: (why) => Effect.fail(failed(why)), onSuccess: Effect.succeed }
      )
      const bytes =
        edit.rewritten === 0 && A.isReadonlyArrayEmpty(entry.archive.links)
          ? entry.data
          : yield* keptArchive(edit.raw)(entry.archive)
      const source = PinnedPackage.make({
        package: entry.name,
        version: entry.manifest.version,
        license: P.isString(entry.manifest.license) ? entry.manifest.license : null,
        commit: entry.commit,
        file: pinnedFile({ name: entry.name, commit7 }),
        bytes: bytes.length,
        sha256: yield* sha256Hex(bytes),
        registryAddress: entry.address,
        registryBytes: entry.data.length,
        registrySha256: entry.file.sha256,
        addressesRewritten: edit.rewritten,
        linksLeftOut: entry.archive.links
      })
      return { source, bytes }
    }),
    { concurrency: 1 }
  )
})

const writeError = (file: string) => DomainError.newCause(`Failed to write ${file}`)
const readError = (file: string) => DomainError.newCause(`Failed to read ${file}`)

const written = Effect.fn("RepoCli.Vendor.written")(function* ({
  root,
  pin,
  kept
}: {
  readonly root: string
  readonly pin: Pin
  readonly kept: ReadonlyArray<Kept>
}): Effect.fn.Return<void, DomainError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const folder = path.join(root, vendorFolder)
  const sourcesFile = path.join(folder, "sources.json")
  const before = (yield* fs.exists(sourcesFile).pipe(Effect.orElseSucceed(() => false)))
    ? A.map((yield* readPin(root)).packages, (source) => source.package)
    : []
  yield* fs.makeDirectory(folder, { recursive: true }).pipe(Effect.mapError(writeError(vendorFolder)))
  const files = HashSet.fromIterable(A.map(kept, ({ source }) => source.file))
  const old = yield* fs.readDirectory(folder).pipe(Effect.mapError(readError(vendorFolder)))
  yield* Effect.forEach(
    A.filter(old, (name) => Str.endsWith(".tgz")(name) && !HashSet.has(files, name)),
    (name) => fs.remove(path.join(folder, name)).pipe(Effect.mapError(writeError(`${vendorFolder}/${name}`))),
    { concurrency: 1, discard: true }
  )
  yield* Effect.forEach(
    kept,
    ({ source, bytes }) =>
      fs
        .writeFile(path.join(folder, source.file), bytes)
        .pipe(Effect.mapError(writeError(`${vendorFolder}/${source.file}`))),
    { concurrency: 1, discard: true }
  )
  const encoded = yield* Pin.encodeJson(pin).pipe(Effect.mapError(DomainError.newCause("The pin does not encode")))
  yield* fs
    .writeFileString(sourcesFile, `${encoded}\n`)
    .pipe(Effect.mapError(writeError(`${vendorFolder}/sources.json`)))
  const now = A.map(pin.packages, (source) => source.package)
  yield* Effect.forEach(
    A.sort(A.difference(now, before), Order.String),
    (name) => Console.error(`  new since the last pin: ${name}`),
    { concurrency: 1, discard: true }
  )
  yield* Effect.forEach(
    A.sort(A.difference(before, now), Order.String),
    (name) => Console.error(`  gone since the last pin: ${name}`),
    { concurrency: 1, discard: true }
  )
})

const rewritten = Effect.fn("RepoCli.Vendor.rewritten")(function* ({
  file,
  shownAs,
  wire
}: {
  readonly file: string
  readonly shownAs: string
  readonly wire: (manifest: R.ReadonlyRecord<string, unknown>) => R.ReadonlyRecord<string, unknown>
}): Effect.fn.Return<void, DomainError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem
  const text = yield* fs.readFileString(file).pipe(Effect.mapError(readError(shownAs)))
  const manifest = yield* Effect.fromOption(readJsonObject(text), () => failed(`${shownAs} is not a JSON object`))
  const changed = writeJson(wire(manifest))
  if (changed === writeJson(manifest)) return
  yield* fs.writeFileString(file, changed).pipe(Effect.mapError(writeError(shownAs)))
  yield* Console.error(`  ${shownAs}: asks for the new build`)
})

const wired = Effect.fn("RepoCli.Vendor.wired")(function* ({
  root,
  pin
}: {
  readonly root: string
  readonly pin: Pin
}): Effect.fn.Return<void, DomainError, FileSystem.FileSystem | Path.Path> {
  const path = yield* Path.Path
  yield* rewritten({ file: path.join(root, "package.json"), shownAs: "package.json", wire: wireRoot(pin) })
  const workspaces = yield* workspaceManifests(root)
  yield* Effect.forEach(
    workspaces,
    ({ path: shownAs }) => rewritten({ file: path.join(root, shownAs), shownAs, wire: wireWorkspace(pin) }),
    { concurrency: 1, discard: true }
  )
})

const lockHashed = Effect.fn("RepoCli.Vendor.lockHashed")(function* ({
  root,
  kept
}: {
  readonly root: string
  readonly kept: ReadonlyArray<Kept>
}): Effect.fn.Return<void, DomainError, FileSystem.FileSystem | Path.Path | Digest.Digest> {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const file = path.join(root, "bun.lock")
  const lock = yield* fs.readFileString(file).pipe(Effect.mapError(readError("bun.lock")))
  const isNamed = ({ source }: Kept): boolean =>
    Str.includes(`"${lockKey({ name: source.package, file: source.file })}"`)(lock)
  const named = A.filter(kept, isNamed)
  const unnamed = A.filter(kept, P.not(isNamed))
  yield* Effect.forEach(
    unnamed,
    ({ source }) => Console.error(`  ${source.package}: nothing installs it, so bun.lock does not name it`),
    { concurrency: 1, discard: true }
  )
  const entries = yield* Effect.forEach(
    named,
    ({ source, bytes }) =>
      Effect.map(sha512Integrity(bytes), (integrity) => ({
        key: lockKey({ name: source.package, file: source.file }),
        integrity
      })),
    { concurrency: 4 }
  )
  const hashed = yield* Result.match(lockWithIntegrity(entries)(lock), {
    onFailure: (why) => Effect.fail(failed(why)),
    onSuccess: Effect.succeed
  })
  if (hashed !== lock) yield* fs.writeFileString(file, hashed).pipe(Effect.mapError(writeError("bun.lock")))
})

const readmeWritten = Effect.fn("RepoCli.Vendor.readmeWritten")(function* ({
  root,
  pin
}: {
  readonly root: string
  readonly pin: Pin
}): Effect.fn.Return<void, DomainError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const file = path.join(root, vendorFolder, "README.md")
  const there = yield* fs.exists(file).pipe(Effect.orElseSucceed(() => false))
  const text = there
    ? yield* fs.readFileString(file).pipe(Effect.mapError(readError(`${vendorFolder}/README.md`)))
    : readmeSeed
  const next = yield* Effect.fromOption(withPinSection(pin)(text), () =>
    failed(`${vendorFolder}/README.md has no <!-- pin:start --> and <!-- pin:end --> markers`)
  )
  yield* fs.writeFileString(file, next).pipe(Effect.mapError(writeError(`${vendorFolder}/README.md`)))
})

const ran = Effect.fn("RepoCli.Vendor.ran")(function* ({
  root,
  args
}: {
  readonly root: string
  readonly args: ReadonlyArray<string>
}): Effect.fn.Return<void, DomainError, VendorRuns> {
  const runs = yield* VendorRuns
  const code = yield* runs.run({ command: "bun", args, cwd: root })
  if (code !== 0) return yield* failed(`\`bun ${A.join(args, " ")}\` ended with ${code}.`)
})

const pinFiles = Effect.fn("RepoCli.Vendor.pinFiles")(function* (
  root: string
): Effect.fn.Return<ReadonlyArray<string>, DomainError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const filesUnder = Effect.fnUntraced(function* (
    folder: string
  ): Effect.fn.Return<ReadonlyArray<string>, DomainError, FileSystem.FileSystem | Path.Path> {
    const there = yield* fs.exists(path.join(root, folder)).pipe(Effect.orElseSucceed(() => false))
    if (!there) return []
    const names = yield* fs
      .readDirectory(path.join(root, folder), { recursive: true })
      .pipe(Effect.mapError(readError(folder)))
    const files = yield* Effect.filter(
      A.map(names, (name) => path.join(folder, name)),
      (file) =>
        Effect.map(
          Effect.option(fs.stat(path.join(root, file))),
          (info) => O.isSome(info) && info.value.type === "File"
        ),
      { concurrency: 8 }
    )
    return A.sort(files, Order.String)
  })
  const workspaces = yield* workspaceManifests(root)
  return A.dedupe([
    "package.json",
    "bun.lock",
    ...(yield* filesUnder(vendorFolder)),
    ...A.map(workspaces, (workspace) => workspace.path),
    ...(yield* filesUnder("patches"))
  ])
})

const snapshot = Effect.fn("RepoCli.Vendor.snapshot")(function* (
  root: string
): Effect.fn.Return<Saved, DomainError, FileSystem.FileSystem | Path.Path | Digest.Digest> {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const files = yield* pinFiles(root)
  return yield* Effect.forEach(
    files,
    Effect.fnUntraced(function* (file): Effect.fn.Return<SavedFile, DomainError, Digest.Digest> {
      const bytes = yield* fs.readFile(path.join(root, file)).pipe(Effect.mapError(readError(file)))
      return { path: file, bytes, sha256: yield* sha256Hex(bytes) }
    }),
    { concurrency: 4 }
  )
})

const changedSince = Effect.fn("RepoCli.Vendor.changedSince")(function* ({
  root,
  before
}: {
  readonly root: string
  readonly before: Saved
}): Effect.fn.Return<ReadonlyArray<string>, DomainError, FileSystem.FileSystem | Path.Path | Digest.Digest> {
  const now = yield* snapshot(root)
  const paths = A.dedupe([...A.map(before, (file) => file.path), ...A.map(now, (file) => file.path)])
  return A.sort(
    A.filter(paths, (file) => {
      const one = A.findFirst(before, (saved) => saved.path === file)
      const other = A.findFirst(now, (saved) => saved.path === file)
      return !(O.isSome(one) && O.isSome(other) && one.value.sha256 === other.value.sha256)
    }),
    Order.String
  )
})

const putBack = Effect.fn("RepoCli.Vendor.putBack")(function* ({
  root,
  before
}: {
  readonly root: string
  readonly before: Saved
}): Effect.fn.Return<void, DomainError, FileSystem.FileSystem | Path.Path | Digest.Digest> {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const changed = yield* changedSince({ root, before })
  yield* Effect.forEach(
    changed,
    Effect.fnUntraced(function* (file): Effect.fn.Return<void, DomainError> {
      const saved = A.findFirst(before, (one) => one.path === file)
      if (O.isSome(saved)) {
        return yield* fs.writeFile(path.join(root, file), saved.value.bytes).pipe(Effect.mapError(writeError(file)))
      }
      if (Str.startsWith(`${vendorFolder}/`)(file)) {
        yield* fs.remove(path.join(root, file)).pipe(Effect.mapError(writeError(file)))
      }
    }),
    { concurrency: 1, discard: true }
  )
  const hadFolder = A.some(before, (one) => Str.startsWith(`${vendorFolder}/`)(one.path))
  if (hadFolder) return
  const removedIfEmpty = Effect.fnUntraced(function* (folder: string): Effect.fn.Return<void, DomainError> {
    const left = yield* fs
      .readDirectory(path.join(root, folder))
      .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => ["unknown"]))
    if (A.isReadonlyArrayEmpty(left)) {
      yield* fs.remove(path.join(root, folder)).pipe(Effect.mapError(writeError(folder)))
    }
  })
  yield* removedIfEmpty(vendorFolder)
  yield* removedIfEmpty(path.dirname(vendorFolder))
})

const uncommitted = Effect.fn("RepoCli.Vendor.uncommitted")(function* (
  root: string
): Effect.fn.Return<ReadonlyArray<string>, DomainError, FileSystem.FileSystem | Path.Path | Git> {
  const git = yield* Git
  const files = yield* pinFiles(root)
  const entries = yield* git
    .status(root, { untrackedFiles: "all", pathspec: [...files, vendorFolder, "patches"] })
    .pipe(Effect.mapError(DomainError.newCause("Failed to read git status")))
  return A.sort(
    A.map(entries, (entry) => entry.path),
    Order.String
  )
})

interface Resolved {
  readonly commit: string
  readonly pullRequest: O.Option<PullRequestNumber>
}

const pullRequestCommit = Effect.fn("RepoCli.Vendor.pullRequestCommit")(function* ({
  number,
  commit
}: Data.TaggedEnum.Value<PinTarget, "PullRequest">): Effect.fn.Return<Resolved, DomainError, AlchemyUpstream> {
  const upstream = yield* AlchemyUpstream
  const head = yield* upstream.pullRequestHead(number)
  const asked = O.getOrElse(commit, () => head)
  if (!Str.startsWith(asked)(head)) {
    yield* Console.error(
      `Pull request #${number}'s head is now ${shortCommit(head)}; pinning ${asked}, as asked. ${alchemyRepository}/pull/${number}`
    )
  }
  return { commit: yield* upstream.fullCommit(asked), pullRequest: O.some(number) }
})

const resolved = (target: PinTarget): Effect.Effect<Resolved, DomainError, AlchemyUpstream> =>
  AlchemyUpstream.use((upstream) =>
    PinTarget.$match(target, {
      Main: () => Effect.map(upstream.mainCommit, (commit): Resolved => ({ commit, pullRequest: O.none() })),
      Commit: ({ commit }) =>
        Effect.map(upstream.fullCommit(commit), (full): Resolved => ({ commit: full, pullRequest: O.none() })),
      PullRequest: pullRequestCommit
    })
  )

const moved = Effect.fn("RepoCli.Vendor.moved")(function* ({
  root,
  commit,
  pullRequest,
  previous,
  installed,
  install
}: {
  readonly root: string
  readonly commit: string
  readonly pullRequest: O.Option<PullRequestNumber>
  readonly previous: O.Option<Pin>
  readonly installed: Ref.Ref<boolean>
  readonly install: O.Option<string>
}): Effect.fn.Return<Pin, DomainError, Needs> {
  const today = yield* Effect.map(DateTime.now, (now) =>
    DateTime.formatIsoDate(DateTime.setZone(now, DateTime.zoneMakeLocal()))
  )
  const pinnedOn = pipe(
    previous,
    O.filter((pin) => pin.commit === commit),
    O.match({ onNone: () => today, onSome: (pin) => pin.pinnedOn })
  )
  yield* Console.error(`1. The build of commit ${commit}, checked against the hashes in its addresses`)
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const rootText = yield* fs
    .readFileString(path.join(root, "package.json"))
    .pipe(Effect.mapError(readError("package.json")))
  const rootManifest = yield* Effect.fromOption(readJsonObject(rootText), () =>
    failed("package.json is not a JSON object")
  )
  const names = rootNames({ root: rootManifest, workspaces: yield* workspaceManifests(root) })
  if (A.isReadonlyArrayEmpty(names))
    return yield* failed("Nothing in package.json or the workspaces names an Alchemy package.")
  const { fetched, distilledCommit } = yield* closure({ names, commit })
  const kept = yield* keptOf({ fetched, commit })
  const pin = Pin.make({
    commit,
    distilledCommit,
    pullRequest,
    pinnedOn,
    packages: A.map(kept, ({ source }) => source)
  })
  yield* written({ root, pin, kept })
  yield* Console.error(
    "2. The overrides, the catalog and the patch keys in package.json, and each workspace's own versions"
  )
  yield* wired({ root, pin })
  yield* Console.error("3. bun install")
  yield* Ref.set(installed, true)
  yield* ran({ root, args: ["install"] })
  yield* Console.error("4. The hash of each archive, written into bun.lock")
  yield* lockHashed({ root, kept })
  yield* Console.error("5. The README's part that names the pin")
  yield* readmeWritten({ root, pin })
  yield* Console.error("6. The check")
  yield* alchemyCheck(root)
  if (O.isNone(install)) {
    yield* Console.error(
      "7. Left out (no --install): run `bun run beep vendor alchemy check --install` before committing"
    )
    return pin
  }
  yield* Console.error("7. An install of a copy of this tree, frozen, from an empty cache, refused the build registry")
  yield* installWithoutRegistry({ root, pin, work: install.value })
  return pin
})

const wentBack = Effect.fn("RepoCli.Vendor.wentBack")(function* ({
  root,
  before,
  installed,
  cause
}: {
  readonly root: string
  readonly before: Saved
  readonly installed: Ref.Ref<boolean>
  readonly cause: Cause.Cause<DomainError>
}): Effect.fn.Return<boolean, never, FileSystem.FileSystem | Path.Path | Digest.Digest | VendorRuns> {
  yield* O.match(Cause.findErrorOption(cause), {
    onNone: () => Console.error(Cause.pretty(cause)),
    onSome: (error) => Console.error(error.message)
  })
  const changed = yield* changedSince({ root, before }).pipe(
    Effect.orElseSucceed(() => A.map(before, (saved) => saved.path))
  )
  const back = yield* Effect.exit(putBack({ root, before }))
  if (Exit.isFailure(back)) {
    yield* Console.error(
      `Putting the files back failed (${Cause.pretty(back.cause)}); restore them from git: ${wayBackOf({ before, changed })}`
    )
    return false
  }
  if (A.isReadonlyArrayNonEmpty(changed)) {
    yield* Console.error(
      `The repin stopped, and the ${A.length(changed)} file(s) it had changed are back as they were.`
    )
  }
  if (yield* Ref.get(installed)) {
    yield* Console.error("node_modules may hold the other build: putting it back with `bun install --frozen-lockfile`.")
    const runs = yield* VendorRuns
    const code = yield* runs
      .run({ command: "bun", args: ["install", "--frozen-lockfile"], cwd: root })
      .pipe(Effect.orElseSucceed(() => 1))
    if (code !== 0) yield* Console.error("`bun install --frozen-lockfile` failed: run it again by hand.")
  }
  return true
})

const wayBackOf = ({
  before,
  changed
}: {
  readonly before: Saved
  readonly changed: ReadonlyArray<string>
}): string => {
  const tracked = A.filter(changed, (file) => A.some(before, (saved) => saved.path === file))
  const checkout = A.isReadonlyArrayNonEmpty(tracked) ? `git checkout HEAD -- ${A.join(tracked, " ")} && ` : ""
  return `${checkout}git clean -f -- ${vendorFolder} && bun install --frozen-lockfile`
}

/**
 * Move the pin to the build of a target (`main`, a commit, or `pr:<number>[:<commit>]`): fetch the closure the
 * repository asks for, check each archive against its address, keep the archives, wire every manifest, install, write
 * the lock hashes and the README, and run the check; with `install`, also prove a frozen install without the registry
 * in a folder under it.
 *
 * **Details**
 *
 * The repin refuses to start while a file it rewrites holds changes that are not committed. When a step fails, every
 * file it changed is written back, the archives it added are removed and `bun install` runs again. Nothing is
 * committed.
 *
 * **Example** (Compose a repin)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 * import { alchemyRepin } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(Effect.isEffect(alchemyRepin({ root: "/repo", target: "main", install: O.none() }))) // true
 * ```
 *
 * @category effects
 * @since 0.0.0
 */
export const alchemyRepin = Effect.fn("RepoCli.Vendor.alchemyRepin")(function* ({
  root,
  target: asked,
  install
}: {
  readonly root: string
  readonly target: string
  readonly install: O.Option<string>
}): Effect.fn.Return<Pin, DomainError, Needs> {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const target = yield* Effect.fromOption(parseTarget(asked), () =>
    failed(`${asked} is not a target: give main, a commit of 7 to 40 hex digits, or pr:<number>[:<commit>]`)
  )
  const sourcesFile = path.join(root, vendorFolder, "sources.json")
  const hasPin = yield* fs.exists(sourcesFile).pipe(Effect.orElseSucceed(() => false))
  const previous = hasPin ? yield* Effect.asSome(readPin(root)) : O.none<Pin>()
  const { commit, pullRequest } = yield* resolved(target)
  if (O.isSome(previous) && previous.value.commit !== commit) {
    const from = previous.value.commit
    yield* Console.error(
      `From ${shortCommit(from)} to ${shortCommit(commit)}. What Alchemy changed: ${alchemyRepository}/compare/${from}...${commit}`
    )
  }
  const unsaved = yield* uncommitted(root)
  if (A.isReadonlyArrayNonEmpty(unsaved)) {
    return yield* failed(
      `The repin rewrites these files, and they hold changes that are not committed: ${A.join(unsaved, ", ")}. Commit them or set them aside first.`
    )
  }
  const before = yield* snapshot(root)
  const installed = yield* Ref.make(false)
  const restored = yield* Ref.make(true)
  const exit = yield* moved({ root, commit, pullRequest, previous, installed, install }).pipe(
    Effect.onError((cause) =>
      Effect.flatMap(wentBack({ root, before, installed, cause }), (back) => Ref.set(restored, back))
    ),
    Effect.exit
  )
  if (Exit.isFailure(exit)) {
    const back = yield* Ref.get(restored)
    return yield* failed(
      back
        ? "The repin failed; the files it changed are back as they were."
        : "The repin failed, and putting its files back failed too: restore them from git as printed above."
    )
  }
  const changed = yield* changedSince({ root, before })
  yield* Console.error(
    `Nothing is committed. Read \`git status\` and \`git diff\`, then commit. To leave the repin instead: ${wayBackOf({ before, changed })}`
  )
  return exit.value
})
