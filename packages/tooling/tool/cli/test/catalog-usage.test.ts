import { Git, GitCommandError } from "@beep/git/Git";
import { QualityScriptCommandError, qualityCommand } from "@beep/repo-cli/commands/Quality";
import {
  CATALOG_USAGE_TEMPLATE_SOURCES,
  CatalogUsageError,
  CatalogUsageManifest,
  CatalogUsageRootManifest,
  CatalogUsageSnapshot,
  CatalogUsageSource,
  CatalogUsageSourceLive,
  CatalogUsageTemplateReference,
  catalogTemplateReferencesFromText,
  catalogUsageReport,
  runCatalogUsageCheck,
} from "@beep/repo-cli/test/Quality";
import { MemoryStats, QualitySchedulerLive } from "@beep/repo-cli/test/RepoRun";
import { FsUtilsLive } from "@beep/repo-utils";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as TestConsole from "effect/testing/TestConsole";
import { NodeCommandTestLayer } from "./support/CommandTest.ts";

const encodeJson = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow);

const [createPackageTemplateRoot] = CATALOG_USAGE_TEMPLATE_SOURCES;

const CatalogUsageTestLayer = CatalogUsageSourceLive.pipe(Layer.provideMerge(NodeCommandTestLayer));

const failingTemplateListHandle = ChildProcessSpawner.makeHandle({
  all: Stream.empty,
  exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(128)),
  exitStatus: Effect.succeed<ChildProcessSpawner.ExitStatus>({
    _tag: "Exited",
    code: ChildProcessSpawner.ExitCode(128),
  }),
  getInputFd: () => Sink.drain,
  getOutputFd: () => Stream.empty,
  isRunning: Effect.succeed(false),
  kill: () => Effect.void,
  pid: ChildProcessSpawner.ProcessId(1),
  stderr: Stream.empty,
  stdin: Sink.drain,
  stdout: Stream.empty,
  unref: Effect.succeed(Effect.void),
});
// `Git` is built over the failing spawner, so the kit's template listing reaches the failing handle (W7b).
const TemplateListFailureLayer = CatalogUsageSourceLive.pipe(
  Layer.provide(Layer.fresh(Git.layer)),
  Layer.provide(
    Layer.effect(
      ChildProcessSpawner.ChildProcessSpawner,
      Effect.gen(function* () {
        const real = yield* ChildProcessSpawner.ChildProcessSpawner;
        // Own double: decorates the real platform spawner, failing only the generator-template listing.
        // biome-ignore lint/plugin/no-unrecorded-spawner-double: Own double, reason above
        return ChildProcessSpawner.make((command) =>
          ChildProcess.isStandardCommand(command) &&
          command.command === "git" &&
          A.contains(command.args, createPackageTemplateRoot)
            ? Effect.succeed(failingTemplateListHandle)
            : real.spawn(command)
        );
      })
    )
  ),
  Layer.provideMerge(NodeCommandTestLayer)
);
// A `Git` whose template listing never spawns (a kit failure without an exit code), every other listing real.
const TemplateSpawnFailureLayer = CatalogUsageSourceLive.pipe(
  Layer.provide(
    Layer.effect(
      Git,
      Effect.map(Git.make, (real) =>
        Git.makeTest({
          lsFiles: (cwd, options = {}) =>
            O.exists(O.fromUndefinedOr(options.pathspec), A.contains<string>(createPackageTemplateRoot))
              ? Effect.fail(
                  GitCommandError.make({ kind: "failed", args: ["ls-files"], cwd, stderr: "", detail: "spawn ENOENT" })
                )
              : real.lsFiles(cwd, options),
        })
      )
    )
  ),
  Layer.provideMerge(NodeCommandTestLayer)
);
// The quality command tree also declares the repo-utils and memory services its other subcommands use.
const QualityCommandTestLayer = Layer.mergeAll(
  FsUtilsLive.pipe(Layer.provide(NodeCommandTestLayer)),
  Layer.succeed(
    MemoryStats,
    MemoryStats.of({ availableGib: Effect.succeed(64), totalGib: Effect.succeed(128), ceilingGib: Effect.succeed(128) })
  ),
  QualitySchedulerLive
);

const findingKeys = (snapshot: CatalogUsageSnapshot): ReadonlyArray<string> =>
  A.map(
    catalogUsageReport(snapshot).findings,
    (finding) => `${finding.subject}:${finding.catalog ?? ""}:${finding.key}`
  );

const runGit = Effect.fn("CatalogUsageTest.runGit")(function* (repoRoot: string, args: ReadonlyArray<string>) {
  const handle = yield* ChildProcess.make("git", [...args], {
    cwd: repoRoot,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  });
  const exitCode1 = yield* handle.exitCode;
  expect(exitCode1).toBe(0);
});

const writeRepoFile = Effect.fn("CatalogUsageTest.writeRepoFile")(function* (
  repoRoot: string,
  relativePath: string,
  content: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const absolutePath = path.join(repoRoot, relativePath);
  yield* fs.makeDirectory(path.dirname(absolutePath), { recursive: true });
  yield* fs.writeFileString(absolutePath, content);
});

const writeJson = (repoRoot: string, relativePath: string, document: unknown) =>
  writeRepoFile(repoRoot, relativePath, `${encodeJson(document)}\n`);

const writeFixtureRepo = Effect.fn("CatalogUsageTest.writeFixtureRepo")(function* (
  repoRoot: string,
  root: Record<string, unknown>,
  lockfilePackages: Record<string, ReadonlyArray<unknown>>
) {
  yield* writeJson(repoRoot, "package.json", { private: true, workspaces: ["packages/*"], ...root });
  yield* writeJson(repoRoot, "packages/demo/package.json", {
    name: "@beep/demo",
    dependencies: { effect: "catalog:", "named-dep": "catalog:tools" },
  });
  yield* writeJson(repoRoot, "bun.lock", { lockfileVersion: 1, packages: lockfilePackages });
  yield* writeRepoFile(
    repoRoot,
    `${createPackageTemplateRoot}/CreatePackage.command.ts`,
    'export const devDependencies = { "template-only": "catalog:" };\n'
  );
  yield* runGit(repoRoot, ["init"]);
  yield* runGit(repoRoot, ["add", "."]);
});

const fixtureLockfile = {
  effect: ["effect@4.0.4", "", {}, "sha512-x"],
  "via-override": ["via-override@1.0.0", "", {}, "sha512-y"],
};

describe("quality error constructors", () => {
  it("builds the error, not a curried function, from a two-argument cause-first call", () => {
    const script = QualityScriptCommandError.new(new Error("cause"), "Failed to read inventory.");
    expect(script).toBeInstanceOf(QualityScriptCommandError);
    expect(script.message).toContain("Failed to read inventory.");
    const usage = CatalogUsageError.new(new Error("cause"), "failed");
    expect(usage).toBeInstanceOf(CatalogUsageError);
    expect(CatalogUsageError.new("failed")(new Error("cause"))).toBeInstanceOf(CatalogUsageError);
  });
});

describe("catalog usage", () => {
  describe("errors", () => {
    it("builds CatalogUsageError data-first, data-last and through mapError", () => {
      const cause = new Error("boom");
      const first = CatalogUsageError.new(cause, "read failed", "package.json");
      expect(first).toMatchObject({ _tag: "CatalogUsageError", message: "read failed", file: "package.json" });
      expect(first.cause).toBe(cause);
      expect(CatalogUsageError.new("read failed")(cause)).not.toHaveProperty("file");
      const noFile = CatalogUsageError.new(cause, "no file", undefined);
      expect(noFile).toMatchObject({ _tag: "CatalogUsageError", message: "no file" });
      expect(noFile).not.toHaveProperty("file");
    });

    it.effect("maps an arbitrary failure into a CatalogUsageError", () =>
      Effect.gen(function* () {
        const error = yield* Effect.fail("raw").pipe(CatalogUsageError.mapError("mapped", "bun.lock"), Effect.flip);
        expect(error).toMatchObject({ _tag: "CatalogUsageError", message: "mapped", file: "bun.lock" });
      })
    );
  });

  describe("report", () => {
    it("reports a planted unused catalog entry and an inert root override", () => {
      const snapshot = CatalogUsageSnapshot.make({
        root: CatalogUsageRootManifest.make({
          catalog: { effect: "4.0.4", "left-pad": "^1.3.0" },
          catalogs: { tools: { "unused-tool": "^1.0.0" } },
          overrides: {
            "inert-propagator": "2.10.0",
            "inert-scoped@1.0.0": { child: "1.0.0" },
            "inert-array": ["1.0.0"],
          },
        }),
        manifests: [
          CatalogUsageManifest.make({ file: "packages/demo/package.json", dependencies: { effect: "catalog:" } }),
        ],
        lockfilePackages: ["effect"],
        templateReferences: [],
      });

      expect(findingKeys(snapshot)).toEqual([
        "catalog-entry:default:left-pad",
        "catalog-entry:tools:unused-tool",
        "root-override::inert-array",
        "root-override::inert-propagator",
        "root-override::inert-scoped@1.0.0",
      ]);
    });

    it("does not report entries used only through an override, a template or a named catalog", () => {
      const snapshot = CatalogUsageSnapshot.make({
        root: CatalogUsageRootManifest.make({
          catalog: { "via-override": "^1.0.0", "template-only": "^2.0.0", "default-alias": "^3.0.0" },
          catalogs: { tools: { "named-dep": "^1.0.0" } },
          overrides: { "via-override": "catalog:", "transitive-floor@2.0.0": { nested: "catalog:" } },
        }),
        manifests: [
          CatalogUsageManifest.make({
            file: "packages/demo/package.json",
            devDependencies: { "named-dep": "catalog:tools", "default-alias": "catalog:default" },
          }),
        ],
        lockfilePackages: ["via-override", "transitive-floor"],
        templateReferences: [
          CatalogUsageTemplateReference.make({ file: "gen.ts", packageName: "template-only", catalog: "default" }),
        ],
      });

      expect(findingKeys(snapshot)).toEqual([]);
    });

    it("does not credit a default catalog entry for a named-catalog reference", () => {
      const snapshot = CatalogUsageSnapshot.make({
        root: CatalogUsageRootManifest.make({ catalog: { "named-dep": "^1.0.0" } }),
        manifests: [
          CatalogUsageManifest.make({
            file: "packages/demo/package.json",
            dependencies: { "named-dep": "catalog:tools" },
          }),
        ],
        lockfilePackages: [],
        templateReferences: [],
      });

      expect(findingKeys(snapshot)).toEqual(["catalog-entry:default:named-dep"]);
    });
  });

  it("extracts quoted and bare template catalog dependencies", () => {
    const references = catalogTemplateReferencesFromText(
      "gen.ts",
      'const deps = { effect: "catalog:", "@types/node": \'catalog:\', tool: "catalog:tools", pinned: "^1.0.0" }'
    );

    expect(A.map(references, (reference) => `${reference.catalog}:${reference.packageName}`)).toEqual([
      "default:effect",
      "default:@types/node",
      "tools:tool",
    ]);
  });

  it.layer(Layer.merge(CatalogUsageTestLayer, QualityCommandTestLayer), { concurrent: false, timeout: "30 seconds" })(
    (it) => {
      it.effect("selects tracked workspace manifests with braces, exclusions and pnpm precedence", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const tmpDir = yield* fs.makeTempDirectoryScoped({ prefix: "catalog-workspaces-" });
          yield* writeFixtureRepo(
            tmpDir,
            { workspaces: ["./{packages,libs}/*", "!./packages/private-*"] },
            fixtureLockfile
          );
          yield* writeJson(tmpDir, "packages/private-one/package.json", { name: "@beep/private-one" });
          yield* writeJson(tmpDir, "libs/core/package.json", { name: "@beep/core" });
          yield* runGit(tmpDir, ["add", "."]);
          yield* writeJson(tmpDir, "libs/untracked/package.json", { name: "@beep/untracked" });
          const source = yield* CatalogUsageSource;
          const files = source
            .snapshot(tmpDir)
            .pipe(Effect.map(({ manifests }) => A.map(manifests, (manifest) => manifest.file)));
          const fromManifest = yield* files;
          expect(fromManifest).toEqual(["package.json", "libs/core/package.json", "packages/demo/package.json"]);
          yield* writeRepoFile(tmpDir, "pnpm-workspace.yaml", "packages:\n  - 'libs/*'\n");
          const fromYaml = yield* files;
          expect(fromYaml).toEqual(["package.json", "libs/core/package.json"]);
        })
      );

      it.effect("reports invalid manifests and excessive workspace glob expansion as catalog errors", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const tmpDir = yield* fs.makeTempDirectoryScoped({ prefix: "catalog-workspaces-" });
          const source = yield* CatalogUsageSource;
          yield* writeRepoFile(tmpDir, "package.json", "{");
          const invalid = yield* Effect.flip(source.snapshot(tmpDir));
          expect(invalid).toBeInstanceOf(CatalogUsageError);
          expect(invalid.file).toBe("package.json");
          yield* writeFixtureRepo(tmpDir, { workspaces: ["packages/{1..999999999999}"] }, fixtureLockfile);
          const excessive = yield* Effect.flip(source.snapshot(tmpDir));
          expect(excessive).toBeInstanceOf(CatalogUsageError);
          expect(excessive.message).toContain("Failed to list workspace package manifests");
        })
      );

      it.effect("fails the live gate on a planted unused catalog entry", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const tmpDir = yield* fs.makeTempDirectoryScoped({ prefix: "catalog-usage-test-" });
          yield* writeFixtureRepo(
            tmpDir,
            {
              catalog: { effect: "4.0.4", "template-only": "^1.0.0", "planted-unused": "^9.9.9" },
              catalogs: { tools: { "named-dep": "^1.0.0" } },
              overrides: { "inert-floor": "1.0.0" },
            },
            fixtureLockfile
          );

          const error = yield* runCatalogUsageCheck(tmpDir).pipe(Effect.flip);

          expect(error).toBeInstanceOf(CatalogUsageError);
          const errors = yield* TestConsole.errorLines;
          expect(errors).toContain("  - catalog-entry default:planted-unused");
          expect(errors).toContain("  - root-override inert-floor");
        }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
      );

      it.effect("reports a missing root package.json as a read failure, not a parse failure", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const tmpDir = yield* fs.makeTempDirectoryScoped({ prefix: "catalog-usage-test-" });

          const error = yield* runCatalogUsageCheck(tmpDir).pipe(Effect.flip);

          expect(error).toBeInstanceOf(CatalogUsageError);
          expect(error.message).toBe("Failed to read package.json.");
        })
      );

      it.effect("maps a failing gate to the quality command error when dispatched from the CLI", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const tmpDir = yield* fs.makeTempDirectoryScoped({ prefix: "catalog-usage-test-" });
          yield* writeFixtureRepo(
            tmpDir,
            {
              catalog: { effect: "4.0.4", "template-only": "^1.0.0", "planted-unused": "^9.9.9" },
              catalogs: { tools: { "named-dep": "^1.0.0" } },
            },
            fixtureLockfile
          );

          const error = yield* Effect.acquireUseRelease(
            Effect.sync(() => {
              const previous = process.cwd();
              process.chdir(tmpDir);
              return previous;
            }),
            () => Command.runWith(qualityCommand, { version: "0.0.0" })(["catalog-usage"]).pipe(Effect.flip),
            (previous) => Effect.sync(() => process.chdir(previous))
          );

          expect(error).toBeInstanceOf(QualityScriptCommandError);
          expect(error).toMatchObject({ command: "bun run beep quality catalog-usage", exitCode: 1 });
        }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
      );

      it.effect("passes the live gate when every entry has an override, template, lockfile or named consumer", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const tmpDir = yield* fs.makeTempDirectoryScoped({ prefix: "catalog-usage-test-" });
          yield* writeFixtureRepo(
            tmpDir,
            {
              catalog: { effect: "4.0.4", "template-only": "^1.0.0", "via-override": "^1.0.0" },
              catalogs: { tools: { "named-dep": "^1.0.0" } },
              overrides: { "via-override": "catalog:" },
            },
            fixtureLockfile
          );

          const report = yield* runCatalogUsageCheck(tmpDir);

          expect(report).toMatchObject({ catalogEntries: 4, rootOverrides: 1, manifests: 2, findings: [] });
          expect(report.templateReferences).toBeGreaterThanOrEqual(1);
        }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
      );

      it.effect("counts an aliased or nested bun.lock install under both its install name and real name", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const tmpDir = yield* fs.makeTempDirectoryScoped({ prefix: "catalog-usage-test-" });
          yield* writeFixtureRepo(
            tmpDir,
            {
              catalog: { effect: "4.0.4", "template-only": "^1.0.0" },
              catalogs: { tools: { "named-dep": "^1.0.0" } },
              overrides: {
                "string-width-cjs": "4.2.3",
                "string-width": "4.2.3",
                "@scope/inner": "1.0.0",
                "@scope/real": "1.0.0",
                "nowhere@^1.0.0": "1.0.0",
              },
            },
            {
              ...fixtureLockfile,
              "string-width-cjs": ["string-width@4.2.3", "", {}],
              "effect/@scope/inner": ["@scope/real@1.0.0", "", {}],
            }
          );

          const error = yield* runCatalogUsageCheck(tmpDir).pipe(Effect.flip);

          expect(error).toBeInstanceOf(CatalogUsageError);
          expect(error.message).toBe("1 root catalog entr(ies) or override(s) have no consumer.");
        }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
      );

      it.effect("refuses a bun.lock that is not JSONC", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const tmpDir = yield* fs.makeTempDirectoryScoped({ prefix: "catalog-usage-test-" });
          yield* writeFixtureRepo(tmpDir, { catalog: { effect: "4.0.4" } }, fixtureLockfile);
          yield* writeRepoFile(tmpDir, "bun.lock", '{ "packages": ');

          const error = yield* runCatalogUsageCheck(tmpDir).pipe(Effect.flip);

          expect(error).toMatchObject({ _tag: "CatalogUsageError", file: "bun.lock" });
          expect(error.message).toContain("Failed to parse bun.lock.");
        }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
      );

      it.effect("reports zero unused root catalog entries and overrides in this repository", () =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const repoRoot = path.resolve(import.meta.dirname, "../../../../..");

          const report = yield* runCatalogUsageCheck(repoRoot);

          expect(report.findings).toEqual([]);
          // The full checkout prunes nothing, so nothing is excused.
          expect(report.prunedConsumers).toEqual([]);
          expect(report.catalogEntries).toBeGreaterThan(0);
        }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
      );

      it.effect("skips entries consumed only by pruned or owned workspaces, and reports every other", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const tmpDir = yield* fs.makeTempDirectoryScoped({ prefix: "catalog-usage-test-" });
          yield* writeFixtureRepo(
            tmpDir,
            {
              catalog: {
                effect: "4.0.4",
                "template-only": "^1.0.0",
                "hubspot-only": "^1.0.0",
                "gone-only": "^1.0.0",
                "typo-only": "^1.0.0",
                "replaced-only": "^1.0.0",
              },
              catalogs: { tools: { "named-dep": "^1.0.0" } },
            },
            fixtureLockfile
          );
          // @beep/replaced is live; the checkout replaced its manifest, which no longer names its entry.
          yield* writeJson(tmpDir, "packages/replaced/package.json", { name: "@beep/replaced" });
          const record = (name: string, dependency: string) => ({ name, dependencies: { [dependency]: "catalog:" } });
          yield* writeJson(tmpDir, "bun.lock", {
            lockfileVersion: 1,
            workspaces: {
              "": { name: "fixture" },
              "packages/demo": {
                name: "@beep/demo",
                dependencies: { effect: "catalog:", "named-dep": "catalog:tools" },
              },
              "packages/drivers/hubspot": record("@beep/hubspot", "hubspot-only"),
              "packages/gone": record("@beep/gone", "gone-only"),
              "packages/typo": record("@beep/typo", "typo-only"),
              "packages/replaced": record("@beep/replaced", "replaced-only"),
            },
            packages: fixtureLockfile,
          });
          const declare = (declaration: unknown) => writeJson(tmpDir, "standards/checkout-prune.jsonc", declaration);
          const keysOf = (findings: ReadonlyArray<{ readonly catalog?: string; readonly key: string }>) =>
            A.map(findings, (finding) => `${finding.catalog ?? ""}:${finding.key}`);

          // Without a declaration only the product leaf is excused: the other three are unused.
          const strict = yield* Effect.flip(runCatalogUsageCheck(tmpDir));
          expect(strict.message).toBe("3 root catalog entr(ies) or override(s) have no consumer.");

          yield* declare({
            version: 1,
            prune: [{ path: "packages/gone", why: "not shipped", packageName: "@beep/gone" }],
            owned: [
              { path: "packages/replaced", why: "replaced", packageName: "@beep/replaced" },
              // An owned path that names no workspace has no lockfile record to read.
              { path: "docs/replaced-guide.md", why: "replaced" },
            ],
          });
          const declared = yield* Effect.flip(runCatalogUsageCheck(tmpDir));
          expect(declared.message).toBe("1 root catalog entr(ies) or override(s) have no consumer.");
          const errorLines = yield* TestConsole.errorLines;
          const errors = A.filter(errorLines, P.isString);
          expect(errors).toContain("  - catalog-entry default:typo-only");
          const logLines = yield* TestConsole.logLines;
          const logs = A.filter(logLines, P.isString);
          expect(logs).toContain(
            "[catalog-usage] skipped_pruned=3: consumed only by workspaces pruned from this checkout:"
          );

          // The pure report names what each rule excused.
          yield* declare({
            version: 1,
            prune: [{ path: "packages/gone", why: "not shipped", packageName: "@beep/gone" }],
            keep: [
              { path: "packages/drivers/hubspot", why: "this checkout keeps hubspot", packageName: "@beep/hubspot" },
            ],
          });
          const kept = yield* Effect.flip(runCatalogUsageCheck(tmpDir));
          // A missing product leaf under keep, and the replaced workspace without its owned entry, are strict.
          expect(kept.message).toBe("3 root catalog entr(ies) or override(s) have no consumer.");
          const source = yield* CatalogUsageSource;
          const snapshot = yield* source.snapshot(tmpDir);
          expect(keysOf(catalogUsageReport(snapshot).prunedConsumers)).toEqual(["default:gone-only"]);
          expect(keysOf(catalogUsageReport(snapshot).findings)).toEqual([
            "default:hubspot-only",
            "default:replaced-only",
            "default:typo-only",
          ]);
        }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
      );
    }
  );
});

it.layer(TemplateSpawnFailureLayer, { timeout: "30 seconds" })("catalog usage template spawn", (it) => {
  it.effect("names the template listing when git never ran", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const tmpDir = yield* fs.makeTempDirectoryScoped({ prefix: "catalog-usage-test-" });
      yield* writeFixtureRepo(tmpDir, { catalog: { effect: "4.0.4" } }, fixtureLockfile);
      const error = yield* runCatalogUsageCheck(tmpDir).pipe(Effect.flip);
      expect(error).toBeInstanceOf(CatalogUsageError);
      expect(error.message).toBe("Failed to list generator template sources.");
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );
});

it.layer(TemplateListFailureLayer, { timeout: "30 seconds" })("catalog usage template listing", (it) => {
  it.effect("fails when the generator template sources cannot be listed", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const tmpDir = yield* fs.makeTempDirectoryScoped({ prefix: "catalog-usage-test-" });
      yield* writeFixtureRepo(tmpDir, { catalog: { effect: "4.0.4" } }, fixtureLockfile);

      const error = yield* runCatalogUsageCheck(tmpDir).pipe(Effect.flip);

      expect(error).toBeInstanceOf(CatalogUsageError);
      expect(error.message).toBe("git ls-files for generator template sources failed with exit code 128.");
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );
});
