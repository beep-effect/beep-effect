/**
 * Filesystem and import-closure checks for model-first contexts.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { isBuiltin } from "node:module";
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
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as R from "effect/Record";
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
  exports: S.optionalKey(S.Record(S.String, S.Unknown)),
  publishConfig: S.optionalKey(S.Struct({ exports: S.optionalKey(S.Record(S.String, S.Unknown)) })),
}).pipe(
  $I.annoteSchema("ModelFirstManifest", { description: "Source and publish entrypoints of a workspace package." })
);
const WorkspaceEntry = S.Struct({ directory: S.String, manifest: Manifest }).pipe(
  $I.annoteSchema("ModelFirstWorkspaceEntry", { description: "A registered workspace and its source export manifest." })
);
const Baseline = S.Struct({
  schemaVersion: S.Literal("model-first-baseline/v1"),
  rule: Rule,
  entries: S.Array(S.String),
}).pipe(
  $I.annoteSchema("ModelFirstBaseline", {
    description: "Exact finding identities grandfathered by one architecture rule.",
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
const mirrorMatches = (source: unknown, mirror: unknown): boolean => {
  if (source === null || source === undefined) return source === mirror;
  if (S.is(S.String)(source))
    return Str.replace(/\.(?:ts|tsx)$/u, ".js")(Str.replace("./src/", "./dist/")(source)) === mirror;
  if (!isExportRecord(source) || !isExportRecord(mirror)) return false;
  return (
    R.keys(source).length === R.keys(mirror).length &&
    A.every(R.toEntries(source), ([key, target]) => mirrorMatches(target, mirror[key]))
  );
};
const isRole = S.is(Role);
const sourcePattern = /\.(?:ts|tsx)$/u;
const packageParts = (directory: string) => Str.split(directory, "/");
const contextOf = (directory: string) => packageParts(directory)[1] ?? "";
const roleOf = (directory: string) => packageParts(directory)[2] ?? "";
const isContextDirectory = (directory: string) =>
  isSliceDirectory(directory) &&
  /^packages\/[^/]+\/(?:contract|model|host|web|domain|use-cases|tables|server|client|ui|config)$/u.test(directory);
const targets = (value: unknown): ReadonlyArray<string> =>
  S.is(S.String)(value) ? [value] : isExportRecord(value) ? A.flatMap(R.values(value), targets) : [];
const packageName = (specifier: string) =>
  A.join(A.take(Str.split(specifier, "/"), Str.startsWith("@")(specifier) ? 2 : 1), "/");

interface ScanContext {
  readonly fs: FileSystem.FileSystem;
  readonly manifests: ReadonlyMap<string, typeof WorkspaceEntry.Type>;
  readonly path: Path.Path;
  readonly predictions: ReadonlyArray<string>;
  readonly project: Project;
  readonly repoRoot: string;
  readonly report: (rule: typeof Rule.Type, file: string, detail: string) => void;
}

const readSource = Effect.fnUntraced(function* (state: ScanContext, file: string) {
  const { fs, path, repoRoot, project } = state;
  const absolute = path.join(repoRoot, file);
  const cached = project.getSourceFile(absolute);
  if (cached !== undefined) return cached;
  const text = yield* fs.readFileString(absolute);
  return project.createSourceFile(absolute, text);
});

const checkNamedPlacement = (state: ScanContext) => {
  const { manifests, report } = state;
  for (const { directory, manifest } of manifests.values()) {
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
  const modernContexts = new Set(
    A.map(
      A.filter(
        A.fromIterable(manifests.values()),
        ({ directory }) => isContextDirectory(directory) && isRole(roleOf(directory))
      ),
      ({ directory }) => contextOf(directory)
    )
  );
  for (const { directory } of manifests.values()) {
    if (isSliceDirectory(directory) && modernContexts.has(contextOf(directory)) && !isRole(roleOf(directory))) {
      report("role-placement", `${directory}/package.json`, "legacy role mixed into a model-first context");
    }
  }
};

const ownerOf = (state: ScanContext, file: string) =>
  A.findFirst(A.fromIterable(state.manifests.values()), ({ directory }) => Str.startsWith(`${directory}/`)(file));

const wildcardTargets = (exports: R.ReadonlyRecord<string, unknown>, key: string): ReadonlyArray<string> => {
  for (const [pattern, value] of R.toEntries(exports)) {
    if (!Str.includes("*")(pattern)) continue;
    const [prefix = "", suffix = ""] = Str.split(pattern, "*");
    if (!Str.startsWith(prefix)(key) || !Str.endsWith(suffix)(key)) continue;
    const middle = Str.slice(prefix.length, key.length - suffix.length)(key);
    return A.map(targets(value), (target) => Str.replace("*", middle)(target));
  }
  return [];
};

const resolve = (state: ScanContext, from: string, specifier: string): string | undefined => {
  const { manifests, path, repoRoot } = state;
  if (Str.startsWith(".")(specifier))
    return path.relative(repoRoot, path.resolve(repoRoot, path.dirname(from), specifier));
  const owner = manifests.get(packageName(specifier));
  if (owner === undefined) return undefined;
  const key = `.${Str.slice(owner.manifest.name.length)(specifier)}`;
  const exports = owner.manifest.exports ?? {};
  const exact = targets(exports[key]);
  const candidates = A.isReadonlyArrayEmpty(exact) ? wildcardTargets(exports, key) : exact;
  const target = A.findFirst(candidates, (candidate) => Str.startsWith("./src/")(candidate));
  return target._tag === "Some" ? path.join(owner.directory, target.value) : undefined;
};

const checkMirror = (
  state: ScanContext,
  file: string,
  source: R.ReadonlyRecord<string, unknown>,
  mirror: R.ReadonlyRecord<string, unknown> | undefined
) => {
  if (mirror === undefined) return;
  for (const key of A.dedupe([...R.keys(source), ...R.keys(mirror)])) {
    if (!mirrorMatches(source[key], mirror[key]))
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
  const exportMap = manifest.exports ?? {};
  if (manifest.exports === undefined) report("exact-exports", packageFile, "missing exact export map");
  const exported = new Set<string>();
  const checkTarget = (key: string, target: string) => {
    if (target === "./package.json") return;
    const file = path.join(directory, target);
    if (!Str.startsWith("./src/")(target) || !A.contains(files, file)) {
      report("exact-exports", packageFile, `export ${key} targets no source file: ${target}`);
      return;
    }
    exported.add(file);
  };
  const checkEntry = (key: string, value: unknown) => {
    const entries = targets(value);
    if (Str.includes("*")(key) || A.some(entries, Str.includes("*")))
      report("exact-exports", packageFile, `wildcard export ${key}`);
    if (value !== null && A.isReadonlyArrayEmpty(entries))
      report("exact-exports", packageFile, `invalid export ${key}`);
    for (const target of entries) checkTarget(key, target);
  };
  for (const [key, value] of R.toEntries(exportMap)) checkEntry(key, value);
  checkMirror(state, packageFile, exportMap, manifest.publishConfig?.exports);
  return exported;
};

const isComposer = (role: typeof Role.Type, parts: ReadonlyArray<string>, base: string) =>
  role === "host" && parts.length === 1 && A.contains(["Adapters.ts", "Host.ts", "Config.ts"], base);
const validRolePlacement = (kind: string, parts: ReadonlyArray<string>) =>
  A.contains(rootKinds, kind) ? parts.length === 1 : parts.length === 2 && /^[A-Z][A-Za-z0-9]*$/u.test(parts[0] ?? "");

const checkRoleFile = (state: ScanContext, role: typeof Role.Type, sourceDirectory: string, file: string) => {
  const { path, report } = state;
  const relative = path.relative(sourceDirectory, file);
  const parts = Str.split(relative, "/");
  const base = path.basename(file);
  const kind = /\.([a-z]+)\.(?:ts|tsx)$/u.exec(base)?.[1] ?? "";
  const composer = isComposer(role, parts, base);
  if (composer || relative === "index.ts") return kind;
  const validKind = A.contains(roleKinds[role], kind) && /^[A-Z][A-Za-z0-9]*\.[a-z]+\.(?:ts|tsx)$/u.test(base);
  const validPlacement = validRolePlacement(kind, parts);
  const validExtension = kind === "screen" ? Str.endsWith(".tsx")(file) : Str.endsWith(".ts")(file);
  if (!A.every([validKind, validPlacement, validExtension], identity))
    report("role-placement", file, "suffix or Module placement does not match package role");
  return kind;
};

const specifiersOf = (state: ScanContext, node: SourceFile, file: string, current: string) => {
  const { report } = state;
  const specifiers = [
    ...A.map(node.getImportDeclarations(), (entry) => entry.getModuleSpecifierValue()),
    ...A.flatMap(node.getDescendantsOfKind(SyntaxKind.ExternalModuleReference), (entry) => {
      const expression = entry.getExpression();
      return expression !== undefined && Node.isStringLiteral(expression) ? [expression.getLiteralValue()] : [];
    }),
    ...A.flatMap(node.getExportDeclarations(), (entry) => {
      const specifier = entry.getModuleSpecifierValue();
      return specifier === undefined ? [] : [specifier];
    }),
    ...A.flatMap(node.getDescendantsOfKind(SyntaxKind.ImportType), (entry) => {
      const argument = entry.getArgument();
      return Node.isLiteralTypeNode(argument) && Node.isStringLiteral(argument.getLiteral())
        ? [Str.slice(1, -1)(argument.getLiteral().getText())]
        : [];
    }),
  ];
  for (const call of node.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    if (!A.contains(["import", "require"], call.getExpression().getText())) continue;
    const argument = call.getArguments()[0];
    if (argument !== undefined && Node.isStringLiteral(argument)) specifiers.push(argument.getLiteralValue());
    else report("context-imports", file, `unresolvable dynamic import in ${current}`);
  }
  return specifiers;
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
    return A.some([react, isBuiltin(specifier), /^(?:bun:|@effect\/platform-(?:node|bun))/u.test(specifier)], identity);
  return role === "host" && react;
};
const pureExternalForbidden = (role: typeof Role.Type, specifier: string, target: string | undefined) =>
  isPureRole(role) &&
  target === undefined &&
  !/^(?:effect(?:\/|$)|@alchemy\.run\/domain(?:\/|$)|@beep\/)/u.test(specifier);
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
        () => Str.split(target, "/src/")[0] ?? ""
      );
const forbiddenImport = (
  state: ScanContext,
  origin: typeof Origin.Type,
  specifier: string,
  target: string | undefined
) => {
  const { file, role, context, kind } = origin;
  const destination = destinationOf(state, target);
  return A.some(
    [
      !contextImportAllowed(role, context, destination, kind === "screen" && A.contains(state.predictions, file)),
      Str.startsWith("packages/drivers/")(destination) && role !== "host",
      frameworkForbidden(role, specifier),
      pureExternalForbidden(role, specifier, target),
      role === "web" && /\.(?:handler|adapter)\.ts$/u.test(target ?? specifier),
      outsidePureClosure(role, context, destination, target),
    ],
    identity
  );
};
const importProblem = (
  state: ScanContext,
  origin: typeof Origin.Type,
  specifier: string,
  target: string | undefined
): O.Option<string> => {
  if (forbiddenImport(state, origin, specifier, target)) return O.some(`forbidden ${specifier}`);
  if ((state.manifests.has(packageName(specifier)) || Str.startsWith("@beep/")(specifier)) && target === undefined)
    return O.some(`unlisted entry ${specifier}`);
  if (target !== undefined && (Str.startsWith("../")(target) || state.path.isAbsolute(target)))
    return O.some(`outside the workspace: ${specifier}`);
  return O.none();
};
const checkImports = Effect.fnUntraced(function* (state: ScanContext, origin: typeof Origin.Type) {
  const { fs, path, repoRoot, report } = state;
  const seen = new Set<string>();
  const follow = Effect.fnUntraced(function* (current: string, specifier: string) {
    const target = resolve(state, current, specifier);
    const problem = importProblem(state, origin, specifier, target);
    if (O.isSome(problem)) {
      report("context-imports", origin.file, `${current} imports ${problem.value}`);
      return O.none<string>();
    }
    if (target === undefined || !sourcePattern.test(target)) return O.none<string>();
    const exists = yield* fs.exists(path.join(repoRoot, target));
    if (!exists) {
      report("context-imports", origin.file, `${current} imports missing ${specifier}`);
      return O.none<string>();
    }
    return O.some(target);
  });
  const visit = Effect.fnUntraced(function* (current: string): Effect.fn.Return<void, PlatformError> {
    if (seen.has(current)) return;
    seen.add(current);
    const node = yield* readSource(state, current);
    for (const specifier of specifiersOf(state, node, origin.file, current)) {
      const next = yield* follow(current, specifier);
      if (O.isSome(next)) yield* visit(next.value);
    }
  });
  yield* visit(origin.file);
});
const checkSource = Effect.fnUntraced(function* (
  state: ScanContext,
  directory: string,
  role: typeof Role.Type,
  exported: ReadonlySet<string>,
  file: string
) {
  const sourceDirectory = `${directory}/src`;
  const kind = checkRoleFile(state, role, sourceDirectory, file);
  if (!exported.has(file)) state.report("exact-exports", file, "source file has no exact export");
  const source = yield* readSource(state, file);
  const pureReexports = A.every(
    source.getStatements(),
    (statement) => Node.isExportDeclaration(statement) && statement.getModuleSpecifier() !== undefined
  );
  if (file === `${sourceDirectory}/index.ts` && !pureReexports)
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
    if (!manifests.has(`@beep/${context}-${required}`))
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
 * console.log("bun run beep lint model-first")
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const collectModelFirstViolations = Effect.fn("ModelFirst.collect")(function* (repoRoot: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directories = yield* workspaceDirectories(repoRoot);
  const manifests = new Map<string, typeof WorkspaceEntry.Type>();
  for (const absolute of HashMap.values(directories)) {
    const directory = path.relative(repoRoot, absolute);
    const manifest = yield* fs.readFileString(path.join(absolute, "package.json")).pipe(Effect.flatMap(decodeManifest));
    manifests.set(manifest.name, { directory, manifest });
  }
  const predictions = yield* fs
    .readFileString(path.join(repoRoot, "standards/model-first.prediction-screens.json"))
    .pipe(Effect.flatMap(decodePredictions));
  const violations: Array<typeof Finding.Type> = [];
  const state: ScanContext = {
    fs,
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
  for (const { directory, manifest } of manifests.values()) yield* checkPackage(state, directory, manifest);
  return A.sort(
    violations,
    Order.mapInput(Order.String, (entry: typeof Finding.Type) => `${entry.rule}:${entry.file}:${entry.detail}`)
  );
});

const baselineFailures = (rule: typeof Rule.Type, baseline: typeof Baseline.Type, actual: ReadonlyArray<string>) => [
  ...(baseline.rule === rule ? [] : [`${rule}: baseline rule mismatch`]),
  ...A.map(
    A.filter(actual, (entry) => !A.contains(baseline.entries, entry)),
    (entry) => `${rule}: ${entry}`
  ),
  ...A.map(
    A.filter(baseline.entries, (entry) => !A.contains(actual, entry)),
    (entry) => `${rule}: remove stale baseline entry ${entry}`
  ),
  ...(A.dedupe(baseline.entries).length === baseline.entries.length ? [] : [`${rule}: duplicate baseline entries`]),
];

/**
 * Fail on new findings and stale baseline entries, so removals ratchet down.
 *
 * **Example** (Run the ratchet)
 *
 * ```ts
 * console.log("bun run beep lint model-first")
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
