import shardCoverageModule from "@beep/repo-cli/commands/Ci/CiCoverage.shardProvider";
import { StepExec } from "@beep/repo-cli/test/PackageScripts";
import { CoverageRawFile } from "@beep/repo-cli/test/Quality";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { createVitest } from "vitest/node";
import { hostNodeExecutable } from "./helpers/native-node.ts";

const encode = S.encodeEffect(S.fromJsonString(S.Unknown));
const decodeReport = S.decodeUnknownEffect(S.fromJsonString(S.Record(S.String, CoverageRawFile)));
const sorted = (files: ReadonlyArray<string>) => A.sort(files, Order.String);

const unloadedNames = A.makeBy(12, (index) => `unloaded-${index}.ts`);

const fixture = Effect.fnUntraced(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repoRoot = path.resolve(import.meta.dirname, "../../../../..");
  yield* fs.makeDirectory(path.join(repoRoot, ".beep"), { recursive: true });
  const root = yield* fs.makeTempDirectoryScoped({ directory: path.join(repoRoot, ".beep"), prefix: "shard-" });
  const vitest = yield* encode(path.join(repoRoot, "node_modules/vitest/dist/index.js"));
  yield* fs.makeDirectory(path.join(root, "src"));
  const files = {
    "package.json": '{"type":"module"}',
    "vitest.config.mjs":
      'export default { test: { include: ["*.test.ts"], coverage: { enabled: true, include: ["src/**/*.ts"], reporter: ["json"] } } };',
    "src/shared.ts": "export const pick = (flag: boolean) => {\n  if (flag) return 1;\n  return 2;\n};\n",
    ...R.fromEntries(
      A.map(unloadedNames, (name): [string, string] => [
        `src/${name}`,
        "export const unloaded = (flag: boolean) => (flag ? 1 : 2);\n",
      ])
    ),
    ...R.fromEntries(
      A.map([true, false], (flag): [string, string] => [
        `${flag}.test.ts`,
        `import { expect, test } from ${vitest};\nimport { pick } from "./src/shared.ts";\ntest("picks", () => { expect(pick(${flag})).toBe(${flag ? 1 : 2}); });\n`,
      ])
    ),
  };
  yield* Effect.forEach(R.toEntries(files), ([name, text]) => fs.writeFileString(path.join(root, name), text));
  const sources = sorted(A.map(["shared.ts", ...unloadedNames], (name) => path.join(root, "src", name)));
  return { fs, path, repoRoot, root, sources };
});

const mergedHits = (reports: ReadonlyArray<Readonly<Record<string, CoverageRawFile>>>) =>
  A.reduce(
    reports,
    R.empty<string, { readonly maps: unknown; readonly hits: ReadonlyArray<number> }>(),
    (merged, report) =>
      R.union(
        merged,
        R.map(report, (file) => ({
          maps: { statementMap: file.statementMap, fnMap: file.fnMap, branchMap: file.branchMap },
          hits: [...R.values(file.s), ...R.values(file.f), ...A.flatten(R.values(file.b))],
        })),
        (left, right) => ({
          maps: left.maps,
          hits: A.zipWith(left.hits, right.hits, (first, second) => first + second),
        })
      )
  );

it.layer(NodeServices.layer, { timeout: "60 seconds" })("shard coverage provider", (it) => {
  it.effect("divides the sources no test loaded between the shards, each reported exactly once", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const untested = Effect.fnUntraced(function* (shard: string | undefined, loaded: Array<string>) {
        const context = yield* Effect.acquireRelease(
          Effect.promise(() =>
            createVitest({
              root: f.root,
              watch: false,
              ...(shard === undefined ? {} : { shard }),
              coverage: { enabled: true, provider: "v8", include: ["src/**/*.ts"], clean: false },
            })
          ),
          (value) => Effect.promise(() => value.close())
        );
        const provider = yield* Effect.promise(async () => shardCoverageModule.getProvider());
        yield* Effect.promise(async () => provider.initialize(context));
        const found: unknown = yield* Effect.promise(async () =>
          Reflect.get(provider, "getUntestedFiles").call(provider, loaded)
        );
        return yield* S.decodeUnknownEffect(S.Array(S.String))(found);
      });
      expect(sorted(yield* untested(undefined, []))).toEqual(f.sources);
      const shares = yield* Effect.forEach(["1/3", "2/3", "3/3"], (shard) => untested(shard, []), { concurrency: 1 });
      expect(A.every(shares, (share) => A.length(share) < A.length(f.sources))).toBe(true);
      expect(sorted(A.flatten(shares))).toEqual(f.sources);
      const loaded = f.path.join(f.root, "src/shared.ts");
      const others = yield* Effect.forEach(["1/3", "2/3", "3/3"], (shard) => untested(shard, [loaded]), {
        concurrency: 1,
      });
      expect(sorted(A.flatten(others))).toEqual(A.filter(f.sources, (source) => source !== loaded));
    })
  );

  it.effect("gives the same merged report as shards that each report every source", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const node = yield* hostNodeExecutable;
      const run = Effect.fnUntraced(function* (provider: ReadonlyArray<string>, name: string, shard: number) {
        const directory = `coverage-${name}-${shard}`;
        const result = yield* StepExec.runCaptured({
          command: node,
          args: [
            f.path.join(f.repoRoot, "node_modules/vitest/vitest.mjs"),
            "run",
            "--maxWorkers=1",
            ...provider,
            `--coverage.reportsDirectory=${directory}`,
            `--shard=${shard}/2`,
          ],
          cwd: f.root,
          extendEnv: true,
        });
        expect(result.exitCode, result.output).toBe(0);
        return yield* f.fs
          .readFileString(f.path.join(f.root, directory, "coverage-final.json"))
          .pipe(Effect.flatMap(decodeReport));
      });
      const shardProvider = f.path.join(
        f.repoRoot,
        "packages/tooling/tool/cli/src/commands/Ci/CiCoverage.shardProvider.ts"
      );
      const custom = ["--coverage.provider=custom", `--coverage.customProviderModule=${shardProvider}`];
      const full = yield* Effect.forEach([1, 2], (shard) => run(["--coverage.provider=v8"], "full", shard), {
        concurrency: 1,
      });
      const split = yield* Effect.forEach([1, 2], (shard) => run(custom, "split", shard), { concurrency: 1 });
      expect(A.map(full, R.size)).toEqual([13, 13]);
      expect(A.reduce(A.map(split, R.size), 0, (total, size) => total + size)).toBe(14);
      expect(A.every(split, (report) => A.some(R.keys(report), Str.endsWith("src/shared.ts")))).toBe(true);
      expect(mergedHits(split)).toEqual(mergedHits(full));
    })
  );
});
