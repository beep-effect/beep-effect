/**
 * The pure rules of `beep vendor alchemy`: file names, repin targets, the walk over sibling addresses, the one edit a
 * kept manifest gets, and what the root manifest, workspace manifests, `bun.lock` and the README must say for a pin.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import { flow, pipe } from "effect/Function"
import * as HashMap from "effect/HashMap"
import * as HashSet from "effect/HashSet"
import * as O from "effect/Option"
import * as Order from "effect/Order"
import * as P from "effect/Predicate"
import * as R from "effect/Record"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import type { Pin, PinnedPackage, RegistryFile } from "../Vendor.schemas.ts"
import { CommitSha, PackageManifest, PinTarget, PullRequestNumber, RegistryAddress } from "../Vendor.schemas.ts"

/**
 * The folder the archives, `sources.json` and the README are kept in, from the repository root.
 *
 * **Example** (Read the folder)
 *
 * ```ts
 * import { vendorFolder } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(vendorFolder) // "vendor/alchemy"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const vendorFolder = "vendor/alchemy"

/**
 * The hosts of the build registry. `pkg.distilled.cloud` serves the same archives as `pkg.alchemy.run`.
 *
 * **Example** (List the hosts)
 *
 * ```ts
 * import { registryHosts } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(registryHosts.length) // 2
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const registryHosts: ReadonlyArray<string> = ["pkg.alchemy.run", "pkg.distilled.cloud"]

/**
 * The address a repin asks for builds and archives at.
 *
 * **Example** (Read the registry)
 *
 * ```ts
 * import { registry } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(registry) // "https://pkg.alchemy.run"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const registry = "https://pkg.alchemy.run"

/**
 * The Alchemy repository whose commits a pin names.
 *
 * **Example** (Read the repository)
 *
 * ```ts
 * import { alchemyRepository } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(alchemyRepository) // "https://github.com/alchemy-run/alchemy"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const alchemyRepository = "https://github.com/alchemy-run/alchemy"

/**
 * Whether a host is one of the build registry's hosts or a host under one.
 *
 * **Example** (Recognise the registry)
 *
 * ```ts
 * import { isRegistryHost } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(isRegistryHost("cdn.pkg.distilled.cloud")) // true
 * console.log(isRegistryHost("PKG.Alchemy.Run.")) // true
 * console.log(isRegistryHost("registry.npmjs.org")) // false
 * ```
 *
 * **Details**
 *
 * Host names compare without case and without a final dot, as DNS resolves them.
 *
 * @param host - A host name in any case, with or without a final dot.
 * @returns `true` when the host is a registry host or a host under one.
 * @category predicates
 * @since 0.0.0
 */
export const isRegistryHost = (host: string): boolean => {
  const named = pipe(host, Str.toLowerCase, Str.replace(/\.$/u, ""))
  return A.some(registryHosts, (known) => named === known || Str.endsWith(`.${known}`)(named))
}

/**
 * Whether a text names a host of the build registry anywhere, in any case.
 *
 * **Example** (Find the registry in a manifest)
 *
 * ```ts
 * import { namesRegistry } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(namesRegistry('{"x":"https://pkg.alchemy.run/x/-/0.tgz"}')) // true
 * console.log(namesRegistry('{"x":"https://PKG.Distilled.Cloud/x/-/0.tgz"}')) // true
 * ```
 *
 * @param text - Any text, such as a manifest or `bun.lock`.
 * @returns `true` when the text names a registry host.
 * @category predicates
 * @since 0.0.0
 */
export const namesRegistry = (text: string): boolean => {
  const lowered = Str.toLowerCase(text)
  return A.some(registryHosts, (host) => Str.includes(host)(lowered))
}

/**
 * The hosts of the build registry a text names, in any case.
 *
 * **Example** (List the hosts a lockfile names)
 *
 * ```ts
 * import { registryHostsIn } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(registryHostsIn("https://PKG.alchemy.run/x/-/0.tgz")) // ["pkg.alchemy.run"]
 * ```
 *
 * @param text - Any text, such as a manifest or `bun.lock`.
 * @returns The registry hosts the text names.
 * @category getters
 * @since 0.0.0
 */
export const registryHostsIn = (text: string): ReadonlyArray<string> => {
  const lowered = Str.toLowerCase(text)
  return A.filter(registryHosts, (host) => Str.includes(host)(lowered))
}

/**
 * Whether a package belongs to the Alchemy family a pin governs: `alchemy`, `@alchemy.run/*` or `@distilled.cloud/*`.
 *
 * **Example** (Recognise the family)
 *
 * ```ts
 * import { isAlchemyFamily } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(isAlchemyFamily("@distilled.cloud/vercel")) // true
 * console.log(isAlchemyFamily("effect")) // false
 * ```
 *
 * @param name - A package name.
 * @returns `true` for a package of the family.
 * @category predicates
 * @since 0.0.0
 */
export const isAlchemyFamily = (name: string): boolean =>
  name === "alchemy" || Str.startsWith("@alchemy.run/")(name) || Str.startsWith("@distilled.cloud/")(name)

/**
 * The first seven characters of a commit, as file names and sibling versions carry it.
 *
 * **Example** (Shorten a commit)
 *
 * ```ts
 * import { shortCommit } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(shortCommit("b089e06b3add3a3db1d79216f204e9648add5c9c")) // "b089e06"
 * ```
 *
 * @param commit - A full commit.
 * @returns Its first seven characters.
 * @category getters
 * @since 0.0.0
 */
export const shortCommit = (commit: string): string => Str.slice(0, 7)(commit)

/**
 * The file a package is kept in: its name without the leading `@`, `/` as `-`, and the short commit.
 *
 * **Example** (Name a scoped package's file)
 *
 * ```ts
 * import { pinnedFile } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(pinnedFile({ name: "@alchemy.run/aws", commit7: "b089e06" })) // "alchemy.run-aws-b089e06.tgz"
 * ```
 *
 * @returns The archive's file name under `vendor/alchemy`.
 * @category getters
 * @since 0.0.0
 */
export const pinnedFile = ({ name, commit7 }: { readonly name: string; readonly commit7: string }): string =>
  `${pipe(name, Str.replace(/^@/u, ""), Str.replace("/", "-"))}-${commit7}.tgz`

/**
 * The version a rewritten manifest gives a sibling: its own version and the short commit.
 *
 * **Example** (Name a sibling)
 *
 * ```ts
 * import { siblingSpec } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(siblingSpec({ version: "2.0.0-beta.88", commit7: "b089e06" })) // "2.0.0-beta.88-b089e06"
 * ```
 *
 * @returns The version `<version>-<commit7>`.
 * @category getters
 * @since 0.0.0
 */
export const siblingSpec = ({ version, commit7 }: { readonly version: string; readonly commit7: string }): string =>
  `${version}-${commit7}`

/**
 * The override that points a package at its kept file.
 *
 * **Example** (Point at a file)
 *
 * ```ts
 * import { fileSpec } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(fileSpec("alchemy-b089e06.tgz")) // "file:vendor/alchemy/alchemy-b089e06.tgz"
 * ```
 *
 * @param file - The archive's file name.
 * @returns The `file:` spec of the archive under `vendor/alchemy`.
 * @category getters
 * @since 0.0.0
 */
export const fileSpec = (file: string): string => `file:${vendorFolder}/${file}`

/**
 * How `bun.lock` and `patchedDependencies` name a package installed from its kept file.
 *
 * **Example** (Name the locked file)
 *
 * ```ts
 * import { lockKey } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(lockKey({ name: "alchemy", file: "alchemy-b089e06.tgz" })) // "alchemy@vendor/alchemy/alchemy-b089e06.tgz"
 * ```
 *
 * @returns The key `<name>@vendor/alchemy/<file>`.
 * @category getters
 * @since 0.0.0
 */
export const lockKey = ({ name, file }: { readonly name: string; readonly file: string }): string =>
  `${name}@${vendorFolder}/${file}`

/**
 * The notice a rewritten manifest carries under `"//"`: the commit whose build was served, and the pinned commit its
 * sibling versions name, which differ for a package taken from the Distilled commit.
 *
 * **Example** (Read the notice of a Distilled package)
 *
 * ```ts
 * import { noticeOf } from "@beep/repo-cli/test/Vendor"
 *
 * const notice = noticeOf({ builtFrom: "7007a75", commit: "b089e06", linksLeftOut: [] })
 * console.log(notice.startsWith("Changed from the build of commit 7007a75")) // true
 * console.log(notice.includes("'<version>-b089e06'")) // true
 * ```
 *
 * @returns The notice text.
 * @category getters
 * @since 0.0.0
 */
export const noticeOf = ({
  builtFrom,
  commit,
  linksLeftOut
}: {
  readonly builtFrom: string
  readonly commit: string
  readonly linksLeftOut: ReadonlyArray<string>
}): string =>
  A.join(
    [
      `Changed from the build of commit ${builtFrom} that ${registry} served:`,
      `the addresses of sibling packages are replaced by '<version>-${commit}', so an install needs no registry for them.`,
      ...(A.isReadonlyArrayEmpty(linksLeftOut)
        ? []
        : [`The symbolic links ${A.join(linksLeftOut, ", ")} are left out, as npm pack leaves them out.`]),
      "Nothing else differs."
    ],
    " "
  )

/**
 * A string as JSON writes it, quotes and escapes included.
 *
 * **Example** (Quote a version)
 *
 * ```ts
 * import { quoteJson } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(quoteJson("2.0.0")) // "\"2.0.0\""
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const quoteJson: (value: string) => string = flow(S.encodeResult(S.fromJsonString(S.String)), Result.getOrThrow)

const PULL_REQUEST_TARGET = /^pr:(\d+)(?::([0-9a-f]{7,40}))?$/u
const decodeCommit = S.decodeUnknownOption(CommitSha)
const decodePullRequest = S.decodeUnknownOption(PullRequestNumber)

/**
 * Read a repin target: `main`, a commit of seven to forty hex characters, `pr:<n>` or `pr:<n>:<commit>`.
 *
 * **Example** (Read a pull request target)
 *
 * ```ts
 * import * as O from "effect/Option"
 * import { parseTarget } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(O.map(parseTarget("pr:4579"), ({ _tag }) => _tag)) // { _id: "Option", _tag: "Some", value: "PullRequest" }
 * console.log(O.isNone(parseTarget("latest"))) // true
 * ```
 *
 * @param text - The target as typed.
 * @returns The target, or nothing when the text has none of the forms.
 * @category parsing
 * @since 0.0.0
 */
export const parseTarget = (text: string): O.Option<PinTarget> =>
  text === "main"
    ? O.some(PinTarget.Main())
    : pipe(
        decodeCommit(text),
        O.map((commit) => PinTarget.Commit({ commit })),
        O.orElse(() =>
          pipe(
            Str.match(PULL_REQUEST_TARGET)(text),
            O.flatMap((found) =>
              O.map(
                O.flatMap(A.get(found, 1), (digits) => decodePullRequest(Number(digits))),
                (number): PinTarget =>
                  PinTarget.PullRequest({ number, commit: O.flatMap(A.get(found, 2), O.fromNullishOr) })
              )
            )
          )
        )
      )

const decodeAddress = S.decodeUnknownOption(RegistryAddress)

const specEntries = (specs: O.Option<R.ReadonlyRecord<string, string>>): ReadonlyArray<readonly [string, string]> =>
  O.match(specs, { onNone: () => [], onSome: (record) => R.toEntries(record) })

/**
 * The siblings an install of a package fetches from the build registry: its dependencies, its optional dependencies and
 * its peers that are not optional, each named by a registry address.
 *
 * **Example** (Walk one manifest)
 *
 * ```ts
 * import { needs } from "@beep/repo-cli/test/Vendor"
 * import { PackageManifest } from "@beep/repo-cli/commands/Vendor"
 *
 * const address = `https://pkg.alchemy.run/alchemy/-/${"a".repeat(64)}.tgz`
 * const manifest = PackageManifest.make({
 *   name: "@alchemy.run/test",
 *   version: "2.0.0-beta.88",
 *   peerDependencies: { alchemy: address, vitest: "^5.1.2" }
 * })
 * console.log(needs(manifest).map(([name]) => name)) // ["alchemy"]
 * ```
 *
 * @param manifest - The package's manifest.
 * @returns Each sibling's name with its build file.
 * @category getters
 * @since 0.0.0
 */
export const needs = (manifest: PackageManifest): ReadonlyArray<readonly [string, RegistryFile]> => {
  const optional = pipe(
    O.fromUndefinedOr(manifest.peerDependenciesMeta),
    O.map((meta) => A.filter(R.keys(meta), (name) => meta[name]?.optional === true)),
    O.getOrElse((): ReadonlyArray<string> => []),
    HashSet.fromIterable
  )
  const peers = A.filter(
    specEntries(O.fromUndefinedOr(manifest.peerDependencies)),
    ([name]) => !HashSet.has(optional, name)
  )
  const installed = [
    ...specEntries(O.fromUndefinedOr(manifest.dependencies)),
    ...specEntries(O.fromUndefinedOr(manifest.optionalDependencies))
  ]
  return A.flatMap([...installed, ...peers], ([name, spec]) =>
    O.match(decodeAddress(spec), {
      onNone: () => [],
      onSome: (file): ReadonlyArray<readonly [string, RegistryFile]> => [[name, file]]
    })
  )
}

const Specs = S.optionalKey(S.Record(S.String, S.String))
const DependencySections = S.Struct({
  dependencies: Specs,
  devDependencies: Specs,
  peerDependencies: Specs,
  optionalDependencies: Specs
})
const decodeSections = S.decodeUnknownOption(S.fromJsonString(DependencySections))
const sectionKeys = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"] as const

/**
 * The dependency sections whose specs a pin decides; peer ranges are left as written.
 *
 * **Example** (List the sections)
 *
 * ```ts
 * import { pinnedSectionKeys } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(pinnedSectionKeys.includes("peerDependencies")) // false
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const pinnedSectionKeys: ReadonlyArray<string> = ["dependencies", "devDependencies", "optionalDependencies"]

/**
 * Whether a spec takes its version from a catalog, the default one or a named one.
 *
 * **Example** (Recognise catalog references)
 *
 * ```ts
 * import { namesCatalog } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(namesCatalog("catalog:")) // true
 * console.log(namesCatalog("catalog:infra")) // true
 * console.log(namesCatalog("2.0.0")) // false
 * ```
 *
 * @param spec - A dependency spec of any type.
 * @returns `true` for `catalog:` and `catalog:<name>`.
 * @category predicates
 * @since 0.0.0
 */
export const namesCatalog = (spec: unknown): boolean => P.isString(spec) && Str.startsWith("catalog:")(spec)

const decodeManifestText = S.decodeUnknownOption(S.fromJsonString(PackageManifest))

/**
 * The text of a kept manifest and how many registry addresses it had replaced.
 *
 * @category models
 * @since 0.0.0
 */
export interface ManifestEdit {
  readonly raw: string
  readonly rewritten: number
}

/**
 * The one edit a kept manifest gets: every registry address in a dependency section replaced by
 * `<sibling version>-<commit>`, then, when anything was replaced or a link left out, the notice added as the last key.
 *
 * **Details**
 *
 * `commit7` is the pinned commit the sibling versions name; `builtFrom` is the commit whose build was served, which
 * the notice names. `versionOf` gives a sibling's version; for a name that was not fetched, such as an optional peer, it gives the
 * package's own version, as the npm release names it. A manifest that still names the registry afterwards stops the
 * repin.
 *
 * **Example** (Replace a sibling address)
 *
 * ```ts
 * import * as Result from "effect/Result"
 * import { manifestEdit } from "@beep/repo-cli/test/Vendor"
 *
 * const address = `https://pkg.alchemy.run/alchemy/-/${"a".repeat(64)}.tgz`
 * const raw = `{"name":"demo","version":"1.0.0","dependencies":{"alchemy":"${address}"}}\n`
 * const edit = Result.getOrThrow(
 *   manifestEdit({ name: "demo", raw, commit7: "b089e06", builtFrom: "b089e06", versionOf: () => "2.0.0", linksLeftOut: [] })
 * )
 * console.log(edit.rewritten) // 1
 * console.log(edit.raw.includes('"alchemy":"2.0.0-b089e06"')) // true
 * ```
 *
 * @returns The edited manifest, or the reason it cannot be kept.
 * @category constructors
 * @since 0.0.0
 */
export const manifestEdit = ({
  name,
  raw,
  commit7,
  builtFrom,
  versionOf,
  linksLeftOut
}: {
  readonly name: string
  readonly raw: string
  readonly commit7: string
  readonly builtFrom: string
  readonly versionOf: (sibling: string) => string
  readonly linksLeftOut: ReadonlyArray<string>
}): Result.Result<ManifestEdit, string> => {
  const sections = decodeSections(raw)
  if (O.isNone(sections)) return Result.fail(`${name}: its package.json is not a package manifest`)
  const addressed = A.flatMap(sectionKeys, (key) =>
    A.filter(specEntries(O.fromUndefinedOr(sections.value[key])), ([, spec]) => O.isSome(decodeAddress(spec)))
  )
  const replaced = A.reduce(addressed, raw, (text, [sibling, spec]) =>
    Str.replaceAll(quoteJson(spec), quoteJson(siblingSpec({ version: versionOf(sibling), commit7 })))(text)
  )
  if (namesRegistry(replaced)) return Result.fail(`${name}: its package.json still names the build registry`)
  const rewritten = A.length(addressed)
  if (rewritten === 0 && A.isReadonlyArrayEmpty(linksLeftOut)) return Result.succeed({ raw, rewritten })
  const trimmed = Str.trimEnd(replaced)
  const notice = quoteJson(noticeOf({ builtFrom, commit: commit7, linksLeftOut }))
  const noticed = `${Str.trimEnd(Str.slice(0, -1)(trimmed))},\n  "//": ${notice}\n}\n`
  return Str.endsWith("}")(trimmed) && O.isSome(decodeManifestText(noticed))
    ? Result.succeed({ raw: noticed, rewritten })
    : Result.fail(`${name}: its package.json is not a manifest once the notice is added`)
}

/**
 * Every override the root manifest must hold for a pin, sorted by package name.
 *
 * **Example** (List the overrides of an empty pin)
 *
 * ```ts
 * import * as O from "effect/Option"
 * import { expectedOverrides } from "@beep/repo-cli/test/Vendor"
 * import { Pin } from "@beep/repo-cli/commands/Vendor"
 *
 * const pin = Pin.make({ commit: "b".repeat(40), distilledCommit: O.none(), pinnedOn: "2026-12-29", packages: [] })
 * console.log(expectedOverrides(pin)) // []
 * ```
 *
 * @param pin - The commit, its Distilled commit and the packages kept from them.
 * @returns Each pinned package's name with its `file:` spec.
 * @category getters
 * @since 0.0.0
 */
export const expectedOverrides = (pin: Pin): ReadonlyArray<readonly [string, string]> =>
  pipe(
    pin.packages,
    A.map(({ package: name, file }): readonly [string, string] => [name, fileSpec(file)]),
    A.sort(Order.mapInput(Order.String, ([name]: readonly [string, string]) => name))
  )

const byName = (pin: Pin): HashMap.HashMap<string, PinnedPackage> =>
  HashMap.fromIterable(A.map(pin.packages, (kept) => [kept.package, kept] as const))

const isVendorOverride = (spec: unknown): boolean =>
  typeof spec === "string" && Str.startsWith(`file:${vendorFolder}/`)(spec)

/**
 * The package a `patchedDependencies` key or a `bun.lock` resolution names: the text before its last `@`.
 *
 * **Example** (Read a scoped key)
 *
 * ```ts
 * import * as O from "effect/Option"
 * import { keyPackage } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(keyPackage("@alchemy.run/aws@2.0.0-beta.88")) // { _id: "Option", _tag: "Some", value: "@alchemy.run/aws" }
 * ```
 *
 * @param key - A `patchedDependencies` key or a `bun.lock` resolution.
 * @returns The package name, or nothing when the key has no `@` after its first character.
 * @category getters
 * @since 0.0.0
 */
export const keyPackage = (key: string): O.Option<string> =>
  pipe(
    Str.lastIndexOf("@")(key),
    O.filter((at) => at > 0),
    O.map((at) => Str.slice(0, at)(key))
  )

const asRecord = (value: unknown): R.ReadonlyRecord<string, unknown> => (P.isObject(value) ? value : {})

/**
 * The root manifest wired to a pin: every pinned package overridden to its file, the catalog's entries of pinned
 * packages set to their sibling versions, the `patchedDependencies` keys of pinned packages moved to their files, and
 * the root's own dependency sections wired as a workspace's are.
 *
 * **Details**
 *
 * Overrides that are not vendored keep their order; the vendored ones follow, sorted by name. An override that points
 * into the vendor folder for a package the pin does not keep is dropped. A root without `overrides` gets the section
 * last when the pin keeps any package.
 *
 * **Example** (Wire an empty pin)
 *
 * ```ts
 * import * as O from "effect/Option"
 * import { wireRoot } from "@beep/repo-cli/test/Vendor"
 * import { Pin } from "@beep/repo-cli/commands/Vendor"
 *
 * const pin = Pin.make({ commit: "b".repeat(40), distilledCommit: O.none(), pinnedOn: "2026-12-29", packages: [] })
 * console.log(wireRoot(pin)({ name: "root", overrides: { zod: "4.6.6" } })) // { name: "root", overrides: { zod: "4.6.6" } }
 * ```
 *
 * @param pin - The pin to wire.
 * @returns A function from the root manifest to the wired one.
 * @category constructors
 * @since 0.0.0
 */
export const wireRoot =
  (pin: Pin) =>
  (root: R.ReadonlyRecord<string, unknown>): R.ReadonlyRecord<string, unknown> => {
    const kept = byName(pin)
    const commit7 = shortCommit(pin.commit)
    const overrides = R.fromEntries([
      ...A.filter(
        R.toEntries(asRecord(root["overrides"])),
        ([name, spec]) => !HashMap.has(kept, name) && !isVendorOverride(spec)
      ),
      ...expectedOverrides(pin)
    ])
    const catalog = R.map(asRecord(root["catalog"]), (spec, name) =>
      O.match(HashMap.get(kept, name), {
        onNone: () => spec,
        onSome: ({ version }) => siblingSpec({ version, commit7 })
      })
    )
    const patched = R.fromEntries(
      A.map(R.toEntries(asRecord(root["patchedDependencies"])), ([key, patch]) => [
        O.match(
          O.flatMap(keyPackage(key), (name) => HashMap.get(kept, name)),
          {
            onNone: () => key,
            onSome: ({ package: name, file }) => lockKey({ name, file })
          }
        ),
        patch
      ])
    )
    const sections = R.has(root, "overrides") || A.isReadonlyArrayEmpty(pin.packages) ? root : { ...root, overrides }
    return wireWorkspace(pin)(
      R.map(sections, (value, key) =>
        key === "overrides" ? overrides : key === "catalog" ? catalog : key === "patchedDependencies" ? patched : value
      )
    )
  }

/**
 * A workspace manifest wired to a pin: a dependency on a pinned package that names no catalog names the sibling
 * version.
 *
 * **Details**
 *
 * Peer ranges stay as written: the root overrides decide what installs, and a peer range says what a consumer may
 * bring. A spec that starts with `catalog:` stays too, because the catalog it names holds the version.
 *
 * **Example** (Leave a catalog reference)
 *
 * ```ts
 * import * as O from "effect/Option"
 * import { wireWorkspace } from "@beep/repo-cli/test/Vendor"
 * import { Pin } from "@beep/repo-cli/commands/Vendor"
 *
 * const pin = Pin.make({ commit: "b".repeat(40), distilledCommit: O.none(), pinnedOn: "2026-12-29", packages: [] })
 * const manifest = { name: "app", dependencies: { alchemy: "catalog:" } }
 * console.log(wireWorkspace(pin)(manifest)) // { name: "app", dependencies: { alchemy: "catalog:" } }
 * ```
 *
 * @param pin - The pin to wire.
 * @returns A function from a workspace manifest to the wired one.
 * @category constructors
 * @since 0.0.0
 */
export const wireWorkspace =
  (pin: Pin) =>
  (manifest: R.ReadonlyRecord<string, unknown>): R.ReadonlyRecord<string, unknown> => {
    const kept = byName(pin)
    const commit7 = shortCommit(pin.commit)
    return R.map(manifest, (value, key) =>
      A.contains(pinnedSectionKeys, key)
        ? R.map(asRecord(value), (spec, name) =>
            namesCatalog(spec)
              ? spec
              : O.match(HashMap.get(kept, name), {
                  onNone: () => spec,
                  onSome: ({ version }) => siblingSpec({ version, commit7 })
                })
          )
        : value
    )
  }

/**
 * The family packages a manifest depends on directly in any dependency section, with the spec it names.
 *
 * **Example** (List family dependencies)
 *
 * ```ts
 * import { familyDependencies } from "@beep/repo-cli/test/Vendor"
 *
 * const manifest = { devDependencies: { "@alchemy.run/test": "catalog:", vitest: "catalog:" } }
 * console.log(familyDependencies(manifest)) // [["@alchemy.run/test", "catalog:"]]
 * ```
 *
 * @param manifest - A workspace or root manifest.
 * @returns Each family dependency's name with the spec it names.
 * @category getters
 * @since 0.0.0
 */
export const familyDependencies = (
  manifest: R.ReadonlyRecord<string, unknown>
): ReadonlyArray<readonly [string, unknown]> =>
  A.flatMap(sectionKeys, (key) => A.filter(R.toEntries(asRecord(manifest[key])), ([name]) => isAlchemyFamily(name)))

/**
 * Read a JSON object, or nothing when the text is not one.
 *
 * **Example** (Read a manifest)
 *
 * ```ts
 * import * as O from "effect/Option"
 * import { readJsonObject } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(O.isSome(readJsonObject('{"name":"x"}'))) // true
 * console.log(O.isNone(readJsonObject("[1]"))) // true
 * ```
 *
 * @category parsing
 * @since 0.0.0
 */
export const readJsonObject = S.decodeUnknownOption(S.fromJsonString(S.Record(S.String, S.Unknown)))

/**
 * A manifest as the repository writes it: two-space JSON and a final newline.
 *
 * **Example** (Write a manifest)
 *
 * ```ts
 * import { writeJson } from "@beep/repo-cli/test/Vendor"
 *
 * console.log(writeJson({ name: "x" })) // "{\n  \"name\": \"x\"\n}\n"
 * ```
 *
 * @param value - The manifest.
 * @returns The text to write.
 * @category constructors
 * @since 0.0.0
 */
export const writeJson = (value: R.ReadonlyRecord<string, unknown>): string =>
  `${Result.getOrThrow(encodeJsonDocument(value))}\n`

const encodeJsonDocument = S.encodeUnknownResult(S.fromJsonString(S.Unknown, { space: 2 }))

const pinStart = "<!-- pin:start: written by bun run beep vendor alchemy repin -->"
const pinEnd = "<!-- pin:end -->"

/**
 * The README section that names the pin; the repin writes it between its markers and the check compares it.
 *
 * **Example** (Write the section of an empty pin)
 *
 * ```ts
 * import * as O from "effect/Option"
 * import { pinSection } from "@beep/repo-cli/test/Vendor"
 * import { Pin } from "@beep/repo-cli/commands/Vendor"
 *
 * const pin = Pin.make({ commit: "b".repeat(40), distilledCommit: O.none(), pinnedOn: "2026-12-29", packages: [] })
 * console.log(pinSection(pin).startsWith("<!-- pin:start")) // true
 * ```
 *
 * @param pin - The commit, its Distilled commit and the packages kept from them.
 * @returns The section between its markers.
 * @category constructors
 * @since 0.0.0
 */
export const pinSection = (pin: Pin): string => {
  const commit7 = shortCommit(pin.commit)
  const origin = O.match(pin.pullRequest, {
    onNone: () => "",
    onSome: (number) => ` of pull request [#${number}](${alchemyRepository}/pull/${number})`
  })
  const distilled = O.match(pin.distilledCommit, {
    onNone: () => [],
    onSome: (commit) => [
      "",
      `Packages the Alchemy build does not publish come from the build of Distilled commit \`${shortCommit(commit)}\`, the one \`submodules/distilled\` pins at that commit.`
    ]
  })
  return A.join(
    [
      pinStart,
      "",
      `Commit [\`${commit7}\`](${alchemyRepository}/commit/${pin.commit})${origin}, pinned on ${pin.pinnedOn}.`,
      ...distilled,
      "",
      "| Package | Version | Licence | File | SHA-256 |",
      "| --- | --- | --- | --- | --- |",
      ...A.map(
        pin.packages,
        (kept) =>
          `| \`${kept.package}\` | ${kept.version} | ${kept.license ?? "none stated"} | \`${kept.file}\` | \`${Str.slice(0, 16)(kept.sha256)}\` |`
      ),
      "",
      pinEnd
    ],
    "\n"
  )
}

/**
 * The README with its pin section replaced, or nothing when the markers are missing.
 *
 * **Example** (Replace the section)
 *
 * ```ts
 * import * as O from "effect/Option"
 * import { withPinSection } from "@beep/repo-cli/test/Vendor"
 * import { Pin } from "@beep/repo-cli/commands/Vendor"
 *
 * const pin = Pin.make({ commit: "b".repeat(40), distilledCommit: O.none(), pinnedOn: "2026-12-29", packages: [] })
 * console.log(O.isNone(withPinSection(pin)("# Vendor\n"))) // true
 * ```
 *
 * @param pin - The commit, its Distilled commit and the packages kept from them.
 * @returns A function from the README to the README with the section replaced.
 * @category constructors
 * @since 0.0.0
 */
export const withPinSection =
  (pin: Pin) =>
  (readme: string): O.Option<string> =>
    pipe(
      O.all([Str.indexOf("<!-- pin:start")(readme), Str.indexOf(pinEnd)(readme)]),
      O.filter(([start, end]) => start < end),
      O.map(
        ([start, end]) =>
          `${Str.slice(0, start)(readme)}${pinSection(pin)}${Str.slice(end + Str.length(pinEnd))(readme)}`
      )
    )

const integrityLine = /"sha512-[A-Za-z0-9+/=]*"\](,?)\s*$/u

/**
 * `bun.lock` with the integrity of each kept file set on every entry that resolves to it, or the first file the lock
 * does not name.
 *
 * **Details**
 *
 * Bun keeps the integrity it first read for a local archive even when the file changes, so a repin writes it.
 *
 * **Example** (Set one integrity)
 *
 * ```ts
 * import * as Result from "effect/Result"
 * import { lockWithIntegrity } from "@beep/repo-cli/test/Vendor"
 *
 * const lock = '    "x": ["x@vendor/alchemy/x-b089e06.tgz", {}, "sha512-old"],\n'
 * const written = lockWithIntegrity([{ key: "x@vendor/alchemy/x-b089e06.tgz", integrity: "sha512-new" }])(lock)
 * console.log(Result.getOrThrow(written).includes("sha512-new")) // true
 * ```
 *
 * @param entries - Each kept file's lock key with its integrity.
 * @returns A function from `bun.lock` to the rewritten lock, or the first file it lacks.
 * @category constructors
 * @since 0.0.0
 */
export const lockWithIntegrity =
  (entries: ReadonlyArray<{ readonly key: string; readonly integrity: string }>) =>
  (lock: string): Result.Result<string, string> =>
    A.reduce(entries, Result.succeed(lock) as Result.Result<string, string>, (done, { key, integrity }) =>
      Result.flatMap(done, (text) => {
        const marker = `[${quoteJson(key)}, `
        const isEntry = (line: string) => Str.includes(marker)(line) && integrityLine.test(line)
        const lines = Str.split(text, "\n")
        return A.some(lines, isEntry)
          ? Result.succeed(
              A.join(
                A.map(lines, (line) => (isEntry(line) ? Str.replace(integrityLine, `"${integrity}"]$1`)(line) : line)),
                "\n"
              )
            )
          : Result.fail(`bun.lock has no entry with an integrity for ${key}`)
      })
    )
