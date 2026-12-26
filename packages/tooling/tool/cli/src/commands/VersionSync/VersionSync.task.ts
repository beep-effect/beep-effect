/**
 * Every version written in more than one place, compared with its one source.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import { manifestParser } from "@beep/repo-cli-kit/ManifestRead";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { constFalse, constTrue } from "effect/Function";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Str from "effect/String";
import { coverageNodeVersion } from "../Quality/internal/CoverageEnvironment.ts";
import { VersionSyncError } from "./VersionSync.errors.ts";
import { compareVersions } from "./VersionSync.places.ts";
import { bunChecksum, effectCommit, patchableTsrs } from "./VersionSync.upstream.ts";
import type { PlaceRule } from "./VersionSync.places.ts";

const PATHSPEC = [
  "package.json",
  "*vercel.json",
  ".github/*.yml",
  ".github/*.yaml",
  "scripts/cloud/bootstrap.sh",
  "docker-compose.yml",
  ".bun-linux-x64.sha256",
  "*turbo.json",
  "*biome*.json*",
];

const ROOT_MANIFEST = /^package\.json$/u;
const WORKFLOWS = /^\.github\/.+\.ya?ml$/u;
const EXACT = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u;
const RANGE = /^[~^<>=\s]*/u;
const SNAPSHOT = /^https:\/\/pkg\.pr\.new\/Effect-TS\/effect(?:-smol)?\/.+@([0-9a-f]+)$/iu;
const COVERAGE_JOBS = ["test-unit-shard", "coverage-regression"];

const withoutRange = Str.replace(RANGE, "");
const parseCatalog = manifestParser(["catalog"]);
const isExact = (found: string): boolean => EXACT.test(found);

const workflowInput = (name: string): RegExp =>
  new RegExp(
    String.raw`\b${name}["']?:(?:[ \t]*|\s+(?=["']?\d))["']?(\[[^\]]*\]|[^\s"'#$,{}[\]][^\s"'#,{}[\]]*)`,
    "gu"
  );

const versionsOfList = (list: string): ReadonlyArray<string> =>
  A.map(A.fromIterable(Str.matchAll(/[^\s"',[\]]+/gu)(list)), ([version]) => version);

const oneOrListed = (found: string, version: string, allowed: ReadonlyArray<string>): string => {
  if (!Str.startsWith("[")(found)) return version;
  return A.every(versionsOfList(found), (listed) => A.contains(allowed, listed))
    ? found
    : `only ${A.join(allowed, " or ")} in the list`;
};

const jobAt = (before: string): O.Option<string> =>
  O.flatMap(A.last(A.fromIterable(Str.matchAll(/^ {2}([\w-]+):[ \t]*$/gmu)(before))), (match) => A.get(match, 1));

const isPinnedImage = (image: string): boolean => /(?::[\w.-]*\d+\.\d+[\w.-]*|@sha256:[0-9a-f]{64})$/u.test(image);

const bunRules = (bun: string, checksum: O.Option<string>): ReadonlyArray<PlaceRule> => [
  {
    files: ROOT_MANIFEST,
    what: "packageManager, from .bun-version",
    pattern: /"packageManager"\s*:\s*"bun@([^"]+)/gu,
    expected: () => bun,
    required: "package.json",
    writable: constTrue,
  },
  {
    files: /(?:^|\/)vercel\.json$/u,
    what: "the Bun a Vercel build installs, from .bun-version",
    pattern: /\bbun@([^\s"'$`\\]+)/gu,
    expected: () => bun,
    writable: constTrue,
  },
  {
    files: WORKFLOWS,
    what: "bun-version, from .bun-version",
    pattern: workflowInput("bun-version"),
    expected: (found) => oneOrListed(found, bun, [bun]),
    writable: isExact,
  },
  {
    files: /^\.bun-linux-x64\.sha256$/u,
    what: "the checksum of the pinned Bun",
    pattern: /^(\S+)/gu,
    expected: (found) => O.getOrElse(checksum, () => (/^[0-9a-f]{64}$/u.test(found) ? found : "64 hexadecimal digits")),
    required: ".bun-linux-x64.sha256",
    writable: () => O.isSome(checksum),
  },
];

const nodeRules = (node: string): ReadonlyArray<PlaceRule> => [
  {
    files: WORKFLOWS,
    what: "node-version, from .nvmrc or coverageNodeVersion",
    pattern: workflowInput("node-version"),
    expected: (found, _match, before) =>
      oneOrListed(
        found,
        O.exists(jobAt(before), (job) => A.contains(COVERAGE_JOBS, job)) ? coverageNodeVersion : node,
        [node, coverageNodeVersion]
      ),
    writable: isExact,
  },
  {
    files: /^scripts\/cloud\/bootstrap\.sh$/u,
    what: "the fallback Node version, from .nvmrc",
    pattern: /\.nvmrc 2>\/dev\/null \|\| echo ([\w.-]+)/gu,
    expected: () => node,
    required: "scripts/cloud/bootstrap.sh",
    writable: constTrue,
  },
];

const schemaRules = (biome: string, turbo: string): ReadonlyArray<PlaceRule> => [
  {
    files: /(?:^|\/)biome(?:\.[\w-]+)?\.jsonc?$/u,
    what: "$schema, from the installed @biomejs/biome",
    pattern: /"\$schema"\s*:\s*"([^"]+)/gu,
    expected: () => `https://biomejs.dev/schemas/${biome}/schema.json`,
    required: "biome.jsonc",
    writable: constTrue,
  },
  {
    files: /(?:^|\/)turbo\.json$/u,
    what: "$schema, from the installed turbo",
    pattern: /"\$schema"\s*:\s*"([^"]+)/gu,
    expected: () => `https://v${Str.replace(/\./gu, "-")(turbo)}.turborepo.dev/schema.json`,
    required: "turbo.json",
    writable: constTrue,
  },
];

const effectRules = (spec: string, commit: O.Option<string>): ReadonlyArray<PlaceRule> => {
  const snapshot = O.flatMap(Str.match(SNAPSHOT)(spec), (match) => A.get(match, 1));
  const packages: PlaceRule = {
    files: ROOT_MANIFEST,
    what: "an Effect package of the catalog, from its effect",
    pattern:
      /"(effect|@effect\/(?!tsgo[\w-]*"|language-service")[\w-]+(?:\/[\w-]+)?)"\s*:\s*"((?!catalog:|workspace:)[^"]+)/gu,
    expected: (_found, match) =>
      O.match(snapshot, {
        onNone: () => spec,
        onSome: (sha) => `https://pkg.pr.new/Effect-TS/effect/${match[1]}@${sha}`,
      }),
    required: "package.json",
    writable: constTrue,
  };
  const source: ReadonlyArray<PlaceRule> = [
    {
      files: ROOT_MANIFEST,
      what: "config.effectSource.version, from the catalog's effect (its commit needs the network)",
      pattern: /"effectSource"\s*:\s*\{[^}]*?"version"\s*:\s*"([^"]+)/gu,
      expected: () => spec,
      required: "package.json",
      writable: () => O.isSome(commit),
    },
    {
      files: ROOT_MANIFEST,
      what: "config.effectSource.commit, from the release of effect",
      pattern: /"effectSource"\s*:\s*\{[^}]*?"commit"\s*:\s*"([^"]+)/gu,
      expected: (found) => O.getOrElse(commit, () => (/^[0-9a-f]{40}$/u.test(found) ? found : "40 hexadecimal digits")),
      required: "package.json",
      writable: () => O.isSome(commit),
    },
  ];
  return EXACT.test(spec) ? [packages, ...source] : [packages];
};

const tsrsRule = (supported: A.NonEmptyReadonlyArray<string>): PlaceRule => ({
  files: ROOT_MANIFEST,
  what: "tsrs, from the versions the catalog's @effect/tsgo patches",
  pattern: /"tsrs"\s*:\s*"((?!catalog:)[^"]+)/gu,
  expected: (found) => {
    const version = withoutRange(found);
    return A.contains(supported, version)
      ? found
      : `${Str.slice(0, found.length - version.length)(found)}${A.headNonEmpty(supported)}`;
  },
  required: "package.json",
  writable: constTrue,
});

const imageRule: PlaceRule = {
  files: /^docker-compose\.yml$/u,
  what: "a container image",
  pattern: /^\s*["']?image["']?:[ \t]*["']?([^\s"']+)/gmu,
  expected: (found) => (isPinnedImage(found) ? found : "an image with at least a major and a minor version"),
  writable: constFalse,
};

const effectSpec = (catalog: Readonly<Record<string, string>>) =>
  R.get(catalog, "effect").pipe(
    Effect.fromOption(() =>
      VersionSyncError.make({ file: "package.json", message: "effect not found in the root package.json catalog" })
    ),
    Effect.filterOrFail(
      (spec) => EXACT.test(withoutRange(spec)) || SNAPSHOT.test(spec),
      (spec) =>
        VersionSyncError.make({
          file: "package.json",
          message: `Unsupported effect catalog version specifier: ${spec}`,
        })
    )
  );

const installedVersion = (lockfile: string, catalog: Readonly<Record<string, string>>, name: string) =>
  O.flatMap(Str.match(new RegExp(`^ +"${name}": \\["${name}@([^"]+)"`, "mu"))(lockfile), (match) =>
    A.get(match, 1)
  ).pipe(
    O.orElse(() => O.map(R.get(catalog, name), withoutRange)),
    Effect.fromOption(() =>
      VersionSyncError.make({ file: "package.json", message: `${name} is in neither bun.lock nor the catalog` })
    )
  );

/**
 * Read every place that names a version and compare it with its source.
 *
 * **Details**
 *
 * The sources are `.bun-version`, `.nvmrc`, `coverageNodeVersion`, the root catalog, `bun.lock` and the installed
 * `@effect/tsgo`. With network the checksum of the Bun build and the commit of the Effect release are compared too.
 *
 * **Example** (Describe a check without network)
 *
 * ```ts
 * import { checkVersions } from "@beep/repo-cli/commands/VersionSync/VersionSync.task"
 *
 * const check = checkVersions("/repo", true)
 * console.log(check)
 * ```
 *
 * @param root - The repository root.
 * @param skipNetwork - Whether to leave every release server alone.
 * @returns How many places were read, those that differ, and whether the pair `@effect/tsgo` and `tsrs` was checked.
 * @category use-cases
 * @since 0.0.0
 */
export const checkVersions = Effect.fn("VersionSync.checkVersions")(function* (root: string, skipNetwork: boolean) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = yield* Git;
  const read = (file: string) =>
    fs.readFileString(path.join(root, file)).pipe(VersionSyncError.mapError(`Cannot read ${file}`, file));
  const readVersion = (file: string) =>
    Effect.map(read(file), Str.trim).pipe(
      Effect.filterOrFail(
        (version) => EXACT.test(version),
        () => VersionSyncError.make({ file, message: `${file} does not hold one exact version` })
      )
    );
  const online = <Value, Error, Services>(lookup: Effect.Effect<Value, Error, Services>) =>
    skipNetwork ? Effect.succeedNone : Effect.asSome(lookup);

  const bun = yield* readVersion(".bun-version");
  const node = yield* readVersion(".nvmrc");
  const manifest = yield* Effect.flatMap(read("package.json"), parseCatalog).pipe(
    VersionSyncError.mapError("Failed to parse package.json", "package.json")
  );
  const catalog = manifest.catalog ?? {};
  const lockfile = yield* fs.readFileString(path.join(root, "bun.lock")).pipe(Effect.orElseSucceed(() => ""));
  const effect = yield* effectSpec(catalog);
  const tsgo = yield* installedVersion("", catalog, "@effect/tsgo");
  const supported = yield* patchableTsrs(root, tsgo, skipNetwork);
  const checksum = yield* online(bunChecksum(bun));
  const biome = yield* installedVersion(lockfile, catalog, "@biomejs/biome");
  const turbo = yield* installedVersion(lockfile, catalog, "turbo");
  const commit = EXACT.test(effect) ? yield* online(effectCommit(effect)) : O.none<string>();
  const rules = [
    ...bunRules(bun, checksum),
    ...nodeRules(node),
    ...schemaRules(biome, turbo),
    ...effectRules(effect, commit),
    ...O.toArray(O.map(supported, tsrsRule)),
    imageRule,
  ];
  const tracked = yield* git
    .lsFiles(root, { pathspec: PATHSPEC })
    .pipe(VersionSyncError.mapError("Cannot list the tracked files", "."));
  const wanted = A.filter(tracked, (entry) => A.some(rules, ({ files }) => files.test(entry.path)));
  const sources = yield* Effect.forEach(
    wanted,
    (entry) => Effect.map(read(entry.path), (text) => ({ file: entry.path, text })),
    { concurrency: 8 }
  );
  return { ...compareVersions({ sources, rules }), pairChecked: O.isSome(supported) };
});
