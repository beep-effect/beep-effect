/**
 * Filesystem and import-closure checks for model-first contexts.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as NodeModule from "node:module";
import { $RepoCliId } from "@beep/identity/packages";
import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { workspaceDirectories } from "@beep/repo-cli-kit/RepoWorkspaces";
import { findRepoRoot } from "@beep/repo-utils/Root";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { identity } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import { badArgument } from "effect/PlatformError";
import * as R from "effect/Record";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { Node, Project, SyntaxKind } from "ts-morph";
import type { PlatformError } from "effect/PlatformError";
import type { SourceFile } from "ts-morph";

const $I = $RepoCliId.create("commands/Lint/ModelFirst");
const Rule = LiteralKit(["role-placement", "exact-exports", "context-imports"]).pipe(
  $I.annoteSchema("ModelFirstRule", { description: "Model-first filesystem and import-closure rules." })
);
const Role = LiteralKit(["contract", "model", "host", "web"]).pipe(
  $I.annoteSchema("ModelFirstRole", { description: "Model-first dependency closures." })
);
const Manifest = S.Struct({
  name: S.String,
  exports: S.optionalKey(S.Unknown),
  imports: S.optionalKey(S.Unknown),
  publishConfig: S.optionalKey(S.Struct({ exports: S.optionalKey(S.Unknown) })),
}).pipe(
  $I.annoteSchema("ModelFirstManifest", {
    description: "Source entrypoints, aliases and publish mirrors of a workspace package.",
  })
);
const WorkspaceEntry = S.Struct({ directory: S.String, realDirectory: S.String, manifest: Manifest }).pipe(
  $I.annoteSchema("ModelFirstWorkspaceEntry", { description: "A registered workspace and its source export manifest." })
);
const Baseline = S.Struct({
  schemaVersion: S.tag("model-first-baseline/v1"),
  rule: Rule,
  entries: S.Array(S.String),
}).pipe(
  $I.annoteSchema("ModelFirstBaseline", {
    description: "Exact finding rows constrained by the empty day-one baseline.",
  })
);
const PredictionScreens = S.Array(S.String).pipe(
  $I.annoteSchema("ModelFirstPredictionScreens", {
    description: "Explicit screen paths allowed to import their own prediction model.",
  })
);
const Finding = S.Struct({ rule: Rule, file: S.String, detail: S.String }).pipe(
  $I.annoteSchema("ModelFirstFinding", { description: "One source-bound model-first architecture violation." })
);
const Origin = S.Struct({ file: S.String, role: Role, context: S.String, kind: S.String }).pipe(
  $I.annoteSchema("ModelFirstImportOrigin", { description: "The entry file whose dependency closure is checked." })
);
const ImportEdge = S.Struct({ specifier: S.String, typeOnly: S.Boolean, commonJS: S.optionalKey(S.Boolean) }).pipe(
  $I.annoteSchema("ModelFirstImportEdge", { description: "A module edge and whether its declaration is type-only." })
);
const SourceEdge = S.Struct({ from: S.String, ...ImportEdge.fields }).pipe(
  $I.annoteSchema("ModelFirstSourceEdge", { description: "An import edge with the file that declares it." })
);
const AliasBudgetFailure = LiteralKit(["operations", "characters", "specifier-size"]).pipe(
  $I.annoteSchema("ModelFirstAliasBudgetFailure", { description: "The exhausted per-import alias expansion limit." })
);
const AliasBudget = S.Struct({
  operations: S.Finite,
  characters: S.Finite,
  failure: S.optionalKey(AliasBudgetFailure),
}).pipe(
  $I.annoteSchema("ModelFirstAliasBudget", { description: "Shared work remaining across one import's alias branches." })
);
type AliasBudgetRef = Ref.Ref<typeof AliasBudget.Type>;
const aliasOperationLimit = 256;
const aliasCharacterLimit = 65536;
const aliasSpecifierLimit = 4096;
const decodeManifest = S.decodeUnknownEffect(S.fromJsonString(Manifest));
const decodeBaseline = S.decodeUnknownEffect(S.fromJsonString(Baseline));
const decodePredictions = S.decodeUnknownEffect(S.fromJsonString(PredictionScreens));
const roleKinds: R.ReadonlyRecord<typeof Role.Type, ReadonlyArray<string>> = {
  contract: ["id", "command", "event", "rejection", "read", "fact", "gateway", "catalog", "capabilities", "contract"],
  model: [
    "aggregate",
    "rules",
    "view",
    "stream",
    "policy",
    "saga",
    "projection",
    "query",
    "handler",
    "store",
    "external",
    "api",
    "model",
    "handlers",
    "ports",
  ],
  host: [
    "adapter",
    "singleton",
    "entity",
    "cron",
    "workflow",
    "handler",
    "inbox",
    "store",
    "http",
    "mcp",
    "route",
    "cluster",
    "descriptor",
  ],
  web: ["screen", "machine", "controller", "bindings", "runtime"],
};
const rootKinds = [
  "catalog",
  "capabilities",
  "contract",
  "api",
  "model",
  "handlers",
  "ports",
  "cluster",
  "descriptor",
  "bindings",
  "runtime",
];
const isSliceDirectory = (directory: string) =>
  /^packages\/(?!foundation\/|drivers\/|tooling\/|ecosystem\/)[^/]+\/[^/]+$/u.test(directory);
const exportRecord = S.Record(S.String, S.Unknown);
const isExportRecord = S.is(exportRecord);
const exportArray = S.Array(S.Unknown);
const isExportArray = S.is(exportArray);
const isArrayIndexCondition = (key: string) =>
  /^(?:0|[1-9]\d*)$/u.test(key) && (key.length < 10 || (key.length === 10 && Order.String(key, "4294967295") < 0));
const validExportTarget = (value: unknown): boolean =>
  value === null ||
  S.is(S.String)(value) ||
  (isExportArray(value)
    ? A.every(value, validExportTarget)
    : isExportRecord(value) &&
      A.every(
        R.toEntries(value),
        ([key, target]) => !Str.startsWith(".")(key) && !isArrayIndexCondition(key) && validExportTarget(target)
      ));
const mirrorMatches = (source: unknown, mirror: unknown): boolean => {
  if (source === null || source === undefined) return source === mirror;
  if (S.is(S.String)(source))
    return Str.replace(/\.(?:ts|tsx)$/u, ".js")(Str.replace("./src/", "./dist/")(source)) === mirror;
  if (isExportArray(source)) return fallbackMirrorsMatch(source, mirror);
  if (!isExportRecord(source) || !isExportRecord(mirror)) return false;
  const sourceEntries = R.toEntries(source);
  const mirrorEntries = R.toEntries(mirror);
  return (
    sourceEntries.length === mirrorEntries.length &&
    A.every(
      A.zip(sourceEntries, mirrorEntries),
      ([[key, target], [mirrorKey, published]]) => key === mirrorKey && mirrorMatches(target, published)
    )
  );
};
const fallbackMirrorsMatch = (source: ReadonlyArray<unknown>, mirror: unknown): boolean =>
  isExportArray(mirror) &&
  source.length === mirror.length &&
  A.every(A.zip(source, mirror), ([target, published]) => mirrorMatches(target, published));
const isRole = S.is(Role);
const sourcePattern = /\.(?:[cm]?[jt]s|[jt]sx)$/u;
const packageParts = (directory: string) => Str.split(directory, "/");
const contextOf = (directory: string) => packageParts(directory)[1] ?? "";
const roleOf = (directory: string) => packageParts(directory)[2] ?? "";
const isContextDirectory = (directory: string) =>
  isSliceDirectory(directory) &&
  /^packages\/[^/]+\/(?:contract|model|host|web|domain|use-cases|tables|server|client|ui|config)$/u.test(directory);
const targets = (value: unknown): ReadonlyArray<string> =>
  S.is(S.String)(value)
    ? [value]
    : isExportArray(value)
      ? A.flatMap(value, targets)
      : isExportRecord(value)
        ? A.flatMap(R.values(value), targets)
        : [];
const packageName = (specifier: string) =>
  A.join(A.take(Str.split(specifier, "/"), Str.startsWith("@")(specifier) ? 2 : 1), "/");

interface ScanContext {
  readonly aliasBudgetFailures: Ref.Ref<HashSet.HashSet<string>>;
  readonly fs: FileSystem.FileSystem;
  readonly manifests: HashMap.HashMap<string, typeof WorkspaceEntry.Type>;
  readonly path: Path.Path;
  readonly predictions: ReadonlyArray<string>;
  readonly project: Project;
  readonly repoRoot: string;
  readonly report: (rule: typeof Rule.Type, file: string, detail: string) => void;
}

const outsideWorkspace = (path: Path.Path, file: string) =>
  file === ".." || Str.startsWith("../")(file) || path.isAbsolute(file);
const sourceOwnerAllowed = (state: ScanContext, file: string, realFile: string) => {
  const expected = ownerOf(state, file);
  const actual = ownerOf(state, state.path.relative(state.repoRoot, realFile));
  if (O.isNone(expected)) return O.isNone(actual);
  if (O.isSome(actual) && actual.value.directory !== expected.value.directory) return false;
  const { directory, realDirectory } = expected.value;
  const boundary =
    isContextDirectory(directory) && isRole(roleOf(directory)) ? state.path.join(realDirectory, "src") : realDirectory;
  return !outsideWorkspace(state.path, state.path.relative(boundary, realFile));
};
const sourcePathProblem = (state: ScanContext, file: string, realFile: string) => {
  if (outsideWorkspace(state.path, state.path.relative(state.repoRoot, realFile)))
    return "source resolves outside workspace";
  if (!sourceOwnerAllowed(state, file, realFile)) return "source resolves across package boundary";
  return undefined;
};
const readSource = Effect.fnUntraced(function* (
  state: ScanContext,
  file: string,
  origin = file,
  refused?: (canonical: string) => boolean
) {
  const { fs, path, repoRoot, project } = state;
  const realFile = yield* fs.realPath(path.join(repoRoot, file)).pipe(Effect.option);
  if (O.isNone(realFile)) {
    state.report("context-imports", origin, `${file} source resolves to no readable file`);
    return O.none<SourceFile>();
  }
  const problem = sourcePathProblem(state, file, realFile.value);
  if (problem !== undefined) {
    state.report("context-imports", origin, `${file} ${problem}`);
    return O.none<SourceFile>();
  }
  if (refused?.(path.relative(repoRoot, realFile.value)) === true) return O.none<SourceFile>();
  const cached = project.getSourceFile(realFile.value);
  if (cached !== undefined) return O.some(cached);
  const text = yield* fs.readFileString(realFile.value);
  return O.some(project.createSourceFile(realFile.value, text));
});

const checkNamedPlacement = (state: ScanContext) => {
  const { manifests, report } = state;
  for (const { directory, manifest } of HashMap.values(manifests)) {
    if (!isSliceDirectory(directory)) continue;
    const namedRole = /-(contract|model|host|web)$/u.exec(manifest.name)?.[1];
    if (namedRole !== undefined && directory !== `packages/${contextOf(directory)}/${namedRole}`) {
      report(
        "role-placement",
        `${directory}/package.json`,
        `model-first package must live under its ${namedRole} role`
      );
    }
  }
};

const checkMixedRoles = (state: ScanContext) => {
  const { manifests, report } = state;
  const modernContexts = manifests.pipe(
    HashMap.values,
    A.fromIterable,
    A.filter(({ directory }) => isContextDirectory(directory) && isRole(roleOf(directory))),
    A.map(({ directory }) => contextOf(directory)),
    HashSet.fromIterable
  );
  for (const { directory } of HashMap.values(manifests)) {
    if (
      isSliceDirectory(directory) &&
      HashSet.has(modernContexts, contextOf(directory)) &&
      !isRole(roleOf(directory))
    ) {
      report("role-placement", `${directory}/package.json`, "legacy role mixed into a model-first context");
    }
  }
};

const ownerOf = (state: ScanContext, file: string) =>
  state.manifests.pipe(
    HashMap.values,
    A.fromIterable,
    A.findFirst(({ directory }) => Str.startsWith(`${directory}/`)(file))
  );

const normalizeExports = (exports: unknown): R.ReadonlyRecord<string, unknown> => {
  if (exports === undefined) return {};
  if (!isExportRecord(exports)) return { ".": exports };
  return R.keys(exports).length > 0 && A.every(R.keys(exports), (key) => !Str.startsWith(".")(key))
    ? { ".": exports }
    : exports;
};

const exportPatterns = (exports: R.ReadonlyRecord<string, unknown>) => {
  const byLength = A.sortWith(R.toEntries(exports), ([pattern]) => pattern.length, Order.flip(Order.Number));
  return A.sortWith(byLength, ([pattern]) => A.headNonEmpty(Str.split(pattern, "*")).length, Order.flip(Order.Number));
};
const wildcardMatches = (prefix: string, suffix: string, key: string) =>
  Str.startsWith(prefix)(key) && Str.endsWith(suffix)(key) && key.length > prefix.length + suffix.length;
const wildcardEntry = (entries: R.ReadonlyRecord<string, unknown>, key: string) => {
  for (const [pattern, value] of exportPatterns(entries)) {
    if (!Str.includes("*")(pattern)) continue;
    const prefix = A.headNonEmpty(Str.split(pattern, "*"));
    const suffix = Str.slice(prefix.length + 1)(pattern);
    if (!wildcardMatches(prefix, suffix, key)) continue;
    return O.some({ value, middle: Str.slice(prefix.length, key.length - suffix.length)(key) });
  }
  return O.none<{ value: unknown; middle: string }>();
};
const substituteWildcard = (target: string, middle: string) => A.join(Str.split(target, "*"), middle);
const wildcardTargets = (entries: R.ReadonlyRecord<string, unknown>, key: string) =>
  O.match(wildcardEntry(entries, key), {
    onNone: () => [],
    onSome: ({ value, middle }) => A.map(targets(value), (target) => substituteWildcard(target, middle)),
  });
const entryTargets = (entries: R.ReadonlyRecord<string, unknown>, key: string) =>
  R.has(entries, key) ? targets(entries[key]) : wildcardTargets(entries, key);
const aliasEntry = (entries: R.ReadonlyRecord<string, unknown>, key: string) =>
  R.has(entries, key)
    ? O.some({ value: entries[key], capture: O.none<string>() })
    : O.map(wildcardEntry(entries, key), ({ value, middle }) => ({ value, capture: O.some(middle) }));

const preserveDirectoryIntent = (specifier: string, target: string) => {
  if (!/(?:\/|(?:^|\/)\.{1,2})$/u.test(specifier) || Str.endsWith("/")(target)) return target;
  return `${target || "."}/`;
};

const normalizeFileSpecifier = Effect.fnUntraced(function* (state: ScanContext, specifier: string) {
  if (Str.includes("\u0000")(specifier)) return O.none<string>();
  if (!/^file:/iu.test(specifier)) return O.some(specifier);
  const url = yield* S.decodeEffect(S.URLFromString)(specifier).pipe(Effect.option);
  if (O.isNone(url)) return O.none<string>();
  const pathname = yield* S.decodeEffect(S.StringFromUriComponent)(url.value.pathname).pipe(Effect.option);
  if (O.isNone(pathname) || Str.includes("\u0000")(pathname.value)) return O.none<string>();
  return yield* state.path
    .fromFileUrl(url.value)
    .pipe(
      Effect.option,
      Effect.map(O.filter((target: string) => state.path.isAbsolute(target) && !Str.includes("\u0000")(target))),
      Effect.map(O.map((target) => preserveDirectoryIntent(url.value.pathname, target)))
    );
});

const resolve = Effect.fnUntraced(function* (
  state: ScanContext,
  origin: typeof Origin.Type,
  edge: typeof SourceEdge.Type,
  specifier: string
) {
  const { manifests, path, repoRoot } = state;
  const urlTarget = Effect.fnUntraced(function* (directory: string, target: string) {
    if (!/[%?#\u0000]/u.test(target)) return [preserveDirectoryIntent(target, path.join(directory, target))];
    const file = yield* localUrlTarget(state, directory, target);
    if (O.isNone(file))
      state.report("context-imports", origin.file, `${edge.from} imports unresolvable URL target ${target}`);
    return O.toArray(file);
  });
  if (Str.startsWith(".")(specifier) || path.isAbsolute(specifier)) {
    const directory = path.dirname(edge.from);
    if (edge.commonJS !== true && Str.startsWith(".")(specifier) && /[%?#]/u.test(specifier))
      return yield* urlTarget(directory, specifier);
    return [preserveDirectoryIntent(specifier, path.relative(repoRoot, path.resolve(repoRoot, directory, specifier)))];
  }
  const owner = O.getOrUndefined(HashMap.get(manifests, packageName(specifier)));
  if (owner === undefined) return [];
  const key = `.${Str.slice(owner.manifest.name.length)(specifier)}`;
  const candidates = entryTargets(normalizeExports(owner.manifest.exports), key);
  const files = yield* Effect.forEach(
    A.filter(candidates, Str.startsWith("./")),
    (target) => urlTarget(owner.directory, target),
    { concurrency: 1 }
  );
  return A.dedupe(A.flatten(files));
});

const aliasTargets = (state: ScanContext, from: string, specifier: string) =>
  O.flatMap(ownerOf(state, from), ({ directory, manifest }) =>
    O.map(aliasEntry(isExportRecord(manifest.imports) ? manifest.imports : {}, specifier), (entry) => ({
      directory,
      ...entry,
    }))
  );
const spendAliasBudget = (budget: AliasBudgetRef, operations: number, characters = 0) =>
  Ref.modify(budget, (remaining): readonly [boolean, typeof AliasBudget.Type] => {
    if (remaining.failure !== undefined) return [false, remaining];
    if (operations > remaining.operations || characters > remaining.characters)
      return [false, { ...remaining, failure: operations > remaining.operations ? "operations" : "characters" }];
    return [
      true,
      {
        operations: remaining.operations - operations,
        characters: remaining.characters - characters,
      },
    ];
  });
const oversizedAlias = (budget: AliasBudgetRef) =>
  Ref.update(budget, (remaining): typeof AliasBudget.Type => ({ ...remaining, failure: "specifier-size" })).pipe(
    Effect.as(O.none<string>())
  );
const aliasStringTarget = Effect.fnUntraced(function* (
  value: string,
  capture: O.Option<string>,
  budget: AliasBudgetRef
) {
  if (value.length > aliasSpecifierLimit) return yield* oversizedAlias(budget);
  const length = O.match(capture, {
    onNone: () => value.length,
    onSome: (middle) => value.length + (Str.split(value, "*").length - 1) * (middle.length - 1),
  });
  if (length > aliasSpecifierLimit) return yield* oversizedAlias(budget);
  if (!(yield* spendAliasBudget(budget, 0, length))) return O.none<string>();
  return O.some(O.match(capture, { onNone: () => value, onSome: (middle) => substituteWildcard(value, middle) }));
});
const aliasChildren = (value: unknown): O.Option<ReadonlyArray<unknown>> => {
  if (isExportArray(value)) return O.some(value);
  if (
    isExportRecord(value) &&
    A.every(R.keys(value), (key) => !Str.startsWith(".")(key) && !isArrayIndexCondition(key))
  )
    return O.some(R.values(value));
  return O.none();
};
const collectAliasTargets = Effect.fnUntraced(function* (
  value: unknown,
  capture: O.Option<string>,
  budget: AliasBudgetRef
): Effect.fn.Return<O.Option<ReadonlyArray<string>>> {
  if (!(yield* spendAliasBudget(budget, 1))) return O.none();
  if (S.is(S.String)(value)) {
    const target = yield* aliasStringTarget(value, capture, budget);
    return O.map(target, A.of);
  }
  if (value === null) return O.some([]);
  const children = aliasChildren(value);
  if (O.isNone(children)) return O.none();
  if (!(yield* spendAliasBudget(budget, children.value.length))) return O.none();
  const files: Array<string> = [];
  for (const child of children.value) {
    const next = yield* collectAliasTargets(child, capture, budget);
    if (O.isNone(next)) return O.none();
    files.push(...next.value);
  }
  return O.some(A.dedupe(files));
});

const localUrlTarget = Effect.fnUntraced(function* (state: ScanContext, directory: string, target: string) {
  const pathname = A.headNonEmpty(Str.split(target, /[?#]/u));
  if (Str.includes("\u0000")(target) || /%2f|%5c/iu.test(pathname)) return O.none<string>();
  const base = yield* state.path.toFileUrl(state.path.join(state.repoRoot, directory)).pipe(Effect.option);
  if (O.isNone(base) || base.value.protocol !== "file:") return O.none<string>();
  const absolute = yield* normalizeFileSpecifier(state, `${base.value.href}/${target}`);
  return O.map(absolute, (file) => preserveDirectoryIntent(file, state.path.relative(state.repoRoot, file)));
});

const sourceExtensions = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
const sourceReplacements: R.ReadonlyRecord<string, ReadonlyArray<string>> = {
  ".js": [".ts", ".tsx", ".d.ts"],
  ".jsx": [".tsx", ".ts", ".d.ts"],
  ".mjs": [".mts", ".d.mts"],
  ".cjs": [".cts", ".d.cts"],
};
const sourceCandidates = (state: ScanContext, target: string) => {
  const extension = state.path.extname(target);
  if (extension === "") return [target, ...A.map(sourceExtensions, (suffix) => target + suffix)];
  return A.dedupe([
    target,
    ...A.map(sourceReplacements[extension] ?? [], (suffix) => Str.slice(0, -extension.length)(target) + suffix),
  ]);
};
const sourceFileExists = Effect.fnUntraced(function* (state: ScanContext, file: string) {
  const absolute = state.path.join(state.repoRoot, file);
  if (!(yield* state.fs.exists(absolute))) return false;
  const stat = yield* state.fs.stat(absolute);
  return stat.type === "File";
});
const existingSources = Effect.fnUntraced(function* (state: ScanContext, target: string) {
  const directory = Str.endsWith("/")(target);
  const extensionless = state.path.extname(target) === "";
  if (!directory && extensionless && (yield* sourceFileExists(state, target))) return [target];
  const files = yield* Effect.filter(directory ? [] : sourceCandidates(state, target), (candidate) =>
    sourceFileExists(state, candidate)
  );
  if (A.isReadonlyArrayNonEmpty(files) || (!directory && !extensionless)) return files;
  return yield* Effect.filter(
    A.map(sourceExtensions, (suffix) => state.path.join(target, `index${suffix}`)),
    (candidate) => sourceFileExists(state, candidate)
  );
});

const checkMirror = (state: ScanContext, file: string, source: R.ReadonlyRecord<string, unknown>, mirror: unknown) => {
  if (mirror === undefined) {
    state.report("exact-exports", file, "missing publish export mirror");
    return;
  }
  const normalizedMirror = normalizeExports(mirror);
  for (const key of A.dedupe([...R.keys(source), ...R.keys(normalizedMirror)])) {
    if (R.has(normalizedMirror, key) && !validExportTarget(normalizedMirror[key]))
      state.report("exact-exports", file, `invalid publish export ${key}`);
    if (!mirrorMatches(source[key], normalizedMirror[key]))
      state.report("exact-exports", file, `publish mirror differs at ${key}`);
  }
};

const checkExports = (
  state: ScanContext,
  directory: string,
  manifest: typeof Manifest.Type,
  files: ReadonlyArray<string>
) => {
  const { path, report } = state;
  const packageFile = `${directory}/package.json`;
  const exportMap = normalizeExports(manifest.exports);
  if (manifest.exports === undefined) report("exact-exports", packageFile, "missing exact export map");
  let exported = HashSet.empty<string>();
  const checkTarget = (key: string, target: string) => {
    if (target === "./package.json") return;
    const file = path.join(directory, target);
    if (!Str.startsWith("./src/")(target) || !A.contains(files, file)) {
      report("exact-exports", packageFile, `export ${key} targets no source file: ${target}`);
      return;
    }
    exported = HashSet.add(exported, file);
  };
  const checkEntry = (key: string, value: unknown) => {
    const entries = targets(value);
    if (Str.includes("*")(key) || A.some(entries, Str.includes("*")))
      report("exact-exports", packageFile, `wildcard export ${key}`);
    if (
      !validExportTarget(value) ||
      (key !== "." && !Str.startsWith("./")(key)) ||
      (value !== null && A.isReadonlyArrayEmpty(entries))
    )
      report("exact-exports", packageFile, `invalid export ${key}`);
    for (const target of entries) checkTarget(key, target);
  };
  for (const [key, value] of R.toEntries(exportMap)) checkEntry(key, value);
  checkMirror(state, packageFile, exportMap, manifest.publishConfig?.exports);
  const rootTargets = HashSet.fromIterable(A.map(targets(exportMap["."]), (target) => path.join(directory, target)));
  return { exported, rootTargets };
};

const isComposer = (role: typeof Role.Type, parts: ReadonlyArray<string>, base: string) =>
  role === "host" && parts.length === 1 && A.contains(["Adapters.ts", "Host.ts", "Config.ts"], base);
const validRolePlacement = (role: typeof Role.Type, kind: string, parts: A.NonEmptyReadonlyArray<string>) => {
  if (role === "host" && parts.length === 1 && A.contains(["http", "mcp", "route"], kind)) return true;
  return A.contains(rootKinds, kind) ? parts.length === 1 : parts.length === 2 && /^[A-Z][A-Za-z0-9]*$/u.test(parts[0]);
};

const checkRoleFile = (state: ScanContext, role: typeof Role.Type, sourceDirectory: string, file: string) => {
  const { path, report } = state;
  const relative = path.relative(sourceDirectory, file);
  const parts = Str.split(relative, "/");
  const base = path.basename(file);
  const kind = /\.([a-z]+)\.(?:ts|tsx)$/u.exec(base)?.[1] ?? "";
  const composer = isComposer(role, parts, base);
  if (composer || relative === "index.ts") return kind;
  const validKind = A.contains(roleKinds[role], kind) && /^[A-Z][A-Za-z0-9]*\.[a-z]+\.(?:ts|tsx)$/u.test(base);
  const validPlacement = validRolePlacement(role, kind, parts);
  const validExtension = kind === "screen" ? Str.endsWith(".tsx")(file) : Str.endsWith(".ts")(file);
  if (!A.every([validKind, validPlacement, validExtension], identity))
    report("role-placement", file, "suffix or Module placement does not match package role");
  return kind;
};

const importTypeEdge = (
  state: ScanContext,
  file: string,
  current: string,
  entry: import("ts-morph").ImportTypeNode
): ReadonlyArray<typeof ImportEdge.Type> => {
  const argument = entry.getArgument();
  const literal = Node.isLiteralTypeNode(argument) ? argument.getLiteral() : undefined;
  if (literal === undefined || !Node.isStringLiteral(literal)) {
    state.report("context-imports", file, `unresolvable import type in ${current}`);
    return [];
  }
  return [{ specifier: literal.getLiteralValue(), typeOnly: true }];
};
const equalsImportEdge = (
  state: ScanContext,
  file: string,
  current: string,
  entry: import("ts-morph").ExternalModuleReference
): ReadonlyArray<typeof ImportEdge.Type> => {
  const expression = entry.getExpressionIfKind(SyntaxKind.StringLiteral);
  if (expression === undefined) {
    state.report("context-imports", file, `unresolvable import equals in ${current}`);
    return [];
  }
  return [
    {
      specifier: expression.getLiteralValue(),
      commonJS: true,
      typeOnly: entry.getParentIfKindOrThrow(SyntaxKind.ImportEqualsDeclaration).isTypeOnly(),
    },
  ];
};
const specifiersOf = (state: ScanContext, node: SourceFile, file: string, current: string) => {
  const edges: Array<typeof ImportEdge.Type> = [
    ...A.map(node.getImportDeclarations(), (entry) => ({
      specifier: entry.getModuleSpecifierValue(),
      typeOnly: entry.isTypeOnly(),
    })),
    ...A.flatMap(node.getDescendantsOfKind(SyntaxKind.ExternalModuleReference), (entry) =>
      equalsImportEdge(state, file, current, entry)
    ),
    ...A.flatMap(node.getExportDeclarations(), (entry) => {
      const specifier = entry.getModuleSpecifierValue();
      return specifier === undefined ? [] : [{ specifier, typeOnly: entry.isTypeOnly() }];
    }),
    ...A.flatMap(node.getDescendantsOfKind(SyntaxKind.ImportType), (entry) =>
      importTypeEdge(state, file, current, entry)
    ),
  ];
  for (const call of node.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    if (!A.contains(["import", "require"], call.getExpression().getText())) continue;
    const argument = call.getArguments()[0];
    if (argument !== undefined && (Node.isStringLiteral(argument) || Node.isNoSubstitutionTemplateLiteral(argument)))
      edges.push({
        specifier: argument.getLiteralValue(),
        typeOnly: false,
        commonJS: call.getExpression().getText() === "require",
      });
    else state.report("context-imports", file, `unresolvable dynamic import in ${current}`);
  }
  return edges;
};

const isPureRole = (role: typeof Role.Type) => A.contains(["contract", "model"], role);
const contextImportAllowed = (role: typeof Role.Type, context: string, destination: string, prediction: boolean) => {
  if (!isContextDirectory(destination)) return true;
  const targetRole = roleOf(destination);
  if (contextOf(destination) === "shared" && targetRole === "domain") return true;
  if (contextOf(destination) !== context) return role === "host" && targetRole === "contract";
  return Role.match(role, {
    contract: () => targetRole === "contract",
    model: () => A.contains(["contract", "model"], targetRole),
    host: () => A.contains(["contract", "model", "host"], targetRole),
    web: () => A.contains(["contract", "web"], targetRole) || (targetRole === "model" && prediction),
  });
};
const frameworkForbidden = (role: typeof Role.Type, specifier: string) => {
  const react = /^(?:react|react-dom)(?:\/|$)/u.test(specifier);
  if (isPureRole(role))
    return A.some(
      [react, NodeModule.isBuiltin(specifier), /^(?:bun:|@effect\/platform-(?:node|bun))/u.test(specifier)],
      identity
    );
  return role === "host" && react;
};
const isFoundationDirectory = (directory: string) => /^packages\/foundation\/(?:primitive|modeling)\//u.test(directory);
const pureExternalForbidden = (
  state: ScanContext,
  role: typeof Role.Type,
  edge: typeof SourceEdge.Type,
  target: string | undefined
) => {
  if (!isPureRole(role)) return false;
  if (edge.typeOnly && isFoundationDirectory(destinationOf(state, edge.from))) return false;
  return target === undefined && !/^(?:effect(?:\/|$)|@alchemy\.run\/domain(?:\/|$)|@beep\/)/u.test(edge.specifier);
};
const outsidePureClosure = (
  role: typeof Role.Type,
  context: string,
  destination: string,
  target: string | undefined
) => {
  if (!isPureRole(role) || target === undefined) return false;
  return !A.some(
    [
      isContextDirectory(destination) && contextOf(destination) === context,
      contextOf(destination) === "shared" && roleOf(destination) === "domain",
      /^packages\/foundation\/(?:primitive|modeling)\//u.test(destination),
    ],
    identity
  );
};

const destinationOf = (state: ScanContext, target: string | undefined) =>
  target === undefined
    ? ""
    : O.getOrElse(
        O.map(ownerOf(state, target), (owner) => owner.directory),
        () => A.headNonEmpty(Str.split(target, "/src/"))
      );
const canFollowPredictionModel = (state: ScanContext, origin: typeof Origin.Type, edge: typeof SourceEdge.Type) => {
  if (origin.role !== "web") return false;
  const declaringPackage = destinationOf(state, edge.from);
  if (declaringPackage === `packages/${origin.context}/model`) return true;
  return (
    declaringPackage === `packages/${origin.context}/web` &&
    Str.endsWith(".screen.tsx")(edge.from) &&
    A.contains(state.predictions, edge.from)
  );
};

const forbiddenImport = (
  state: ScanContext,
  origin: typeof Origin.Type,
  edge: typeof SourceEdge.Type,
  target: string | undefined
) => {
  const { specifier } = edge;
  const { role, context } = origin;
  const destination = destinationOf(state, target);
  return A.some(
    [
      !contextImportAllowed(role, context, destination, canFollowPredictionModel(state, origin, edge)),
      Str.startsWith("packages/drivers/")(destination) && role !== "host",
      frameworkForbidden(role, specifier),
      pureExternalForbidden(state, role, edge, target),
      role === "web" && /\.(?:handler|adapter)\.(?:[cm]?[jt]s|[jt]sx)$/u.test(target ?? specifier),
      outsidePureClosure(role, context, destination, target),
    ],
    identity
  );
};
const importProblem = (
  state: ScanContext,
  origin: typeof Origin.Type,
  edge: typeof SourceEdge.Type,
  target: string | undefined
): O.Option<string> => {
  const { specifier } = edge;
  if (forbiddenImport(state, origin, edge, target)) return O.some(`forbidden ${specifier}`);
  if (
    (HashMap.has(state.manifests, packageName(specifier)) || Str.startsWith("@beep/")(specifier)) &&
    target === undefined
  )
    return O.some(`unlisted entry ${specifier}`);
  if (target !== undefined && outsideWorkspace(state.path, target))
    return O.some(`outside the workspace: ${specifier}`);
  return O.none();
};
const reportImportProblem = (
  state: ScanContext,
  origin: typeof Origin.Type,
  edge: typeof SourceEdge.Type,
  target: string | undefined
) => {
  const problem = importProblem(state, origin, edge, target);
  if (O.isNone(problem)) return false;
  state.report("context-imports", origin.file, `${edge.from} imports ${problem.value}`);
  return true;
};
const followTarget = Effect.fnUntraced(function* (
  state: ScanContext,
  origin: typeof Origin.Type,
  edge: typeof SourceEdge.Type,
  target: string
) {
  if (reportImportProblem(state, origin, edge, target)) return [];
  const files = yield* existingSources(state, target);
  if (A.isReadonlyArrayEmpty(files))
    state.report("context-imports", origin.file, `${edge.from} imports missing ${edge.specifier}`);
  return A.filter(files, (file) => !reportImportProblem(state, origin, edge, file));
});
const unresolvableAlias = (state: ScanContext, origin: typeof Origin.Type, edge: typeof SourceEdge.Type) => {
  state.report("context-imports", origin.file, `${edge.from} imports unresolvable package alias ${edge.specifier}`);
  return A.empty<string>();
};
const aliasRefusal = Effect.fnUntraced(function* (
  state: ScanContext,
  origin: typeof Origin.Type,
  edge: typeof SourceEdge.Type,
  budget: AliasBudgetRef
) {
  if ((yield* Ref.get(budget)).failure !== undefined) return A.empty<string>();
  return unresolvableAlias(state, origin, edge);
});
const followAliasTarget = Effect.fnUntraced(function* (
  state: ScanContext,
  origin: typeof Origin.Type,
  edge: typeof SourceEdge.Type,
  directory: string,
  target: string,
  aliases: HashSet.HashSet<string>,
  budget: AliasBudgetRef
): Effect.fn.Return<ReadonlyArray<string>, PlatformError> {
  if (!(yield* spendAliasBudget(budget, 1))) return [];
  if (!Str.startsWith("./")(target))
    return yield* followEdge(state, origin, { ...edge, specifier: target }, aliases, budget);
  const file = yield* localUrlTarget(state, directory, target);
  if (O.isNone(file)) return unresolvableAlias(state, origin, edge);
  return yield* followTarget(state, origin, edge, file.value);
});
const followAlias = Effect.fnUntraced(function* (
  state: ScanContext,
  origin: typeof Origin.Type,
  edge: typeof SourceEdge.Type,
  aliases: HashSet.HashSet<string>,
  budget: AliasBudgetRef
): Effect.fn.Return<ReadonlyArray<string>, PlatformError> {
  if (edge.specifier.length > aliasSpecifierLimit) {
    yield* oversizedAlias(budget);
    return [];
  }
  if (!(yield* spendAliasBudget(budget, 1, edge.specifier.length))) return [];
  const resolution = aliasTargets(state, edge.from, edge.specifier);
  if (HashSet.has(aliases, edge.specifier) || O.isNone(resolution)) return unresolvableAlias(state, origin, edge);
  const { directory, value, capture } = resolution.value;
  const targets = yield* collectAliasTargets(value, capture, budget);
  if (O.isNone(targets)) return yield* aliasRefusal(state, origin, edge, budget);
  if (A.isReadonlyArrayEmpty(targets.value)) return unresolvableAlias(state, origin, edge);
  const visited = HashSet.add(aliases, edge.specifier);
  const files = yield* Effect.forEach(
    targets.value,
    (target) => followAliasTarget(state, origin, edge, directory, target, visited, budget),
    { concurrency: 1 }
  );
  return A.dedupe(A.flatten(files));
});
const reportAliasBudgetFailure = Effect.fnUntraced(function* (
  state: ScanContext,
  edge: typeof SourceEdge.Type,
  failure: typeof AliasBudgetFailure.Type
) {
  const key = `${edge.from}\u0000${edge.specifier}`;
  const duplicate = yield* Ref.modify(
    state.aliasBudgetFailures,
    (seen): readonly [boolean, HashSet.HashSet<string>] => [HashSet.has(seen, key), HashSet.add(seen, key)]
  );
  if (duplicate) return;
  const original = Str.slice(0, aliasSpecifierLimit)(edge.specifier);
  state.report(
    "context-imports",
    edge.from,
    `${edge.from} imports unresolvable package alias ${original} (alias expansion budget exceeded: ${failure})`
  );
});
const expandAlias = Effect.fnUntraced(function* (
  state: ScanContext,
  origin: typeof Origin.Type,
  edge: typeof SourceEdge.Type,
  aliases: HashSet.HashSet<string>,
  inherited: AliasBudgetRef | undefined
): Effect.fn.Return<ReadonlyArray<string>, PlatformError> {
  if (inherited !== undefined) return yield* followAlias(state, origin, edge, aliases, inherited);
  const budget = yield* Ref.make(
    AliasBudget.make({ operations: aliasOperationLimit, characters: aliasCharacterLimit })
  );
  const files = yield* followAlias(state, origin, edge, aliases, budget);
  const failure = (yield* Ref.get(budget)).failure;
  if (failure !== undefined) {
    yield* reportAliasBudgetFailure(state, edge, failure);
    return [];
  }
  return files;
});

const followEdge = Effect.fnUntraced(function* (
  state: ScanContext,
  origin: typeof Origin.Type,
  edge: typeof SourceEdge.Type,
  aliases: HashSet.HashSet<string> = HashSet.empty<string>(),
  budget?: AliasBudgetRef
): Effect.fn.Return<ReadonlyArray<string>, PlatformError> {
  if (Str.startsWith("#")(edge.specifier)) return yield* expandAlias(state, origin, edge, aliases, budget);
  const specifier = yield* normalizeFileSpecifier(state, edge.specifier);
  if (O.isNone(specifier)) {
    const kind = /^file:/iu.test(edge.specifier) ? "file URL" : "filesystem path";
    state.report("context-imports", origin.file, `${edge.from} imports unresolvable ${kind} ${edge.specifier}`);
    return [];
  }
  const targets = yield* resolve(state, origin, edge, specifier.value);
  if (A.isReadonlyArrayEmpty(targets)) {
    reportImportProblem(state, origin, edge, undefined);
    return [];
  }
  const files = yield* Effect.forEach(targets, (target) => followTarget(state, origin, edge, target), {
    concurrency: 1,
  });
  return A.dedupe(A.flatten(files));
});
const checkImports = Effect.fnUntraced(function* (state: ScanContext, origin: typeof Origin.Type) {
  let seen = HashSet.empty<string>();
  const visit = Effect.fnUntraced(function* (
    current: string,
    incoming?: typeof SourceEdge.Type
  ): Effect.fn.Return<void, PlatformError> {
    if (HashSet.has(seen, current)) return;
    const node = yield* readSource(
      state,
      current,
      origin.file,
      (canonical) =>
        incoming !== undefined && canonical !== current && reportImportProblem(state, origin, incoming, canonical)
    );
    if (O.isNone(node)) return;
    const declaringFile = state.path.relative(state.repoRoot, node.value.getFilePath());
    if (HashSet.has(seen, declaringFile)) return;
    seen = HashSet.add(seen, declaringFile);
    for (const declaration of specifiersOf(state, node.value, origin.file, declaringFile)) {
      const edge = { from: declaringFile, ...declaration };
      const files = yield* followEdge(state, origin, edge);
      for (const file of A.filter(files, (file) => sourcePattern.test(file) || state.path.extname(file) === ""))
        yield* visit(file, edge);
    }
  });
  yield* visit(origin.file);
});
const checkSource = Effect.fnUntraced(function* (
  state: ScanContext,
  directory: string,
  role: typeof Role.Type,
  surface: ReturnType<typeof checkExports>,
  file: string
) {
  const sourceDirectory = `${directory}/src`;
  const kind = checkRoleFile(state, role, sourceDirectory, file);
  if (!HashSet.has(surface.exported, file)) state.report("exact-exports", file, "source file has no exact export");
  const source = yield* readSource(state, file);
  if (O.isNone(source)) return;
  const pureReexports = A.every(
    source.value.getStatements(),
    (statement) => Node.isExportDeclaration(statement) && statement.getModuleSpecifier() !== undefined
  );
  if ((HashSet.has(surface.rootTargets, file) || file === `${sourceDirectory}/index.ts`) && !pureReexports)
    state.report("exact-exports", file, "root entry must contain only re-exports");
  yield* checkImports(state, { file, kind, role, context: contextOf(directory) });
});

const checkPackage = Effect.fnUntraced(function* (
  state: ScanContext,
  directory: string,
  manifest: typeof Manifest.Type
) {
  const { fs, path, repoRoot, manifests, report } = state;
  const role = roleOf(directory);
  if (!isContextDirectory(directory) || !isRole(role)) return;
  const context = contextOf(directory);
  const packageFile = `${directory}/package.json`;
  if (manifest.name !== `@beep/${context}-${role}`)
    report("role-placement", packageFile, "package name does not match context and role");
  for (const required of ["contract", "model", "host"]) {
    if (!HashMap.has(manifests, `@beep/${context}-${required}`))
      report("role-placement", packageFile, `missing ${required} package`);
  }
  const sourceDirectory = `${directory}/src`;
  const sourceNames = yield* fs.readDirectory(path.join(repoRoot, sourceDirectory), { recursive: true });
  const files = A.map(
    A.filter(sourceNames, (file) => sourcePattern.test(file)),
    (file) => `${sourceDirectory}/${file}`
  );
  const exported = checkExports(state, directory, manifest, files);
  for (const file of files) yield* checkSource(state, directory, role, exported, file);
});

/**
 * Collect violations without accepting new baseline entries.
 *
 * **Example** (Check a checkout)
 *
 * ```ts
 * import { collectModelFirstViolations } from "@beep/repo-cli/commands/Lint"
 * import { findRepoRoot } from "@beep/repo-utils/Root"
 * import * as NodeServices from "@effect/platform-node/NodeServices"
 * import * as Effect from "effect/Effect"
 *
 * const check = Effect.gen(function* () {
 *   const root = yield* findRepoRoot()
 *   const findings = yield* collectModelFirstViolations(root)
 *   console.log(findings.length, "violations")
 *   for (const { rule, file, detail } of findings) console.log(rule, file, detail)
 * })
 * await Effect.runPromise(check.pipe(Effect.provide(NodeServices.layer)))
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const collectModelFirstViolations = Effect.fn("ModelFirst.collect")(function* (repoRoot: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  repoRoot = yield* fs.realPath(repoRoot);
  const directories = yield* workspaceDirectories(repoRoot);
  let manifests = HashMap.empty<string, typeof WorkspaceEntry.Type>();
  for (const absolute of HashMap.values(directories)) {
    const directory = path.relative(repoRoot, absolute);
    const manifest = yield* fs.readFileString(path.join(absolute, "package.json")).pipe(Effect.flatMap(decodeManifest));
    const realDirectory = yield* fs.realPath(absolute);
    manifests = HashMap.set(manifests, manifest.name, { directory, realDirectory, manifest });
  }
  const policy = "standards/model-first.prediction-screens.json";
  const policyPath = yield* fs.realPath(path.join(repoRoot, policy));
  if (outsideWorkspace(path, path.relative(repoRoot, policyPath)))
    return yield* badArgument({
      module: "ModelFirst",
      method: "collect",
      description: `${policy} resolves outside the workspace`,
    });
  const predictions = yield* fs.readFileString(policyPath).pipe(Effect.flatMap(decodePredictions));
  const violations: Array<typeof Finding.Type> = [];
  const state: ScanContext = {
    fs,
    aliasBudgetFailures: yield* Ref.make(HashSet.empty<string>()),
    path,
    repoRoot,
    manifests,
    predictions,
    project: new Project({ useInMemoryFileSystem: true, skipAddingFilesFromTsConfig: true }),
    report: (rule, file, detail) => {
      violations.push({ rule, file, detail });
    },
  };
  checkNamedPlacement(state);
  checkMixedRoles(state);
  for (const { directory, manifest } of HashMap.values(manifests)) yield* checkPackage(state, directory, manifest);
  return A.sort(
    violations,
    Order.mapInput(Order.String, (entry: typeof Finding.Type) => `${entry.rule}:${entry.file}:${entry.detail}`)
  );
});

const baselineFailures = (rule: typeof Rule.Type, baseline: typeof Baseline.Type, actual: ReadonlyArray<string>) => [
  ...(baseline.rule === rule ? [] : [`${rule}: baseline rule mismatch`]),
  ...A.map(actual, (entry) => `${rule}: ${entry}`),
  ...A.map(baseline.entries, (entry) => `${rule}: cannot grow the empty day-one baseline: ${entry}`),
  ...A.map(
    A.filter(baseline.entries, (entry) => !A.contains(actual, entry)),
    (entry) => `${rule}: remove stale baseline entry ${entry}`
  ),
  ...(A.dedupe(baseline.entries).length === baseline.entries.length ? [] : [`${rule}: duplicate baseline entries`]),
];

/**
 * Fail on findings and baseline growth beyond the empty day-one basis.
 *
 * **Example** (Run the ratchet)
 *
 * ```ts
 * import { collectModelFirstRatchetFailures } from "@beep/repo-cli/commands/Lint"
 * import { findRepoRoot } from "@beep/repo-utils/Root"
 * import * as NodeServices from "@effect/platform-node/NodeServices"
 * import * as Effect from "effect/Effect"
 *
 * const check = Effect.gen(function* () {
 *   const root = yield* findRepoRoot()
 *   const failures = yield* collectModelFirstRatchetFailures(root)
 *   console.log(failures.length === 0 ? "Baseline clean" : failures.join("\n"))
 * })
 * await Effect.runPromise(check.pipe(Effect.provide(NodeServices.layer)))
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const collectModelFirstRatchetFailures = Effect.fn("ModelFirst.ratchet")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const violations = yield* collectModelFirstViolations(root);
  const failures: Array<string> = [];
  for (const rule of Rule.literals) {
    const baseline = yield* fs
      .readFileString(path.join(root, `standards/model-first.${rule}.baseline.json`))
      .pipe(Effect.flatMap(decodeBaseline));
    const actual = A.map(
      A.filter(violations, (entry) => entry.rule === rule),
      (entry) => `${entry.file}: ${entry.detail}`
    );
    failures.push(...baselineFailures(rule, baseline, actual));
  }
  return failures;
});

/**
 * Run every model-first checker against its ratcheted baseline.
 *
 * **Example** (Run the architecture checks)
 *
 * ```ts
 * console.log("bun run beep lint model-first")
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const runModelFirstLint = Effect.fn("ModelFirst.run")(function* () {
  const root = yield* findRepoRoot();
  const failures = yield* collectModelFirstRatchetFailures(root);
  for (const failure of failures) yield* Console.error(`[model-first] ${failure}`);
  if (failures.length > 0) return yield* failWithReportedExit("model-first: architecture violations found");
  yield* Console.log("[model-first] OK: role placement, exact exports and context imports");
});

/**
 * Check model-first role placement, exact exports and import closures.
 *
 * **Example** (Invoke the checker)
 *
 * ```ts
 * console.log("bun run beep lint model-first")
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const lintModelFirstCommand = Command.make("model-first", {}, runModelFirstLint);
