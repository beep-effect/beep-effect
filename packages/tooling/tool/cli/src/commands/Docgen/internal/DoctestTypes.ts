import { OutputBound, runCaptured } from "@beep/repo-cli-kit/process/StepExec";
import { workspaceDirectories } from "@beep/repo-cli-kit/RepoWorkspaces";
import { FsUtils, GlobOptions, jsonStringifyPretty } from "@beep/repo-utils";
import { isDoctestSourcePath } from "@beep/repo-utils/JSDoc/DoctestSource";
import { A, O, Str } from "@beep/utils";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as N from "effect/Number";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import { DoctestAnalysisError } from "../Doctest.errors.ts";
import { ExampleTypeFault, ExampleTypesReport } from "../Doctest.schemas.ts";
import { jsDocFences } from "./JsDocFences.ts";

const COMPILERS_AT_ONCE = 5;
const COMPILER_OUTPUT_BOUND = OutputBound.make({
  maxChars: 4_000_000,
  truncatedNotice: "[compiler output exceeds limit]",
});

const exampleCompilerOptions = (sourceRoot: string) => ({
  rootDirs: [sourceRoot, "./src"],
  paths: { "@/*": [`${sourceRoot}/*`] },
  types: ["node", "bun"],
  lib: ["ESNext", "DOM", "DOM.Iterable"],
  target: "es2022",
  module: "es2022",
  moduleResolution: "bundler",
  moduleDetection: "force",
  jsx: "react-jsx",
  noEmit: true,
  strict: true,
  skipLibCheck: true,
  allowImportingTsExtensions: true,
  verbatimModuleSyntax: true,
  erasableSyntaxOnly: true,
  exactOptionalPropertyTypes: true,
  noImplicitOverride: true,
  noFallthroughCasesInSwitch: true,
});

type ExampleFile = {
  readonly path: string;
  readonly code: string;
  readonly sourceFile: string;
  readonly codeStartLine: number;
};

/**
 * Turns each TypeScript fence of a source file into a file of its own beside that source file.
 *
 * **Details**
 *
 * The path is relative to the package and keeps the source folder, so an example of an internal
 * module can import it as `./Module.ts`.
 *
 * @internal
 * @category testing
 * @since 0.0.0
 */
export const exampleFilesOfSource: {
  (
    packageRoot: string,
    source: string
  ): (sourceFile: string) => Result.Result<ReadonlyArray<ExampleFile>, DoctestAnalysisError>;
  (
    sourceFile: string,
    packageRoot: string,
    source: string
  ): Result.Result<ReadonlyArray<ExampleFile>, DoctestAnalysisError>;
} = dual(3, (sourceFile: string, packageRoot: string, source: string) =>
  Result.map(
    jsDocFences(sourceFile, source),
    A.flatMap(({ fences }) =>
      A.map(fences, ({ detail, codeStartLine }) => ({
        path: pipe(
          sourceFile,
          Str.slice(packageRoot.length + 1),
          Str.replace(/\.tsx?$/, `.example-${codeStartLine}.${detail.extension}`)
        ),
        code: detail.code,
        sourceFile,
        codeStartLine,
      }))
    )
  )
);

const COMPILER_FAULT = /^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/;
const decodeCompilerFault = S.decodeUnknownOption(
  S.Tuple([S.String, S.NonEmptyString, S.FiniteFromString, S.NonEmptyString, S.String])
);

/**
 * Reads the compiler's plain output and moves each fault to its line in the documented source file.
 *
 * **Details**
 *
 * An example can import a source file that has a fault of its own. `locate` turns the path the
 * compiler prints for such a file into the path to report.
 *
 * @internal
 * @category testing
 * @since 0.0.0
 */
export const exampleTypeFaults: {
  (
    examples: ReadonlyArray<ExampleFile>,
    locate: (compilerPath: string) => string
  ): (output: string) => ReadonlyArray<ExampleTypeFault>;
  (
    output: string,
    examples: ReadonlyArray<ExampleFile>,
    locate: (compilerPath: string) => string
  ): ReadonlyArray<ExampleTypeFault>;
} = dual(3, (output: string, examples: ReadonlyArray<ExampleFile>, locate: (compilerPath: string) => string) => {
  const byPath = HashMap.fromIterable(A.map(examples, (example) => [example.path, example] as const));
  return pipe(
    output,
    Str.replace(/\r?\n[ \t]+/g, " "),
    Str.split(/\r?\n/),
    A.flatMap((line) => A.fromOption(decodeCompilerFault(COMPILER_FAULT.exec(line)))),
    A.map(([, path, line, code, message]) =>
      O.match(HashMap.get(byPath, path), {
        onNone: () => ExampleTypeFault.make({ file: locate(path), line, code, message }),
        onSome: ({ sourceFile, codeStartLine }) =>
          ExampleTypeFault.make({ file: sourceFile, line: codeStartLine + line - 1, code, message }),
      })
    )
  );
});

const hasCheckedExamples: (file: string) => boolean = P.every([
  isDoctestSourcePath,
  P.some([Str.startsWith("packages/"), Str.startsWith("apps/")]),
  P.not(Str.includes("/src/internal/")),
  P.not((file: string) => Str.startsWith("packages/tooling/tool/cli/")(file) && Str.includes("/internal/")(file)),
]);

const asAnalysisError =
  (subject: string) =>
  (error: DoctestAnalysisError | { readonly _tag: string; readonly message: string }): DoctestAnalysisError =>
    S.is(DoctestAnalysisError)(error) ? error : DoctestAnalysisError.make({ message: `${subject}: ${error.message}` });

const compileExamples = Effect.fn("Doctest.compileExamples")(
  function* (repoRoot: string, packageRoot: string, examples: ReadonlyArray<ExampleFile>) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const scratch = path.join(repoRoot, packageRoot, ".beep");
    yield* fs.makeDirectory(scratch, { recursive: true });
    const root = yield* fs.makeTempDirectoryScoped({ directory: scratch, prefix: "example-types-" });
    yield* pipe(
      examples,
      A.map((example) => path.dirname(example.path)),
      A.dedupe,
      Effect.forEach((directory) => fs.makeDirectory(path.join(root, directory), { recursive: true }), {
        concurrency: 1,
        discard: true,
      })
    );
    yield* Effect.forEach(examples, (example) => fs.writeFileString(path.join(root, example.path), example.code), {
      concurrency: 16,
      discard: true,
    });
    const config = yield* jsonStringifyPretty({
      compilerOptions: exampleCompilerOptions(path.join(repoRoot, packageRoot, "src")),
      include: ["./src"],
    });
    yield* fs.writeFileString(path.join(root, "tsconfig.json"), config);
    const compiled = yield* runCaptured({
      command: path.join(repoRoot, "node_modules", ".bin", "tsrs"),
      args: ["-p", "tsconfig.json", "--pretty", "false"],
      cwd: root,
      bound: COMPILER_OUTPUT_BOUND,
    });
    const faults = exampleTypeFaults(compiled.output, examples, (compilerPath) =>
      path.relative(repoRoot, path.resolve(root, compilerPath))
    );
    if (compiled.exitCode !== 0 && A.isReadonlyArrayEmpty(faults)) {
      return yield* DoctestAnalysisError.make({
        message: `The compiler failed on the examples of ${packageRoot}: ${Str.slice(0, 2000)(compiled.output)}`,
      });
    }
    return faults;
  },
  Effect.scoped,
  (effect, _repoRoot, packageRoot) =>
    Effect.mapError(effect, asAnalysisError(`Could not compile the examples of ${packageRoot}`))
);

const packageExamples = Effect.fn("Doctest.packageExamples")(function* (repoRoot: string, packageRoot: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const fsUtils = yield* FsUtils;
  const files = yield* fsUtils.globFiles(
    ["src/**/*.ts", "src/**/*.tsx"],
    GlobOptions.make({ cwd: path.join(repoRoot, packageRoot) })
  );
  const examples = yield* Effect.forEach(
    pipe(
      files,
      A.map((file) => `${packageRoot}/${file}`),
      A.filter(hasCheckedExamples),
      A.sort(Order.String)
    ),
    Effect.fnUntraced(function* (file) {
      const source = yield* fs.readFileString(path.join(repoRoot, file));
      return yield* Effect.fromResult(exampleFilesOfSource(file, packageRoot, source));
    }),
    { concurrency: 8 }
  );
  return A.flatten(examples);
});

const selectPackages = Effect.fn("Doctest.selectPackages")(function* (repoRoot: string, filter: O.Option<string>) {
  const path = yield* Path.Path;
  const workspaces = yield* workspaceDirectories(repoRoot);
  const directories = yield* O.match(filter, {
    onNone: () => Effect.succeed(A.fromIterable(HashMap.values(workspaces))),
    onSome: (name) =>
      O.match(HashMap.get(workspaces, name), {
        onNone: () => DoctestAnalysisError.make({ message: `Unknown workspace filter '${name}'.` }),
        onSome: (directory) => Effect.succeed(A.of(directory)),
      }),
  });
  return pipe(
    directories,
    A.map((directory) => path.relative(repoRoot, directory)),
    A.sort(Order.String)
  );
});

/**
 * Type-checks every TypeScript example in the JSDoc comments of the selected packages.
 *
 * **Details**
 *
 * The compiler runs once for each package that has examples. An unused name is no fault in an
 * example. A fence marked `skip-type-checking` is left out, and so are the apps, the `src/internal`
 * folders and the CLI's own `internal` folders: nobody outside can import that code.
 *
 * @internal
 * @category testing
 * @since 0.0.0
 */
export const checkExampleTypes = Effect.fn("Doctest.checkExampleTypes")(
  function* (repoRoot: string, filter: O.Option<string>) {
    const packages = yield* selectPackages(repoRoot, filter);
    const results = yield* Effect.forEach(
      packages,
      Effect.fnUntraced(function* (packageRoot) {
        const examples = yield* packageExamples(repoRoot, packageRoot);
        const faults = A.isReadonlyArrayEmpty(examples)
          ? A.empty<ExampleTypeFault>()
          : yield* compileExamples(repoRoot, packageRoot, examples);
        return { examples: examples.length, faults };
      }),
      { concurrency: COMPILERS_AT_ONCE }
    );
    return ExampleTypesReport.make({
      schemaVersion: "example-types-report/v1",
      packages: A.countBy(results, ({ examples }) => examples > 0),
      examples: N.sumAll(A.map(results, ({ examples }) => examples)),
      faults: A.flatMap(results, ({ faults }) => faults),
    });
  },
  Effect.mapError(asAnalysisError("Could not read the documentation examples"))
);
