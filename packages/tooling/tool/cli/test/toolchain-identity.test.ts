import { Git } from "@beep/git/Git";
import { runCheckGate } from "@beep/repo-cli/commands/Gate";
import { parseQualityTaskInvocation, runQualityTask } from "@beep/repo-cli/commands/Quality/Tasks";
import { requirePinnedCompiler } from "@beep/repo-cli/commands/Toolchain";
import { runPackageVerifyAtRootForTesting } from "@beep/repo-cli/test/Quality";
import { FsUtilsLive } from "@beep/repo-utils/FsUtils";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it, vi } from "@effect/vitest";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";

const PATCHED = "Version 7.1.0-beta+effect-tsgo.0.74.4 (tsrs 7.1.0-beta.tsrs8, microsoft/TypeScript@3e9236361fa9)";
const STOCK = "Version 7.1.0-beta (tsrs 7.1.0-beta.tsrs8, microsoft/TypeScript@3e9236361fa9)";
const REPAIR = "bun install --frozen-lockfile && bun run prepare";
const CATALOG = '"catalog":{"@effect/tsgo":"0.74.4","tsrs":"7.1.0-beta.tsrs8"}';

const rootCheck = parseQualityTaskInvocation(["check", "--agent"]).pipe(O.getOrThrow);

const TestLayer = Layer.provideMerge(
  Layer.mergeAll(Git.layer, FsUtilsLive),
  Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)
);

const tempRepo = Effect.fn("ToolchainIdentityTest.tempRepo")(function* (compiler: O.Option<string>, catalog = CATALOG) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repoRoot = yield* fs.makeTempDirectoryScoped({ prefix: "toolchain-identity-" });
  const packageRoot = path.join(repoRoot, "packages/demo");
  yield* fs.makeDirectory(path.join(repoRoot, ".git"), { recursive: true });
  yield* fs.makeDirectory(packageRoot, { recursive: true });
  yield* fs.writeFileString(path.join(repoRoot, "turbo.json"), "{}");
  yield* fs.writeFileString(
    path.join(repoRoot, "package.json"),
    `{"name":"root","workspaces":["packages/*"]${catalog === "" ? "" : `,${catalog}`}}`
  );
  yield* fs.writeFileString(
    path.join(packageRoot, "package.json"),
    '{"name":"@beep/demo","scripts":{"beep:check":"touch compiler-ran"}}'
  );
  yield* fs.writeFileString(path.join(packageRoot, "tsconfig.json"), "{}");
  if (O.isSome(compiler)) {
    const tsrs = path.join(repoRoot, "node_modules/.bin/tsrs");
    yield* fs.makeDirectory(path.dirname(tsrs), { recursive: true });
    yield* fs.writeFileString(tsrs, `#!/bin/sh\necho '${compiler.value}'\n`);
    yield* fs.chmod(tsrs, 0o755);
  }
  return { compilerRan: fs.exists(path.join(packageRoot, "compiler-ran")), packageRoot, repoRoot };
});

it.layer(TestLayer, { timeout: "30 seconds" })("typecheck compiler identity", (it) => {
  it.effect("accepts the pinned Effect build and a root without compiler pins", () =>
    Effect.gen(function* () {
      const patched = yield* tempRepo(O.some(PATCHED));
      yield* requirePinnedCompiler(patched.repoRoot);
      const unpinned = yield* tempRepo(O.some(STOCK), "");
      yield* requirePinnedCompiler(unpinned.repoRoot);
    })
  );

  it.effect("refuses a stock, outdated or missing compiler and names the repair", () =>
    Effect.gen(function* () {
      const outdated = Str.replace("0.74.4", "0.74.40")(PATCHED);
      for (const compiler of [O.some(STOCK), O.some(outdated), O.none<string>()]) {
        const { repoRoot } = yield* tempRepo(compiler);
        const refused = yield* Effect.flip(requirePinnedCompiler(repoRoot));
        expect(refused._tag).toBe("CompilerIdentityMismatch");
        expect(refused.message).toContain(REPAIR);
        expect(refused.installed).toBe(O.getOrElse(compiler, () => ""));
      }
    })
  );

  it.effect("stops the package check gate before the compiler runs", () =>
    Effect.gen(function* () {
      const flags = { audience: [], human: [], agent: [true], ci: [] };
      const stock = yield* tempRepo(O.some(STOCK));
      const refused = yield* Effect.flip(runCheckGate(stock.packageRoot, flags));
      expect(refused._tag).toBe("CompilerIdentityMismatch");
      const ranWithStock = yield* stock.compilerRan;
      expect(ranWithStock).toBe(false);
      const patched = yield* tempRepo(O.some(PATCHED));
      yield* runCheckGate(patched.packageRoot, flags);
      const ranWithPatched = yield* patched.compilerRan;
      expect(ranWithPatched).toBe(true);
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("stops the root check before Turbo starts", () =>
    Effect.gen(function* () {
      const { repoRoot } = yield* tempRepo(O.some(STOCK));
      const refused = yield* Effect.acquireUseRelease(
        Effect.sync(() => vi.spyOn(process, "cwd").mockReturnValue(repoRoot)),
        () => Effect.flip(runQualityTask(rootCheck)),
        (spy) => Effect.sync(() => spy.mockRestore())
      );
      expect(refused._tag).toBe("CompilerIdentityMismatch");
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("stops package-verify before its first step", () =>
    Effect.gen(function* () {
      const { compilerRan, repoRoot } = yield* tempRepo(O.some(STOCK));
      const refused = yield* Effect.flip(
        runPackageVerifyAtRootForTesting(repoRoot, { packageName: O.some("@beep/demo"), quick: true })
      );
      expect(refused.message).toContain(REPAIR);
      expect(refused.exitCode).toBe(1);
      const ranBeforeRefusal = yield* compilerRan;
      expect(ranBeforeRefusal).toBe(false);
    })
  );
});
