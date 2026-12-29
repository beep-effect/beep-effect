/**
 * Deterministic file generation planning/execution service.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { DomainError } from "@beep/repo-utils";
import { LiteralKit, normalizePath, SchemaUtils } from "@beep/schema";
import { A, Str, thunkFalse } from "@beep/utils";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Eq from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import { dual, flow, pipe } from "effect/Function";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Struct from "effect/Struct";

const $I = $RepoCliId.create("commands/CreatePackage/FileGenerationPlanService");
const relativePlanPathSegments = flow(normalizePath, Str.split("/"), A.filter(Str.isNonEmpty));
const isTraversalPathSegment = P.or(Eq.equals("."), Eq.equals(".."));
const isNonEmptyRelativePlanPath = P.every<string>([Str.isNonEmpty, P.not(Str.startsWith("/"))]);
const hasSafeRelativePlanPathSegments: P.Predicate<ReadonlyArray<string>> = P.every([
  A.isReadonlyArrayNonEmpty,
  A.every(P.not(isTraversalPathSegment)),
]);

const isSafeRelativePlanPath = flow(
  normalizePath,
  O.liftPredicate(isNonEmptyRelativePlanPath),
  O.map(relativePlanPathSegments),
  O.filter(hasSafeRelativePlanPathSegments),
  O.isSome
);

const RelativePlanPathChecks = S.makeFilterGroup(
  [
    S.isNonEmpty(
      $I.annote("RelativePlanPathNonEmptyCheck", {
        title: "Relative plan path non-empty",
        description: "Create-package plan paths must not be empty.",
        message: "Create-package plan paths must not be empty.",
      })
    ),
    S.makeFilter(
      (value: string) => !Str.startsWith("/")(value),
      $I.annote("RelativePlanPathNotAbsoluteCheck", {
        title: "Relative plan path not absolute",
        description: "Create-package plan paths must stay relative to the output directory.",
        message: "Create-package plan paths must stay relative to the output directory.",
      })
    ),
    S.makeFilter(
      isSafeRelativePlanPath,
      $I.annote("RelativePlanPathTraversalCheck", {
        title: "Relative plan path traversal-safe",
        description: "Create-package plan paths must not contain traversal segments.",
        message: "Create-package plan paths must not contain '.' or '..' segments.",
      })
    ),
  ],
  $I.annote("RelativePlanPathChecks", {
    title: "Relative plan path",
    description: "Validated relative path used by create-package plan entries.",
  })
);

const RelativePlanPath = S.String.check(RelativePlanPathChecks).pipe(
  $I.annoteSchema("RelativePlanPath", {
    description: "Validated output-relative path used by create-package plan entries.",
  })
);

/**
 * **Example** (Validate PlannedFile candidate)
 *
 * ```ts
 * import { PlannedFile } from "./FileGenerationPlanService.ts"
 * import * as S from "effect/Schema"
 *
 * const candidate = { content: "export {}\n", path: "packages/example/src/index.ts" }
 * console.log(S.is(PlannedFile)(candidate)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PlannedFile extends S.Opaque<PlannedFile, { readonly brand: unique symbol }>()(
  S.Struct({
    relativePath: RelativePlanPath,
    content: S.String,
  }).pipe(
    $I.annoteSchema("PlannedFile", {
      description: "A file write operation.",
    })
  )
) {}

/**
 * **Example** (Validate plan input payload)
 *
 * ```ts
 * import { FileGenerationPlanInput } from "./FileGenerationPlanService.ts"
 * import * as S from "effect/Schema"
 *
 * const candidate = { packageName: "@beep/example", packagePath: "packages/example", templateDir: "templates/package" }
 * console.log(S.is(FileGenerationPlanInput)(candidate)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class FileGenerationPlanInput extends S.Opaque<FileGenerationPlanInput, { readonly brand: unique symbol }>()(
  S.Struct({
    outputDir: S.String,
    directories: S.Array(RelativePlanPath),
    files: S.Array(PlannedFile),
  }).pipe(
    $I.annoteSchema("FileGenerationPlanInput", {
      description: "Input payload used to create a generation plan.",
    })
  )
) {}

/**
 * **Example** (Check mkdir action kind)
 *
 * ```ts
 * import { GenerationActionKind } from "./FileGenerationPlanService.ts"
 * import * as S from "effect/Schema"
 *
 * const value = "mkdir"
 * console.log(S.is(GenerationActionKind)(value)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const GenerationActionKind = LiteralKit(["mkdir", "write-file"]).pipe(
  $I.annoteSchema("GenerationActionKind", {
    description: "Planned action kinds for deterministic generation.",
  })
);
/**
 * @category models
 * @since 0.0.0
 */
export type GenerationActionKind = typeof GenerationActionKind.Type;

class GenerationActionMkdir extends S.Opaque<GenerationActionMkdir, { readonly brand: unique symbol }>()(
  S.Struct({
    kind: S.tag("mkdir"),
    relativePath: RelativePlanPath,
  }).pipe(
    $I.annoteSchema("GenerationActionMkdir", {
      description: "Directory creation action.",
    })
  )
) {}

class GenerationActionWriteFile extends S.Opaque<GenerationActionWriteFile, { readonly brand: unique symbol }>()(
  S.Struct({
    kind: S.tag("write-file"),
    relativePath: RelativePlanPath,
    content: S.String,
  }).pipe(
    $I.annoteSchema("GenerationActionWriteFile", {
      description: "File write action.",
    })
  )
) {}

/**
 * **Example** (Validate generation action value)
 *
 * ```ts
 * import { GenerationAction } from "./FileGenerationPlanService.ts"
 * import * as S from "effect/Schema"
 *
 * const value = "mkdir"
 * console.log(S.is(GenerationAction)(value)) // true
 * ```
 *
 * @returns Tagged union schema keyed by `kind`.
 * @category models
 * @since 0.0.0
 */
export const GenerationAction = S.Union([GenerationActionMkdir, GenerationActionWriteFile]).pipe(
  $I.annoteSchema("GenerationAction", {
    description: "Planned generation action.",
  }),
  S.toTaggedUnion("kind"),
  SchemaUtils.withStatics((schema) => ({
    toStr: flow(
      schema.match({
        mkdir: (action) => `mkdir ${action.relativePath}`,
        "write-file": (action) => `write ${action.relativePath}`,
      })
    ),
  }))
);
/**
 * @category models
 * @since 0.0.0
 */
export type GenerationAction = typeof GenerationAction.Type;

/**
 * **Example** (Validate empty generation plan)
 *
 * ```ts
 * import { FileGenerationPlan } from "./FileGenerationPlanService.ts"
 * import * as S from "effect/Schema"
 *
 * const candidate = { actions: [], outputDir: "packages/example" }
 * console.log(S.is(FileGenerationPlan)(candidate)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class FileGenerationPlan extends S.Opaque<FileGenerationPlan, { readonly brand: unique symbol }>()(
  S.Struct({
    outputDir: S.String,
    actions: S.Array(GenerationAction),
  }).pipe(
    $I.annoteSchema("FileGenerationPlan", {
      description: "Deterministic generation plan.",
    })
  )
) {}

/**
 * **Example** (Validate empty execution result)
 *
 * ```ts
 * import { FileGenerationExecutionResult } from "./FileGenerationPlanService.ts"
 * import * as S from "effect/Schema"
 *
 * const candidate = { createdDirectories: 0, writtenFiles: 0, skippedFileWrites: 0 }
 * console.log(S.is(FileGenerationExecutionResult)(candidate)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class FileGenerationExecutionResult extends S.Opaque<
  FileGenerationExecutionResult,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    createdDirectories: S.Finite,
    writtenFiles: S.Finite,
    skippedFileWrites: S.Finite,
  }).pipe(
    $I.annoteSchema("FileGenerationExecutionResult", {
      description: "Execution report for a plan run.",
    })
  )
) {}

/**
 * Service contract for deterministic generation plan orchestration.
 *
 * **Example** (Type service shape value)
 *
 * ```ts
 * import type { FileGenerationPlanServiceShape } from "./FileGenerationPlanService.ts"
 * const value = {} as FileGenerationPlanServiceShape
 * console.log(value) // example value
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type FileGenerationPlanServiceShape = {
  readonly createPlan: (input: FileGenerationPlanInput) => FileGenerationPlan;
  readonly previewPlan: (plan: FileGenerationPlan) => ReadonlyArray<string>;
  readonly executePlan: (
    plan: FileGenerationPlan
  ) => Effect.Effect<FileGenerationExecutionResult, DomainError, FileSystem.FileSystem | Path.Path>;
};

/**
 * Service tag for deterministic file-generation planning and execution.
 *
 * **Example** (Access plan service Effect)
 *
 * ```ts
 * import { FileGenerationPlanService } from "./FileGenerationPlanService.ts"
 * import * as Effect from "effect/Effect";
 * const program = Effect.service(FileGenerationPlanService)
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category ports
 * @since 0.0.0
 */
export class FileGenerationPlanService extends Context.Service<
  FileGenerationPlanService,
  FileGenerationPlanServiceShape
>()($I`FileGenerationPlanService`) {}

const toPosixPath = normalizePath;

const unique = (values: ReadonlyArray<string>): ReadonlyArray<string> => A.dedupe(values);

const byDirectoryDepthAscending: Order.Order<string> = Order.mapInput(Order.Number, flow(Str.split("/"), A.length));

const byDirectoryPathAscending: Order.Order<string> = Order.String;

const byDirectoryAscending: Order.Order<string> = Order.combine(byDirectoryDepthAscending, byDirectoryPathAscending);

const sortedDirectories = (values: ReadonlyArray<string>): ReadonlyArray<string> =>
  A.sort(values, byDirectoryAscending);

const sortedByRelativePath = <
  T extends {
    readonly relativePath: string;
  },
>(
  entries: ReadonlyArray<T>
): ReadonlyArray<T> =>
  A.sort(
    entries,
    Order.mapInput(Order.String, (entry: T) => toPosixPath(entry.relativePath))
  );

const planPathSegments = flow(toPosixPath, Str.split("/"), A.filter(Str.isNonEmpty));

const parentDirectoriesOf = flow(
  planPathSegments,
  A.dropRight(1),
  A.scan(A.empty<string>(), (currentSegments, segment) => A.append(currentSegments, segment)),
  A.drop(1),
  A.map(A.join("/"))
);

const parentDirectoriesForEntries = <
  T extends {
    readonly relativePath: string;
  },
>(
  entries: ReadonlyArray<T>
): ReadonlyArray<string> => A.flatMap(entries, flow(Struct.get("relativePath"), parentDirectoriesOf));

const failDomainMessage = (message: string): Effect.Effect<never, DomainError> =>
  Effect.fail(DomainError.newMessage(message));

const mapFsError = (message: string) => Effect.mapError(DomainError.newCause(message));

const failWhen: {
  (condition: boolean, effect: Effect.Effect<never, DomainError>): Effect.Effect<void, DomainError>;
  (effect: Effect.Effect<never, DomainError>): (condition: boolean) => Effect.Effect<void, DomainError>;
} = dual(
  2,
  (condition: boolean, effect: Effect.Effect<never, DomainError>): Effect.Effect<void, DomainError> =>
    effect.pipe(Effect.when(Effect.succeed(condition)), Effect.asVoid)
);

const isEscapingResolvedPath = (path: Path.Path): P.Predicate<string> =>
  P.some([path.isAbsolute, Eq.equals(".."), Str.startsWith("../")]);

const ensureResolvedPathContained: {
  (relativePath: string, path: Path.Path, message: string): Effect.Effect<void, DomainError>;
  (path: Path.Path, message: string): (relativePath: string) => Effect.Effect<void, DomainError>;
} = dual(
  3,
  (relativePath: string, path: Path.Path, message: string): Effect.Effect<void, DomainError> =>
    pipe(
      relativePath,
      O.liftPredicate(P.not(isEscapingResolvedPath(path))),
      O.isNone,
      failWhen(failDomainMessage(message))
    )
);

const ensureCanonicalAncestor = (
  ancestor: {
    readonly canonicalPath: string;
    readonly existingPath: string;
  },
  message: string
): Effect.Effect<void, DomainError> =>
  pipe(
    ancestor,
    O.liftPredicate(({ canonicalPath, existingPath }) => Str.equivalence(existingPath, canonicalPath)),
    O.isNone,
    failWhen(failDomainMessage(`${message}: "${ancestor.existingPath}" -> "${ancestor.canonicalPath}"`))
  );

const resolveExistingAncestor = Effect.fn(function* (absolutePath: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  let candidate = absolutePath;

  while (true) {
    const exists = yield* fs.exists(candidate).pipe(mapFsError(`Failed to inspect path "${candidate}"`));

    if (exists) {
      const canonicalPath = yield* fs.realPath(candidate).pipe(mapFsError(`Failed to resolve path "${candidate}"`));

      return {
        canonicalPath,
        existingPath: candidate,
      };
    }

    const parent = path.dirname(candidate);
    if (parent === candidate) {
      return yield* failDomainMessage(`Failed to find an existing ancestor for "${absolutePath}"`);
    }
    candidate = parent;
  }
});

const resolveContainedPath: {
  (rootDir: string, relativePath: string): Effect.Effect<string, DomainError, FileSystem.FileSystem | Path.Path>;
  (relativePath: string): (rootDir: string) => Effect.Effect<string, DomainError, FileSystem.FileSystem | Path.Path>;
} = dual(
  2,
  Effect.fn("resolveContainedPath")(function* (
    rootDir: string,
    relativePath: string
  ): Effect.fn.Return<string, DomainError, FileSystem.FileSystem | Path.Path> {
    const path = yield* Path.Path;
    const resolvedRoot = path.resolve(rootDir);
    const resolvedPath = path.resolve(resolvedRoot, relativePath);
    const relativeFromRoot = normalizePath(path.relative(resolvedRoot, resolvedPath));

    yield* pipe(
      relativeFromRoot,
      ensureResolvedPathContained(path, `Generation action escapes output directory: "${relativePath}"`)
    );

    const rootAncestor = yield* resolveExistingAncestor(resolvedRoot);
    yield* ensureCanonicalAncestor(rootAncestor, "Generation output directory uses a symlinked ancestor");

    const pathAncestor = yield* resolveExistingAncestor(resolvedPath);
    yield* ensureCanonicalAncestor(pathAncestor, "Generation action resolves through a symlinked ancestor");

    return resolvedPath;
  })
);

/**
 * Construct the default generation plan service implementation.
 *
 * **Example** (Create default plan service)
 *
 * ```ts
 * import { createFileGenerationPlanService } from "./FileGenerationPlanService.ts"
 *
 * const service = createFileGenerationPlanService()
 * console.log("createPlan" in service) // true
 * ```
 *
 * @returns Deterministic plan preview and execution helpers.
 * @category models
 * @since 0.0.0
 */
export const createFileGenerationPlanService = (): FileGenerationPlanServiceShape => {
  const createPlan: FileGenerationPlanServiceShape["createPlan"] = (input) => {
    const directoryCandidates = pipe(
      A.make(A.map(input.directories, toPosixPath), parentDirectoriesForEntries(input.files)),
      A.flatten,
      unique,
      A.filter(Str.isNonEmpty)
    );

    const mkdirActions = pipe(
      directoryCandidates,
      sortedDirectories,
      A.map((relativePath) => GenerationAction.cases.mkdir.make({ relativePath }))
    );

    const writeActions = pipe(
      input.files,
      sortedByRelativePath,
      A.map((file) =>
        GenerationAction.cases["write-file"].make({
          relativePath: toPosixPath(file.relativePath),
          content: file.content,
        })
      )
    );

    const actions: ReadonlyArray<GenerationAction> = pipe(mkdirActions, A.appendAll(writeActions));

    return FileGenerationPlan.make({
      outputDir: input.outputDir,
      actions,
    });
  };

  const previewPlan: FileGenerationPlanServiceShape["previewPlan"] = (plan) =>
    A.map(plan.actions, GenerationAction.toStr);

  const executePlan: FileGenerationPlanServiceShape["executePlan"] = Effect.fn(function* (plan) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    const ensureDirectoryFor = Effect.fn("ensureDirectoryFor")(function* (absolutePath: string) {
      const parentDir = path.dirname(absolutePath);
      yield* pipe(
        fs.makeDirectory(parentDir, { recursive: true }),
        mapFsError(`Failed to create directory "${parentDir}"`)
      );
    });

    const pathExists = Effect.fn("pathExists")(function* (absolutePath: string) {
      return yield* fs.exists(absolutePath).pipe(Effect.orElseSucceed(thunkFalse));
    });

    const readIfExists = Effect.fn("readIfExists")(function* (absolutePath: string) {
      return yield* pipe(
        absolutePath,
        fs.readFileString,
        Effect.asSome,
        Effect.orElseSucceed(O.none<string>),
        Effect.when(pathExists(absolutePath)),
        Effect.map(O.flatten)
      );
    });

    const counterRefs = yield* Effect.all(
      {
        createdDirectories: Ref.make(0),
        writtenFiles: Ref.make(0),
        skippedFileWrites: Ref.make(0),
      },
      { concurrency: 1 }
    );

    const incrementCounter = Ref.update(Num.increment);
    const countCreatedDirectory = incrementCounter(counterRefs.createdDirectories);
    const countWrittenFile = incrementCounter(counterRefs.writtenFiles);
    const countSkippedFileWrite = incrementCounter(counterRefs.skippedFileWrites);

    const createDirectory = (absolutePath: string) =>
      fs
        .makeDirectory(absolutePath, { recursive: true })
        .pipe(mapFsError(`Failed to create directory "${absolutePath}"`), Effect.tap(countCreatedDirectory));

    const writeFile = (absolutePath: string, content: string) =>
      fs
        .writeFileString(absolutePath, content)
        .pipe(mapFsError(`Failed to write file "${absolutePath}"`), Effect.tap(countWrittenFile));

    const writeFileIfChanged = (absolutePath: string, content: string) =>
      ensureDirectoryFor(absolutePath).pipe(
        Effect.andThen(() => readIfExists(absolutePath)),
        Effect.andThen(
          flow(
            O.filter(Str.equivalence(content)),
            O.map(() => countSkippedFileWrite),
            O.getOrElse(() => writeFile(absolutePath, content))
          )
        )
      );

    const runAction: {
      (absolutePath: string, action: GenerationAction): Effect.Effect<void, DomainError>;
      (action: GenerationAction): (absolutePath: string) => Effect.Effect<void, DomainError>;
    } = dual(2, (absolutePath: string, action: GenerationAction) =>
      GenerationAction.match(action, {
        mkdir: () => createDirectory(absolutePath),
        "write-file": (writeAction) => writeFileIfChanged(absolutePath, writeAction.content),
      })
    );

    yield* Effect.forEach(
      plan.actions,
      (action) =>
        pipe(
          resolveContainedPath(plan.outputDir, action.relativePath),
          Effect.andThen((absolutePath: string) => runAction(absolutePath, action))
        ),
      { concurrency: 1, discard: true }
    );

    const all2 = yield* Effect.all(
      {
        createdDirectories: Ref.get(counterRefs.createdDirectories),
        writtenFiles: Ref.get(counterRefs.writtenFiles),
        skippedFileWrites: Ref.get(counterRefs.skippedFileWrites),
      },
      { concurrency: 1 }
    );
    return FileGenerationExecutionResult.make(all2);
  });

  return {
    createPlan,
    previewPlan,
    executePlan,
  };
};
