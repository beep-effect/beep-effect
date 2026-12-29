import { decodeJsoncText } from "@beep/repo-cli-kit/schema/TextCodec";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { identity } from "effect/Function";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";
import * as Str from "effect/String";
import { resolveExtendsTarget } from "./extendsTarget.ts";

const choice = <const L extends ReadonlyArray<string>>(values: L) =>
  S.String.pipe(
    S.decodeTo(S.Literals(values), SchemaTransformation.transform({ decode: Str.toLowerCase, encode: identity }))
  );
const strings = S.optionalKey(S.Array(S.String));
const extra = [S.Record(S.String, S.Unknown)] as const;
const Target = choice([
  "es5",
  "es6",
  "es2015",
  "es2016",
  "es2017",
  "es2018",
  "es2019",
  "es2020",
  "es2021",
  "es2022",
  "es2023",
  "es2024",
  "es2025",
  "esnext",
]).annotate({ identifier: "Target" });
const Module = choice([
  "none",
  "commonjs",
  "amd",
  "umd",
  "system",
  "es6",
  "es2015",
  "es2020",
  "es2022",
  "esnext",
  "node16",
  "node18",
  "node20",
  "nodenext",
  "preserve",
]).annotate({ identifier: "Module" });
const ModuleResolution = choice(["node10", "node", "classic", "node16", "nodenext", "bundler"]).annotate({
  identifier: "ModuleResolution",
});
const Jsx = choice(["preserve", "react-native", "react-jsx", "react-jsxdev", "react"]).annotate({ identifier: "Jsx" });
const NewLine = choice(["crlf", "lf"]).annotate({ identifier: "NewLine" });
const ModuleDetection = choice(["auto", "legacy", "force"]).annotate({ identifier: "ModuleDetection" });
const Lib = choice([
  "es5",
  "es6",
  "es7",
  "es2015",
  "es2016",
  "es2017",
  "es2018",
  "es2019",
  "es2020",
  "es2021",
  "es2022",
  "es2023",
  "es2024",
  "es2025",
  "esnext",
  "dom",
  "dom.iterable",
  "dom.asynciterable",
  "webworker",
  "webworker.importscripts",
  "webworker.iterable",
  "webworker.asynciterable",
  "scripthost",
  "es2015.core",
  "es2015.collection",
  "es2015.generator",
  "es2015.iterable",
  "es2015.promise",
  "es2015.proxy",
  "es2015.reflect",
  "es2015.symbol",
  "es2015.symbol.wellknown",
  "es2016.array.include",
  "es2016.intl",
  "es2017.arraybuffer",
  "es2017.date",
  "es2017.object",
  "es2017.sharedmemory",
  "es2017.string",
  "es2017.intl",
  "es2017.typedarrays",
  "es2018.asyncgenerator",
  "es2018.asynciterable",
  "es2018.intl",
  "es2018.promise",
  "es2018.regexp",
  "es2019.array",
  "es2019.object",
  "es2019.string",
  "es2019.symbol",
  "es2019.intl",
  "es2020.bigint",
  "es2020.date",
  "es2020.promise",
  "es2020.sharedmemory",
  "es2020.string",
  "es2020.symbol.wellknown",
  "es2020.intl",
  "es2020.number",
  "es2021.promise",
  "es2021.string",
  "es2021.weakref",
  "es2021.intl",
  "es2022.array",
  "es2022.error",
  "es2022.intl",
  "es2022.object",
  "es2022.string",
  "es2022.regexp",
  "es2023.array",
  "es2023.collection",
  "es2023.intl",
  "es2024.arraybuffer",
  "es2024.collection",
  "es2024.object",
  "es2024.promise",
  "es2024.regexp",
  "es2024.sharedmemory",
  "es2024.string",
  "es2025.collection",
  "es2025.float16",
  "es2025.intl",
  "es2025.iterator",
  "es2025.promise",
  "es2025.regexp",
  "esnext.asynciterable",
  "esnext.symbol",
  "esnext.bigint",
  "esnext.weakref",
  "esnext.object",
  "esnext.regexp",
  "esnext.string",
  "esnext.float16",
  "esnext.iterator",
  "esnext.promise",
  "esnext.array",
  "esnext.collection",
  "esnext.date",
  "esnext.decorators",
  "esnext.disposable",
  "esnext.error",
  "esnext.intl",
  "esnext.sharedmemory",
  "esnext.temporal",
  "esnext.typedarrays",
  "decorators",
  "decorators.legacy",
]).annotate({ identifier: "Lib" });
const WatchFile = choice([
  "fixedpollinginterval",
  "prioritypollinginterval",
  "dynamicprioritypolling",
  "fixedchunksizepolling",
  "usefsevents",
  "usefseventsonparentdirectory",
]).annotate({ identifier: "WatchFile" });
const WatchDirectory = choice([
  "usefsevents",
  "fixedpollinginterval",
  "dynamicprioritypolling",
  "fixedchunksizepolling",
]).annotate({ identifier: "WatchDirectory" });
const FallbackPolling = choice(["fixedinterval", "priorityinterval", "dynamicpriority", "fixedchunksize"]).annotate({
  identifier: "FallbackPolling",
});
const IgnoreDeprecationsVersion = S.Literals(["5.0", "6.0"]);
const PluginEntry = S.StructWithRest(S.Struct({ name: S.String }), extra);
const CompilerOptions = S.StructWithRest(
  S.Struct({
    target: S.optionalKey(Target),
    module: S.optionalKey(Module),
    moduleResolution: S.optionalKey(ModuleResolution),
    jsx: S.optionalKey(Jsx),
    newLine: S.optionalKey(NewLine),
    moduleDetection: S.optionalKey(ModuleDetection),
    lib: S.optionalKey(S.Array(Lib)),
    ignoreDeprecations: S.optionalKey(IgnoreDeprecationsVersion),
    strict: S.optionalKey(S.Boolean),
    noImplicitAny: S.optionalKey(S.Boolean),
    strictNullChecks: S.optionalKey(S.Boolean),
    strictFunctionTypes: S.optionalKey(S.Boolean),
    strictBindCallApply: S.optionalKey(S.Boolean),
    strictPropertyInitialization: S.optionalKey(S.Boolean),
    strictBuiltinIteratorReturn: S.optionalKey(S.Boolean),
    noImplicitThis: S.optionalKey(S.Boolean),
    useUnknownInCatchVariables: S.optionalKey(S.Boolean),
    alwaysStrict: S.optionalKey(S.Boolean),
    noUnusedLocals: S.optionalKey(S.Boolean),
    noUnusedParameters: S.optionalKey(S.Boolean),
    exactOptionalPropertyTypes: S.optionalKey(S.Boolean),
    noImplicitReturns: S.optionalKey(S.Boolean),
    noFallthroughCasesInSwitch: S.optionalKey(S.Boolean),
    noUncheckedIndexedAccess: S.optionalKey(S.Boolean),
    noImplicitOverride: S.optionalKey(S.Boolean),
    noPropertyAccessFromIndexSignature: S.optionalKey(S.Boolean),
    allowUnusedLabels: S.optionalKey(S.Boolean),
    allowUnreachableCode: S.optionalKey(S.Boolean),
    noUncheckedSideEffectImports: S.optionalKey(S.Boolean),
    allowJs: S.optionalKey(S.Boolean),
    checkJs: S.optionalKey(S.Boolean),
    resolveJsonModule: S.optionalKey(S.Boolean),
    allowArbitraryExtensions: S.optionalKey(S.Boolean),
    allowImportingTsExtensions: S.optionalKey(S.Boolean),
    rewriteRelativeImportExtensions: S.optionalKey(S.Boolean),
    resolvePackageJsonExports: S.optionalKey(S.Boolean),
    resolvePackageJsonImports: S.optionalKey(S.Boolean),
    allowSyntheticDefaultImports: S.optionalKey(S.Boolean),
    esModuleInterop: S.optionalKey(S.Boolean),
    preserveSymlinks: S.optionalKey(S.Boolean),
    allowUmdGlobalAccess: S.optionalKey(S.Boolean),
    verbatimModuleSyntax: S.optionalKey(S.Boolean),
    isolatedModules: S.optionalKey(S.Boolean),
    isolatedDeclarations: S.optionalKey(S.Boolean),
    erasableSyntaxOnly: S.optionalKey(S.Boolean),
    forceConsistentCasingInFileNames: S.optionalKey(S.Boolean),
    declaration: S.optionalKey(S.Boolean),
    declarationMap: S.optionalKey(S.Boolean),
    emitDeclarationOnly: S.optionalKey(S.Boolean),
    sourceMap: S.optionalKey(S.Boolean),
    inlineSourceMap: S.optionalKey(S.Boolean),
    inlineSources: S.optionalKey(S.Boolean),
    removeComments: S.optionalKey(S.Boolean),
    importHelpers: S.optionalKey(S.Boolean),
    downlevelIteration: S.optionalKey(S.Boolean),
    emitBOM: S.optionalKey(S.Boolean),
    noEmit: S.optionalKey(S.Boolean),
    noEmitHelpers: S.optionalKey(S.Boolean),
    noEmitOnError: S.optionalKey(S.Boolean),
    preserveConstEnums: S.optionalKey(S.Boolean),
    stripInternal: S.optionalKey(S.Boolean),
    experimentalDecorators: S.optionalKey(S.Boolean),
    emitDecoratorMetadata: S.optionalKey(S.Boolean),
    useDefineForClassFields: S.optionalKey(S.Boolean),
    noCheck: S.optionalKey(S.Boolean),
    composite: S.optionalKey(S.Boolean),
    incremental: S.optionalKey(S.Boolean),
    disableSourceOfProjectReferenceRedirect: S.optionalKey(S.Boolean),
    disableSolutionSearching: S.optionalKey(S.Boolean),
    disableReferencedProjectLoad: S.optionalKey(S.Boolean),
    assumeChangesOnlyAffectDirectDependencies: S.optionalKey(S.Boolean),
    noErrorTruncation: S.optionalKey(S.Boolean),
    noLib: S.optionalKey(S.Boolean),
    noResolve: S.optionalKey(S.Boolean),
    skipDefaultLibCheck: S.optionalKey(S.Boolean),
    skipLibCheck: S.optionalKey(S.Boolean),
    diagnostics: S.optionalKey(S.Boolean),
    extendedDiagnostics: S.optionalKey(S.Boolean),
    listFiles: S.optionalKey(S.Boolean),
    listFilesOnly: S.optionalKey(S.Boolean),
    listEmittedFiles: S.optionalKey(S.Boolean),
    explainFiles: S.optionalKey(S.Boolean),
    traceResolution: S.optionalKey(S.Boolean),
    preserveWatchOutput: S.optionalKey(S.Boolean),
    pretty: S.optionalKey(S.Boolean),
    disableSizeLimit: S.optionalKey(S.Boolean),
    libReplacement: S.optionalKey(S.Boolean),
    stableTypeOrdering: S.optionalKey(S.Boolean),
    outFile: S.optionalKey(S.String),
    outDir: S.optionalKey(S.String),
    rootDir: S.optionalKey(S.String),
    declarationDir: S.optionalKey(S.String),
    sourceRoot: S.optionalKey(S.String),
    mapRoot: S.optionalKey(S.String),
    tsBuildInfoFile: S.optionalKey(S.String),
    baseUrl: S.optionalKey(S.String),
    generateCpuProfile: S.optionalKey(S.String),
    generateTrace: S.optionalKey(S.String),
    typeRoots: strings,
    rootDirs: strings,
    jsxFactory: S.optionalKey(S.String),
    jsxFragmentFactory: S.optionalKey(S.String),
    jsxImportSource: S.optionalKey(S.String),
    reactNamespace: S.optionalKey(S.String),
    types: strings,
    customConditions: strings,
    moduleSuffixes: strings,
    paths: S.optionalKey(S.Record(S.String, S.Array(S.String))),
    plugins: S.optionalKey(S.Array(PluginEntry)),
    maxNodeModuleJsDepth: S.optionalKey(S.Finite),
  }),
  extra
);
const WatchOptions = S.StructWithRest(
  S.Struct({
    watchFile: S.optionalKey(WatchFile),
    watchDirectory: S.optionalKey(WatchDirectory),
    fallbackPolling: S.optionalKey(FallbackPolling),
    synchronousWatchDirectory: S.optionalKey(S.Boolean),
    excludeDirectories: strings,
    excludeFiles: strings,
  }),
  extra
);
const TypeAcquisition = S.StructWithRest(
  S.Struct({
    enable: S.optionalKey(S.Boolean),
    include: strings,
    exclude: strings,
    disableFilenameBasedTypeAcquisition: S.optionalKey(S.Boolean),
  }),
  extra
);

const document = S.Struct({
  compilerOptions: S.optionalKey(CompilerOptions),
  extends: S.optionalKey(S.Union([S.String, S.Array(S.String)])),
  files: strings,
  include: strings,
  exclude: strings,
  references: S.optionalKey(S.Array(S.StructWithRest(S.Struct({ path: S.String.check(S.isMinLength(1)) }), extra))),
  watchOptions: S.optionalKey(WatchOptions),
  typeAcquisition: S.optionalKey(TypeAcquisition),
  compileOnSave: S.optionalKey(S.Boolean),
});
type Config = typeof document.Type;
const decode = decodeJsoncText(document);
const load = Effect.fn("Tsconfig.load")(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;
  const text = yield* fs.readFileString(file);
  return yield* decode(text);
});
class InvalidBase extends S.TaggedError<InvalidBase, { readonly brand: unique symbol }>()("InvalidBase", {
  file: S.String,
}) {}
type Layer = { readonly file: string; readonly config: Config };
const layers = Effect.fnUntraced(function* (
  file: string,
  chain: ReadonlyArray<string>
): Effect.fn.Return<
  A.NonEmptyReadonlyArray<Layer>,
  Effect.Error<ReturnType<typeof load>> | InvalidBase,
  FileSystem.FileSystem | Path.Path
> {
  if (chain.length >= 32 || A.contains(chain, file)) return yield* InvalidBase.make({ file });
  const config = yield* load(file);
  const bases = P.isString(config.extends) ? [config.extends] : (config.extends ?? []);
  const parents = yield* Effect.forEach(
    bases,
    Effect.fnUntraced(function* (spec) {
      if (Str.isEmpty(spec)) return yield* InvalidBase.make({ file });
      const target = yield* resolveExtendsTarget(spec, file);
      if (O.isNone(target)) return yield* InvalidBase.make({ file });
      return yield* layers(target.value, A.append(chain, file));
    }),
    { concurrency: 1 }
  );
  return A.append(A.flatten(parents), { file, config });
});
const pathKeys = [
  "outFile",
  "outDir",
  "rootDir",
  "declarationDir",
  "sourceRoot",
  "mapRoot",
  "tsBuildInfoFile",
  "baseUrl",
  "generateCpuProfile",
  "generateTrace",
] as const;
const configDir = /^\$\{configDir\}/i;
const resolveOptions = (
  path: Path.Path,
  base: string,
  own: typeof CompilerOptions.Type,
  substitute: (value: string) => string
) => {
  const options: { -readonly [K in keyof typeof CompilerOptions.Type]: (typeof CompilerOptions.Type)[K] } = { ...own };
  const absolute = (entry: string) => (configDir.test(entry) ? substitute(entry) : path.resolve(base, entry));
  for (const key of pathKeys) {
    const value = own[key];
    if (value !== undefined) options[key] = absolute(value);
  }
  for (const key of ["typeRoots", "rootDirs"] as const) {
    const value = own[key];
    if (value !== undefined) options[key] = A.map(value, absolute);
  }
  if (own.paths !== undefined) options.paths = R.map(own.paths, A.map(substitute));

  return options;
};

type FileLists = Partial<Record<"files" | "include" | "exclude", ReadonlyArray<string>>>;
const mergeFileLists = (
  path: Path.Path,
  lists: FileLists,
  config: Config,
  prefix: string,
  substitute: (entry: string) => string
): void => {
  for (const key of ["files", "include", "exclude"] as const) {
    const own = config[key];
    const inherited = lists[key];
    if (own !== undefined) lists[key] = A.map(own, substitute);
    else if (inherited !== undefined && prefix !== "")
      lists[key] = A.map(inherited, (entry) =>
        path.isAbsolute(entry) || /^[a-z]:[\\/]/i.test(entry) || Str.startsWith("\\\\")(entry)
          ? entry
          : `${prefix}/${entry}`
      );
  }
};

const resolve = Effect.fn("Tsconfig.resolve")(function* (configPath: string) {
  const path = yield* Path.Path;
  const top = path.resolve(configPath);
  const directory = path.dirname(top);
  const configs = yield* layers(top, []);
  const substitute = (entry: string) =>
    configDir.test(entry) ? directory + Str.slice("${configDir}".length)(entry) : entry;
  let options: typeof CompilerOptions.Type = {};
  const lists: FileLists = {};
  let previous = directory;
  for (const { file, config } of configs) {
    const base = path.dirname(file);
    const prefix = path.relative(base, previous);
    previous = base;
    options = { ...options, ...resolveOptions(path, base, config.compilerOptions ?? {}, substitute) };
    mergeFileLists(path, lists, config, prefix, substitute);
  }
  return {
    ...lists,
    compilerOptions: options,
    references: A.lastNonEmpty(configs).config.references,
    extendedPaths: A.map(configs, ({ file }) => file),
  };
});

/**
 * Decode one project or resolve its inherited compiler settings and file lists.
 *
 * **Example** (Read the project graph)
 *
 * ```ts
 * import { Tsconfig } from "@beep/repo-cli/commands/Gate/Tsconfig"
 *
 * const project = Tsconfig.resolve("tsconfig.json")
 * ```
 *
 * @category parsing
 * @since 0.0.0
 */
export const Tsconfig = { document, load, resolve };
