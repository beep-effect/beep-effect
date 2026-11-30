import { extractKnowledgeArchiveForTesting } from "@beep/repo-cli/test/Knowledge";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Tar from "effect/encoding/Tar";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { NodeTestLayer } from "./support/CommandTest.ts";
import type { PlatformError } from "effect/PlatformError";

const extractInto = Effect.fn("KnowledgeArchiveExtractTest.extractInto")(function* (
  entries: ReadonlyArray<Tar.Entry>,
  prepare: (root: string, outside: string) => Effect.Effect<void, PlatformError, FileSystem.FileSystem> = () =>
    Effect.void
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const scratch = yield* fs.makeTempDirectoryScoped({ prefix: "beep-knowledge-extract-" });
  const root = path.join(scratch, "tree");
  const outside = path.join(scratch, "outside");
  const archive = path.join(scratch, "tree.tar");
  yield* fs.makeDirectory(root);
  yield* fs.makeDirectory(outside);
  yield* prepare(root, outside);
  const bytes = yield* Stream.fromIterable(entries).pipe(Stream.pipeThroughChannel(Tar.encode()), Stream.mkUint8Array);
  yield* fs.writeFile(archive, bytes);
  const result = yield* Effect.result(extractKnowledgeArchiveForTesting(archive, root));
  const escaped = yield* fs.readDirectory(outside);
  return { fs, path, root, result, escaped };
});

it.layer(NodeTestLayer, { timeout: "30 seconds" })((it) => {
  describe("the Knowledge archive extractor", () => {
    it.effect("extracts regular files and directories and skips link entries", () =>
      Effect.gen(function* () {
        const { fs, path, root, result } = yield* extractInto([
          Tar.directory("src/"),
          Tar.file("src/a.ts", "export const a = 1;\n"),
          Tar.symlink("src/link", "../../outside"),
          Tar.hardlink("src/hard", "src/a.ts"),
          Tar.file("src/link/b.ts", "inside\n"),
        ]);
        expect(result._tag).toBe("Success");
        const written = yield* fs.readFileString(path.join(root, "src/a.ts"));
        const throughLinkName = yield* fs.readFileString(path.join(root, "src/link/b.ts"));
        const linkName = yield* fs.stat(path.join(root, "src/link"));
        const hardlinked = yield* fs.exists(path.join(root, "src/hard"));
        expect([written, throughLinkName, linkName.type, hardlinked]).toEqual([
          "export const a = 1;\n",
          "inside\n",
          "Directory",
          false,
        ]);
      })
    );

    it.effect("refuses parent segments, absolute and drive paths before writing", () =>
      Effect.gen(function* () {
        for (const hostile of [
          "../outside/x.txt",
          "a/../../outside/x.txt",
          "a\\..\\..\\x.txt",
          "/tmp/x.txt",
          "C:/x.txt",
        ]) {
          const { result, escaped } = yield* extractInto([Tar.file("ok.txt", "ok"), Tar.file(hostile, "x")]);
          expect(result._tag, hostile).toBe("Failure");
          expect(escaped, hostile).toEqual([]);
        }
      })
    );

    it.effect("refuses a file whose parent is a symbolic link already on disk", () =>
      Effect.gen(function* () {
        const { result, escaped } = yield* extractInto([Tar.file("out/x.txt", "escaped")], (root, outside) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            yield* fs.symlink(outside, `${root}/out`);
          })
        );
        expect(result._tag).toBe("Failure");
        expect(escaped).toEqual([]);
      })
    );

    it.effect("refuses a second entry for a path it already wrote", () =>
      Effect.gen(function* () {
        const { fs, path, root, result } = yield* extractInto([
          Tar.file("a.txt", "first"),
          Tar.file("a.txt", "second"),
        ]);
        expect(result._tag).toBe("Failure");
        const kept = yield* fs.readFileString(path.join(root, "a.txt"));
        expect(kept).toBe("first");
      })
    );

    it.effect("drops setuid, setgid and sticky bits from extracted modes", () =>
      Effect.gen(function* () {
        const { fs, path, root, result } = yield* extractInto([
          Tar.directory("d/", { mode: 0o3755 }),
          Tar.file("d/run.sh", "#!/bin/sh\n", { mode: 0o4755 }),
        ]);
        expect(result._tag).toBe("Success");
        const file = yield* fs.stat(path.join(root, "d/run.sh"));
        const directory = yield* fs.stat(path.join(root, "d"));
        expect(Str.padStart(4, "0")((file.mode & 0o7000).toString(8))).toBe("0000");
        expect(Str.padStart(4, "0")((directory.mode & 0o7000).toString(8))).toBe("0000");
      })
    );
  });
});
