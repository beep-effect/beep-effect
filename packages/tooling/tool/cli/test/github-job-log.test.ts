import { GitHubClient } from "@beep/github/GitHubClient";
import { Repo } from "@beep/github/Repo";
import { RetryPolicy } from "@beep/github/Resilience";
import { GithubJobLogError, readGithubJobLog } from "@beep/repo-cli/test/SharedInternals";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import { provideBuilt } from "./support/RestRoutes.ts";

const CHUNK = "0123456789";

const answeredWith = (body: () => ReadableStream<Uint8Array> | null) => {
  const fetch = Object.assign(
    () => Promise.resolve(new Response(body(), { status: 200, headers: { "content-type": "text/plain" } })),
    { preconnect: () => undefined }
  ) satisfies typeof globalThis.fetch;
  return Layer.mergeAll(
    GitHubClient.layerFromToken({ token: Redacted.make("fixture"), fetch, retry: RetryPolicy.none }),
    Repo.layerFromSlug("example/repo")
  );
};

const streamedLog = (chunks: number, breaksOff = false) => {
  const seen = { pulled: 0, cancelled: false };
  const encoder = new TextEncoder();
  const body = () =>
    new ReadableStream<Uint8Array>(
      {
        pull: (controller) => {
          if (seen.pulled < chunks) {
            seen.pulled += 1;
            controller.enqueue(encoder.encode(CHUNK));
          } else if (breaksOff) {
            controller.error(new TypeError("connection reset"));
          } else {
            controller.close();
          }
        },
        cancel: () => {
          seen.cancelled = true;
        },
      },
      { highWaterMark: 0 }
    );
  return { seen, layer: answeredWith(body) };
};

describe("bounded job log read", () => {
  it.effect("returns a log of exactly the limit whole", () => {
    const { layer } = streamedLog(3);
    return Effect.gen(function* () {
      const log = yield* readGithubJobLog(41, 30);
      expect(log).toBe(`${CHUNK}${CHUNK}${CHUNK}`);
    }).pipe(provideBuilt(layer));
  });

  it.effect("reads a response without a body as an empty log", () =>
    Effect.gen(function* () {
      const log = yield* readGithubJobLog(41, 30);
      expect(log).toBe("");
    }).pipe(provideBuilt(answeredWith(() => null)))
  );

  it.effect("refuses an oversized log and cancels the rest of the body unread", () => {
    const { layer, seen } = streamedLog(1000);
    return Effect.gen(function* () {
      const error = yield* Effect.flip(readGithubJobLog(41, 25));
      expect(error).toEqual(GithubJobLogError.make({ jobId: 41, reason: "too-large" }));
      expect(seen.cancelled).toBe(true);
      expect(seen.pulled).toBeLessThan(10);
    }).pipe(provideBuilt(layer));
  });

  it.effect("fails when the connection drops mid-log instead of returning the part it has", () => {
    const { layer } = streamedLog(2, true);
    return Effect.gen(function* () {
      const error = yield* Effect.flip(readGithubJobLog(41, 100));
      expect(error).toEqual(GithubJobLogError.make({ jobId: 41, reason: "interrupted" }));
    }).pipe(provideBuilt(layer));
  });
});
