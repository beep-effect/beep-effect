import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { encode, fileOrderFixture, fixture, readExports, writePackageAliases } from "./support/ModelFirstFixture.ts";

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "60 seconds" })(
  "model-first ordered export targets",
  (it) => {
    for (const probe of [
      {
        name: "matching nested fallback arrays",
        source: [
          "./src/Notes.model.ts",
          [],
          [null, { browser: ["./src/Note/Note.aggregate.ts"], default: [["./src/Notes.model.ts"]] }],
        ],
        mirror: [
          "./dist/Notes.model.js",
          [],
          [null, { browser: ["./dist/Note/Note.aggregate.js"], default: [["./dist/Notes.model.js"]] }],
        ],
        matches: true,
      },
      {
        name: "changed nested fallback order",
        source: [["./src/Notes.model.ts", "./src/Note/Note.aggregate.ts"]],
        mirror: [["./dist/Note/Note.aggregate.js", "./dist/Notes.model.js"]],
        matches: false,
      },
      {
        name: "changed fallback cardinality",
        source: ["./src/Notes.model.ts", "./src/Note/Note.aggregate.ts"],
        mirror: ["./dist/Notes.model.js"],
        matches: false,
      },
      {
        name: "replaced fallback array with a scalar",
        source: ["./src/Notes.model.ts"],
        mirror: "./dist/Notes.model.js",
        matches: false,
      },
      {
        name: "reversed browser and default conditions",
        source: { browser: "./src/Notes.model.ts", default: "./src/Note/Note.aggregate.ts" },
        mirror: { default: "./dist/Note/Note.aggregate.js", browser: "./dist/Notes.model.js" },
        matches: false,
      },
      {
        name: "reversed nested conditions",
        source: {
          node: { browser: "./src/Notes.model.ts", default: "./src/Note/Note.aggregate.ts" },
          default: "./src/Notes.model.ts",
        },
        mirror: {
          node: { default: "./dist/Note/Note.aggregate.js", browser: "./dist/Notes.model.js" },
          default: "./dist/Notes.model.js",
        },
        matches: false,
      },
    ]) {
      it.effect(
        `preserves export target structure and evaluation order: ${probe.name}`,
        Effect.fnUntraced(function* () {
          const { root, write, scan } = yield* fixture();
          const file = "packages/notes/model/package.json";
          const manifest = yield* readExports(root, file);
          const published = R.map(manifest.exports, (target) =>
            S.is(S.String)(target) ? Str.replace(/\.ts$/u, ".js")(Str.replace("./src/", "./dist/")(target)) : target
          );
          const updated = yield* encode({
            name: "@beep/notes-model",
            version: "0.0.0",
            exports: { ...manifest.exports, "./Probe": probe.source },
            publishConfig: { exports: { ...published, "./Probe": probe.mirror } },
          });
          yield* write(file, updated);
          const findings = yield* scan;
          if (probe.matches) expect(findings).toEqual([]);
          else expect(A.some(findings, (entry) => entry.detail === "publish mirror differs at ./Probe")).toBe(true);
        })
      );
    }

    it.effect(
      "ignores harmless top-level subpath map reordering",
      Effect.fnUntraced(function* () {
        const { root, write, scan } = yield* fixture();
        const file = "packages/notes/model/package.json";
        const manifest = yield* readExports(root, file);
        const published = R.map(manifest.exports, (target) =>
          S.is(S.String)(target) ? Str.replace(/\.ts$/u, ".js")(Str.replace("./src/", "./dist/")(target)) : target
        );
        const reversed = R.fromEntries(A.reverse(R.toEntries(published)));
        expect(R.keys(reversed)).not.toEqual(R.keys(manifest.exports));
        const updated = yield* encode({
          name: "@beep/notes-model",
          version: "0.0.0",
          exports: manifest.exports,
          publishConfig: { exports: reversed },
        });
        yield* write(file, updated);
        const findings = yield* scan;
        expect(findings).toEqual([]);
      })
    );

    it.effect(
      "follows every nested fallback array target in an allowed foundation entry",
      Effect.fnUntraced(function* () {
        const { write, workspaces, register, scan } = yield* fixture();
        workspaces.push("packages/foundation/modeling/bridge");
        const manifest = yield* encode({
          name: "@beep/bridge",
          version: "0.0.0",
          exports: { ".": ["./src/safe.ts", [{ browser: "./src/safe.ts", default: ["./src/Hidden.ts"] }]] },
        });
        yield* write("packages/foundation/modeling/bridge/package.json", manifest);
        yield* write("packages/foundation/modeling/bridge/src/safe.ts", "export {};\n");
        yield* write("packages/foundation/modeling/bridge/src/Hidden.ts", 'import "node:fs";\n');
        yield* write("packages/notes/model/src/Notes.model.ts", 'import "@beep/bridge";\n');
        yield* register();
        const findings = yield* scan;
        expect(A.some(findings, (entry) => Str.includes("imports forbidden node:fs")(entry.detail))).toBe(true);
      })
    );

    it.effect(
      "enforces root purity on every nested fallback target",
      Effect.fnUntraced(function* () {
        const { root, write, scan } = yield* fixture();
        const file = "packages/notes/model/package.json";
        const manifest = yield* readExports(root, file);
        const updated = yield* encode({
          name: "@beep/notes-model",
          version: "0.0.0",
          exports: { ...manifest.exports, ".": ["./src/index.ts", ["./src/Notes.model.ts"]] },
        });
        yield* write(file, updated);
        yield* write("packages/notes/model/src/index.ts", 'export * from "./Notes.model.ts";\n');
        const findings = yield* scan;
        expect(
          A.some(
            findings,
            (entry) =>
              entry.file === "packages/notes/model/src/Notes.model.ts" &&
              entry.detail === "root entry must contain only re-exports"
          )
        ).toBe(true);
      })
    );
  }
);

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "60 seconds" })(
  "model-first export condition keys",
  (it) => {
    const shapes: R.ReadonlyRecord<string, (key: string, target: string) => unknown> = {
      root: (key, target) => ({ [key]: target }),
      subpath: (key, target) => ({ [key]: target }),
      nested: (key, target) => ({ require: { [key]: target } }),
      array: (key, target) => [{ [key]: target }],
    };
    for (const [shape, condition] of R.toEntries(shapes)) {
      for (const key of ["0", "1", "42", "4294967294", "4294967295", "01", "-0", "+1", "1.0", "1e0"]) {
        for (const side of ["both", "mirror"]) {
          it.effect(
            `validates ${key} in ${side} ${shape} conditions`,
            Effect.fnUntraced(function* () {
              const { root, write, scan } = yield* fixture();
              const file = "packages/notes/model/package.json";
              const manifest = yield* readExports(root, file);
              const sourceBase = { ...manifest.exports, ".": "./src/index.ts" };
              const mirrorBase = R.map(sourceBase, (target) =>
                S.is(S.String)(target) ? Str.replace(/\.ts$/u, ".js")(Str.replace("./src/", "./dist/")(target)) : target
              );
              const entry = shape === "root" ? "." : "./Notes.model";
              const sourceTarget = shape === "root" ? "./src/index.ts" : "./src/Notes.model.ts";
              const mirrorTarget = shape === "root" ? "./dist/index.js" : "./dist/Notes.model.js";
              const sourceKey = side === "mirror" ? "default" : key;
              const mirrorKey = key;
              yield* write("packages/notes/model/src/index.ts", 'export * from "./Notes.model.ts";\n');
              const encodedValue = yield* encode({
                name: "@beep/notes-model",
                version: "0.0.0",
                exports: { ...sourceBase, [entry]: condition(sourceKey, sourceTarget) },
                publishConfig: { exports: { ...mirrorBase, [entry]: condition(mirrorKey, mirrorTarget) } },
              });
              yield* write(file, encodedValue);
              const findings = yield* scan;
              const invalid = A.contains(["0", "1", "42", "4294967294"], key);
              const detail = side === "mirror" ? "invalid publish export" : "invalid export";
              expect(A.some(findings, (entry) => Str.includes(detail)(entry.detail))).toBe(invalid);
              if (!invalid && side === "both") expect(findings).toEqual([]);
            })
          );
        }
      }
    }
    it.effect(
      "allows a literal numeric export subpath",
      Effect.fnUntraced(function* () {
        const { root, write, scan } = yield* fixture();
        const file = "packages/notes/model/package.json";
        const manifest = yield* readExports(root, file);
        const mirror = R.map(manifest.exports, (target) =>
          S.is(S.String)(target) ? Str.replace(/\.ts$/u, ".js")(Str.replace("./src/", "./dist/")(target)) : target
        );
        const encodedValue = yield* encode({
          name: "@beep/notes-model",
          version: "0.0.0",
          exports: { ...manifest.exports, "./0": "./src/Notes.model.ts" },
          publishConfig: { exports: { ...mirror, "./0": "./dist/Notes.model.js" } },
        });
        yield* write(file, encodedValue);
        const findings = yield* scan;
        expect(findings).toEqual([]);
      })
    );
  }
);

it.layer(Layer.mergeAll(MemoryFileSystem.layer, Path.layer), { timeout: "60 seconds" })(
  "model-first literal repeated wildcard targets",
  (it) => {
    for (const form of ["workspace", "alias"]) {
      for (const middle of ["Note", "$&", "$`", "$'", "$$"]) {
        for (const forbidden of [false, true]) {
          it.effect(
            `resolves every literal ${form} wildcard for ${middle} with forbidden=${forbidden}`,
            Effect.fnUntraced(function* () {
              const exports =
                form === "workspace" ? { "./*": [{ default: ["./src/*/*.ts"] }] } : { ".": "./src/index.ts" };
              const { root, write, scan } = yield* fileOrderFixture(
                {
                  [`${middle}/${middle}.ts`]: forbidden ? 'export * from "./Blocked.ts";\n' : "export {};\n",
                  [`${middle}/Blocked.ts`]: 'import "node:fs";\n',
                },
                `#route/${middle}`,
                exports
              );
              if (form === "workspace") {
                const literal = yield* encode(`@beep/file-order/${middle}`);
                yield* write("packages/notes/model/src/Notes.model.ts", `import ${literal};\n`);
              } else
                yield* writePackageAliases(root, "packages/foundation/modeling/file-order", {
                  "#route/*": [{ default: ["./src/*/*.ts"] }],
                });
              const findings = yield* scan;
              if (forbidden)
                expect(A.some(findings, (entry) => Str.includes("forbidden node:fs")(entry.detail))).toBe(true);
              else expect(findings).toEqual([]);
            })
          );
        }
      }
      it.effect(
        `keeps an exact ${form} key ahead of the repeated-wildcard target`,
        Effect.fnUntraced(function* () {
          const exports =
            form === "workspace" ? { "./Exact": "./src/Exact.ts", "./*": "./src/*/*.ts" } : { ".": "./src/index.ts" };
          const { root, write, scan } = yield* fileOrderFixture(
            { "Exact.ts": "export {};\n", "Exact/Exact.ts": 'import "node:fs";\n' },
            "#route/Exact",
            exports
          );
          if (form === "workspace")
            yield* write("packages/notes/model/src/Notes.model.ts", 'import "@beep/file-order/Exact";\n');
          else
            yield* writePackageAliases(root, "packages/foundation/modeling/file-order", {
              "#route/Exact": "./src/Exact.ts",
              "#route/*": "./src/*/*.ts",
            });
          const findings = yield* scan;
          expect(findings).toEqual([]);
        })
      );
    }
  }
);
