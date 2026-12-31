/**
 * The models `beep vendor alchemy` reads and writes: `vendor/alchemy/sources.json`, the part of a package manifest a
 * move reads, the build registry's addresses and the requests the refusing proxy records.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as S from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import * as SchemaIssue from "effect/SchemaIssue"
import * as Str from "effect/String"

import { LiteralKit } from "@beep/schema"

import { $RepoCliId } from "../../internal/RepoCliId.ts"

const $I = $RepoCliId.create("commands/Vendor/Vendor.schemas")

const text = (description: string) => S.String.annotateKey({ description })
const count = (description: string) => S.Int.check(S.isGreaterThanOrEqualTo(0)).annotateKey({ description })
const specs = (description: string) => S.optionalKey(S.Record(S.String, S.String).annotateKey({ description }))

/**
 * A full commit of the Alchemy or Distilled repository.
 *
 * **Example** (Accept a full commit)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { FullCommit } from "@beep/repo-cli/commands/Vendor"
 *
 * console.log(S.is(FullCommit)("b089e06b3add3a3db1d79216f204e9648add5c9c")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const FullCommit = S.String.check(
  S.isPattern(/^[0-9a-f]{40}$/u, { expected: "forty lowercase hex characters" })
).pipe($I.annoteSchema("FullCommit", { description: "A full commit of the Alchemy or Distilled repository." }))

/**
 * A commit as a repin names it: seven to forty lowercase hex characters.
 *
 * **Example** (Accept a short commit)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { CommitSha } from "@beep/repo-cli/commands/Vendor"
 *
 * console.log(S.is(CommitSha)("b089e06")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const CommitSha = S.String.check(
  S.isPattern(/^[0-9a-f]{7,40}$/u, { expected: "seven to forty lowercase hex characters" })
).pipe($I.annoteSchema("CommitSha", { description: "A commit of the Alchemy repository, as a repin names it." }))

/**
 * The number of a pull request of the Alchemy repository.
 *
 * **Example** (Decode a pull request number)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { PullRequestNumber } from "@beep/repo-cli/commands/Vendor"
 *
 * console.log(S.is(PullRequestNumber)(4579)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PullRequestNumber = S.Int.check(S.isGreaterThan(0)).pipe(
  $I.annoteSchema("PullRequestNumber", { description: "The number of a pull request of the Alchemy repository." })
)

/**
 * The decoded type of {@link PullRequestNumber}.
 *
 * @category models
 * @since 0.0.0
 */
export type PullRequestNumber = typeof PullRequestNumber.Type

/**
 * A SHA-256 digest in lowercase hexadecimal.
 *
 * **Example** (Reject an uppercase digest)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { Sha256Hex } from "@beep/repo-cli/commands/Vendor"
 *
 * console.log(S.is(Sha256Hex)("AB")) // false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const Sha256Hex = S.String.check(
  S.isPattern(/^[0-9a-f]{64}$/u, { expected: "sixty-four lowercase hex characters" })
).pipe($I.annoteSchema("Sha256Hex", { description: "A SHA-256 digest in lowercase hexadecimal." }))

/**
 * One package kept as an archive under `vendor/alchemy`, as `sources.json` lists it.
 *
 * **Details**
 *
 * `sha256` names the kept file and `registrySha256` what the registry served. They are equal exactly when the repin
 * rewrote no sibling address and left out no symbolic link.
 *
 * **Example** (Describe a kept archive)
 *
 * ```ts
 * import { PinnedPackage } from "@beep/repo-cli/commands/Vendor"
 *
 * const sha = "0".repeat(64)
 * const kept = PinnedPackage.make({
 *   package: "@distilled.cloud/upload",
 *   version: "1.0.0-rc.25",
 *   license: "Apache-2.0",
 *   commit: "b089e06b3add3a3db1d79216f204e9648add5c9c",
 *   file: "distilled.cloud-upload-b089e06.tgz",
 *   bytes: 10,
 *   sha256: sha,
 *   registryAddress: `https://pkg.alchemy.run/@distilled.cloud/upload/-/${sha}.tgz`,
 *   registryBytes: 10,
 *   registrySha256: sha,
 *   addressesRewritten: 0,
 *   linksLeftOut: []
 * })
 * console.log(kept.file) // "distilled.cloud-upload-b089e06.tgz"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PinnedPackage extends S.Class<PinnedPackage, { readonly brand: unique symbol }>($I`PinnedPackage`)(
  {
    package: text("The package name, its scope included."),
    version: text("The version its manifest states."),
    license: S.NullOr(S.String).annotateKey({ description: "The licence its manifest states." }),
    commit: FullCommit.annotateKey({ description: "The commit whose build the registry served." }),
    file: text("The archive kept in vendor/alchemy."),
    bytes: count("The size of the archive kept."),
    sha256: Sha256Hex.annotateKey({ description: "The SHA-256 of the archive kept." }),
    registryAddress: text("The address the build registry served the package from."),
    registryBytes: count("The size of what the build registry served."),
    registrySha256: Sha256Hex.annotateKey({ description: "The SHA-256 of what the build registry served." }),
    addressesRewritten: count("How many sibling addresses its manifest had replaced."),
    linksLeftOut: S.Array(S.String).annotateKey({ description: "The symbolic links the kept archive leaves out." })
  },
  $I.annote("PinnedPackage", { description: "One Alchemy package kept as an archive, as sources.json lists it." })
) {}

/**
 * The encoded side of {@link PinnedPackage}.
 *
 * @category models
 * @since 0.0.0
 */
export declare namespace PinnedPackage {
  /**
   * The JSON form `sources.json` stores.
   *
   * @category models
   * @since 0.0.0
   */
  export interface Encoded {
    readonly package: string
    readonly version: string
    readonly license: string | null
    readonly commit: string
    readonly file: string
    readonly bytes: number
    readonly sha256: string
    readonly registryAddress: string
    readonly registryBytes: number
    readonly registrySha256: string
    readonly addressesRewritten: number
    readonly linksLeftOut: ReadonlyArray<string>
  }
}

/**
 * The Alchemy commit the vendored packages come from, and every archive kept: `vendor/alchemy/sources.json`.
 *
 * **Details**
 *
 * `distilledCommit` is the Distilled commit the Alchemy commit pins as its `submodules/distilled`. A package the
 * Alchemy build does not publish, such as `@distilled.cloud/vercel`, comes from the build of that commit.
 *
 * **Example** (Read an empty pin)
 *
 * ```ts
 * import * as O from "effect/Option"
 * import { Pin } from "@beep/repo-cli/commands/Vendor"
 *
 * const pin = Pin.make({
 *   commit: "b089e06b3add3a3db1d79216f204e9648add5c9c",
 *   distilledCommit: O.none(),
 *   pinnedOn: "2026-12-29",
 *   packages: []
 * })
 * console.log(O.isNone(pin.pullRequest)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Pin extends S.Class<Pin, { readonly brand: unique symbol }>($I`Pin`)(
  {
    commit: FullCommit.annotateKey({ description: "The full Alchemy commit every archive belongs to." }),
    distilledCommit: FullCommit.pipe(
      S.annotateKey({ description: "The Distilled commit the Alchemy commit pins, when a package came from it." }),
      S.OptionFromOptionalKey
    ),
    pullRequest: PullRequestNumber.pipe(
      S.annotateKey({ description: "The pull request the commit came from, when it is not a commit of main." }),
      S.OptionFromOptionalKey,
      S.withConstructorDefault(Effect.succeedNone)
    ),
    pinnedOn: S.String.check(S.isPattern(/^\d{4}-\d{2}-\d{2}$/u, { expected: "YYYY-MM-DD" })).annotateKey({
      description: "The calendar day of the repin."
    }),
    packages: S.Array(PinnedPackage).annotateKey({ description: "Every archive kept, by package name." })
  },
  $I.annote("Pin", { description: "The Alchemy commit the vendored packages come from, and every archive kept." })
) {
  static readonly FromJson = S.fromJsonString(Pin)
  static readonly decodeJson = S.decodeUnknownEffect(Pin.FromJson)
  static readonly encodeJson = S.encodeEffect(S.fromJsonString(Pin, { space: 2 }))
}

/**
 * The encoded side of {@link Pin}.
 *
 * @category models
 * @since 0.0.0
 */
export declare namespace Pin {
  /**
   * The JSON form `sources.json` stores.
   *
   * @category models
   * @since 0.0.0
   */
  export interface Encoded {
    readonly commit: string
    readonly distilledCommit?: string
    readonly pullRequest?: number
    readonly pinnedOn: string
    readonly packages: ReadonlyArray<PinnedPackage.Encoded>
  }
}

/**
 * An archive the build registry serves, by package and digest; the host that named it does not matter.
 *
 * **Example** (Name an archive)
 *
 * ```ts
 * import { RegistryFile } from "@beep/repo-cli/commands/Vendor"
 *
 * const file = RegistryFile.make({ package: "alchemy", sha256: "0".repeat(64) })
 * console.log(file.package) // "alchemy"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class RegistryFile extends S.Opaque<RegistryFile, { readonly brand: unique symbol }>()(
  S.Struct({
    package: text("The package name, its scope included."),
    sha256: Sha256Hex.annotateKey({ description: "The SHA-256 of the archive the address names." })
  }).pipe($I.annoteSchema("RegistryFile", { description: "An archive the build registry serves, by its digest." }))
) {
  static readonly equivalence = S.toEquivalence(RegistryFile)
}

/**
 * The encoded side of {@link RegistryFile}.
 *
 * @category models
 * @since 0.0.0
 */
export declare namespace RegistryFile {
  /**
   * The package and digest as plain strings.
   *
   * @category models
   * @since 0.0.0
   */
  export interface Encoded {
    readonly package: string
    readonly sha256: string
  }
}

const REGISTRY_ADDRESS =
  /^https:\/\/pkg\.(?:alchemy\.run|distilled\.cloud)\.?\/((?:@[^/]+\/)?[^/]+)\/-\/([0-9a-f]{64})\.tgz$/iu

/**
 * An archive address of the build registry, on either of its hosts, decoded to the archive it names.
 *
 * **Example** (Decode an address)
 *
 * ```ts
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 * import { RegistryAddress } from "@beep/repo-cli/commands/Vendor"
 *
 * const address = `https://pkg.distilled.cloud/@distilled.cloud/core/-/${"a".repeat(64)}.tgz`
 * const file = S.decodeUnknownOption(RegistryAddress)(address)
 * console.log(O.map(file, ({ package: name }) => name)) // { _id: "Option", _tag: "Some", value: "@distilled.cloud/core" }
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const RegistryAddress = S.String.pipe(
  S.decodeTo(S.toType(RegistryFile), {
    decode: SchemaGetter.transformEffect((spec: string) =>
      Str.match(REGISTRY_ADDRESS)(spec).pipe(
        O.flatMap((found) =>
          O.map(O.all({ package: A.get(found, 1), sha256: O.map(A.get(found, 2), Str.toLowerCase) }), RegistryFile.make)
        ),
        Effect.fromOption,
        Effect.mapError(() => new SchemaIssue.InvalidValue({ message: "no build registry address" }, spec))
      )
    ),
    encode: SchemaGetter.transform(
      (file: RegistryFile.Encoded) => `https://pkg.alchemy.run/${file.package}/-/${file.sha256}.tgz`
    )
  }),
  $I.annoteSchema("RegistryAddress", { description: "An archive address of the build registry and its digest." })
)

/**
 * What the refusing proxy did with one request.
 *
 * **Example** (Guard a verdict)
 *
 * ```ts
 * import { ProxyVerdict } from "@beep/repo-cli/commands/Vendor"
 *
 * console.log(ProxyVerdict.is.Refused("Refused")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const ProxyVerdict = LiteralKit(["Reached", "Refused", "RefusedPlainHttp"]).pipe(
  $I.annoteSchema("ProxyVerdict", { description: "What the refusing proxy did with one request." })
)

/**
 * The decoded type of {@link ProxyVerdict}.
 *
 * @category models
 * @since 0.0.0
 */
export type ProxyVerdict = typeof ProxyVerdict.Type

/**
 * One request the refusing proxy received.
 *
 * **Example** (Record a refusal)
 *
 * ```ts
 * import { ProxyAsked } from "@beep/repo-cli/commands/Vendor"
 *
 * const asked = ProxyAsked.make({ verdict: "Refused", host: "pkg.alchemy.run" })
 * console.log(asked.verdict) // "Refused"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ProxyAsked extends S.Class<ProxyAsked, { readonly brand: unique symbol }>($I`ProxyAsked`)(
  {
    verdict: ProxyVerdict.annotateKey({ description: "What the proxy did." }),
    host: text("The host asked for, or the target of a plain request.")
  },
  $I.annote("ProxyAsked", { description: "One request the refusing proxy received." })
) {}

/**
 * The part of a package manifest a repin and the install proof read.
 *
 * **Example** (Decode a manifest)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { PackageManifest } from "@beep/repo-cli/commands/Vendor"
 *
 * const manifest = S.decodeUnknownSync(PackageManifest)({ name: "alchemy", version: "2.0.0-beta.88" })
 * console.log(manifest.version) // "2.0.0-beta.88"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PackageManifest extends S.Class<PackageManifest, { readonly brand: unique symbol }>($I`PackageManifest`)(
  {
    name: text("The package name."),
    version: text("The version."),
    license: S.optionalKey(S.Unknown.annotateKey({ description: "The licence field, in any of its forms." })),
    dependencies: specs("What the package depends on."),
    peerDependencies: specs("What the package expects its consumer to install."),
    optionalDependencies: specs("What the package installs when it can."),
    peerDependenciesMeta: S.optionalKey(
      S.Record(S.String, S.Struct({ optional: S.optionalKey(S.Boolean) })).annotateKey({
        description: "Which peers are optional."
      })
    ),
    "//": S.optionalKey(S.Unknown.annotateKey({ description: "The notice of a rewritten archive." }))
  },
  $I.annote("PackageManifest", { description: "The part of a package manifest a repin and the install proof read." })
) {
  static readonly decodeJson = S.decodeUnknownEffect(S.fromJsonString(PackageManifest))
}

/**
 * What a repin moves to: the head of main, a named commit, or the head or a commit of a pull request.
 *
 * **Example** (Name a pull request target)
 *
 * ```ts
 * import * as O from "effect/Option"
 * import { PinTarget } from "@beep/repo-cli/commands/Vendor"
 *
 * const target = PinTarget.PullRequest({ number: 4579, commit: O.none() })
 * console.log(target._tag) // "PullRequest"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type PinTarget = Data.TaggedEnum<{
  readonly Main: {}
  readonly Commit: { readonly commit: string }
  readonly PullRequest: { readonly number: PullRequestNumber; readonly commit: O.Option<string> }
}>

/**
 * Constructors and matchers of {@link PinTarget}.
 *
 * **Example** (Target main)
 *
 * ```ts
 * import { PinTarget } from "@beep/repo-cli/commands/Vendor"
 *
 * console.log(PinTarget.Main()._tag) // "Main"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const PinTarget = Data.taggedEnum<PinTarget>()
