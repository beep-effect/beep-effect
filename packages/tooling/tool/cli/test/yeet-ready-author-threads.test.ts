import { ReviewThreadActor, ReviewThreadComment, ReviewThreadNode, ReviewThreads } from "@beep/github/ReviewThread";
import {
  authorOnlyThreads,
  decideYeetReadyGate,
  deriveYeetMergeReady,
  isAuthorOnlyReviewThread,
  onlyAuthorThreadsOutstanding,
  YeetReadyPullRequestRead,
  YeetStatusArtifact,
  YeetStatusRemote,
  yeetStatusThreadTriageForTesting,
} from "@beep/repo-cli/test/Yeet";
import { describe, expect, it } from "@effect/vitest";
import { assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as O from "effect/Option";

const AUTHOR = "octocat";
const owner = ReviewThreadActor.makeOption({ login: AUTHOR, isBot: false });
const reviewer = ReviewThreadActor.makeOption({ login: "reviewer", isBot: false });
const ownBot = ReviewThreadActor.makeOption({ login: AUTHOR, isBot: true });

const threadOf = (
  id: string,
  authors: ReadonlyArray<O.Option<ReviewThreadActor>>,
  overrides: Partial<Pick<ReviewThreadNode, "isResolved" | "commentsTruncated" | "resolvedBy">> = {}
) => {
  const comments = A.map(authors, (author, index) =>
    ReviewThreadComment.make({
      id: `${id}-${index}`,
      databaseId: O.some(index + 1),
      author,
      body: "Merge hold: do not merge yet.",
      path: "src/a.ts",
      line: O.some(3),
      originalLine: O.none(),
      createdAt: "2026-12-24T11:28:54Z",
      url: "https://example.invalid/thread",
    })
  );
  return ReviewThreadNode.make({
    id,
    isResolved: false,
    isOutdated: false,
    isCollapsed: false,
    path: "src/a.ts",
    line: O.some(3),
    startLine: O.none(),
    diffSide: "RIGHT",
    resolvedBy: O.none(),
    comments,
    commentsTruncated: false,
    newestComment: A.last(comments),
    ...overrides,
  });
};

const hold = threadOf("PRRT_hold", [owner, owner]);
const finding = threadOf("PRRT_finding", [reviewer]);

const closeoutWith = (issueCount: number) =>
  YeetStatusArtifact.make({ detail: "closeout", issueCount, path: "pr-closeout.json", state: "present" });

const remoteWith = (threads: ReadonlyArray<ReviewThreadNode>) => {
  const triage = yeetStatusThreadTriageForTesting(
    ReviewThreads.make({ pullRequestAuthor: O.some(AUTHOR), threads: [...threads] })
  );
  return YeetStatusRemote.make({
    available: true,
    checked: true,
    detail: "PR #42 OPEN",
    state: "OPEN",
    number: 42,
    isDraft: true,
    headSha: O.some("abc1234def"),
    unresolvedReviewThreadCount: triage.counts.unresolved,
    unresolvedThreads: O.some(triage.unresolvedThreads),
    followUpThreadCount: triage.counts.followUp,
  });
};

const readWith = (threads: ReadonlyArray<ReviewThreadNode>, issueCount = 0) => {
  const remote = remoteWith(threads);
  const closeout = closeoutWith(issueCount);
  return YeetReadyPullRequestRead.make({
    remote,
    mergeReady: deriveYeetMergeReady(closeout, remote),
    onlyAuthorThreads: onlyAuthorThreadsOutstanding(closeout, remote),
  });
};

const threadsResolved = (read: YeetReadyPullRequestRead) =>
  O.map(read.mergeReady, (ready) => ready.criteria.threadsResolved);

describe("author-only review threads", () => {
  it.each([
    ["the author alone, however often", hold, true],
    ["a reviewer", finding, false],
    ["the author, then a reviewer", threadOf("PRRT_1", [owner, reviewer]), false],
    ["a reviewer, then the author", threadOf("PRRT_2", [reviewer, owner]), false],
    ["a commenter GitHub no longer names", threadOf("PRRT_3", [owner, O.none()]), false],
    ["a bot under the author's login", threadOf("PRRT_4", [ownBot]), false],
    ["nobody", threadOf("PRRT_5", []), false],
    ["more comments than were read", threadOf("PRRT_6", [owner], { commentsTruncated: true }), false],
    ["the author, on a resolved thread", threadOf("PRRT_7", [owner], { isResolved: true }), false],
  ] as const)("recognizes a thread with comments from %s", (_name, thread, expected) => {
    expect(isAuthorOnlyReviewThread(thread, O.some(AUTHOR))).toBe(expected);
    expect(isAuthorOnlyReviewThread(O.some(AUTHOR))(thread)).toBe(expected);
  });

  it("recognizes none when the pull request author is unknown", () => {
    expect(isAuthorOnlyReviewThread(hold, O.none())).toBe(false);
  });

  it("marks only the author's threads in the status summary", () => {
    expect(A.map(authorOnlyThreads(remoteWith([hold, finding])), (thread) => thread.threadId)).toEqual(["PRRT_hold"]);
    expect(authorOnlyThreads(YeetStatusRemote.make({ available: true, checked: true, detail: "no rows" }))).toEqual([]);
  });
});

describe("yeet ready with a merge-hold thread open", () => {
  it("flips the draft while the merge verdict still fails on the thread", () => {
    const read = readWith([hold]);
    expect(decideYeetReadyGate(read)).toMatchObject({ _tag: "flip", prNumber: 42 });
    assertSome(threadsResolved(read), false);
  });

  it("does not count the closeout issue the hold itself raised", () => {
    expect(decideYeetReadyGate(readWith([hold], 1))).toMatchObject({ _tag: "flip" });
  });

  it.each([
    ["a reviewer's thread is open beside the hold", readWith([hold, finding])],
    ["a reviewer has commented on the hold", readWith([threadOf("PRRT_8", [owner, reviewer])])],
    [
      "a reviewer spoke last on a thread the author resolved",
      readWith([hold, threadOf("PRRT_9", [owner, reviewer], { isResolved: true, resolvedBy: O.some(AUTHOR) })]),
    ],
    ["closeout recorded more thread issues than there are holds", readWith([hold], 2)],
  ] as const)("refuses when %s", (_name, read) => {
    expect(decideYeetReadyGate(read)).toMatchObject({ _tag: "blocked", blocker: "threads-resolved" });
  });

  it("reads a pull request without open threads as before", () => {
    const closeout = closeoutWith(0);
    expect(onlyAuthorThreadsOutstanding(closeout, remoteWith([]))).toBe(false);
    expect(onlyAuthorThreadsOutstanding(remoteWith([hold]))(closeout)).toBe(true);
    expect(decideYeetReadyGate(readWith([]))).toMatchObject({ _tag: "flip" });
  });
});
