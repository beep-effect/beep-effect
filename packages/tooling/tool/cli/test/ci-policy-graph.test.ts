import { PolicyWorkspace } from "@beep/repo-cli/commands/Ci/PolicyFingerprintGraph.schemas";
import { makePolicyGraph, moduleSyntax, resolvePackageSubpath } from "@beep/repo-cli/test/Lint";
import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Order from "effect/Order";
import * as R from "effect/Record";

const workspaces = [
  PolicyWorkspace.make({
    name: "@beep/app",
    directory: "packages/app",
    exports: undefined,
    imports: { "#internal/*": "./src/internal/*.ts" },
  }),
  PolicyWorkspace.make({
    name: "@beep/library",
    directory: "packages/library",
    exports: { ".": "./src/index.ts" },
    imports: undefined,
  }),
];

const graphOver = (files: Readonly<Record<string, string>>) =>
  makePolicyGraph({
    tree: { files: () => Effect.succeed([]), read: (file) => Effect.succeed(R.get(files, file)) },
    workspaces,
  });

const ENTRY = "packages/app/src/bin.ts";

describe("CI binary import graph", () => {
  it("reads runtime edges from source text and flags a computed dynamic import", () => {
    const syntax = moduleSyntax(
      ENTRY,
      A.join(
        [
          'import type { T } from "./types.ts";',
          'import { type U, value } from "./value.ts";',
          'import "./side-effect.ts";',
          'export type { V } from "./v.ts";',
          'export * from "./barrel.ts";',
          'const lazy = () => import("./Lazy.ts");',
        ],
        "\n"
      )
    );
    expect(A.map(syntax.edges, (edge) => edge.specifier)).toEqual([
      "./value.ts",
      "./side-effect.ts",
      "./barrel.ts",
      "./Lazy.ts",
    ]);
    expect(syntax.opaqueDynamicImport).toBe(false);
    expect(moduleSyntax("a.ts", "const load = (name: string) => import(name);").opaqueDynamicImport).toBe(true);
  });

  it("resolves exports subpaths with wildcards and runtime conditions", () => {
    assertSome(resolvePackageSubpath({ ".": "./src/index.ts" }, "."), "./src/index.ts");
    assertSome(resolvePackageSubpath({ "./*": "./src/*.ts" }, "./A/B"), "./src/A/B.ts");
    assertSome(
      resolvePackageSubpath({ "./*": "./src/*.ts", "./internal/*": "./src/internal/*.ts" }, "./internal/x"),
      "./src/internal/x.ts"
    );
    assertSome(resolvePackageSubpath({ ".": { types: "./a.d.ts", import: "./src/a.ts" } }, "."), "./src/a.ts");
    assertSome(resolvePackageSubpath("./src/index.ts", "."), "./src/index.ts");
    assertNone(resolvePackageSubpath("./src/index.ts", "./sub"));
    assertNone(resolvePackageSubpath({ "./hidden": null }, "./hidden"));
  });

  it.effect("follows aliases, workspace exports, compiled extensions and directory indexes", () =>
    Effect.gen(function* () {
      const closure = yield* graphOver({
        [ENTRY]: A.join(
          [
            'import "#internal/alias";',
            'import "@beep/library";',
            'import "./compiled.js";',
            'import "./directory";',
            'import "effect/Array";',
          ],
          "\n"
        ),
        "packages/app/src/internal/alias.ts": "",
        "packages/app/src/compiled.ts": "",
        "packages/app/src/directory/index.ts": "",
        "packages/library/src/index.ts": "",
        "packages/library/src/unreached.ts": "",
      }).moduleClosure([ENTRY]);
      expect(A.sort(A.fromIterable(closure.modules), Order.String)).toEqual([
        ENTRY,
        "packages/app/src/compiled.ts",
        "packages/app/src/directory/index.ts",
        "packages/app/src/internal/alias.ts",
        "packages/library/src/index.ts",
      ]);
      expect(A.fromIterable(closure.opaqueWorkspaces)).toEqual([]);
    })
  );

  it.effect("names the workspace that holds a computed dynamic import", () =>
    Effect.gen(function* () {
      const closure = yield* graphOver({
        [ENTRY]: 'import "@beep/library";',
        "packages/library/src/index.ts": "export const load = (name: string) => import(name);",
      }).moduleClosure([ENTRY]);
      expect(A.fromIterable(closure.opaqueWorkspaces)).toEqual(["packages/library"]);
    })
  );

  it.effect("fails on an import it cannot resolve instead of dropping the module", () =>
    Effect.gen(function* () {
      const failureOf = (files: Readonly<Record<string, string>>) =>
        graphOver(files)
          .moduleClosure([ENTRY])
          .pipe(
            Effect.flip,
            Effect.map(({ message }) => message)
          );
      const relative = yield* failureOf({ [ENTRY]: 'import "./internal/Missing.ts";' });
      expect(relative).toBe(`Cannot resolve ./internal/Missing.ts imported by ${ENTRY}`);
      const subpath = yield* failureOf({ [ENTRY]: 'import "@beep/library/hidden";' });
      expect(subpath).toBe(`Cannot resolve workspace specifier @beep/library/hidden imported by ${ENTRY}`);
      const entry = yield* failureOf({});
      expect(entry).toBe(`Reached module ${ENTRY} does not exist`);
    })
  );
});
