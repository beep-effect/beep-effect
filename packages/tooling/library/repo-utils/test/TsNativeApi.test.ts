import * as NodeURL from "node:url";
import {
  TsNativeApi,
  TsNativeBinaryNotFound,
  TsNativeConfig,
  TsNativeFileNotInProgram,
  TsNativeProtocolFailure,
} from "@beep/repo-utils/TsNativeApi";
import { NodeServices } from "@effect/platform-node";
import { describe, expect, it, vi } from "@effect/vitest";
import { isImportDeclaration, isStringLiteral } from "@typescript/native/ast";
import { API, DiagnosticCategory, Program } from "@typescript/native/sync";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Scope from "effect/Scope";
import type { Node } from "@typescript/native/ast";
import type { Diagnostic } from "@typescript/native/sync";

const fixture = NodeURL.fileURLToPath(new URL("./fixtures/ts-native/", import.meta.url));
const layer = TsNativeApi.layer(TsNativeConfig.make({ cwd: fixture, tsconfig: "tsconfig.json" })).pipe(
  Layer.provide(NodeServices.layer)
);
const severityDiagnostics: ReadonlyArray<Diagnostic> = [
  { category: DiagnosticCategory.Warning, code: 1, pos: 0, end: 1, text: "warning" },
  { category: DiagnosticCategory.Suggestion, code: 2, pos: 0, end: 1, text: "suggestion" },
  { category: DiagnosticCategory.Message, code: 3, pos: 0, end: 1, text: "message" },
];
const apiGetters: { readonly close: unknown } = API.prototype;
const readClose = Reflect.getOwnPropertyDescriptor(API.prototype, "close")?.get;
const programGetters: { readonly getSemanticDiagnostics: unknown } = Program.prototype;
const walk = (node: Node): ReadonlyArray<string> => {
  const imports: Array<string> = [];
  const visit = (node: Node): void => {
    if (isImportDeclaration(node) && isStringLiteral(node.moduleSpecifier)) imports.push(node.moduleSpecifier.text);
    node.forEachChild(visit);
  };
  visit(node);
  return imports;
};

describe("TsNativeApi", () => {
  it.layer(NodeServices.layer, { timeout: "30 seconds" })((it) => {
    it.effect(
      "maps executable resolver spawn failure to a binary error",
      Effect.fnUntraced(function* () {
        const spawnFailure = PlatformError.systemError({
          _tag: "NotFound",
          module: "ChildProcess",
          method: "spawn",
        });
        const unavailable = TsNativeApi.layer(TsNativeConfig.make({ cwd: fixture, tsconfig: "tsconfig.json" })).pipe(
          Layer.provide(
            Layer.succeed(
              ChildProcessSpawner.ChildProcessSpawner,
              ChildProcessSpawner.make((command) => {
                expect(ChildProcess.isStandardCommand(command)).toBe(true);
                if (ChildProcess.isStandardCommand(command)) {
                  expect(command.command).toBe(process.execPath);
                  expect(command.args).toContain("get-exe-path");
                  expect(command.options.cwd).toBe(fixture);
                }
                return Effect.fail(spawnFailure);
              })
            )
          ),
          Layer.provide(NodeServices.layer)
        );
        const error = yield* Layer.build(unavailable).pipe(Effect.flip);
        expect(error).toBeInstanceOf(TsNativeBinaryNotFound);
      })
    );

    it.layer(layer, { timeout: "30 seconds" })((it) => {
      it.effect("preserves warning, suggestion, and message diagnostic severities", () =>
        Effect.gen(function* () {
          const diagnostics = yield* Effect.acquireRelease(
            Effect.sync(() =>
              vi.spyOn(programGetters, "getSemanticDiagnostics", "get").mockReturnValue(() => severityDiagnostics)
            ),
            (spy) => Effect.sync(() => spy.mockRestore())
          );
          const api = yield* TsNativeApi;
          const actual = yield* api.diagnostics();
          expect(A.map(actual, (diagnostic) => diagnostic.category)).toEqual(["warning", "suggestion", "message"]);
          expect(diagnostics).toHaveBeenCalledTimes(1);
        })
      );

      it.effect(
        "loads a fixture program and walks native AST nodes",
        Effect.fnUntraced(function* () {
          const api = yield* TsNativeApi;
          const program = yield* api.program();
          expect(program.getSourceFileNames()).toContain(`${fixture}input.ts`);
          const source = yield* api.sourceFile("input.ts");
          expect(walk(source)).toEqual(["fixture-module"]);
          const diagnostics = yield* api.diagnostics();
          expect(A.some(diagnostics, (diagnostic) => diagnostic.code === 2307)).toBe(true);
        })
      );

      it.effect(
        "parses virtual sources and preserves an earlier snapshot",
        Effect.fnUntraced(function* () {
          const api = yield* TsNativeApi;
          const first = yield* api.parseSource("control.ts", 'import { a } from "first";');
          const second = yield* api.parseSource("control.ts", 'import { b } from "second";');
          expect(walk(first)).toEqual(["first"]);
          expect(walk(second)).toEqual(["second"]);
        })
      );

      it.effect(
        "fails with a typed error when a file cannot be loaded",
        Effect.fnUntraced(function* () {
          const api = yield* TsNativeApi;
          const error = yield* api.sourceFile("missing.ts").pipe(Effect.flip);
          expect(error).toBeInstanceOf(TsNativeFileNotInProgram);
        })
      );
      it.effect(
        "maps project lookup failure to a protocol error",
        Effect.fnUntraced(function* () {
          const api = yield* TsNativeApi;
          const error = yield* api.program("missing.json").pipe(Effect.flip);
          expect(error).toBeInstanceOf(TsNativeProtocolFailure);
        })
      );
    });
    it.effect(
      "finds included files and follows a linked package on disk",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* Effect.flatMap(fs.makeTempDirectoryScoped(), fs.realPath);
        const linked = path.join(root, "linked");
        const project = path.join(root, "project");
        yield* fs.makeDirectory(linked);
        yield* fs.makeDirectory(path.join(project, "node_modules"), { recursive: true });
        yield* fs.writeFileString(path.join(linked, "package.json"), '{ "name": "linked", "types": "index.d.ts" }');
        yield* fs.writeFileString(path.join(linked, "index.d.ts"), "export declare const value: number;");
        yield* fs.symlink(linked, path.join(project, "node_modules", "linked"));
        yield* fs.writeFileString(
          path.join(project, "tsconfig.json"),
          '{ "compilerOptions": { "module": "esnext", "moduleResolution": "bundler", "noEmit": true, "types": [] } }'
        );
        yield* fs.writeFileString(
          path.join(project, "input.ts"),
          'import { value } from "linked";\nexport const text: string = value;'
        );
        const context = yield* Layer.build(
          TsNativeApi.layer(TsNativeConfig.make({ cwd: fixture, tsconfig: path.join(project, "tsconfig.json") }))
        );
        const api = Context.get(context, TsNativeApi);
        const program = yield* api.program();
        const names = program.getSourceFileNames();
        expect(names).toContain(path.join(project, "input.ts"));
        expect(names).toContain(path.join(linked, "index.d.ts"));
        const diagnostics = yield* api.diagnostics();
        expect(A.map(diagnostics, (diagnostic) => diagnostic.code)).toEqual([2322]);
      })
    );
    it.effect(
      "reports a missing executable before starting a native process",
      Effect.fnUntraced(function* () {
        const unavailable = TsNativeApi.layer(
          TsNativeConfig.make({ cwd: fixture, tsconfig: "tsconfig.json", executable: O.some("missing-compiler") })
        ).pipe(Layer.provide(NodeServices.layer));
        const error = yield* Layer.build(unavailable).pipe(Effect.flip);
        expect(error).toBeInstanceOf(TsNativeBinaryNotFound);
      })
    );

    it.effect(
      "closes one API process after multiple scoped operations",
      Effect.fnUntraced(function* () {
        const close = vi.fn();
        yield* Effect.acquireRelease(
          Effect.sync(() =>
            vi.spyOn(apiGetters, "close", "get").mockImplementation(function (this: API) {
              const closeProcess = readClose?.call(this);
              return () => {
                close();
                return closeProcess?.();
              };
            })
          ),
          (spy) => Effect.sync(() => spy.mockRestore())
        );
        const scope = yield* Effect.acquireRelease(Scope.make(), (scope) => Scope.close(scope, Exit.void));
        const context = yield* Layer.buildWithScope(Layer.fresh(layer), scope);
        const api = Context.get(context, TsNativeApi);
        yield* api.program().pipe(Effect.provideService(Scope.Scope, scope));
        yield* api.sourceFile("input.ts").pipe(Effect.provideService(Scope.Scope, scope));
        yield* api.parseSource("scoped.ts", "export const value = 1;").pipe(Effect.provideService(Scope.Scope, scope));
        expect(close).not.toHaveBeenCalled();
        yield* Scope.close(scope, Exit.void);
        expect(close).toHaveBeenCalledTimes(1);
      })
    );
  });
});
