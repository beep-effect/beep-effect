import { testTsgoPrograms } from "@beep/repo-cli/test/Quality";
import { it } from "@beep/test-runner";
import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as S from "effect/Schema";

const FIXTURE = {
  "/repo/package.json": `{"name":"root"}`,
  "/repo/packages/outer/package.json": `{"name":"@fixture/outer","scripts":{"package-test-typecheck":"run"}}`,
  "/repo/packages/outer/tsconfig.test.json": "{}",
  "/repo/packages/outer/test/a.test.ts": "",
  "/repo/packages/outer/test/fixtures/sample.ts": "",
  "/repo/packages/outer/dist/test/a.test.ts": "",
  "/repo/packages/outer/test/inner/package.json": `{"name":"@fixture/inner"}`,
  "/repo/packages/outer/test/inner/test/b.test.ts": "",
  "/repo/packages/loose/test/c.test.ts": "",
};

const TestLayer = Layer.mergeAll(MemoryFileSystem.layerWith(FIXTURE), NodePath.layer);
const decodeConfig = S.decodeUnknownEffect(
  S.fromJsonString(
    S.Struct({
      extends: S.String,
      include: S.Array(S.String),
      compilerOptions: S.Struct({ noEmit: S.Boolean, rootDir: S.String, tsBuildInfoFile: S.String }),
    })
  )
);

describe("package test programs", () => {
  it.layer(TestLayer)((it) => {
    it.effect("groups test files under the nearest manifest and falls back to the repository root", () =>
      Effect.gen(function* () {
        const programs = yield* testTsgoPrograms.discover("/repo");
        expect(
          A.map(programs, (program) => [
            program.packageName,
            program.packageDir,
            program.tsconfigPath,
            program.files,
            program.hasTaskScript,
          ])
        ).toEqual([
          ["root", "/repo", "/repo/tsconfig.json", ["/repo/packages/loose/test/c.test.ts"], false],
          [
            "@fixture/outer",
            "/repo/packages/outer",
            "/repo/packages/outer/tsconfig.test.json",
            ["/repo/packages/outer/test/a.test.ts"],
            true,
          ],
          [
            "@fixture/inner",
            "/repo/packages/outer/test/inner",
            "/repo/packages/outer/test/inner/tsconfig.json",
            ["/repo/packages/outer/test/inner/test/b.test.ts"],
            false,
          ],
        ]);
      })
    );

    it.effect("leaves a nested package's files out of the outer package", () =>
      Effect.gen(function* () {
        const files = yield* testTsgoPrograms.collectOwnedFiles("/repo", "/repo/packages/outer");
        expect(files).toEqual(["/repo/packages/outer/test/a.test.ts"]);
      })
    );

    it.effect("writes a no-emit project over exactly the group's files", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const programs = yield* testTsgoPrograms.discover("/repo");
        const outer = yield* Effect.fromOption(A.get(programs, 1));
        yield* fs.makeDirectory("/tmp/overlay", { recursive: true });
        const target = yield* testTsgoPrograms.writeConfig("/repo", "/tmp/overlay", outer);
        expect(target).toBe(path.join("/tmp/overlay", "packages-outer.tsconfig.json"));
        const text = yield* fs.readFileString(target);
        const config = yield* decodeConfig(text);
        expect(config).toEqual({
          extends: "/repo/packages/outer/tsconfig.test.json",
          include: ["/repo/packages/outer/test/a.test.ts"],
          compilerOptions: {
            noEmit: true,
            rootDir: "/repo",
            tsBuildInfoFile: "/tmp/overlay/packages-outer.tsbuildinfo",
          },
        });
      })
    );
  });
});
