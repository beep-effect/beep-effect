import {
  isEffortAllowedOnSurface,
  ModelsCatalogError,
  ModelsCommandError,
  ModelsLedgerError,
  ModelsLocatorError,
  ModelsManifestError,
  ModelsManifestStore,
  ModelsManifestStoreLive,
  RoutingRole,
  RoutingSurface,
  seedModelsManifest,
} from "@beep/repo-cli/commands/Models";
import { Locator } from "@beep/repo-cli/commands/Models/Models.manifest.schemas";
import { provideScopedLayer } from "@beep/test-utils";
import { NodeServices } from "@effect/platform-node";
import { describe, expect, it, layer } from "@effect/vitest";
import { assertFalse, assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as S from "effect/Schema";

// Every `beep models` error carries a `mapError` that wraps the upstream cause
// with a message and an optional origin; the command-boundary error folds the
// internal ones into itself. These are pure, so they are exercised directly.
describe("models errors", () => {
  it.effect("catalog mapError records the source when one is given", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        Effect.fail("upstream unreachable").pipe(ModelsCatalogError.mapError("Failed to fetch catalog", "vendor"))
      );
      expect(error._tag).toBe("ModelsCatalogError");
      expect(error.message).toContain("Failed to fetch catalog");
      expect(error.source).toBe("vendor");
    })
  );

  it.effect("catalog mapError omits the source when none is given", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        Effect.fail("upstream unreachable").pipe(ModelsCatalogError.mapError("Failed to fetch catalog"))
      );
      expect(error.source).toBeUndefined();
    })
  );

  it.effect("manifest, locator, and ledger mapError record the path", () =>
    Effect.gen(function* () {
      const manifest = yield* Effect.flip(
        Effect.fail("ENOENT").pipe(ModelsManifestError.mapError("Failed to read manifest", "models.yaml"))
      );
      const locator = yield* Effect.flip(
        Effect.fail("bad toml").pipe(ModelsLocatorError.mapError("Failed to parse target", "config.toml"))
      );
      const ledger = yield* Effect.flip(
        Effect.fail("EACCES").pipe(ModelsLedgerError.mapError("Failed to write snapshot", "ledger/2026.json"))
      );
      expect(manifest).toMatchObject({ _tag: "ModelsManifestError", path: "models.yaml" });
      expect(locator).toMatchObject({ _tag: "ModelsLocatorError", path: "config.toml" });
      expect(ledger).toMatchObject({ _tag: "ModelsLedgerError", path: "ledger/2026.json" });
      expect(ledger.message).toContain("Failed to write snapshot");
    })
  );

  it.effect("command error folds an internal error and wraps a raw cause", () =>
    Effect.gen(function* () {
      const internal = ModelsCatalogError.make({ message: "catalog broke" });
      const folded = ModelsCommandError.fromInternal(internal);
      expect(folded).toMatchObject({
        _tag: "ModelsCommandError",
        message: "catalog broke",
        detail: "ModelsCatalogError",
      });
      expect(folded.cause).toBe(internal);

      const wrapped = yield* Effect.flip(
        Effect.fail("exit 1").pipe(ModelsCommandError.mapError("models check failed"))
      );
      expect(wrapped._tag).toBe("ModelsCommandError");
      expect(wrapped.message).toContain("models check failed");
      expect(wrapped.detail).toBeUndefined();
    })
  );
});

describe("routing vocabulary", () => {
  it("accepts the review panel, Muse, and Junie roles and surface", () => {
    for (const role of ["review.panel", "muse.opt-in", "junie.default", "junie.volume"]) {
      expect(S.is(RoutingRole)(role)).toBe(true);
    }
    expect(S.is(RoutingSurface)("junie-cli")).toBe(true);
    expect(A.length(seedModelsManifest.bindings)).toBe(25);
    assertFalse(S.is(RoutingRole)("jsdoc.migrate-titles"));
    expect(A.length(seedModelsManifest.superseded)).toBe(17);
    expect(A.some(seedModelsManifest.superseded, (model) => model.id === "gpt-6.2-astra")).toBe(true);
    expect(A.some(seedModelsManifest.superseded, (model) => model.id === "claude-opus-5-5-medium")).toBe(true);
    expect(A.some(seedModelsManifest.superseded, (model) => model.id === "claude-opus-5-5")).toBe(false);
  });
});

describe("generated-block locator ids", () => {
  const block = (blockId: string) => ({
    _tag: "md-generated-block",
    blockId,
    filter: { roles: [], surfaces: [] },
    includeSuperseded: false,
  });

  // The id is spelled into the block's markers, so an id the managed-section
  // key grammar refuses is a manifest decode error, never a missing block.
  it("accepts a section-key block id", () => {
    assertTrue(S.is(Locator)(block("volume-pools")));
    assertTrue(S.is(Locator)(block("codex.heavy")));
  });

  it("rejects a block id outside the section-key grammar", () => {
    for (const blockId of ["a b", "-leading-hyphen", "", "slash/id"]) {
      assertFalse(S.is(Locator)(block(blockId)));
    }
  });
});

describe("surface effort domain", () => {
  it("answers in both data-first and data-last form", () => {
    expect(isEffortAllowedOnSurface("codex-cli", "xhigh")).toBe(true);
    for (const effort of ["low", "medium", "high"] as const) {
      expect(isEffortAllowedOnSurface("junie-cli", effort)).toBe(true);
    }
    for (const effort of ["minimal", "xhigh", "max", "ultra"] as const) {
      expect(isEffortAllowedOnSurface("junie-cli", effort)).toBe(false);
    }
    expect(isEffortAllowedOnSurface("ultra")("proxy-workflow")).toBe(false);
    expect(isEffortAllowedOnSurface("cursor-seat", "low")).toBe(false);
    expect(isEffortAllowedOnSurface("minimal")("proxy-workflow")).toBe(true);
  });
});

const storeLayer = Layer.provide(ModelsManifestStoreLive, NodeServices.layer);

layer(Layer.mergeAll(storeLayer, NodeServices.layer), { timeout: "10 seconds" })(
  "models manifest store failures",
  (it) => {
    it.effect("cleans up the temporary YAML when atomic replacement fails", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "models-write-failure-" });
        const file = path.join(home, "models.yaml");
        const failingFs = FileSystem.FileSystem.of({
          ...fs,
          rename: Effect.fn("ModelsManifestTest.rename")(() =>
            Effect.fail(
              PlatformError.systemError({
                _tag: "PermissionDenied",
                module: "ModelsManifestTest",
                method: "rename",
                pathOrDescriptor: file,
              })
            )
          ),
        });
        const error = yield* ModelsManifestStore.use((store) => store.init(file, seedModelsManifest)).pipe(
          provideScopedLayer(
            Layer.fresh(ModelsManifestStoreLive).pipe(
              Layer.provide(Layer.mergeAll(Layer.succeed(FileSystem.FileSystem, failingFs), Path.layer))
            )
          ),
          Effect.flip
        );
        expect(error.message).toContain("Failed to write");
        const readDirectory1 = yield* fs.readDirectory(home);
        expect(readDirectory1).toEqual([]);
      })
    );
    it.effect("reports a YAML parse failure with the manifest path", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const store = yield* ModelsManifestStore;
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "models-manifest-" });
        const file = path.join(home, "models.yaml");
        // An alias to an anchor that was never set is the one shape `yaml` parses
        // but refuses to materialise, so `toJS` throws inside the store.
        yield* fs.writeFileString(file, "version: beep-models/v1\nbindings: *missing\n");

        const error = yield* Effect.flip(store.load(file));
        expect(error._tag).toBe("ModelsManifestError");
        expect(error.path).toBe(file);
        expect(error.message).toContain("Failed to parse YAML");
      })
    );

    it.effect("reports a missing manifest as a read failure", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const store = yield* ModelsManifestStore;
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "models-manifest-" });
        const file = path.join(home, "absent.yaml");

        const error = yield* Effect.flip(store.load(file));
        expect(error._tag).toBe("ModelsManifestError");
        expect(error.message).toContain("Failed to read the models manifest");
      })
    );
  }
);

// The platform file system with a rename that always fails: the manifest's
// temporary sibling is written, then cannot be moved onto the live path.
const renameRefused = Effect.fail(
  PlatformError.systemError({
    _tag: "PermissionDenied",
    module: "ModelsManifestErrorsTest",
    method: "rename",
    pathOrDescriptor: "models.yaml",
  })
);
const renameRefusedLayer = Layer.effect(
  FileSystem.FileSystem,
  Effect.map(FileSystem.FileSystem, (fs) =>
    FileSystem.FileSystem.of({
      ...fs,
      rename: Effect.fnUntraced(function* () {
        return yield* renameRefused;
      }),
    })
  )
).pipe(Layer.provide(NodeServices.layer));

layer(
  Layer.mergeAll(
    Layer.provide(ModelsManifestStoreLive, Layer.merge(NodeServices.layer, renameRefusedLayer)),
    NodeServices.layer
  ),
  { timeout: "30 seconds" }
)("models manifest store interrupted write", (it) => {
  it.effect("removes the temporary manifest when it cannot be moved into place", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const store = yield* ModelsManifestStore;
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "models-manifest-" });
      const file = path.join(home, "models.yaml");

      const error = yield* Effect.flip(store.init(file, seedModelsManifest));
      expect(error).toMatchObject({ _tag: "ModelsManifestError", path: file });
      expect(error.message).toContain(`Failed to write ${file}`);
      const readDirectory2 = yield* fs.readDirectory(home);
      expect(A.fromIterable(readDirectory2)).toEqual([]);
    })
  );
});
