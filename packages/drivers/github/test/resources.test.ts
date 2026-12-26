import { GitHubContent } from "@beep/github/GitHubContent";
import { GitHubRepository } from "@beep/github/GitHubRepository";
import { assert, describe, it } from "@effect/vitest";
import { assertNone } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { harness } from "./support/harness.ts";
import type { Reply } from "./support/fixtures.ts";

const JsonObject = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));

describe("GitHubRepository", () => {
  const repository: Reply = {
    status: 200,
    body: { default_branch: "trunk", node_id: "R_kg1", allow_auto_merge: true, name: "widget" },
  };

  {
    const { base } = harness([repository]);
    it.layer(GitHubRepository.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("defaultBranch is one expression", () =>
        Effect.gen(function* () {
          const value = yield* Effect.flatMap(GitHubRepository, (repo) => repo.defaultBranch);
          assert.strictEqual(value, "trunk");
        })
      );
    });
  }

  {
    const { base } = harness([repository]);
    it.layer(GitHubRepository.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("nodeId reads the GraphQL id the mutations need", () =>
        Effect.gen(function* () {
          const value = yield* Effect.flatMap(GitHubRepository, (repo) => repo.nodeId);
          assert.strictEqual(value, "R_kg1");
        })
      );
    });
  }

  {
    const { base } = harness([repository]);
    it.layer(GitHubRepository.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("settings hands back the faithful payload, not a re-declaration", () =>
        Effect.gen(function* () {
          const value = yield* Effect.flatMap(GitHubRepository, (repo) => repo.settings);
          assert.strictEqual(value.allow_auto_merge, true);
          assert.strictEqual(value.name, "widget");
        })
      );
    });
  }

  {
    const { script, base } = harness([repository]);
    it.layer(GitHubRepository.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("updateSettings PATCHes the coordinate in", () =>
        Effect.gen(function* () {
          yield* Effect.flatMap(GitHubRepository, (repo) => repo.updateSettings({ allow_auto_merge: false }));
          assert.strictEqual(script.calls[0]?.method, "PATCH");
          const value2 = yield* Schema.decodeEffect(JsonObject)(script.calls[0]?.body ?? "{}");
          assert.deepStrictEqual(value2, {
            allow_auto_merge: false,
          });
        })
      );
    });
  }
});

describe("GitHubContent", () => {
  const file = (content: string, encoding = "base64"): Reply => ({
    status: 200,
    body: { type: "file", encoding, content: Buffer.from(content).toString("base64"), name: "f", path: "f" },
  });

  {
    const { base } = harness([file("hello\n")]);
    it.layer(GitHubContent.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("decodes a base64 file", () =>
        Effect.gen(function* () {
          const value = yield* Effect.flatMap(GitHubContent, (content) => content.getFile("README.md"));
          assert.strictEqual(value, "hello\n");
        })
      );
    });
  }

  {
    const { script, base } = harness([file("x")]);
    it.layer(GitHubContent.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("passes a ref through", () =>
        Effect.gen(function* () {
          yield* Effect.flatMap(GitHubContent, (content) => content.getFile("a.txt", { ref: "v1.0.0" }));
          assert.strictEqual(script.queryOf(0).get("ref"), "v1.0.0");
        })
      );
    });
  }

  {
    const { base } = harness([{ status: 200, body: [{ type: "file", name: "a" }] }]);
    it.layer(GitHubContent.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("refuses a directory rather than reading it as a file", () =>
        Effect.gen(function* () {
          const error = yield* Effect.flip(Effect.flatMap(GitHubContent, (content) => content.getFile("src")));
          assert.include(error.reason, "directory");
        })
      );
    });
  }

  {
    const { base } = harness([{ status: 200, body: { type: "file", encoding: "none", content: "" } }]);
    it.layer(GitHubContent.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("refuses a non-base64 encoding rather than decoding garbage", () =>
        Effect.gen(function* () {
          const error = yield* Effect.flip(Effect.flatMap(GitHubContent, (content) => content.getFile("big.bin")));
          assert.include(error.reason, "too large");
        })
      );
    });
  }

  {
    const { base } = harness([{ status: 404, body: { message: "Not Found" } }]);
    it.layer(GitHubContent.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("getFileOption reads absence as none", () =>
        Effect.gen(function* () {
          const value = yield* Effect.flatMap(GitHubContent, (content) => content.getFileOption("missing.md"));
          assertNone(value);
        })
      );
    });
  }
});
