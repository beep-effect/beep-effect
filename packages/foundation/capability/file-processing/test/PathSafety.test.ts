import { resolvePathWithinCanonicalRoot, resolvePathWithinRoot } from "@beep/file-processing/PathSafety";
import { it } from "@beep/test-runner";
import { currentHostPlatform } from "@beep/utils";
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem";
import * as BunPath from "@effect/platform-bun/BunPath";
import { expect } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Eq from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";

const PathSafetyTestLayer = Layer.mergeAll(BunFileSystem.layer, BunPath.layer);

it.layer(PathSafetyTestLayer)("@beep/file-processing PathSafety — native filesystem", (it) => {
  it.effect(
    "keeps an already-canonical authority root pinned across a lexical root symlink swap",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const sandbox = yield* fs.makeTempDirectoryScoped({ prefix: "beep-path-safety-" });
      const configuredRoot = path.join(sandbox, "workspace");
      const movedRoot = path.join(sandbox, "workspace-moved");
      const outsideRoot = path.join(sandbox, "outside");
      const outsideVictim = path.join(outsideRoot, "victim.bin");
      yield* fs.makeDirectory(configuredRoot);
      yield* fs.makeDirectory(outsideRoot);
      yield* fs.writeFileString(outsideVictim, "unchanged");
      const canonicalRoot = yield* fs.realPath(configuredRoot);

      yield* fs.rename(configuredRoot, movedRoot);
      yield* fs.symlink(outsideRoot, configuredRoot);

      const error = yield* resolvePathWithinCanonicalRoot({ canonicalRoot, candidate: "victim.bin" }).pipe(Effect.flip);

      expect(error.reason).toBe("escapes-root");
    })
  );

  it.effect(
    "resolves candidates against the canonical path of a symlinked root",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const sandbox = yield* fs
        .makeTempDirectoryScoped({ prefix: "beep-path-safety-" })
        .pipe(Effect.flatMap(fs.realPath));
      const realRoot = path.join(sandbox, "workspace");
      const linkedRoot = path.join(sandbox, "linked");
      yield* fs.makeDirectory(realRoot);
      yield* fs.symlink(realRoot, linkedRoot);

      const resolved = yield* resolvePathWithinRoot({ root: linkedRoot, candidate: "nested/report.bin" });
      const escape = yield* resolvePathWithinRoot({ root: linkedRoot, candidate: "../victim.bin" }).pipe(Effect.flip);
      const missingRoot = yield* resolvePathWithinRoot({
        root: path.join(sandbox, "missing"),
        candidate: "report.bin",
      }).pipe(Effect.flip);

      expect(resolved).toBe(path.join(realRoot, "nested", "report.bin"));
      expect(escape.reason).toBe("escapes-root");
      expect(missingRoot.reason).toBe("root-not-resolvable");
    })
  );

  it.effect(
    "rejects a non-absolute canonical authority root before resolving a candidate",
    Effect.fnUntraced(function* () {
      const resolveError = yield* resolvePathWithinCanonicalRoot({
        canonicalRoot: "relative-root",
        candidate: "victim.bin",
      }).pipe(Effect.flip);

      expect(resolveError.reason).toBe("canonical-root-not-absolute");
    })
  );

  it.effect(
    "reports a candidate as not resolvable when no ancestor has a real path",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const realPathFailure = PlatformError.systemError({
        _tag: "PermissionDenied",
        module: "FileSystem",
        method: "realPath",
        description: "simulated unreadable file system",
      });
      const unreadableFileSystem: FileSystem.FileSystem = { ...fs, realPath: () => Effect.fail(realPathFailure) };

      const error = yield* resolvePathWithinCanonicalRoot({
        canonicalRoot: "/workspace",
        candidate: "nested/report.bin",
      }).pipe(Effect.provideService(FileSystem.FileSystem, unreadableFileSystem), Effect.flip);

      expect(error.reason).toBe("candidate-not-resolvable");
    })
  );

  it.effect.skipIf(Eq.equals(currentHostPlatform, "win32"))(
    "POSIX only: rejects a symlink escape through an outside sibling containing a literal backslash",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;

      expect(path.sep).toBe("/");

      const sandbox = yield* fs.makeTempDirectoryScoped({ prefix: "beep-path-safety-" });
      const root = path.join(sandbox, "workspace");
      const outsideRoot = path.join(sandbox, "workspace\\evil");
      const outsideVictim = path.join(outsideRoot, "victim.bin");
      const link = path.join(root, "linked.bin");
      yield* fs.makeDirectory(root);
      yield* fs.makeDirectory(outsideRoot);
      yield* fs.writeFileString(outsideVictim, "unchanged");
      yield* fs.symlink(outsideVictim, link);
      const canonicalRoot = yield* fs.realPath(root);

      const error = yield* resolvePathWithinCanonicalRoot({ canonicalRoot, candidate: "linked.bin" }).pipe(Effect.flip);

      expect(error.reason).toBe("escapes-root");
    })
  );
});
