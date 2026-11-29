import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import * as NodeChildProcessSpawner from "@effect/platform-node/NodeChildProcessSpawner";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import { Browser } from "@/core/browser";
import { layerWith } from "@/core/browser.playwright";

const entry = new URL("https://example.com/");

const binaries = MemoryFileSystem.layerWith({
  "/usr/bin/false": MemoryFileSystem.file("", { mode: 0o755 }),
  "/usr/bin/true": MemoryFileSystem.file("", { mode: 0o755 }),
});

const chosen = Effect.fn("chosen")(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const browser = yield* Browser;
  yield* browser.signIn({ directory, entry });
  return yield* fs.readFileString(path.join(directory, "social-mapper-browser"));
});

it.layer(
  Layer.provideMerge(
    layerWith({ executable: O.some("/usr/bin/false"), preferred: O.some("/usr/bin/true") }),
    Layer.provideMerge(NodeChildProcessSpawner.layer, Layer.merge(binaries, Path.layer))
  ),
  { timeout: "10 seconds" }
)((it) => {
  it.effect("signs a new profile in with the preferred browser and remembers which it was", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const directory = yield* fs.makeTempDirectoryScoped();
      const first = yield* chosen(directory);
      expect(first).toBe("/usr/bin/true");
    })
  );

  it.effect("keeps a profile that a driven browser already made on that browser", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const directory = yield* fs.makeTempDirectoryScoped();
      yield* fs.writeFileString(path.join(directory, "Local State"), "{}");
      const first = yield* chosen(directory);
      const again = yield* chosen(directory);
      expect([first, again]).toEqual(["/usr/bin/false", "/usr/bin/false"]);
    })
  );
});
