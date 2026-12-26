import * as Package from "@beep/github-reporting";
import * as GitHubMarkdownModule from "@beep/github-reporting/GitHubMarkdown";
import { assert, describe, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as R from "effect/Record";
import * as Str from "effect/String";

const runtimeExports = (module: Readonly<Record<string, unknown>>): ReadonlyArray<string> =>
  A.sort(R.keys(module), Str.Order);

describe("@beep/github-reporting root entry point", () => {
  it("re-exports every runtime member of GitHubMarkdown, and nothing else", () => {
    assert.deepStrictEqual(runtimeExports(Package), runtimeExports(GitHubMarkdownModule));
  });

  it("re-exports the leaf bindings themselves, not copies", () => {
    assert.strictEqual(Package.GitHubMarkdown, GitHubMarkdownModule.GitHubMarkdown);
  });
});
