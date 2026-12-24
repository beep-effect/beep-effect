import {
  CacheCensusSource,
  CacheCensusWorkspace,
  CacheDependencyTree,
  CacheExecutablePin,
  CacheFileCreationMask,
  CacheLinkedFile,
  CacheLinkerResolution,
  CacheRuntimeLinkerSnapshot,
  CacheToolchainSnapshot,
  hashCacheToolchain,
} from "@beep/repo-cli/commands/Cache";
import { forwardsBiomeConfigPath, joinCacheCensusPlan } from "@beep/repo-cli/test/Cache";
import { CacheTaskConfiguration } from "@beep/repo-configs/cache";
import { Sha256Hex } from "@beep/schema";
import { it } from "@beep/test-runner";
import { NodeCrypto } from "@effect/platform-node";
import { describe, expect } from "@effect/vitest";
import { assertDefined, assertFalse, assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const workspace = CacheCensusWorkspace.make({
  name: "@beep/fixture",
  directory: "packages/fixture",
  scripts: { lint: "biome check .", empty: " " },
});
const configuration = CacheTaskConfiguration.make({
  cache: true,
  inputs: ["$TURBO_DEFAULT$"],
  outputs: [],
  env: [],
  passThroughEnv: [],
  dependsOn: ["^lint"],
  persistent: false,
  interactive: false,
  interruptible: false,
  outputLogs: "full",
});
const node = (task: string, command: string) => ({
  taskId: `@beep/fixture#${task}`,
  task,
  package: "@beep/fixture",
  command,
  inputs: { "src/a.ts": "input-a", "src/b.ts": "input-b" },
  dependencies: [],
  resolvedTaskDefinition: { ...configuration, passThroughEnv: O.none<ReadonlyArray<string>>() },
});
const digest = Sha256Hex.make(Str.padStart(64, "0")("1"));
const changedDigest = Sha256Hex.make(Str.padStart(64, "0")("2"));
const tool = CacheExecutablePin.make({ version: "1.0.0", sha256: digest });
const toolchain = CacheToolchainSnapshot.make({
  profile: "local-linux-x64-bun1.4.1",
  kernel: "Linux fixture",
  libc: "glibc fixture",
  bun: CacheExecutablePin.make({ ...tool, version: "1.4.1" }),
  node: tool,
  turbo: tool,
  biome: tool,
  sources: [],
});
it.layer(NodeCrypto.layer, { timeout: "30 seconds" })("executable cache census", (it) => {
  it.effect(
    "keeps absent and blank scripts as graph-only nodes despite cache defaults",
    Effect.fnUntraced(function* () {
      const rows = yield* joinCacheCensusPlan([workspace], {
        tasks: [node("lint", "biome check ."), node("transit", "<NONEXISTENT>"), node("empty", " ")],
      });
      expect(A.length(rows)).toBe(3);
      expect(A.length(A.filter(rows, (row) => O.isSome(row.command)))).toBe(1);
      expect(A.every(rows, (row) => row.configuration.cache)).toBe(true);
    })
  );

  it.effect(
    "joins root tasks only against the explicit root manifest and preserves their dependencies",
    Effect.fnUntraced(function* () {
      const rootWorkspace = CacheCensusWorkspace.make({
        name: "//",
        directory: ".",
        scripts: { "lint:policy-fingerprint": "bun run beep lint policy-fingerprint --check" },
      });
      const rootTask = {
        ...node("lint:policy-fingerprint", O.getOrThrow(R.get(rootWorkspace.scripts, "lint:policy-fingerprint"))),
        taskId: "//#lint:policy-fingerprint",
        package: "//",
      };
      const lint = { ...node("lint", "biome check ."), dependencies: [rootTask.taskId] };
      const rows = yield* joinCacheCensusPlan([rootWorkspace, workspace], { tasks: [rootTask, lint] });
      expect(rows[0]?.workspace).toBe("//");
      {
        const optionUnderTest = rows[0]?.command;
        const expectedOptionValue = rootTask.command;
        assertDefined(optionUnderTest);
        assertSome(optionUnderTest, expectedOptionValue);
      }
      expect(rows[1]?.dependencies).toEqual([rootTask.taskId]);
      const pipe2 = yield* joinCacheCensusPlan([workspace], { tasks: [rootTask, lint] }).pipe(Effect.isFailure);
      expect(pipe2).toBe(true);
      const pipe3 = yield* joinCacheCensusPlan([rootWorkspace], {
        tasks: [{ ...rootTask, command: "unreviewed root script" }],
      }).pipe(Effect.isFailure);
      expect(pipe3).toBe(true);
    })
  );

  it.effect(
    "fails closed on phantom workspaces, duplicate identities and changed commands",
    Effect.fnUntraced(function* () {
      const lint = node("lint", "biome check .");
      const badCases = [
        { tasks: [{ ...lint, package: "@beep/absent" }] },
        { tasks: [lint, lint] },
        { tasks: [{ ...lint, taskId: "@beep/another#lint" }] },
        { tasks: [{ ...lint, command: "biome check . --write" }] },
      ];
      for (const plan of badCases) {
        const pipe4 = yield* joinCacheCensusPlan([workspace], plan).pipe(Effect.isFailure);
        expect(pipe4).toBe(true);
      }
    })
  );

  it.effect(
    "binds expanded input contents deterministically and preserves child config overrides",
    Effect.fnUntraced(function* () {
      const lint = node("lint", "biome check .");
      const baseline = yield* joinCacheCensusPlan([workspace], { tasks: [lint] });
      const permuted = yield* joinCacheCensusPlan([workspace], {
        tasks: [{ ...lint, inputs: { "src/b.ts": "input-b", "src/a.ts": "input-a" } }],
      });
      expect(permuted).toEqual(baseline);
      const changed = yield* joinCacheCensusPlan([workspace], {
        tasks: [
          {
            ...lint,
            inputs: { ...lint.inputs, "src/a.ts": "changed" },
            resolvedTaskDefinition: { ...lint.resolvedTaskDefinition, outputs: ["reports/**"], cache: false },
          },
        ],
      });
      expect(O.getOrThrow(A.head(changed)).inputsDigest).not.toBe(O.getOrThrow(A.head(baseline)).inputsDigest);
      expect(O.getOrThrow(A.head(changed)).configuration.outputs).toEqual(["reports/**"]);
      expect(O.getOrThrow(A.head(changed)).configuration.cache).toBe(false);
    })
  );
});

it.layer(NodeCrypto.layer, { timeout: "30 seconds" })("runtime toolchain fingerprint", (it) => {
  it.effect("preserves historical observations without granting their identity to an observed creation mask", () =>
    Effect.gen(function* () {
      const encoded = yield* S.encodeEffect(CacheToolchainSnapshot)(toolchain);
      expect(encoded).not.toHaveProperty("fileCreationMask");
      const historical = yield* S.decodeEffect(CacheToolchainSnapshot)(encoded);
      assertNone(historical.fileCreationMask);
      const reencoded = yield* S.encodeEffect(CacheToolchainSnapshot)(historical);
      expect(reencoded).toEqual(encoded);
      const before = yield* hashCacheToolchain(historical);
      const shared = yield* hashCacheToolchain(
        CacheToolchainSnapshot.make({ ...historical, fileCreationMask: O.some(0o022) })
      );
      const privateMask = yield* hashCacheToolchain(
        CacheToolchainSnapshot.make({ ...historical, fileCreationMask: O.some(0o077) })
      );
      expect(shared).not.toBe(before);
      expect(privateMask).not.toBe(before);
      expect(privateMask).not.toBe(shared);
    })
  );

  it.effect.prop(
    "accepts only complete POSIX creation masks at the persisted boundary",
    [CacheFileCreationMask],
    ([maskValue]) =>
      Effect.gen(function* () {
        const encoded = yield* S.encodeEffect(CacheToolchainSnapshot)(toolchain);
        for (const mask of [maskValue, 0, 0o022, 0o077, 0o777]) {
          const observed = yield* S.decodeEffect(CacheToolchainSnapshot)({ ...encoded, fileCreationMask: mask });
          assertSome(observed.fileCreationMask, mask);
        }
        for (const mask of [-1, 1.5, 0o1000, "077", null]) {
          const failed = yield* S.decodeUnknownEffect(CacheToolchainSnapshot)({
            ...encoded,
            fileCreationMask: mask,
          }).pipe(Effect.isFailure);
          expect(failed).toBe(true);
        }
      })
  );

  it.effect("distinguishes Bun profiles and executable bytes", () =>
    Effect.gen(function* () {
      const encoded = yield* S.encodeEffect(CacheToolchainSnapshot)(toolchain);
      const current = yield* S.decodeEffect(CacheToolchainSnapshot)({
        ...encoded,
        profile: "local-linux-x64-bun1.4.4",
        bun: { ...encoded.bun, version: "1.4.4", sha256: changedDigest },
      });
      const historical = yield* hashCacheToolchain(toolchain);
      const observed = yield* hashCacheToolchain(current);
      expect(observed).not.toBe(historical);
      const changedBinary = yield* hashCacheToolchain(
        CacheToolchainSnapshot.make({
          ...current,
          bun: CacheExecutablePin.make({ ...current.bun, sha256: digest }),
        })
      );
      expect(changedBinary).not.toBe(observed);
    })
  );

  it.effect(
    "invalidates runtime identity for library bytes, alias targets, loader and selected client linkage",
    Effect.fnUntraced(function* () {
      const file = CacheLinkedFile.make({ path: "/usr/lib/lib.so", target: "/usr/lib/lib-v1.so", sha256: digest });
      const dynamic = CacheLinkerResolution.cases.Dynamic.make({ files: [file] });
      const linker = CacheRuntimeLinkerSnapshot.make({
        format: "glibc-ldd/v1",
        detector: CacheLinkedFile.make({ ...file, path: "/usr/bin/ldd", target: "/usr/bin/ldd" }),
        loader: CacheLinkedFile.make({ ...file, path: "/lib64/ld.so", target: "/usr/lib/ld.so" }),
        executables: {
          bun: dynamic,
          node: dynamic,
          biome: dynamic,
          bash: dynamic,
          sh: dynamic,
          turbo: CacheLinkerResolution.cases.Static.make({}),
        },
      });
      const observe = Effect.fn("CacheCensusTest.observeLinker")((runtimeLinker: CacheRuntimeLinkerSnapshot) =>
        hashCacheToolchain(CacheToolchainSnapshot.make({ ...toolchain, runtimeLinker: O.some(runtimeLinker) }))
      );
      const before = yield* observe(linker);
      const changedFiles = [
        CacheLinkedFile.make({ ...file, sha256: changedDigest }),
        CacheLinkedFile.make({ ...file, target: "/usr/lib/lib-v2.so" }),
      ];
      const changes = [
        ...A.map(changedFiles, (changed) =>
          CacheRuntimeLinkerSnapshot.make({
            ...linker,
            executables: {
              ...linker.executables,
              node: CacheLinkerResolution.cases.Dynamic.make({ files: [changed] }),
            },
          })
        ),
        CacheRuntimeLinkerSnapshot.make({
          ...linker,
          loader: CacheLinkedFile.make({ ...linker.loader, sha256: changedDigest }),
        }),
        CacheRuntimeLinkerSnapshot.make({ ...linker, executables: { ...linker.executables, turbo: dynamic } }),
      ];
      for (const changed of changes) {
        const after = yield* observe(changed);
        expect(after).not.toBe(before);
      }
      const withoutLinker = yield* hashCacheToolchain(toolchain);
      expect(withoutLinker).not.toBe(before);
    })
  );

  it.effect(
    "invalidates runtime identity when dependency, helper or client bytes change",
    Effect.fnUntraced(function* () {
      const tree = CacheDependencyTree.make({
        format: "canonical-gnu-tar/v1",
        sha256: digest,
        regularFiles: S.Natural.make(1),
        entries: S.Natural.make(2),
        bytes: S.Natural.make(1),
        links: [],
      });
      const first = yield* hashCacheToolchain(
        CacheToolchainSnapshot.make({
          ...toolchain,
          installedDependencies: O.some(tree),
        })
      );
      const second = yield* hashCacheToolchain(
        CacheToolchainSnapshot.make({
          ...toolchain,
          installedDependencies: CacheDependencyTree.makeOption({ ...tree, sha256: changedDigest }),
        })
      );
      expect(first).not.toBe(second);
      const absent = yield* hashCacheToolchain(toolchain);
      expect(first).not.toBe(absent);
      const helperBefore = yield* hashCacheToolchain(
        CacheToolchainSnapshot.make({
          ...toolchain,
          sources: [CacheCensusSource.make({ path: "/usr/bin/ldd", sha256: digest })],
        })
      );
      const helperAfter = yield* hashCacheToolchain(
        CacheToolchainSnapshot.make({
          ...toolchain,
          sources: [CacheCensusSource.make({ path: "/usr/bin/ldd", sha256: changedDigest })],
        })
      );
      expect(helperBefore).not.toBe(helperAfter);
      const client = yield* hashCacheToolchain(
        CacheToolchainSnapshot.make({
          ...toolchain,
          turbo: CacheExecutablePin.make({ ...toolchain.turbo, sha256: changedDigest }),
        })
      );
      expect(absent).not.toBe(client);
    })
  );
});
describe("Turbo env forwarding", () => {
  it.effect(
    "reads a `!`-prefixed Turbo exclusion as forwarding nothing and a positive glob as forwarding",
    Effect.fnUntraced(function* () {
      // The old compiler read the `!` as a literal character (matching no env name); the kit is told the
      // same through `nonegate`, and the exclusion is skipped before compiling, so neither spelling counts.
      const forwardsBiomeConfigPath15 = yield* forwardsBiomeConfigPath(["!BIOME_CONFIG_PATH"]);
      assertFalse(forwardsBiomeConfigPath15);
      const forwardsBiomeConfigPath16 = yield* forwardsBiomeConfigPath(["!BIOME_*", "BEEP_*"]);
      assertFalse(forwardsBiomeConfigPath16);
      const forwardsBiomeConfigPath17 = yield* forwardsBiomeConfigPath([]);
      assertFalse(forwardsBiomeConfigPath17);
      const forwardsBiomeConfigPath18 = yield* forwardsBiomeConfigPath(["BIOME_*"]);
      assertTrue(forwardsBiomeConfigPath18);
      const forwardsBiomeConfigPath19 = yield* forwardsBiomeConfigPath(["!BIOME_CONFIG_PATH", "BIOME_CONFIG_PATH"]);
      assertTrue(forwardsBiomeConfigPath19);
    })
  );

  it.effect(
    "fails typed when an entry trips the glob compiler's guards",
    Effect.fnUntraced(function* () {
      const result = yield* forwardsBiomeConfigPath([pipe("a", Str.repeat(65_537))]).pipe(Effect.result);
      result.pipe(Result.isFailure, assertTrue);
      if (Result.isFailure(result)) {
        expect(result.failure._tag).toBe("CacheCommandError");
        expect(result.failure.message).toContain("is not a glob pattern");
      }
    })
  );
});
