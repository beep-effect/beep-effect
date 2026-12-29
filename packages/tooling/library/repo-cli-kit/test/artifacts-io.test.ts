import { formatJsonc, readArtifact, writeArtifact } from "@beep/repo-cli-kit/artifacts/ArtifactIo";
import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as S from "effect/Schema";

const testLayer = Layer.mergeAll(MemoryFileSystem.layer, Path.layer);

class ArtifactTestError extends S.TaggedError<ArtifactTestError, { readonly brand: unique symbol }>()(
  "ArtifactTestError",
  { message: S.String }
) {}
const toArtifactError = (cause: unknown): ArtifactTestError => ArtifactTestError.make({ message: String(cause) });

const withTempDir = Effect.fn("withTempDir")(function* <A, E, R>(use: (dir: string) => Effect.Effect<A, E, R>) {
  const fs = yield* FileSystem.FileSystem;
  const dir = yield* fs.makeTempDirectoryScoped();
  return yield* use(dir);
});

const ExampleDocument = S.Struct({ schema_version: S.tag(1), total: S.Finite });

describe("artifacts/ArtifactIo formatJsonc", () => {
  it.effect(
    "renders deterministic two-space JSONC ending in a single newline",
    Effect.fnUntraced(function* () {
      const text = yield* formatJsonc({ schema_version: 1, total: 3 });
      expect(text).toBe(`{\n  "schema_version": 1,\n  "total": 3\n}\n`);
    })
  );
});

describe("artifacts/ArtifactIo readArtifact / writeArtifact", () => {
  it.layer(Layer.fresh(testLayer), { timeout: "30 seconds" })((it) => {
    it.effect("writes header + body verbatim and reads the document back", () =>
      withTempDir(
        Effect.fnUntraced(function* (dir) {
          const path = yield* Path.Path;
          const fs = yield* FileSystem.FileSystem;
          const filePath = path.join(dir, "nested", "artifact.jsonc");
          const body = yield* formatJsonc({ schema_version: 1, total: 7 });

          yield* writeArtifact({
            path: filePath,
            header: "// Do not edit by hand.\n",
            body,
            onError: toArtifactError,
          });

          const raw = yield* fs.readFileString(filePath);
          expect(raw).toBe(`// Do not edit by hand.\n{\n  "schema_version": 1,\n  "total": 7\n}\n`);

          const decoded = yield* readArtifact({
            path: filePath,
            schema: ExampleDocument,
            onReadError: toArtifactError,
            onDecodeError: toArtifactError,
          });
          expect(decoded.total).toBe(7);
        })
      )
    );

    it.effect("maps the read failure with the caller's factory when the file is absent", () =>
      withTempDir(
        Effect.fnUntraced(function* (dir) {
          const path = yield* Path.Path;
          const failure = yield* readArtifact({
            path: path.join(dir, "missing.jsonc"),
            schema: ExampleDocument,
            onReadError: toArtifactError,
            onDecodeError: toArtifactError,
          }).pipe(Effect.flip);

          expect(failure).toBeInstanceOf(ArtifactTestError);
        })
      )
    );
  });
});
