import { GitHubError } from "@beep/github/GitHubError";
import { YeetCommandError, YeetHandlerErrorKind, yeetHandlerErrorKind } from "@beep/repo-cli/commands/Yeet";
import { BuildYeetVerdictInput, buildYeetVerdict, YeetVerdictJson } from "@beep/repo-cli/test/Yeet";
import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Str from "effect/String";

describe("yeet handler error kind", () => {
  const github = (kind: GitHubError["kind"]) =>
    GitHubError.make({ kind, operation: "GET /repos/{owner}/{repo}/pulls", reason: "fixture", status: 403 });
  const failure = (fields: Partial<Pick<YeetCommandError, "handlerErrorKind" | "cause">>) =>
    YeetCommandError.make({ message: "Failed to inspect current branch pull request through GitHub REST", ...fields });

  it("lets the raise site's kind win, then reads a GitHubError cause by its structural kind", () => {
    assertSome(
      yeetHandlerErrorKind(failure({ handlerErrorKind: "publish-input", cause: github("rateLimited") })),
      "publish-input"
    );
    assertSome(yeetHandlerErrorKind(failure({ cause: github("rateLimited") })), "github-rate-limit");
    assertSome(yeetHandlerErrorKind(failure({ cause: github("transport") })), "github-transport");
    assertSome(yeetHandlerErrorKind(failure({ cause: github("unauthorized") })), "github-transport");
  });

  it("names no kind for an error neither the site nor a GitHub cause types", () => {
    pipe(failure({}), yeetHandlerErrorKind, assertNone);
    pipe(
      failure({ cause: YeetCommandError.make({ message: "API rate limit exceeded" }) }),
      yeetHandlerErrorKind,
      assertNone
    );
  });

  it("closes the kind domain over the four residual classes", () => {
    expect(YeetHandlerErrorKind.literals).toEqual([
      "publish-input",
      "review-threads",
      "github-rate-limit",
      "github-transport",
    ]);
  });
});

describe("yeet verdict handler error kind", () => {
  const input = (fields: Partial<Pick<BuildYeetVerdictInput, "handlerErrorKind">>) =>
    BuildYeetVerdictInput.make({
      attemptId: O.some("5d2e8c4a-1b3f-4e6a-8c9d-000000000001"),
      base: "origin/main",
      branch: "fix/certainty-handler-errors",
      createdAt: "2026-11-10T00:10:00.000Z",
      executed: [],
      head: "HEAD",
      message:
        "Yeet merge readiness requires zero outstanding review threads; found 1 (1 unresolved, 0 reviewer follow-up)",
      mode: "monitor",
      outcome: "failure",
      packetPaths: [],
      planned: [],
      runId: "fix_certainty-handler-errors-0123456789ab",
      failureKind: "handler-error",
      ...fields,
    });

  it.effect("records the kind only when the handler error named one", () =>
    Effect.gen(function* () {
      const typed = buildYeetVerdict(input({ handlerErrorKind: "review-threads" }));
      expect(typed.handlerErrorKind).toBe("review-threads");
      const typedJson = yield* YeetVerdictJson.encode(typed);
      expect(Str.includes('"handlerErrorKind":"review-threads"')(typedJson)).toBe(true);
      const decoded = yield* YeetVerdictJson.decode(typedJson);
      expect(decoded.handlerErrorKind).toBe("review-threads");

      const untyped = buildYeetVerdict(input({}));
      const untypedJson = yield* YeetVerdictJson.encode(untyped);
      expect(Str.includes("handlerErrorKind")(untypedJson)).toBe(false);
    })
  );
});
