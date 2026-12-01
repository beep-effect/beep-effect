import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import { bytes, save } from "@/core/fetch";
import { Locator, PostLocator, RedGifsTarget } from "@/core/locator";

const post = PostLocator.make(
  Locator.cases.redgifs.make({ target: RedGifsTarget.cases.post.make({ id: "calmclip" }) })
);

const Trickle = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request) =>
    Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        new Response(
          new ReadableStream<Uint8Array>({
            start: (controller) => controller.enqueue(new Uint8Array([0xff, 0xd8, 0xff])),
          })
        )
      )
    )
  )
);

describe("fetch", () => {
  it.layer(Layer.mergeAll(Trickle, MemoryFileSystem.layer), { timeout: "10 seconds" })((it) => {
    it.effect("stops a fetch into memory once the body passes the limit", () =>
      Effect.gen(function* () {
        const failed = yield* Effect.flip(bytes(new URL("https://cdn.example/clip.jpg"), post, 2));
        expect([failed._tag, failed.message]).toEqual(["BodyTooLarge", "The file is larger than 2 bytes."]);
      })
    );

    it.effect("removes the partial file of a fetch that is interrupted", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const running = yield* Effect.forkChild(
          save(new URL("https://cdn.example/clip.jpg"), post, "/media", "/media/calmclip_0.jpg")
        );
        yield* Effect.repeat(fs.exists("/media/calmclip_0.jpg.part"), { until: (started) => started });
        yield* Fiber.interrupt(running);
        const partial = yield* fs.exists("/media/calmclip_0.jpg.part");
        const finished = yield* fs.exists("/media/calmclip_0.jpg");
        expect([partial, finished]).toEqual([false, false]);
      })
    );
  });
});
