/**
 * The install proof: a copy of the repository installs, frozen and from an empty cache, behind a proxy that refuses the
 * build registry, and the pinned packages it installs are the kept archives.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as O from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import type * as Scope from "effect/Scope"
import * as Str from "effect/String"

import { Git } from "@beep/git/Git"
import { DomainError } from "@beep/repo-utils"

import type { Pin, ProxyAsked } from "../Vendor.schemas.ts"
import { PackageManifest } from "../Vendor.schemas.ts"
import { lockKey, registryHosts, shortCommit } from "./AlchemyVendor.rules.ts"
import { RefusingProxy } from "./RefusingProxy.service.ts"
import { VendorRuns } from "./VendorRuns.service.ts"

const proxyWords = { Reached: "passed through", Refused: "refused", RefusedPlainHttp: "refused plain HTTP" } as const

const byVerdictThenHost: Order.Order<ProxyAsked> = Order.combine(
  Order.mapInput(Order.String, (one: ProxyAsked) => one.verdict),
  Order.mapInput(Order.String, (one: ProxyAsked) => one.host)
)

const copyError = (path: string) => DomainError.newCause(`Failed to copy ${path} for the install proof`)

const repositoryFiles = Effect.fn("RepoCli.Vendor.repositoryFiles")(function* (
  root: string
): Effect.fn.Return<ReadonlyArray<string>, DomainError, Git> {
  const git = yield* Git
  const tracked = yield* git
    .lsFiles(root)
    .pipe(Effect.mapError(DomainError.newCause("Failed to list the tracked files")))
  const status = yield* git
    .status(root, { untrackedFiles: "all" })
    .pipe(Effect.mapError(DomainError.newCause("Failed to list the untracked files")))
  const untracked = A.filter(status, (entry) => entry.x === "?" && entry.y === "?")
  return A.dedupe([...A.map(tracked, (entry) => entry.path), ...A.map(untracked, (entry) => entry.path)])
})

const copied = Effect.fn("RepoCli.Vendor.copied")(function* ({
  root,
  tree
}: {
  readonly root: string
  readonly tree: string
}): Effect.fn.Return<number, DomainError, FileSystem.FileSystem | Path.Path | Git> {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const files = yield* repositoryFiles(root)
  const done = yield* Effect.forEach(
    files,
    Effect.fnUntraced(function* (file): Effect.fn.Return<boolean, DomainError> {
      const source = path.join(root, file)
      const target = path.join(tree, file)
      const info = yield* Effect.option(fs.stat(source))
      const link = yield* Effect.option(fs.readLink(source))
      if (O.isNone(info) && O.isNone(link)) return false
      yield* fs.makeDirectory(path.dirname(target), { recursive: true }).pipe(Effect.mapError(copyError(file)))
      if (O.isSome(link)) {
        yield* fs.symlink(link.value, target).pipe(Effect.mapError(copyError(file)))
        return true
      }
      if (O.isSome(info) && info.value.type !== "File") return false
      yield* fs.copyFile(source, target).pipe(Effect.mapError(copyError(file)))
      return true
    }),
    { concurrency: 16 }
  )
  return A.length(A.filter(done, (one) => one))
})

/**
 * Install a copy of the repository with `bun install --frozen-lockfile --ignore-scripts` from an empty cache, behind
 * the refusing proxy, in a folder made under `work` and removed afterwards; fail unless the install passed, asked
 * nothing of the build registry, left `bun.lock` as it was and installed each pinned package from its archive.
 *
 * **Example** (Compose the proof)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 * import { Pin } from "@beep/repo-cli/commands/Vendor"
 * import { installWithoutRegistry } from "@beep/repo-cli/test/Vendor"
 *
 * const pin = Pin.make({ commit: "b089e06b3add3a3db1d79216f204e9648add5c9c", distilledCommit: O.none(), pinnedOn: "2026-12-29", packages: [] })
 * console.log(Effect.isEffect(installWithoutRegistry({ root: "/repo", pin, work: "/cache" }))) // true
 * ```
 *
 * @category effects
 * @since 0.0.0
 */
export const installWithoutRegistry = Effect.fn("RepoCli.Vendor.installWithoutRegistry")(function* ({
  root,
  pin,
  work
}: {
  readonly root: string
  readonly pin: Pin
  readonly work: string
}): Effect.fn.Return<
  void,
  DomainError,
  FileSystem.FileSystem | Path.Path | Git | VendorRuns | RefusingProxy | Scope.Scope
> {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const runs = yield* VendorRuns
  yield* fs.makeDirectory(work, { recursive: true }).pipe(Effect.mapError(copyError(work)))
  const folder = yield* fs
    .makeTempDirectoryScoped({ directory: work, prefix: "alchemy-install-" })
    .pipe(Effect.mapError(copyError("a working folder")))
  const tree = path.join(folder, "tree")
  const count = yield* copied({ root, tree })
  yield* Console.log(`  copied ${count} files to ${tree}`)
  const proxy = yield* RefusingProxy.use((service) => service.open)
  const address = `http://127.0.0.1:${proxy.port}`
  const code = yield* runs.run({
    command: "bun",
    args: ["install", "--frozen-lockfile", "--ignore-scripts"],
    cwd: tree,
    env: {
      HTTPS_PROXY: address,
      HTTP_PROXY: address,
      https_proxy: address,
      http_proxy: address,
      NO_PROXY: "",
      no_proxy: "",
      ALL_PROXY: "",
      all_proxy: "",
      BUN_INSTALL_CACHE_DIR: path.join(folder, "cache")
    }
  })
  const asked = yield* proxy.asked
  const counted = A.sort(
    A.dedupeWith(asked, (one, other) => one.verdict === other.verdict && one.host === other.host),
    byVerdictThenHost
  )
  yield* Effect.forEach(
    counted,
    (one) =>
      Console.log(
        `  ${proxyWords[one.verdict]}: ${one.host} (${A.length(A.filter(asked, (other) => other.verdict === one.verdict && other.host === one.host))})`
      ),
    { concurrency: 1, discard: true }
  )
  const readText = (file: string) => fs.readFileString(file).pipe(Effect.mapError(copyError(file)))
  const lock = yield* readText(path.join(root, "bun.lock"))
  const copiedLock = yield* readText(path.join(tree, "bun.lock"))
  const checked = yield* Effect.forEach(
    A.filter(pin.packages, (kept) => Str.includes(`"${lockKey({ name: kept.package, file: kept.file })}"`)(lock)),
    Effect.fnUntraced(function* (kept): Effect.fn.Return<O.Option<string>> {
      const file = path.join(tree, "node_modules", kept.package, "package.json")
      const text = yield* Effect.option(fs.readFileString(file))
      if (O.isNone(text)) return O.some(`${kept.package}: in bun.lock and not installed`)
      const manifest = yield* Effect.option(PackageManifest.decodeJson(text.value))
      if (O.isNone(manifest)) return O.some(`${kept.package}: its installed package.json is not a manifest`)
      if (manifest.value.version !== kept.version) {
        return O.some(`${kept.package}: installed ${manifest.value.version}, not ${kept.version}`)
      }
      const changed = kept.addressesRewritten > 0 || A.isReadonlyArrayNonEmpty(kept.linksLeftOut)
      const notice = manifest.value["//"]
      const noticed = typeof notice === "string" && Str.includes(`commit ${shortCommit(kept.commit)}`)(notice)
      return changed && !noticed ? O.some(`${kept.package}: what is installed is not the archive kept here`) : O.none()
    }),
    { concurrency: 8 }
  )
  const wrong = [
    ...(code === 0 ? [] : [`bun install --frozen-lockfile ended with ${code}`]),
    ...(A.some(asked, (one) => one.verdict === "Refused")
      ? [`the install asked for ${A.join(registryHosts, " or ")}`]
      : []),
    ...(A.some(asked, (one) => one.verdict === "RefusedPlainHttp")
      ? ["the install sent a plain HTTP request, which the proxy refused without knowing where it went"]
      : []),
    ...(A.some(asked, (one) => one.verdict === "Reached")
      ? []
      : ["the install sent nothing through the proxy, so the proxy proved nothing"]),
    ...(copiedLock === lock ? [] : ["the install changed bun.lock"]),
    ...A.getSomes(checked)
  ]
  yield* Effect.forEach(wrong, (line) => Console.error(`  wrong: ${line}`), { concurrency: 1, discard: true })
  if (A.isReadonlyArrayNonEmpty(wrong)) {
    return yield* DomainError.newMessage("The install without the build registry failed.")
  }
  yield* Console.log(
    `  installed from an empty cache without the build registry: ${A.length(checked)} pinned packages are there at their pinned versions, the changed ones with the notice of the commit they were built from; bun.lock was left as it was.`
  )
}, Effect.scoped)
