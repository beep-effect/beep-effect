import { GitHubError } from "@beep/github/GitHubError";
import { PullRequest, PullRequestInfo, UpsertedPullRequest } from "@beep/github/PullRequest";
import { CommentMarker, PullRequestComment } from "@beep/github/PullRequestComment";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { assert, describe, it } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Schema from "effect/Schema";
import { linkNext } from "./support/fixtures.ts";
import { harness } from "./support/harness.ts";

const JsonComment = Schema.fromJsonString(Schema.Struct({ body: Schema.String }));
const JsonGraphQL = Schema.fromJsonString(Schema.Struct({ query: Schema.String, variables: Schema.Unknown }));
const NearbyMarkerParts = Schema.Struct({
  namespace: Schema.Literals(["a", "ab", "b", "ba"]),
  key: Schema.Literals(["a", "ab", "b", "ba"]),
});

describe("CommentMarker", () => {
  it("renders an HTML comment nobody sees", () => {
    assert.strictEqual(CommentMarker.make({ namespace: "acme", key: "release" }).html, "<!-- acme:release -->");
  });

  it("matches only its own marker", () => {
    const marker = CommentMarker.make({ namespace: "acme", key: "release" });
    assert.isTrue(marker.matches("hello\n\n<!-- acme:release -->"));
    assert.isFalse(marker.matches("hello\n\n<!-- acme:other -->"));
  });

  it.prop(
    "recognizes another marker only when namespace and key are both the same",
    [Arbitrary.schema(NearbyMarkerParts), Arbitrary.schema(NearbyMarkerParts)],
    ([left, right]) =>
      CommentMarker.make(left).matches(CommentMarker.make(right).html) ===
      (left.namespace === right.namespace && left.key === right.key),
    { arbitrary: fcRuns(100) }
  );

  it("needs no client, no layer and no vendor name baked into the library", () => {
    assert.strictEqual(CommentMarker.make({ namespace: "anyone", key: "k" }).html, "<!-- anyone:k -->");
  });
});

describe("PullRequestComment", () => {
  const comment = (id: number, body: string) => ({ id, body, html_url: `https://x/${id}` });
  const marker = CommentMarker.make({ namespace: "acme", key: "release" });

  {
    const { script, base } = harness([
      {
        status: 200,
        body: [comment(1, "chatter"), comment(2, "more")],
        headers: linkNext("https://api.github.com/repositories/1/issues/5/comments?page=2"),
      },
      { status: 200, body: [comment(3, `sticky\n\n${marker.html}`)] },
    ]);
    it.layer(PullRequestComment.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("find PAGINATES, so a busy pull request does not lose the marker", () =>
        Effect.gen(function* () {
          const value = yield* Effect.flatMap(PullRequestComment, (comments) => comments.find(5, marker));
          assert.strictEqual(O.getOrThrow(value).id, 3);
          assert.strictEqual(script.count(), 2);
        })
      );
    });
  }

  {
    const { script, base } = harness([
      { status: 200, body: [] },
      { status: 201, body: comment(9, "x") },
    ]);
    it.layer(PullRequestComment.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("upsert posts when there is nothing marked yet", () =>
        Effect.gen(function* () {
          yield* Effect.flatMap(PullRequestComment, (comments) => comments.upsert(5, marker, "the body"));
          assert.strictEqual(script.calls[1]?.method, "POST");
          assert.include((yield* Schema.decodeEffect(JsonComment)(script.calls[1]?.body ?? "{}")).body, marker.html);
        })
      );
    });
  }

  {
    const { script, base } = harness([
      { status: 200, body: [comment(9, `old\n\n${marker.html}`)] },
      { status: 200, body: comment(9, "new") },
    ]);
    it.layer(PullRequestComment.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("upsert edits the marked comment when there is one", () =>
        Effect.gen(function* () {
          yield* Effect.flatMap(PullRequestComment, (comments) => comments.upsert(5, marker, "the body"));
          assert.strictEqual(script.calls[1]?.method, "PATCH");
          assert.include(script.calls[1]?.path ?? "", "/issues/comments/9");
        })
      );
    });
  }
});

describe("PullRequest", () => {
  const pull = (number: number, extra: Record<string, unknown> = {}) => ({
    number,
    node_id: `PR_${number}`,
    html_url: `https://x/${number}`,
    title: `pr ${number}`,
    state: "open",
    head: { ref: "feature", sha: "feature-sha" },
    base: { ref: "main", sha: "base-sha" },
    draft: false,
    merged: false,
    merged_at: null,
    ...extra,
  });

  {
    const { script, base } = harness([
      { status: 200, body: [pull(12, { merged_at: "2026-01-01T00:00:00Z", state: "closed" })] },
    ]);
    it.layer(PullRequest.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("listAssociatedWithCommit answers the question it is named for", () =>
        Effect.gen(function* () {
          const value = yield* Effect.flatMap(PullRequest, (pulls) => pulls.listAssociatedWithCommit("abc123"));
          assert.strictEqual(value[0]?.number, 12);
          assertSome(value[0]?.mergedAt ?? O.none(), O.getOrThrow(value[0]?.mergedAt ?? O.none()));
          assert.include(script.calls[0]?.path ?? "", "/commits/abc123/pulls");
        })
      );
    });
  }

  {
    const { base } = harness([
      ...[{ status: 200, body: pull(4, { body: "prior description" }) }],
      ...[{ status: 200, body: [pull(4, { body: "prior description" })] }],
    ]);
    it.layer(PullRequest.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("carries the prior description, the input that marker-based body management reads", () =>
        Effect.gen(function* () {
          const value = yield* Effect.flatMap(PullRequest, (pulls) => pulls.get(4));
          assert.strictEqual(value.body, "prior description");

          const listed = yield* Effect.flatMap(PullRequest, (pulls) => pulls.list());
          assert.strictEqual(listed[0]?.body, "prior description", "list shares the projection");
        })
      );
    });
  }

  {
    const { base } = harness([{ status: 200, body: pull(5, { body: null }) }]);
    it.layer(PullRequest.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("a null description projects as absent, not as a value", () =>
        Effect.gen(function* () {
          const value = yield* Effect.flatMap(PullRequest, (pulls) => pulls.get(5));
          assert.isUndefined(
            value.body,
            "GitHub sends body: null, and the projection omits the key rather than inventing one"
          );
        })
      );
    });
  }

  {
    const { base } = harness([{ status: 200, body: pull(1) }]);
    it.layer(PullRequest.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("mergedAt is none for an open pull request", () =>
        Effect.gen(function* () {
          const value = yield* Effect.flatMap(PullRequest, (pulls) => pulls.get(1));
          assertNone(value.mergedAt);
          assert.isFalse(value.merged);
        })
      );
    });
  }

  {
    const { base } = harness([{ status: 200, body: pull(9) }]);
    it.layer(PullRequest.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("carries the head and base shas alongside the branch names", () =>
        Effect.gen(function* () {
          const value = yield* Effect.flatMap(PullRequest, (pulls) => pulls.get(9));
          assert.strictEqual(value.head, "feature");
          assert.strictEqual(value.headSha, "feature-sha");
          assert.strictEqual(value.base, "main");
          assert.strictEqual(value.baseSha, "base-sha", "base.sha answers which commit the branch came from");
        })
      );
    });
  }

  {
    const { script, base } = harness([
      {
        status: 200,
        body: [
          { filename: "a.txt", status: "modified", additions: 1, deletions: 2 },
          { filename: "new.txt", status: "renamed", additions: 0, deletions: 0, previous_filename: "old.txt" },
        ],
      },
    ]);
    it.layer(PullRequest.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("listFiles carries the status, not the path alone", () =>
        Effect.gen(function* () {
          const value = yield* Effect.flatMap(PullRequest, (pulls) => pulls.listFiles(7));
          assert.deepStrictEqual(
            A.map(value, (file) => file.path),
            ["a.txt", "new.txt"]
          );
          assert.strictEqual(
            value[0]?.status,
            "modified",
            "the endpoint answers the diff-entry shape of the single-commit read"
          );
          assert.strictEqual(value[1]?.status, "renamed");
          assert.strictEqual(value[1]?.previousPath, "old.txt");
          assert.include(script.calls[0]?.path ?? "", "/pulls/7/files");
        })
      );
    });
  }

  {
    const { base } = harness([
      { status: 200, body: [{ filename: "a.txt", status: "future_status", additions: 1, deletions: 0 }] },
    ]);
    it.layer(PullRequest.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("listFiles rejects an unknown file status through GitHubError", () =>
        Effect.gen(function* () {
          const value = yield* Effect.flatMap(PullRequest, (pulls) => Effect.flip(pulls.listFiles(7)));
          assert.instanceOf(value, GitHubError);
          assert.strictEqual(value.kind, "decode");
          assert.strictEqual(value.operation, "PullRequest.listFiles");
          assert.isDefined(value.cause);
        })
      );
    });
  }

  {
    const { script, base } = harness([
      { status: 200, body: [] },
      { status: 201, body: pull(3) },
    ]);
    it.layer(PullRequest.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("upsert opens one when none is open", () =>
        Effect.gen(function* () {
          const value = yield* Effect.flatMap(PullRequest, (pulls) =>
            pulls.upsert({ title: "t", head: "feature", base: "main" })
          );
          assert.isTrue(value.created);
          assert.strictEqual(script.calls[1]?.method, "POST");
        })
      );
    });
  }

  {
    const { script, base } = harness([
      { status: 200, body: [pull(3)] },
      { status: 200, body: pull(3, { title: "t2" }) },
    ]);
    it.layer(PullRequest.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("upsert updates the open one when there is one", () =>
        Effect.gen(function* () {
          const value = yield* Effect.flatMap(PullRequest, (pulls) =>
            pulls.upsert({ title: "t2", head: "feature", base: "main" })
          );
          assert.isFalse(value.created);
          assert.strictEqual(script.calls[1]?.method, "PATCH");
        })
      );
    });
  }

  {
    const { base } = harness([
      { status: 200, body: [] },
      { status: 201, body: pull(3) },
      { status: 200, body: [pull(3)] },
      { status: 200, body: pull(3, { title: "t2" }) },
    ]);
    it.layer(PullRequest.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("upsert returns schema-valid plain objects for create and update", () =>
        Effect.gen(function* () {
          const value = yield* Effect.flatMap(PullRequest, (pulls) =>
            Effect.gen(function* () {
              const created = yield* pulls.upsert({ title: "t", head: "feature", base: "main" });
              const updated = yield* pulls.upsert({ title: "t2", head: "feature", base: "main" });
              return { created, updated };
            })
          );
          assert.isTrue(Schema.is(UpsertedPullRequest)(value.created));
          assert.isTrue(Schema.is(UpsertedPullRequest)(value.updated));
          assert.deepStrictEqual(
            value.created,
            UpsertedPullRequest.make({ pullRequest: value.created.pullRequest, created: true })
          );
          assert.deepStrictEqual(
            value.updated,
            UpsertedPullRequest.make({ pullRequest: value.updated.pullRequest, created: false })
          );
          assert.strictEqual(value.created.pullRequest.number, 3);
          assert.strictEqual(value.updated.pullRequest.title, "t2");
        })
      );
    });
  }

  {
    const { script, base } = harness([
      { status: 200, body: [] },
      { status: 201, body: pull(3) },
    ]);
    it.layer(PullRequest.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("upsert qualifies the head branch with the owner", () =>
        Effect.gen(function* () {
          yield* Effect.flatMap(PullRequest, (pulls) => pulls.upsert({ title: "t", head: "feature", base: "main" }));
          assert.strictEqual(script.queryOf(0).get("head"), "acme:feature");
        })
      );
    });
  }

  const info = PullRequestInfo.make({
    number: 3,
    nodeId: "PR_3",
    url: "https://x/3",
    title: "t",
    state: "open",
    head: "feature",
    headSha: "feature-sha",
    base: "main",
    baseSha: "base-sha",
    draft: false,
    merged: false,
    mergedAt: O.none(),
  });

  {
    const { script, base } = harness([{ status: 200, body: { data: {} } }]);
    it.layer(PullRequest.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("setAutoMerge is its own call, carrying the GraphQL merge method", () =>
        Effect.gen(function* () {
          yield* Effect.flatMap(PullRequest, (pulls) => pulls.setAutoMerge(info, "squash"));
          const body = yield* Schema.decodeEffect(JsonGraphQL)(script.calls[0]?.body ?? "{}");
          assert.include(body.query, "enablePullRequestAutoMerge");
          assert.deepStrictEqual(
            body.variables,
            { pullRequestId: "PR_3", mergeMethod: "SQUASH" },
            "GraphQL spells merge methods in capitals; REST does not"
          );
        })
      );
    });
  }

  {
    const { script, base } = harness([{ status: 200, body: { data: {} } }]);
    it.layer(PullRequest.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("setAutoMerge off sends the disable mutation", () =>
        Effect.gen(function* () {
          yield* Effect.flatMap(PullRequest, (pulls) => pulls.setAutoMerge(info, "off"));
          const body = yield* Schema.decodeEffect(JsonGraphQL)(script.calls[0]?.body ?? "{}");
          assert.include(body.query, "disablePullRequestAutoMerge");
          assert.deepStrictEqual(body.variables, { pullRequestId: "PR_3" });
        })
      );
    });
  }

  {
    const { base } = harness([{ status: 201, body: pull(4) }]);
    it.layer(PullRequest.layer.pipe(Layer.provideMerge(base)), { timeout: "30 seconds" })((it) => {
      it.effect("a create that succeeds is not failed by auto-merge", () =>
        Effect.gen(function* () {
          const value = yield* Effect.flatMap(PullRequest, (pulls) =>
            pulls.create({ title: "t", head: "feature", base: "main" })
          );
          assert.strictEqual(value.number, 4);
        })
      );
    });
  }
});
