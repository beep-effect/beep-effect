import { describe, it } from "@effect/vitest";
import { assertNone, deepStrictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { firstFile, readPicture } from "@/client/Upload";

describe("reading a chosen picture", () => {
  it.effect("reads the whole file into bytes", () =>
    Effect.gen(function* () {
      const bytes = yield* readPicture(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "dana.png"));
      deepStrictEqual(A.fromIterable(bytes), [0x89, 0x50, 0x4e, 0x47]);
    })
  );

  it.effect("names a file the browser could not read", () =>
    Effect.gen(function* () {
      const broken = Object.assign(new File([], "gone.png"), {
        arrayBuffer: () => Promise.reject(new Error("the file was moved")),
      });
      const refused = yield* Effect.flip(readPicture(broken));
      deepStrictEqual([refused._tag, refused.file], ["PictureUnreadable", "gone.png"]);
    })
  );

  it.effect("reads nothing from an input that holds no file", () =>
    Effect.sync(() => {
      assertNone(firstFile(null));
    })
  );
});
