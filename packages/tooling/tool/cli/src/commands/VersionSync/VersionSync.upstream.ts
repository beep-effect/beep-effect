/**
 * Reads the versions that only a release itself can tell.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { VersionSyncError } from "./VersionSync.errors.ts";

const $I = $RepoCliId.create("commands/VersionSync/VersionSync.upstream");

const ReleaseCommit = S.Struct({ sha: S.String.check(S.isPattern(/^[0-9a-f]{40}$/u)) }).pipe(
  $I.annoteSchema("ReleaseCommit", { description: "GitHub's answer for the commit of a release tag." })
);

const TsgoUpstream = S.Struct({
  tags: S.Struct({ tsrs: S.Struct({ latest: S.OptionFromOptionalKey(S.String) }) }),
  components: S.Struct({ tsrs: S.Record(S.String, S.Unknown) }),
}).pipe($I.annoteSchema("TsgoUpstream", { description: "The tsrs builds an @effect/tsgo release ships a patch for." }));

const InstalledPackage = S.Struct({ version: S.String }).pipe(
  $I.annoteSchema("InstalledPackage", { description: "The version of an installed package." })
);

const decodeReleaseCommit = S.decodeEffect(S.fromJsonString(ReleaseCommit));
const decodeTsgoUpstream = S.decodeEffect(S.fromJsonString(TsgoUpstream));
const decodeInstalledPackage = S.decodeEffect(S.fromJsonString(InstalledPackage));

const download = Effect.fn("VersionSync.download")(function* (url: string, file: string) {
  const http = yield* HttpClient.HttpClient;
  const client = HttpClient.filterStatusOk(http);
  return yield* client.get(url, { headers: { "User-Agent": "beep-cli/0.0.0" } }).pipe(
    Effect.flatMap((response) => response.text),
    VersionSyncError.mapError(`Cannot read ${url}`, file)
  );
});

/**
 * Read the published checksum of the linux-x64 build of a Bun release.
 *
 * **Example** (Describe the lookup)
 *
 * ```ts
 * import { bunChecksum } from "@beep/repo-cli/commands/VersionSync/VersionSync.upstream"
 *
 * const lookup = bunChecksum("1.5.0")
 * console.log(lookup)
 * ```
 *
 * @param version - Release to look up, such as `1.5.0`.
 * @returns The 64 hexadecimal digits listed for `bun-linux-x64.zip`.
 * @category use-cases
 * @since 0.0.0
 */
export const bunChecksum = Effect.fn("VersionSync.bunChecksum")(function* (version: string) {
  const file = ".bun-linux-x64.sha256";
  const sums = yield* download(`https://github.com/oven-sh/bun/releases/download/bun-v${version}/SHASUMS256.txt`, file);
  return yield* Effect.fromOption(
    O.flatMap(Str.match(/^([a-f0-9]{64})\s+\*?bun-linux-x64\.zip$/mu)(sums), (match) => A.get(match, 1)),
    () => VersionSyncError.make({ file, message: `Bun ${version} publishes no checksum for bun-linux-x64.zip` })
  );
});

/**
 * Read the commit an Effect release was made from.
 *
 * **Example** (Describe the lookup)
 *
 * ```ts
 * import { effectCommit } from "@beep/repo-cli/commands/VersionSync/VersionSync.upstream"
 *
 * const lookup = effectCommit("4.2.2")
 * console.log(lookup)
 * ```
 *
 * @param version - Release to look up, such as `4.2.2`.
 * @returns The 40 hexadecimal digits GitHub gives for the release tag.
 * @category use-cases
 * @since 0.0.0
 */
export const effectCommit = Effect.fn("VersionSync.effectCommit")(function* (version: string) {
  const text = yield* download(
    `https://api.github.com/repos/Effect-TS/effect/commits/effect@${version}`,
    "package.json"
  );
  const { sha } = yield* decodeReleaseCommit(text).pipe(
    VersionSyncError.mapError(`GitHub names no commit for effect@${version}`, "package.json")
  );
  return sha;
});

const installedUpstream = Effect.fn("VersionSync.installedUpstream")(function* (root: string, version: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const scope = path.join(root, "node_modules", "@effect");
  const names = yield* fs.readDirectory(scope).pipe(Effect.orElseSucceed(A.empty<string>));
  const texts = yield* Effect.forEach(
    A.filter(names, Str.startsWith("tsgo-")),
    Effect.fnUntraced(function* (name) {
      const manifest = yield* fs.readFileString(path.join(scope, name, "package.json"));
      const installed = yield* decodeInstalledPackage(manifest);
      return installed.version === version
        ? yield* Effect.asSome(fs.readFileString(path.join(scope, name, "lib", "upstream.json")))
        : O.none<string>();
    }),
    { concurrency: 1 }
  ).pipe(VersionSyncError.mapError(`Cannot read the installed @effect/tsgo ${version}`, "package.json"));
  return A.head(A.getSomes(texts));
});

/**
 * Read the `tsrs` versions an `@effect/tsgo` release can patch, the preferred one first.
 *
 * **Details**
 *
 * The installed package answers when it is the release asked for. Otherwise the release's own file on GitHub does,
 * and without network there is no answer.
 *
 * **Example** (Describe the lookup)
 *
 * ```ts
 * import { patchableTsrs } from "@beep/repo-cli/commands/VersionSync/VersionSync.upstream"
 *
 * const lookup = patchableTsrs("/repo", "0.80.0", true)
 * console.log(lookup)
 * ```
 *
 * @param root - The repository root.
 * @param version - The `@effect/tsgo` version.
 * @param skipNetwork - Whether to leave GitHub alone.
 * @returns The supported versions, or none when nothing could say.
 * @category use-cases
 * @since 0.0.0
 */
export const patchableTsrs = Effect.fn("VersionSync.patchableTsrs")(function* (
  root: string,
  version: string,
  skipNetwork: boolean
) {
  const installed = yield* installedUpstream(root, version);
  if (O.isNone(installed) && skipNetwork) {
    return O.none<A.NonEmptyReadonlyArray<string>>();
  }
  const tag = encodeURIComponent(`@effect/tsgo@${version}`);
  const text = O.isSome(installed)
    ? installed.value
    : yield* download(
        `https://raw.githubusercontent.com/Effect-TS/tsgo/${tag}/_packages/tsgo/upstream.json`,
        "package.json"
      );
  const { components, tags } = yield* decodeTsgoUpstream(text).pipe(
    VersionSyncError.mapError(`Cannot read upstream.json of @effect/tsgo ${version}`, "package.json")
  );
  const versions = A.reverse(R.keys(components.tsrs));
  const ordered = [...A.filter(versions, (one) => O.contains(tags.tsrs.latest, one)), ...versions];
  return A.isReadonlyArrayNonEmpty(ordered)
    ? O.some(ordered)
    : yield* VersionSyncError.make({
        file: "package.json",
        message: `@effect/tsgo ${version} patches no tsrs version`,
      });
});
