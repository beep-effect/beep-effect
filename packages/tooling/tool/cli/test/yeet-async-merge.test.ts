import { GithubPullRequestRecord } from "@beep/repo-cli/test/SharedInternals";
import {
  MergeGateCheckAtMerge,
  MergeGateMerge,
  MergeGateMerged,
  mergeGateRequestsBypass,
  mergeYeetGhAtHead,
  renderMergeGateMergedLine,
} from "@beep/repo-cli/test/Yeet";
import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as Str from "effect/String";
import { recordedGithub } from "./support/YeetGithub.ts";
import type { GithubAnswer } from "./support/YeetGithub.ts";

const HEAD = Str.repeat(40)("a");
const MERGE = Str.repeat(40)("b");
const PR = 7;

const accepted: GithubAnswer = {
  status: 202,
  body: {
    status: "pending",
    details: {
      message: "Merge request enqueued.",
      uuid: "d1db8402-40d9-4256-bf1c-17e01c212344",
      merge_method: "squash",
      merge_action: "direct_merge",
      expected_head_sha: HEAD,
      bypass_rules: false,
    },
  },
};
const merged: GithubAnswer = {
  body: { status: "merged", details: { message: "Pull request was merged.", sha: MERGE } },
};
const failed = (message: string): GithubAnswer => ({ status: 200, body: { status: "failed", details: { message } } });

describe("merge-gate bypass and merge line", () => {
  const met = (relaxed: boolean, atMerge: ReadonlyArray<MergeGateCheckAtMerge>) =>
    MergeGateMerge.make({
      prNumber: PR,
      headSha: HEAD,
      commitTitle: "fix: x (#7)",
      commitMessage: "",
      windowAgeSeconds: 1260,
      tolerated: [],
      relaxed,
      atMerge,
    });
  const red = MergeGateCheckAtMerge.make({
    check: "Lint",
    state: "red",
    required: true,
    attribution: "inherited: run 1 failure on merge-base 2c1cb448ba",
  });

  it("requests a bypass only for a relaxed merge that records a red", () => {
    expect(mergeGateRequestsBypass(met(false, []))).toBe(false);
    expect(mergeGateRequestsBypass(met(false, [red]))).toBe(false);
    expect(mergeGateRequestsBypass(met(true, []))).toBe(false);
    expect(mergeGateRequestsBypass(met(true, [red]))).toBe(true);
  });

  it("names merge-async and a requested bypass on the merge line", () => {
    const merge = (bypassRequested: boolean) =>
      MergeGateMerged.make({
        prNumber: PR,
        mergeSha: MERGE,
        commitTitle: "fix: x (#7)",
        bypassRequested,
      });
    expect(renderMergeGateMergedLine(merge(false))).toBe('MERGED #7 -> bbbbbbbbbb "fix: x (#7)" via merge-async');
    expect(renderMergeGateMergedLine(merge(true))).toBe(
      'MERGED #7 -> bbbbbbbbbb "fix: x (#7)" via merge-async, rules bypass requested (S11)'
    );
  });
});

describe("yeet gh merge step", () => {
  const pull = GithubPullRequestRecord.make({
    number: PR,
    nodeId: "PR_kw",
    title: "feat: x",
    body: "",
    state: "open",
    draft: false,
    merged: false,
    mergeableState: O.some("clean"),
    headRef: "feat/x",
    headSha: HEAD,
    baseRef: "main",
    baseSha: "base000000",
    htmlUrl: "https://github.com/o/r/pull/7",
    author: "octocat",
    labels: [],
    createdAt: DateTime.makeUnsafe("2026-11-10T00:00:00Z"),
    updatedAt: DateTime.makeUnsafe("2026-11-10T00:00:00Z"),
  });

  it.effect("merges through merge-async with the titled, folded body and the tolerated checks", () =>
    Effect.gen(function* () {
      const recorded = recordedGithub(() => merged);
      yield* mergeYeetGhAtHead(PR, pull, ["Heavy / Coverage Regression=flake"]).pipe(recorded.provide);
      const body = recorded.calls[0]?.body;
      expect(body).toMatchObject({ sha: HEAD, commit_title: "feat: x (#7)", bypass_rules: false });
      // The body is folded under 100 characters per line for server-side commitlint.
      const message =
        P.hasProperty(body, "commit_message") && P.isString(body.commit_message) ? body.commit_message : "";
      expect(Str.replaceAll("\n", " ")(message)).toBe(
        `Squash-merged at ${HEAD} by beep yeet gh merge. Tolerated: Heavy / Coverage Regression=flake.`
      );
    })
  );

  it.effect("exits as a hold with GitHub's sentence when the merge fails", () =>
    Effect.gen(function* () {
      const sentence = "A conversation must be resolved before this pull request can be merged.";
      const error = yield* mergeYeetGhAtHead(PR, pull, []).pipe(
        recordedGithub((call) => (call.method === "PUT" ? accepted : failed(sentence))).provide,
        Effect.flip
      );
      expect(error.message).toBe(`[gh] not merged #7: merge-async failed: ${sentence}`);
      expect(P.hasProperty(error, "exitCode") ? error.exitCode : undefined).toBe(75);
    })
  );
});
