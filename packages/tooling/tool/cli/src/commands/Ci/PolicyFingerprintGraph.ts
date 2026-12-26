/**
 * Static runtime import graph behind the CI binary closure digest.
 *
 * **Details**
 *
 * The graph is read from source text with the TypeScript parser, never by
 * loading modules, so the same code walks the live checkout, a test fixture or
 * a historical tree. Type-only edges are skipped; every other static,
 * side-effect, re-export and literal dynamic import is an edge. Workspace
 * specifiers resolve through each package's `exports` map; other bare
 * specifiers are external and end the walk.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { A, O, pipe, Str } from "@beep/utils";
import * as Effect from "effect/Effect";
import { dual } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as MutableHashMap from "effect/MutableHashMap";
import * as MutableHashSet from "effect/MutableHashSet";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import { ts } from "ts-morph";
import { PolicyClosure, PolicyFingerprintError } from "./PolicyFingerprintGraph.schemas.ts";
import type { PolicyWorkspace } from "./PolicyFingerprintGraph.schemas.ts";

/**
 * The file tree a closure is computed from, addressed by repo-relative
 * POSIX paths.
 *
 * @internal
 * @category services
 * @since 0.0.0
 */
export interface PolicySourceTree {
  /** Every file under a directory, recursively, as repo-relative paths. */
  readonly files: (directory: string) => Effect.Effect<ReadonlyArray<string>, PolicyFingerprintError>;
  /** The text of one file, or `Option.none()` when it does not exist. */
  readonly read: (file: string) => Effect.Effect<O.Option<string>, PolicyFingerprintError>;
}

interface ImportEdge {
  readonly specifier: string;
}

interface ModuleSyntax {
  readonly edges: ReadonlyArray<ImportEdge>;
  readonly opaqueDynamicImport: boolean;
}

interface SyntaxCollector {
  readonly edges: Array<ImportEdge>;
  opaqueDynamicImport: boolean;
}

const TYPESCRIPT_SOURCE = /\.(?:ts|tsx|mts|cts)$/;
const RUNTIME_EXPORT_CONDITIONS = ["bun", "import", "node", "default"] as const;
const EMPTY_SYNTAX: ModuleSyntax = { edges: [], opaqueDynamicImport: false };

const stringLiteral = (node: ts.Expression | undefined): O.Option<string> =>
  node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    ? O.some(node.text)
    : O.none();

const isRuntimeModuleStatement = (statement: ts.Statement): statement is ts.ImportDeclaration | ts.ExportDeclaration =>
  ts.isImportDeclaration(statement)
    ? statement.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword
    : ts.isExportDeclaration(statement) && !statement.isTypeOnly;

const staticEdge = (statement: ts.Statement): O.Option<ImportEdge> =>
  isRuntimeModuleStatement(statement)
    ? O.map(stringLiteral(statement.moduleSpecifier), (specifier) => ({ specifier }))
    : O.none();

const isDynamicImport = (node: ts.Node): node is ts.CallExpression =>
  ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword;

const collectDynamicImports = (collector: SyntaxCollector, node: ts.Node): void => {
  if (isDynamicImport(node)) {
    const specifier = stringLiteral(node.arguments[0]);
    if (O.isSome(specifier)) collector.edges.push({ specifier: specifier.value });
    else collector.opaqueDynamicImport = true;
  }
  if (!ts.isImportTypeNode(node)) ts.forEachChild(node, (child) => collectDynamicImports(collector, child));
};

/**
 * Read the runtime import edges of one module.
 *
 * **Details**
 *
 * `opaqueDynamicImport` marks a module holding an `import()` whose specifier is
 * not a literal, so its target cannot be read from the source.
 *
 * **Example** (Read a module's runtime edges)
 *
 * ```ts
 * import { moduleSyntax } from "@beep/repo-cli/test/Lint"
 *
 * const syntax = moduleSyntax("a.ts", 'import type { T } from "./t.ts"\nimport { b } from "./b.ts"')
 * console.log(syntax.edges.length) // 1
 * ```
 *
 * @param file - Repo-relative module path; `.tsx` selects the TSX parser.
 * @param text - Module source text.
 * @returns The module's runtime edges.
 * @internal
 * @category parsing
 * @since 0.0.0
 */
export const moduleSyntax: {
  (text: string): (file: string) => ModuleSyntax;
  (file: string, text: string): ModuleSyntax;
} = dual(2, (file: string, text: string): ModuleSyntax => {
  const kind = Str.endsWith("x")(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, kind);
  const collector: SyntaxCollector = {
    edges: A.getSomes(A.map(source.statements, staticEdge)),
    opaqueDynamicImport: false,
  };
  collectDynamicImports(collector, source);
  return collector;
});

const conditionTarget = (record: Readonly<Record<string, unknown>>): O.Option<string> =>
  pipe(
    A.findFirst(RUNTIME_EXPORT_CONDITIONS, (condition) => R.has(record, condition)),
    O.flatMap((condition) => exportTarget(record[condition]))
  );

const exportTarget = (value: unknown): O.Option<string> => {
  if (P.isString(value)) return O.some(value);
  if (A.isArray(value)) return O.flatten(A.findFirst(A.map(value, exportTarget), O.isSome));
  return P.isObject(value) ? conditionTarget(value as Readonly<Record<string, unknown>>) : O.none();
};

const patternParts = (pattern: string): O.Option<readonly [string, string]> => {
  const parts = Str.split(pattern, "*");
  const [prefix, suffix] = parts;
  return A.length(parts) === 2 && prefix !== undefined && suffix !== undefined ? O.some([prefix, suffix]) : O.none();
};

const patternMatches = (key: string) => (pattern: string) =>
  O.exists(
    patternParts(pattern),
    ([prefix, suffix]) =>
      Str.startsWith(prefix)(key) && Str.endsWith(suffix)(key) && key.length >= prefix.length + suffix.length
  );

const patternTarget = (record: Readonly<Record<string, unknown>>, key: string) => (pattern: string) =>
  O.flatMap(patternParts(pattern), ([prefix, suffix]) =>
    O.map(exportTarget(record[pattern]), Str.replaceAll("*", Str.slice(prefix.length, key.length - suffix.length)(key)))
  );

const recordSubpath = (record: Readonly<Record<string, unknown>>, key: string): O.Option<string> =>
  R.has(record, key)
    ? exportTarget(record[key])
    : pipe(
        A.filter(R.keys(record), patternMatches(key)),
        A.sort(Order.mapInput(Order.Number, (pattern: string) => -pattern.length)),
        A.head,
        O.flatMap(patternTarget(record, key))
      );

/**
 * Resolve a subpath key (`"."`, `"./sub"`, `"#internal"`) against an
 * `exports` or `imports` map, with single-`*` patterns and Bun's runtime
 * conditions.
 *
 * **Example** (Resolve a wildcard subpath)
 *
 * ```ts
 * import { resolvePackageSubpath } from "@beep/repo-cli/test/Lint"
 * import * as O from "effect/Option"
 *
 * console.log(O.getOrUndefined(resolvePackageSubpath({ "./*": "./src/*.ts" }, "./A"))) // "./src/A.ts"
 * ```
 *
 * @param map - A manifest's `exports` or `imports` value.
 * @param key - The subpath key to resolve.
 * @returns The target path relative to the package directory, or `none`.
 * @internal
 * @category parsing
 * @since 0.0.0
 */
export const resolvePackageSubpath: {
  (key: string): (map: unknown) => O.Option<string>;
  (map: unknown, key: string): O.Option<string>;
} = dual(2, (map: unknown, key: string): O.Option<string> => {
  if (P.isString(map) || A.isArray(map)) return key === "." ? exportTarget(map) : O.none();
  return P.isObject(map) ? recordSubpath(map as Readonly<Record<string, unknown>>, key) : O.none();
});

/**
 * Join repo-relative POSIX path parts, resolving `.` and `..` segments.
 *
 * **Example** (Resolve a relative path)
 *
 * ```ts
 * import { joinPath } from "@beep/repo-cli/test/Lint"
 *
 * console.log(joinPath("packages/a/src", "../tsconfig.json")) // "packages/a/tsconfig.json"
 * ```
 *
 * @param parts - Path parts, each possibly holding several segments.
 * @returns The normalized repo-relative path.
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const joinPath = (...parts: ReadonlyArray<string>): string =>
  A.join(
    A.reduce(A.flatMap(parts, Str.split("/")), A.empty<string>(), (segments, part) => {
      if (part === "..") return A.dropRight(segments, 1);
      return part === "." || part === "" ? segments : A.append(segments, part);
    }),
    "/"
  );

/**
 * The directory part of a repo-relative POSIX file path.
 *
 * **Example** (Take a file's directory)
 *
 * ```ts
 * import { directoryOf } from "@beep/repo-cli/test/Lint"
 *
 * console.log(directoryOf("packages/a/tsconfig.json")) // "packages/a"
 * ```
 *
 * @param file - A repo-relative file path.
 * @returns Its directory, or `""` for a root-level file.
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const directoryOf = (file: string): string => A.join(A.dropRight(Str.split(file, "/"), 1), "/");

const resolutionCandidates = (base: string): ReadonlyArray<string> =>
  Str.endsWith(".js")(base)
    ? [`${Str.slice(0, -3)(base)}.ts`, `${Str.slice(0, -3)(base)}.tsx`, base]
    : [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`];

const packageNameOf = (specifier: string): string => {
  const segments = Str.split(specifier, "/");
  return Str.startsWith("@")(specifier) ? A.join(A.take(segments, 2), "/") : (segments[0] ?? "");
};

interface PolicyGraphOptions {
  readonly parseModule?: (file: string, text: string) => ModuleSyntax;
  readonly tree: PolicySourceTree;
  readonly workspaces: ReadonlyArray<PolicyWorkspace>;
}

/**
 * Build a graph reader over a source tree and its workspaces.
 *
 * **Details**
 *
 * The reader caches parsed modules. A caller that builds several graphs over nearly the
 * same tree passes `parseModule` to share one parse of each unchanged module; it
 * must return what `moduleSyntax`, the default, returns for the same arguments.
 *
 * `moduleClosure` follows every edge, as `bun build` does when it bundles an
 * entry. An unresolvable relative import fails the computation instead of
 * dropping a module.
 *
 * **Example** (Create a graph reader)
 *
 * ```ts
 * import { makePolicyGraph } from "@beep/repo-cli/test/Lint"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * const tree = { read: () => Effect.succeed(O.none()), files: () => Effect.succeed([]) }
 * const graph = makePolicyGraph({ tree, workspaces: [] })
 * console.log(typeof graph.moduleClosure) // "function"
 * ```
 *
 * @param options - The source tree, the workspaces specifiers may enter, and an
 *   optional module parser.
 * @returns The graph reader: workspace lookup and the module closure.
 * @internal
 * @category constructors
 * @since 0.0.0
 */
export const makePolicyGraph = ({ parseModule = moduleSyntax, tree, workspaces }: PolicyGraphOptions) => {
  const byName = HashMap.fromIterable(A.map(workspaces, (workspace) => [workspace.name, workspace] as const));
  const byDepth = A.sort(
    workspaces,
    Order.mapInput(Order.Number, (workspace: PolicyWorkspace) => -workspace.directory.length)
  );
  const syntaxCache = MutableHashMap.empty<string, O.Option<ModuleSyntax>>();

  const workspaceOf = (file: string): O.Option<PolicyWorkspace> =>
    A.findFirst(byDepth, (workspace) => Str.startsWith(`${workspace.directory}/`)(file));

  const parse = (file: string, text: O.Option<string>) =>
    O.map(text, (content) => (TYPESCRIPT_SOURCE.test(file) ? parseModule(file, content) : EMPTY_SYNTAX));

  const syntaxOf = (file: string): Effect.Effect<O.Option<ModuleSyntax>, PolicyFingerprintError> =>
    O.match(MutableHashMap.get(syntaxCache, file), {
      onSome: Effect.succeed,
      onNone: () =>
        Effect.map(tree.read(file), (text) => {
          const syntax = parse(file, text);
          MutableHashMap.set(syntaxCache, file, syntax);
          return syntax;
        }),
    });

  const requireSyntax = Effect.fnUntraced(function* (module: string) {
    const syntax = yield* syntaxOf(module);
    if (O.isSome(syntax)) return syntax.value;
    return yield* PolicyFingerprintError.make({ message: `Reached module ${module} does not exist`, cause: module });
  });

  const resolveRelative = Effect.fnUntraced(function* (from: string, specifier: string) {
    for (const candidate of resolutionCandidates(joinPath(directoryOf(from), specifier)))
      if (yield* Effect.map(syntaxOf(candidate), O.isSome)) return O.some(candidate);
    return O.none<string>();
  });

  const resolveImportsAlias = (from: string, specifier: string) =>
    O.match(
      O.flatMap(workspaceOf(from), (workspace) =>
        O.map(resolvePackageSubpath(workspace.imports, specifier), (target) => [workspace, target] as const)
      ),
      {
        onNone: () => Effect.succeed(O.none<string>()),
        onSome: ([workspace, target]) => resolveRelative(`${workspace.directory}/package.json`, target),
      }
    );

  const resolveWorkspaceSpecifier = Effect.fnUntraced(function* (from: string, specifier: string) {
    const name = packageNameOf(specifier);
    const workspace = HashMap.get(byName, name);
    if (O.isNone(workspace)) return O.none<string>();
    const key = specifier === name ? "." : `.${Str.slice(name.length)(specifier)}`;
    const target = resolvePackageSubpath(workspace.value.exports, key);
    if (O.isNone(target)) {
      return yield* PolicyFingerprintError.make({
        message: `Cannot resolve workspace specifier ${specifier} imported by ${from}`,
        cause: specifier,
      });
    }
    return yield* resolveRelative(`${workspace.value.directory}/package.json`, target.value);
  });

  const resolve = (from: string, specifier: string): Effect.Effect<O.Option<string>, PolicyFingerprintError> => {
    if (Str.startsWith(".")(specifier)) return resolveRelative(from, specifier);
    return Str.startsWith("#")(specifier)
      ? resolveImportsAlias(from, specifier)
      : resolveWorkspaceSpecifier(from, specifier);
  };

  const resolveEdge = Effect.fnUntraced(function* (from: string, edge: ImportEdge) {
    const target = yield* resolve(from, edge.specifier);
    if (O.isSome(target) || !Str.startsWith(".")(edge.specifier)) return target;
    return yield* PolicyFingerprintError.make({
      message: `Cannot resolve ${edge.specifier} imported by ${from}`,
      cause: edge.specifier,
    });
  });

  const moduleClosure = Effect.fnUntraced(function* (entries: ReadonlyArray<string>) {
    const modules = MutableHashSet.empty<string>();
    const opaqueWorkspaces = MutableHashSet.empty<string>();
    const pending = [...entries];
    for (let module = pending.pop(); module !== undefined; module = pending.pop()) {
      if (MutableHashSet.has(modules, module)) continue;
      MutableHashSet.add(modules, module);
      const from = module;
      const syntax = yield* requireSyntax(from);
      if (syntax.opaqueDynamicImport)
        O.map(workspaceOf(from), (workspace) => MutableHashSet.add(opaqueWorkspaces, workspace.directory));
      const targets = yield* Effect.forEach(syntax.edges, (edge) => resolveEdge(from, edge), { concurrency: 1 });
      pending.push(...A.getSomes(targets));
    }
    return PolicyClosure.make({
      modules: HashSet.fromIterable(modules),
      opaqueWorkspaces: HashSet.fromIterable(opaqueWorkspaces),
    });
  });

  return { workspaceOf, moduleClosure } as const;
};
