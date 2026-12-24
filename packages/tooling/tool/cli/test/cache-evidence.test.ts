import { decodeCacheExperimentText, readCacheExperimentBytes } from "@beep/repo-cli/test/Cache";
import { it } from "@beep/test-runner";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Result from "effect/Result";

const testLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);

it.layer(testLayer, { timeout: "5 seconds" })((it) => {
  describe("shared bounded experiment artifacts", () => {
    it.effect("preserves valid UTF-8 and rejects malformed bytes", () =>
      Effect.gen(function* () {
        const text = "café λ\n";
        const decodedCacheExperimentText = yield* decodeCacheExperimentText(new TextEncoder().encode(text));
        expect(decodedCacheExperimentText).toBe(text);
        (yield* decodeCacheExperimentText(new Uint8Array([0xc3, 0x28])).pipe(Effect.result)).pipe(
          Result.isFailure,
          assertTrue
        );
      })
    );

    it.effect("accepts the exact byte bound and rejects missing, oversized and symlink artifacts", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "cache-evidence-test-" });
        yield* fs.writeFileString(path.join(root, "artifact"), "four");
        const pipe1 = yield* readCacheExperimentBytes(root, "artifact", 4).pipe(
          Effect.flatMap(decodeCacheExperimentText)
        );
        expect(pipe1).toBe("four");
        (yield* readCacheExperimentBytes(root, "artifact", 3).pipe(Effect.result)).pipe(Result.isFailure, assertTrue);
        (yield* readCacheExperimentBytes(root, "absent", 4).pipe(Effect.result)).pipe(Result.isFailure, assertTrue);
        yield* fs.symlink(path.join(root, "artifact"), path.join(root, "link"));
        (yield* readCacheExperimentBytes(root, "link", 4).pipe(Effect.result)).pipe(Result.isFailure, assertTrue);
      })
    );
  });
});
