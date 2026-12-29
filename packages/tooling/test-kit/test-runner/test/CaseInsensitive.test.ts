import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as R from "effect/Record";
import * as Str from "effect/String";
import { caseInsensitiveSuite } from "./CaseInsensitiveContract.ts";
import { firstEvent } from "./helpers.ts";

caseInsensitiveSuite("memory", MemoryFileSystem.layerWith({}, { caseSensitive: false }));

describe("case-insensitive facade", () => {
  it.effect("the view folds", () =>
    Effect.gen(function* () {
      const { volume } = yield* MemoryFileSystem.makeHandle({ "/Repo/Docs.json": "{}" }, { caseSensitive: false });
      assert.strictEqual(volume.text("/repo/docs.JSON"), "{}");
      assert.isTrue(volume.has("/REPO"));
      assert.isTrue(volume.isDirectory("/rEpO"));
      assert.deepStrictEqual(volume.readDirectory("/repo"), ["Docs.json"]);
      assert.deepStrictEqual(volume.paths(), ["/Repo/Docs.json"]);
      assert.deepStrictEqual(R.keys(volume.snapshot()), ["/Repo/Docs.json"]);
      assert.strictEqual(volume.lstat("/REPO/DOCS.JSON")?.kind, "file");
    })
  );

  it.effect("seed keys differing only by case address one entry", () =>
    Effect.gen(function* () {
      const { volume } = yield* MemoryFileSystem.makeHandle(
        { "/a/X.txt": "1", "/a/x.txt": "2" },
        { caseSensitive: false }
      );
      assert.deepStrictEqual(volume.paths(), ["/a/X.txt"]);
      assert.strictEqual(volume.text("/a/x.txt"), "2");
    })
  );

  it.effect("the default stays case-sensitive", () =>
    Effect.gen(function* () {
      const { volume } = yield* MemoryFileSystem.makeHandle({ "/Docs.json": "{}" });
      assert.isUndefined(volume.text("/docs.json"));
      assert.isFalse(volume.has("/DOCS.JSON"));
    })
  );
});

describe("case-insensitive watch", () => {
  const Volume = MemoryFileSystem.layerWith(
    { "/Repo/Docs.json": "{}", "/Repo/Sub/Deep.json": "{}" },
    { caseSensitive: false }
  );

  it.layer(Volume, { timeout: "30 seconds" })((it) => {
    it.effect("a watch in one spelling sees a write in another", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const event = yield* firstEvent(
          fs,
          "/repo",
          undefined,
          fs.writeFileString("/Repo/Docs.json", "1"),
          fs.writeFileString("/repo/sentinel.txt", "")
        );
        assert.strictEqual(event?._tag, "Update");
        assert.strictEqual(event === undefined ? undefined : Str.toLowerCase(event.path), "/repo/docs.json");
      })
    );
  });

  it.layer(Volume, { timeout: "30 seconds" })((it) => {
    it.effect("a watch in one spelling sees a remove in another", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const event = yield* firstEvent(
          fs,
          "/Repo",
          undefined,
          fs.remove("/repo/docs.json"),
          fs.writeFileString("/Repo/sentinel.txt", "")
        );
        assert.strictEqual(event?._tag, "Remove");
        assert.strictEqual(event === undefined ? undefined : Str.toLowerCase(event.path), "/repo/docs.json");
      })
    );
  });

  it.layer(Volume, { timeout: "30 seconds" })((it) => {
    it.effect("a recursive watch in one spelling sees a nested write in another", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const event = yield* firstEvent(
          fs,
          "/repo",
          { recursive: true },
          fs.writeFileString("/REPO/SUB/deep.json", "1"),
          fs.writeFileString("/repo/sentinel.txt", "")
        );
        assert.strictEqual(event?._tag, "Update");
        assert.strictEqual(event === undefined ? undefined : Str.toLowerCase(event.path), "/repo/sub/deep.json");
      })
    );
  });
});
