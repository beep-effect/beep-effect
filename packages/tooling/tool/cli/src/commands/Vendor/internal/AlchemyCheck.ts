/**
 * `beep vendor alchemy check`: the kept archives match `sources.json`, and the root manifest, the workspace manifests,
 * `bun.lock` and the README say what the pin says.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { pipe } from "effect/Function"
import * as HashMap from "effect/HashMap"
import * as HashSet from "effect/HashSet"
import * as O from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as R from "effect/Record"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import type * as Digest from "effect/crypto/Digest"
import * as Jsonc from "effect/encoding/Jsonc"

import { workspaceMembers } from "@beep/repo-cli-kit/RepoWorkspaces"
import { DomainError } from "@beep/repo-utils"

import type { PinnedPackage } from "../Vendor.schemas.ts"
import { Pin, RegistryAddress } from "../Vendor.schemas.ts"
import { sha256Hex, sha512Integrity } from "./AlchemyTarball.ts"
import {
  expectedOverrides,
  isAlchemyFamily,
  keyPackage,
  lockKey,
  namesCatalog,
  pinSection,
  pinnedFile,
  pinnedSectionKeys,
  readJsonObject,
  registryHostsIn,
  shortCommit,
  siblingSpec,
  vendorFolder
} from "./AlchemyVendor.rules.ts"

/**
 * One archive found in the vendor folder, by its digests.
 *
 * @category models
 * @since 0.0.0
 */
export interface KeptFile {
  readonly file: string
  readonly bytes: number
  readonly sha256: string
  readonly integrity: string
}

/**
 * Everything the check compares with the pin, read from the repository.
 *
 * @category models
 * @since 0.0.0
 */
export interface PinState {
  readonly pin: Pin
  readonly onDisk: ReadonlyArray<string>
  readonly kept: ReadonlyArray<KeptFile>
  readonly root: R.ReadonlyRecord<string, unknown>
  readonly workspaces: ReadonlyArray<{ readonly path: string; readonly manifest: R.ReadonlyRecord<string, unknown> }>
  readonly lock: string
  readonly readme: string
}

const sectionKeys = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"] as const
const BunLock = S.Struct({ packages: S.Record(S.String, S.Array(S.Unknown)) })
const decodeLock = S.decodeUnknownOption(BunLock)
const decodeAddress = S.decodeUnknownOption(RegistryAddress)
const isText = S.is(S.String)

const isRecord = S.is(S.Record(S.String, S.Unknown))

const entriesOf = (value: unknown): ReadonlyArray<readonly [string, unknown]> =>
  isRecord(value) ? R.toEntries(value) : []

const vendoredFile = (key: string): O.Option<string> =>
  O.map(Str.indexOf(`@${vendorFolder}/`)(key), (at) => Str.slice(at + Str.length(vendorFolder) + 2)(key))

const shown = (value: unknown): string => (isText(value) ? `"${value}"` : "missing")

const resolutionName = (resolution: string): O.Option<readonly [string, string]> =>
  pipe(
    Str.indexOf("@")(Str.slice(1)(resolution)),
    O.map((at) => [Str.slice(0, at + 1)(resolution), Str.slice(at + 2)(resolution)] as const)
  )

const fileProblems = (state: PinState): ReadonlyArray<string> => {
  const files = HashSet.fromIterable(A.map(state.pin.packages, (kept) => kept.file))
  const found = HashMap.fromIterable(A.map(state.kept, (kept) => [kept.file, kept] as const))
  const unlisted = pipe(
    A.dedupe(state.onDisk),
    A.filter((file) => !HashSet.has(files, file)),
    A.sort(Order.String),
    A.map((file) => `${vendorFolder}/${file}: a file sources.json does not list`)
  )
  const listed = A.flatMap(state.pin.packages, (kept) =>
    O.match(HashMap.get(found, kept.file), {
      onNone: () => [`${vendorFolder}/${kept.file}: listed in sources.json and missing`],
      onSome: ({ sha256, bytes }) =>
        sha256 === kept.sha256 && bytes === kept.bytes
          ? []
          : [`${vendorFolder}/${kept.file}: its bytes are not the ones sources.json names`]
    })
  )
  return [...unlisted, ...listed]
}

const sourceProblems = (pin: Pin): ReadonlyArray<string> => {
  const commit7 = shortCommit(pin.commit)
  const counted = A.reduce(pin.packages, HashMap.empty<string, number>(), (seen, kept) =>
    HashMap.modifyAt(seen, kept.package, (now) => O.some(O.getOrElse(now, () => 0) + 1))
  )
  const twice = pipe(
    HashMap.toEntries(counted),
    A.filter(([, times]) => times > 1),
    A.map(([name]) => name),
    A.sort(Order.String),
    A.map((name) => `${vendorFolder}/sources.json: lists ${name} more than once`)
  )
  const fromOther = (kept: PinnedPackage) => kept.commit !== pin.commit && !O.contains(pin.distilledCommit, kept.commit)
  const each = A.flatMap(pin.packages, (kept): ReadonlyArray<string> => {
    const file = pinnedFile({ name: kept.package, commit7 })
    const same = kept.sha256 === kept.registrySha256
    const unchanged = kept.addressesRewritten === 0 && A.isReadonlyArrayEmpty(kept.linksLeftOut)
    return [
      ...(kept.file === file
        ? []
        : [`${vendorFolder}/sources.json: ${kept.package} is kept as ${kept.file}, not ${file}`]),
      ...(fromOther(kept)
        ? [
            `${vendorFolder}/sources.json: ${kept.package} comes from commit ${kept.commit}, which is neither the pin's commit nor the Distilled commit it pins`
          ]
        : []),
      ...O.match(decodeAddress(kept.registryAddress), {
        onNone: () => [
          `${vendorFolder}/sources.json: ${kept.package} names ${kept.registryAddress}, which is not a build address`
        ],
        onSome: (served) => [
          ...(served.package === kept.package
            ? []
            : [`${vendorFolder}/sources.json: ${kept.package} names the build of ${served.package}`]),
          ...(served.sha256 === kept.registrySha256
            ? []
            : [
                `${vendorFolder}/sources.json: ${kept.package} names a build address whose digest is not its registrySha256`
              ])
        ]
      }),
      ...(same === unchanged
        ? []
        : [
            `${vendorFolder}/sources.json: ${kept.package} says ${kept.addressesRewritten} address(es) replaced and ${A.length(kept.linksLeftOut)} link(s) left out, which does not fit its two digests`
          ])
    ]
  })
  return [...twice, ...each]
}

const manifestProblems = (state: PinState): ReadonlyArray<string> => {
  const { pin } = state
  const commit7 = shortCommit(pin.commit)
  const kept = HashMap.fromIterable(A.map(pin.packages, (source) => [source.package, source] as const))
  const files = HashSet.fromIterable(A.map(pin.packages, (source) => source.file))
  const overrides = HashMap.fromIterable(entriesOf(state.root.overrides))
  const wrongOverrides = A.flatMap(expectedOverrides(pin), ([name, spec]) => {
    const now = HashMap.get(overrides, name)
    return O.contains(now, spec)
      ? []
      : [`package.json: overrides["${name}"] is ${shown(O.getOrUndefined(now))}, not "${spec}"`]
  })
  const strayOverrides = A.flatMap(entriesOf(state.root.overrides), ([name, spec]) =>
    isText(spec) && Str.startsWith(`file:${vendorFolder}/`)(spec) && !HashMap.has(kept, name)
      ? [`package.json: overrides["${name}"] names a file of a package that is not pinned`]
      : []
  )
  const catalog = A.flatMap(entriesOf(state.root.catalog), ([name, spec]) =>
    O.match(HashMap.get(kept, name), {
      onNone: () =>
        isAlchemyFamily(name)
          ? [`package.json: catalog["${name}"] names a package of the family that is not pinned`]
          : [],
      onSome: ({ version }) => {
        const want = siblingSpec({ version, commit7 })
        return spec === want ? [] : [`package.json: catalog["${name}"] is ${shown(spec)}, not "${want}"`]
      }
    })
  )
  const patched = A.flatMap(entriesOf(state.root.patchedDependencies), ([key]) =>
    O.match(
      O.flatMap(keyPackage(key), (name) => HashMap.get(kept, name)),
      {
        onNone: () =>
          O.match(vendoredFile(key), {
            onNone: () => [],
            onSome: (file) =>
              HashSet.has(files, file)
                ? []
                : [
                    `package.json: patchedDependencies names ${key}, which is not a pinned file: bun installs it unpatched`
                  ]
          }),
        onSome: ({ package: name, file }) => {
          const want = lockKey({ name, file })
          return key === want
            ? []
            : [`package.json: patchedDependencies names ${key}, not ${want}: bun installs ${name} unpatched`]
        }
      }
    )
  )
  const asking = A.prepend(state.workspaces, { path: "package.json", manifest: state.root })
  const workspaces = A.flatMap(asking, ({ path, manifest }) =>
    A.flatMap(sectionKeys, (section) =>
      A.flatMap(entriesOf(manifest[section]), ([name, spec]): ReadonlyArray<string> =>
        spec === "catalog:"
          ? []
          : namesCatalog(spec) && isAlchemyFamily(name)
            ? [`${path}: ${section} asks for ${name} from ${shown(spec)}, a catalog the pin does not write`]
            : O.match(HashMap.get(kept, name), {
                onNone: () =>
                  isAlchemyFamily(name)
                    ? [`${path}: ${section} asks for ${name}, a package of the family that is not pinned`]
                    : [],
                onSome: ({ version }) => {
                  const want = siblingSpec({ version, commit7 })
                  return spec === want || !A.contains(pinnedSectionKeys, section)
                    ? []
                    : [`${path}: ${section} asks for ${name} ${shown(spec)}, not "${want}"`]
                }
              })
      )
    )
  )
  return [...wrongOverrides, ...strayOverrides, ...catalog, ...patched, ...workspaces]
}

const lockProblems = (state: PinState): ReadonlyArray<string> => {
  const kept = HashMap.fromIterable(A.map(state.pin.packages, (source) => [source.package, source] as const))
  const integrity = HashMap.fromIterable(A.map(state.kept, (found) => [found.file, found.integrity] as const))
  const named = A.map(
    registryHostsIn(state.lock),
    (host) => `bun.lock: names ${host}, so an install would fetch from the build registry`
  )
  const parsed = pipe(Result.getSuccess(Jsonc.parse(state.lock, { allowTrailingComma: true })), O.flatMap(decodeLock))
  if (O.isNone(parsed)) return [...named, "bun.lock: is not a Bun lockfile with a packages section"]
  const entries = A.flatMap(R.toEntries(parsed.value.packages), ([key, entry]) =>
    pipe(
      A.head(entry),
      O.filter(isText),
      O.flatMap(resolutionName),
      O.match({
        onNone: () => [],
        onSome: ([name, spec]): ReadonlyArray<string> =>
          O.match(HashMap.get(kept, name), {
            onNone: () =>
              Str.startsWith(`${vendorFolder}/`)(spec)
                ? [`bun.lock: ${key} resolves to ${spec}, which is not a pinned file`]
                : [],
            onSome: (source) => {
              const want = lockKey({ name, file: source.file })
              const hash = pipe(A.last(entry), O.filter(isText))
              const right = HashMap.get(integrity, source.file)
              return `${name}@${spec}` !== want
                ? [`bun.lock: ${key} resolves to ${name}@${spec}, not ${want}`]
                : O.isSome(right) && !O.contains(hash, right.value)
                  ? [`bun.lock: the hash of ${key} is not its file's`]
                  : []
            }
          })
      })
    )
  )
  return [...named, ...entries]
}

const readmeProblems = (state: PinState): ReadonlyArray<string> =>
  Str.includes(pinSection(state.pin))(state.readme)
    ? []
    : Str.includes("<!-- pin:start")(state.readme)
      ? [`${vendorFolder}/README.md: the part that names the pin is not what sources.json says`]
      : [`${vendorFolder}/README.md: the part between pin:start and pin:end is missing`]

/**
 * Every way the repository disagrees with its pin, one sentence each; empty when it agrees.
 *
 * **Example** (Find a missing archive)
 *
 * ```ts
 * import * as O from "effect/Option"
 * import { Pin } from "@beep/repo-cli/commands/Vendor"
 * import { problems } from "@beep/repo-cli/test/Vendor"
 *
 * const pin = Pin.make({ commit: "b089e06b3add3a3db1d79216f204e9648add5c9c", distilledCommit: O.none(), pinnedOn: "2026-12-29", packages: [] })
 * console.log(problems({ pin, onDisk: ["alchemy-b089e06.tgz"], kept: [], root: {}, workspaces: [], lock: "{}", readme: "" }).length > 0) // true
 * ```
 *
 * @param state - The pin and what the repository holds for it.
 * @returns One sentence per disagreement.
 * @category rules
 * @since 0.0.0
 */
export const problems = (state: PinState): ReadonlyArray<string> => [
  ...sourceProblems(state.pin),
  ...fileProblems(state),
  ...manifestProblems(state),
  ...lockProblems(state),
  ...readmeProblems(state)
]

/**
 * How many pinned packages `bun.lock` resolves to their kept file.
 *
 * **Example** (Count an empty lock)
 *
 * ```ts
 * import * as O from "effect/Option"
 * import { Pin } from "@beep/repo-cli/commands/Vendor"
 * import { inLock } from "@beep/repo-cli/test/Vendor"
 *
 * const pin = Pin.make({ commit: "b089e06b3add3a3db1d79216f204e9648add5c9c", distilledCommit: O.none(), pinnedOn: "2026-12-29", packages: [] })
 * console.log(inLock({ pin, lock: "{}" })) // 0
 * ```
 *
 * @returns How many pinned packages the lock resolves to their kept file.
 * @category rules
 * @since 0.0.0
 */
export const inLock = ({ pin, lock }: { readonly pin: Pin; readonly lock: string }): number =>
  A.length(
    A.filter(pin.packages, (source) =>
      Str.includes(`[${`"${lockKey({ name: source.package, file: source.file })}"`}, `)(lock)
    )
  )

/**
 * Read `vendor/alchemy/sources.json`.
 *
 * **Example** (Compose the read)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { readPin } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(Effect.isEffect(readPin("/repo"))) // true
 * ```
 *
 * @category effects
 * @since 0.0.0
 */
export const readPin = Effect.fn("RepoCli.Vendor.readPin")(function* (
  root: string
): Effect.fn.Return<Pin, DomainError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const file = path.join(root, vendorFolder, "sources.json")
  const text = yield* fs
    .readFileString(file)
    .pipe(Effect.mapError(DomainError.newCause(`Failed to read ${vendorFolder}/sources.json`)))
  return yield* Pin.decodeJson(text).pipe(
    Effect.mapError(DomainError.newCauseMessage(`${vendorFolder}/sources.json is not a pin`))
  )
})

/**
 * Read a manifest as a JSON object; `shownAs` names it in the error.
 *
 * **Example** (Compose the read)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { readManifest } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(Effect.isEffect(readManifest("/repo/package.json", "package.json"))) // true
 * ```
 *
 * @category effects
 * @since 0.0.0
 */
export const readManifest = Effect.fn("RepoCli.Vendor.readManifest")(function* (
  file: string,
  shownAs: string
): Effect.fn.Return<R.ReadonlyRecord<string, unknown>, DomainError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem
  const text = yield* fs.readFileString(file).pipe(Effect.mapError(DomainError.newCause(`Failed to read ${shownAs}`)))
  return yield* Effect.fromOption(readJsonObject(text), () => DomainError.newMessage(`${shownAs} is not a JSON object`))
})

/**
 * The workspace manifests, by their path from the repository root.
 *
 * **Example** (Compose the read)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { workspaceManifests } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(Effect.isEffect(workspaceManifests("/repo"))) // true
 * ```
 *
 * @category effects
 * @since 0.0.0
 */
export const workspaceManifests = Effect.fn("RepoCli.Vendor.workspaceManifests")(function* (
  root: string
): Effect.fn.Return<
  ReadonlyArray<{ readonly path: string; readonly manifest: R.ReadonlyRecord<string, unknown> }>,
  DomainError,
  FileSystem.FileSystem | Path.Path
> {
  const path = yield* Path.Path
  const members = yield* workspaceMembers(root).pipe(
    Effect.mapError(DomainError.newCause("Failed to list the workspaces"))
  )
  const files = A.sort(
    A.map(members, (member) => path.join(path.relative(root, member.path), "package.json")),
    Order.String
  )
  return yield* Effect.forEach(
    files,
    (file) => Effect.map(readManifest(path.join(root, file), file), (manifest) => ({ path: file, manifest })),
    { concurrency: 8 }
  )
})

/**
 * Read everything {@link problems} compares.
 *
 * **Example** (Compose the read)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 * import { Pin } from "@beep/repo-cli/commands/Vendor"
 * import { pinState } from "@beep/repo-cli/test/Vendor"
 *
 * const pin = Pin.make({ commit: "b089e06b3add3a3db1d79216f204e9648add5c9c", distilledCommit: O.none(), pinnedOn: "2026-12-29", packages: [] })
 * console.log(Effect.isEffect(pinState({ root: "/repo", pin }))) // true
 * ```
 *
 * @category effects
 * @since 0.0.0
 */
export const pinState = Effect.fn("RepoCli.Vendor.pinState")(function* ({
  root,
  pin
}: {
  readonly root: string
  readonly pin: Pin
}): Effect.fn.Return<PinState, DomainError, FileSystem.FileSystem | Path.Path | Digest.Digest> {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const folder = path.join(root, vendorFolder)
  const names = yield* fs
    .readDirectory(folder)
    .pipe(Effect.mapError(DomainError.newCause(`Failed to list ${vendorFolder}`)))
  const onDisk = A.sort(A.filter(names, Str.endsWith(".tgz")), Order.String)
  const kept = yield* Effect.forEach(
    A.filter(onDisk, (file) => A.some(pin.packages, (source) => source.file === file)),
    Effect.fnUntraced(function* (file): Effect.fn.Return<KeptFile, DomainError, Digest.Digest> {
      const bytes = yield* fs
        .readFile(path.join(folder, file))
        .pipe(Effect.mapError(DomainError.newCause(`Failed to read ${vendorFolder}/${file}`)))
      return {
        file,
        bytes: bytes.length,
        sha256: yield* sha256Hex(bytes),
        integrity: yield* sha512Integrity(bytes)
      }
    }),
    { concurrency: 4 }
  )
  const readText = (file: string, shownAs: string) =>
    fs.readFileString(file).pipe(Effect.mapError(DomainError.newCause(`Failed to read ${shownAs}`)))
  return {
    pin,
    onDisk,
    kept,
    root: yield* readManifest(path.join(root, "package.json"), "package.json"),
    workspaces: yield* workspaceManifests(root),
    lock: yield* readText(path.join(root, "bun.lock"), "bun.lock"),
    readme: yield* readText(path.join(folder, "README.md"), `${vendorFolder}/README.md`)
  }
})

/**
 * Check the repository against its pin: print each problem, fail when there is one, and return the pin otherwise.
 *
 * **Example** (Compose the check)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import { alchemyCheck } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(Effect.isEffect(alchemyCheck("/repo"))) // true
 * ```
 *
 * @category effects
 * @since 0.0.0
 */
export const alchemyCheck = Effect.fn("RepoCli.Vendor.alchemyCheck")(function* (
  root: string
): Effect.fn.Return<Pin, DomainError, FileSystem.FileSystem | Path.Path | Digest.Digest> {
  const pin = yield* readPin(root)
  const state = yield* pinState({ root, pin })
  const found = problems(state)
  yield* Effect.forEach(found, (line) => Console.error(`  wrong: ${line}`), {
    concurrency: 1,
    discard: true
  })
  if (A.isReadonlyArrayNonEmpty(found)) {
    return yield* DomainError.newMessage(`The pin is not consistent: ${A.length(found)} thing(s) wrong.`)
  }
  yield* Console.log(
    `  ${A.length(pin.packages)} archives of commit ${shortCommit(pin.commit)} match sources.json; the overrides, the catalog, the workspaces and the README agree; bun.lock resolves ${inLock({ pin, lock: state.lock })} of them to their file by its hash and names no build registry.`
  )
  return pin
})
