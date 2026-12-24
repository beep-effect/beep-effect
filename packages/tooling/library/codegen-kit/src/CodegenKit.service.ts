/**
 * Effect service that checks rendered TypeScript modules for drift.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $CodegenKitId } from "@beep/identity/packages";
import { A, Str } from "@beep/utils";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as N from "effect/Number";
import { CodegenDriftError, CodegenReadError } from "./CodegenKit.errors.ts";
import { DriftReport, GeneratedModule } from "./CodegenKit.models.ts";
import { makeFormatter } from "./internal/format.ts";
import type * as Path from "effect/Path";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

const readError = (message: string, cause: unknown): CodegenReadError => CodegenReadError.make({ message, cause });

const lineDifferenceCount = (left: string, right: string): number => {
  const leftLines = Str.split("\n")(left);
  const rightLines = Str.split("\n")(right);
  const sharedDifferences = pipe(
    A.zip(leftLines, rightLines),
    A.filter(([a, b]) => !Str.Equivalence(a, b)),
    A.length
  );
  const sizeDifference = A.length(leftLines) - A.length(rightLines);
  return sharedDifferences + (sizeDifference < 0 ? N.multiply(sizeDifference, -1) : sizeDifference);
};

const hasDrift = (report: DriftReport): boolean => report.status !== "clean";

const makeService = Effect.fn("CodegenKit.make")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const formatter = yield* makeFormatter();

  const drift = Effect.fn("CodegenKit.drift")(function* (module: GeneratedModule) {
    const exists = yield* fs
      .exists(module.path)
      .pipe(Effect.mapError((cause) => readError(`Could not inspect generated module ${module.path}`, cause)));
    if (!exists)
      return DriftReport.make({
        path: module.path,
        status: "missing",
        diffLines: A.length(Str.split("\n")(module.content)),
      });
    const current = yield* fs
      .readFileString(module.path)
      .pipe(Effect.mapError((cause) => readError(`Could not read generated module ${module.path}`, cause)));
    const diffLines = lineDifferenceCount(current, module.content);
    return DriftReport.make({ path: module.path, status: diffLines === 0 ? "clean" : "changed", diffLines });
  });

  const printDrift = Effect.fn("CodegenKit.printDrift")(function* (
    modules: ReadonlyArray<GeneratedModule>,
    reports: ReadonlyArray<DriftReport>
  ) {
    yield* Effect.forEach(
      A.zip(modules, reports),
      ([module, report]) =>
        hasDrift(report)
          ? formatter.unifiedDiff(module.path, module.content).pipe(Effect.flatMap(Console.error))
          : Effect.void,
      { concurrency: 1, discard: true }
    );
  });

  const checkModules = Effect.fn("CodegenKit.checkModules")(function* (modules: ReadonlyArray<GeneratedModule>) {
    const formatted = yield* Effect.forEach(
      modules,
      Effect.fn("CodegenKit.checkModule")(function* (module) {
        const content = yield* formatter.content(module.content, module.path);
        return GeneratedModule.make({ path: module.path, content });
      }),
      { concurrency: 1 }
    );
    const reports = yield* Effect.forEach(formatted, drift, { concurrency: 1 });
    if (A.some(reports, hasDrift)) {
      yield* printDrift(formatted, reports);
      return yield* CodegenDriftError.make({
        message: "Generated output drift detected; run the writing generator.",
        reports,
      });
    }
    return reports;
  });

  return { checkModules } as const;
});

/**
 * Drift checker for TypeScript modules that a package generator renders.
 *
 * **Details**
 *
 * `checkModules` checks already-rendered TypeScript with the repository's Biome
 * configuration. Formatting uses stdin and never rewrites a generated target;
 * missing and stale modules are reported together.
 *
 * **Example** (Access the service)
 *
 * ```ts
 * import { CodegenKit } from "@beep/codegen-kit"
 * import * as Effect from "effect/Effect";
 * const program = Effect.gen(function* () {
 *   const kit = yield* CodegenKit
 *   return kit
 * })
 * console.log(program)
 * ```
 *
 * **Example** (Check a pre-rendered module without writing it)
 *
 * ```ts
 * import { CodegenKit, GeneratedModule } from "@beep/codegen-kit"
 * import * as Effect from "effect/Effect"
 *
 * const check = Effect.gen(function* () {
 *   const kit = yield* CodegenKit
 *   return yield* kit.checkModules([
 *     GeneratedModule.make({ path: "src/Example.ts", content: "export const answer = 42;\n" })
 *   ])
 * })
 * console.log(Effect.isEffect(check))
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class CodegenKit extends Context.Service<CodegenKit, Effect.Success<ReturnType<typeof makeService>>>()(
  $CodegenKitId`CodegenKit`
) {
  /**
   * Builds the kit from the platform file system, path and process services.
   *
   * **Example** (Build the default layer)
   *
   * ```ts
   * import { CodegenKit } from "@beep/codegen-kit"
   *
   * console.log(CodegenKit.layer())
   * ```
   *
   * @returns A layer that provides the drift checker.
   * @category layers
   * @since 0.0.0
   */
  static readonly layer = (): Layer.Layer<
    CodegenKit,
    never,
    FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
  > => Layer.effect(CodegenKit, makeService());
}
