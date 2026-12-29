import * as NodeURL from "node:url";
import { PracticeKgToolkit } from "@beep/law-practice-server";
import * as Kit from "@beep/mcpb-kit";
import { it } from "@beep/test-runner";
import { provideScopedLayer } from "@beep/test-utils";
import * as BunServices from "@effect/platform-bun/BunServices";
import { expect, vi } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as R from "effect/Record";
import { PackageFailure } from "../src/PracticeKgMcp.errors.ts";
import { PRACTICE_KG_EXTENSION_VERSION } from "../src/Version.ts";

const runRegistered = <A, E>({ program }: { readonly program: Effect.Effect<A, E, BunServices.BunServices> }) =>
  Effect.result(program).pipe(provideScopedLayer(BunServices.layer));

it.effect(
  "stages the desktop manifest and assets only after a clean host graph",
  Effect.fnUntraced(function* () {
    const pack = vi.fn();
    const packageProgram = vi.spyOn(Kit, "mcpbPackageProgram").mockReturnValue(Effect.sync(pack));
    const register = vi.spyOn(Kit, "runMcpbEntrypoint");
    const build = vi
      .fn()
      .mockRejectedValueOnce(new Error("compiler unavailable"))
      .mockResolvedValueOnce({ success: false })
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: true, metafile: { inputs: { "@opentelemetry/api": {}, "src/bin.ts": {} } } })
      .mockResolvedValueOnce({ success: true, metafile: { inputs: { "src/bin.ts": {} } } });
    const originalBuild = Bun.build;
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        if (originalBuild === undefined) {
          vi.stubGlobal("Bun", { fileURLToPath: NodeURL.fileURLToPath, build });
        } else {
          Bun.build = build;
        }
      }),
      () =>
        Effect.sync(() => {
          if (originalBuild === undefined) {
            vi.unstubAllGlobals();
          } else {
            Bun.build = originalBuild;
          }
          register.mockRestore();
          packageProgram.mockRestore();
        })
    );
    yield* Effect.promise(() => import("../src/package.ts"));
    const [spec] = packageProgram.mock.calls[0] ?? [];
    const [entry] = register.mock.calls[0] ?? [];
    if (spec === undefined || entry === undefined) return yield* Effect.die("Package command was not registered");
    expect(spec.assets).toEqual(["initdb.wasm", "pglite.data", "pglite.wasm"]);
    expect(spec.forbiddenArchiveFragments).toEqual(["build.ts", "package.ts", "smoke.ts", "practice-kg-build", "src/"]);
    const manifest = Kit.mcpbManifest(
      Kit.McpbManifestFields.make(spec.manifest),
      Kit.mcpbTargetSpec("linux-x64", spec.appName)
    );
    expect(manifest).toMatchObject({
      name: "beep-practice-kg",
      version: PRACTICE_KG_EXTENSION_VERSION,
      server: {
        entry_point: "practice-kg-mcp",
        mcp_config: {
          command: "${__dirname}/practice-kg-mcp",
          env: {
            BUNDLE_DIR: "${user_config.bundle_dir}",
            PRACTICE_KG_CORPUS_ROOT: "${user_config.corpus_root}",
            NODE_PATH: "${__dirname}/node_modules",
          },
        },
      },
      user_config: {
        bundle_dir: { type: "directory", required: true },
        corpus_root: { type: "directory", required: false },
      },
    });
    expect(A.map(manifest.tools, (tool) => tool.name)).toEqual(R.keys(PracticeKgToolkit.tools));
    const run = runRegistered(entry);
    for (const message of [
      "could not be built",
      "graph build failed",
      "graph build failed",
      "forbidden modules: @opentelemetry/api",
    ]) {
      const outcome = yield* run;
      if (outcome._tag !== "Failure") return yield* Effect.die("Expected packaging refusal");
      const failure = outcome.failure;
      expect(failure).toBeInstanceOf(PackageFailure);
      expect(failure).toMatchObject({ message: expect.stringContaining(message) });
      expect(pack).not.toHaveBeenCalled();
    }
    const success = yield* run;
    expect(success._tag).toBe("Success");
    expect(build).toHaveBeenCalledWith(
      expect.objectContaining({
        entrypoints: [NodeURL.fileURLToPath(new URL("../src/bin.ts", import.meta.url))],
        metafile: true,
        target: "bun",
        external: expect.arrayContaining(["@duckdb/node-bindings-linux-x64/duckdb.node"]),
      })
    );
    expect(pack).toHaveBeenCalledTimes(1);
  })
);
