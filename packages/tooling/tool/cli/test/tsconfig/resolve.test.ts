import { Tsconfig } from "@beep/repo-cli/commands/Gate/Tsconfig";
import { assert, layer } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import { fixtureLayer } from "./fixtures.ts";

layer(
  fixtureLayer({
    "/p/node_modules/preset/package.json": '{"tsconfig":"./base.json"}',
    "/p/node_modules/preset/base.json":
      '{"compilerOptions":{"rootDir":"src","target":"ESNext","paths":{"alias":["${configDir}/src"]}},"include":["src","/absolute","${configDir}/test"],"references":[{"path":"ignored"}]}',
    "/p/base.json":
      '{"extends":"preset","compilerOptions":{"target":"ES2024","typeRoots":["types"],"outDir":"${configDir}/build"}}',
    "/p/app/tsconfig.json": '{"extends":["preset","../base"],"compilerOptions":{"strict":true},"files":[]}',
    "/p/shared/base.json": '{"include":["src"],"files":["base.ts"],"exclude":["generated"]}',
    "/p/apps/web/base.json": '{"extends":"../../shared/base.json"}',
    "/p/apps/tsconfig.json": '{"extends":"./web/base.json","files":[]}',
    "/p/empty.json": '{"extends":""}',
  })
)("Project inheritance", (it) => {
  it.effect("folds shared package bases in order, anchors paths to their owner and keeps references local", () =>
    Effect.gen(function* () {
      const config = yield* Tsconfig.resolve("/p/app/tsconfig.json");
      assert.deepStrictEqual(config.compilerOptions, {
        rootDir: "/p/node_modules/preset/src",
        target: "es2024",
        paths: { alias: ["/p/app/src"] },
        typeRoots: ["/p/types"],
        outDir: "/p/app/build",
        strict: true,
      });
      assert.deepStrictEqual(config.include, ["../node_modules/preset/src", "/absolute", "/p/app/test"]);
      assert.deepStrictEqual(config.files, []);
      assert.isUndefined(config.references);
      assert.deepStrictEqual(config.extendedPaths, [
        "/p/node_modules/preset/base.json",
        "/p/node_modules/preset/base.json",
        "/p/base.json",
        "/p/app/tsconfig.json",
      ]);
    })
  );
  it.effect("preserves each inherited glob prefix and lets an empty list override its base", () =>
    Effect.gen(function* () {
      const project = yield* Tsconfig.resolve("/p/apps/tsconfig.json");
      assert.deepStrictEqual(project.include, ["web/../../shared/src"]);
      assert.deepStrictEqual(project.exclude, ["web/../../shared/generated"]);
      assert.deepStrictEqual(project.files, []);
    })
  );
  it.effect("rejects an empty extends entry", () =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(Tsconfig.resolve("/p/empty.json"));
      assert.strictEqual(failure._tag, "InvalidBase");
    })
  );
});

layer(fixtureLayer(R.fromEntries(A.map(A.range(0, 32), (i) => [`/p/${i}.json`, `{"extends":"./${i + 1}.json"}`]))))(
  "Project depth",
  (it) => {
    it.effect("stops before reading the 33rd config", () =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(Tsconfig.resolve("/p/0.json"));
        assert.strictEqual(error._tag, "InvalidBase");
        if (error._tag === "InvalidBase") assert.strictEqual(error.file, "/p/32.json");
      })
    );
  }
);

const compilerOptions = {
  target: "ES2025",
  module: "NodeNext",
  moduleResolution: "Bundler",
  moduleDetection: "Force",
  jsx: "React-JSX",
  newLine: "LF",
  lib: ["DOM", "ESNext"],
  plugins: [{ name: "tool", custom: true }],
  maxNodeModuleJsDepth: 1,
  futureOption: "kept",
  baseUrl: ".",
  paths: { lib: ["./lib"] },
};
const encodeJsonText = S.encodeEffect(S.fromJsonString(S.Unknown));

layer(fixtureLayer({}))("Project options", (it) => {
  it.effect("normalizes option names, retains plugin data and leaves path aliases relative to baseUrl", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const text = yield* encodeJsonText({ compilerOptions });
      yield* fs.writeFileString("/options.json", `// project\n${text}`);
      const first = yield* Tsconfig.resolve("/options.json");
      assert.deepStrictEqual(first.compilerOptions, {
        ...compilerOptions,
        target: "es2025",
        module: "nodenext",
        moduleResolution: "bundler",
        moduleDetection: "force",
        jsx: "react-jsx",
        newLine: "lf",
        lib: ["dom", "esnext"],
        baseUrl: "/",
      });
      const second = yield* Tsconfig.resolve("/options.json");
      assert.deepStrictEqual(second, first);
    })
  );
});
