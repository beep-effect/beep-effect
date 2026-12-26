import { Git, GitCommandError } from "@beep/git/Git";
import { runRepoCommandCapture } from "@beep/repo-cli/test/RepoRun";
import {
  checkFinalCheckRefresh,
  checkFinalCheckRewriteCarry,
  FINAL_CHECK_RECEIPT_DIR,
  FinalCheckReceipt,
  finalCheckPatchIdentityDigest,
  finalCheckRefreshAllowance,
  findFinalCheckRefreshReceipt,
  layerYeetHeadMoveClassifierTest,
  PATCH_IDENTITY_DIFF_FLAGS,
  runGitFoldedStdout,
  YeetHeadMoveChanged,
  YeetHeadMoveClassifier,
  YeetHeadMoveUnchanged,
} from "@beep/repo-cli/test/Yeet";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { assertInclude, assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import {
  commit,
  configureHostileGit,
  FILE_B,
  hostileGitConfig,
  stack,
  writeHostileGitAttributes,
} from "./support/YeetHeadMove.ts";

// `Git` rides beside the platform services: repo-cli's typed git readers take it from the context (W1a).
const gitLayer = Git.layer.pipe(Layer.provide(NodeServices.layer));

const SCHEMA_FIRST = "standards/schema-first.inventory.jsonc";
const SPEC = "goals/demo/SPEC.md";

const receiptFor = (
  headSha: string,
  overrides: Partial<{ readonly verdict: "pass" | "fail"; readonly complete: boolean }> = {}
) =>
  FinalCheckReceipt.make({
    headSha,
    mergeBase: Str.repeat(40)("0"),
    base: "main",
    complete: true,
    verdict: "pass",
    startedAt: "2026-10-28T00:00:00.000Z",
    finishedAt: "2026-10-28T00:40:00.000Z",
    steps: [],
    expectationRewrites: [],
    ...overrides,
  });

const encodeReceipt = S.encodeEffect(S.fromJsonString(FinalCheckReceipt));

// A receipt as a pre-versioning `yeet final-check` wrote it: v1, no gate set.
const legacyV1ReceiptJson = (headSha: string) =>
  `{"schemaVersion":"yeet-final-check/v1","headSha":"${headSha}","mergeBase":"${Str.repeat(40)("0")}","base":"main","complete":true,"verdict":"pass","startedAt":"2026-10-28T00:00:00.000Z","finishedAt":"2026-10-28T00:40:00.000Z","steps":[],"expectationRewrites":[]}\n`;

const git = Effect.fn("FinalCheckRefreshTest.git")(function* (cwd: string, args: ReadonlyArray<string>) {
  const result = yield* runRepoCommandCapture("git", args, cwd);
  expect(result.exitCode, result.output).toBe(0);
  return Str.trim(result.output);
});

const writeFile = Effect.fn("FinalCheckRefreshTest.writeFile")(function* (
  repoRoot: string,
  file: string,
  text: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.makeDirectory(path.dirname(path.join(repoRoot, file)), { recursive: true });
  yield* fs.writeFileString(path.join(repoRoot, file), text);
});

const commitAll = Effect.fn("FinalCheckRefreshTest.commitAll")(function* (repoRoot: string, message: string) {
  yield* git(repoRoot, ["add", "--all"]);
  yield* git(repoRoot, ["commit", "--quiet", "--allow-empty", "-m", message]);
  return yield* git(repoRoot, ["rev-parse", "HEAD"]);
});

const writeReceipt = (repoRoot: string, receipt: FinalCheckReceipt) =>
  Effect.flatMap(encodeReceipt(receipt), (text) =>
    writeFile(repoRoot, `${FINAL_CHECK_RECEIPT_DIR}/${receipt.headSha}.json`, text)
  );

// Each scenario owns a scoped real repository: its mutations and receipts must
// not be shared with another test. NodeServices is shared by the outer layer.
const makeMergedLane = Effect.fn("FinalCheckRefreshTest.makeMergedLane")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const repoRoot = yield* fs.makeTempDirectoryScoped({ prefix: "final-check-refresh-" });
  const run = (args: ReadonlyArray<string>) => git(repoRoot, args);
  yield* run(["init", "--quiet", "-b", "main"]);
  yield* run(["config", "user.email", "final-check-refresh@example.invalid"]);
  yield* run(["config", "user.name", "Final Check Refresh Test"]);
  yield* run(["config", "commit.gpgsign", "false"]);
  yield* writeFile(repoRoot, ".gitignore", ".beep/\n");
  yield* writeFile(repoRoot, "src/a.ts", "export const a = 1;\n");
  yield* writeFile(repoRoot, "src/b.ts", "export const b = 1;\n");
  yield* writeFile(repoRoot, SCHEMA_FIRST, '{ "entries": ["main-0"] }\n');
  yield* writeFile(repoRoot, SPEC, "# Demo\n\nstatus: active\n");
  yield* commitAll(repoRoot, "main 0");
  yield* run(["switch", "--quiet", "-c", "lane"]);
  yield* writeFile(repoRoot, "src/a.ts", "export const a = 2;\n");
  const receiptHead = yield* commitAll(repoRoot, "lane: code");
  yield* writeReceipt(repoRoot, receiptFor(receiptHead));
  yield* run(["switch", "--quiet", "main"]);
  yield* writeFile(repoRoot, "src/b.ts", "export const b = 2;\n");
  yield* writeFile(repoRoot, SCHEMA_FIRST, '{ "entries": ["main-0", "main-1"] }\n');
  yield* commitAll(repoRoot, "main 1");
  yield* run(["switch", "--quiet", "lane"]);
  yield* run(["merge", "--quiet", "--no-ff", "--no-edit", "main"]);
  const mergeHead = yield* run(["rev-parse", "HEAD"]);
  return { repoRoot, receiptHead, mergeHead };
});

const refreshAt = (repoRoot: string, head: string) =>
  checkFinalCheckRefresh(repoRoot, "main", head).pipe(Effect.map(O.getOrThrow));

const ownPaths = (verdict: { readonly ownChanges: ReadonlyArray<{ readonly path: string }> }) =>
  A.map(verdict.ownChanges, (change) => change.path);

describe("finalCheckRefreshAllowance", () => {
  it("admits the regenerated inventories and goal-packet files, nothing else", () => {
    assertSome(finalCheckRefreshAllowance("standards/fallow.boundaries.generated.jsonc"), "standards-inventory");
    assertSome(finalCheckRefreshAllowance("standards/effect-laws.allowlist.jsonc"), "standards-inventory");
    assertSome(finalCheckRefreshAllowance("goals/demo/PLAN.md"), "goal-packet");
    assertSome(finalCheckRefreshAllowance("goals/demo/ops/manifest.json"), "goal-packet");
    assertSome(finalCheckRefreshAllowance("goals/demo/history/reuse-ledger.md"), "goal-packet");
    assertNone(finalCheckRefreshAllowance("goals/demo/ops/run.ts"));
    assertNone(finalCheckRefreshAllowance("goals/SPEC.md"));
    assertNone(finalCheckRefreshAllowance("standards/fallow.health.regression-baseline.jsonc"));
    assertNone(finalCheckRefreshAllowance("packages/demo/test/demo.test.ts"));
    assertNone(finalCheckRefreshAllowance("turbo.json"));
  });
});

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer), { timeout: "60 seconds" })(
  "checkFinalCheckRefresh against a real main merge",
  (it) => {
    it.effect("refuses an unreadable receipt on the head instead of falling back to an ancestor", () =>
      Effect.gen(function* () {
        const { repoRoot, mergeHead } = yield* makeMergedLane();
        yield* writeFile(repoRoot, `${FINAL_CHECK_RECEIPT_DIR}/${mergeHead}.json`, '{ "schemaVersion": "yeet-final');
        const verdict = yield* refreshAt(repoRoot, mergeHead);
        assertTrue(verdict._tag === "refused");
        expect(verdict.reason).toBe("malformed-receipt");
        expect(verdict.receiptHead).toBe(mergeHead);
      })
    );

    it.effect("refuses an unreadable nearer ancestor receipt instead of an older passing one", () =>
      Effect.gen(function* () {
        const { repoRoot, receiptHead } = yield* makeMergedLane();
        yield* writeFile(repoRoot, SPEC, "# Demo\n\nstatus: review\n");
        const nearer = yield* commitAll(repoRoot, "lane: packet");
        yield* writeFile(repoRoot, `${FINAL_CHECK_RECEIPT_DIR}/${nearer}.json`, "");
        yield* writeFile(repoRoot, SPEC, "# Demo\n\nstatus: completed-retained\n");
        const finalHead = yield* commitAll(repoRoot, "lane: flip packet");
        const verdict = yield* refreshAt(repoRoot, finalHead);
        assertTrue(verdict._tag === "refused");
        expect(verdict.reason).toBe("malformed-receipt");
        expect(verdict.receiptHead).toBe(nearer);
        expect(verdict.receiptHead).not.toBe(receiptHead);
      })
    );

    it.effect("refuses a receipt filed under a sha other than the head it records", () =>
      Effect.gen(function* () {
        const { repoRoot, receiptHead } = yield* makeMergedLane();
        yield* writeFile(repoRoot, SPEC, "# Demo\n\nstatus: review\n");
        const nearer = yield* commitAll(repoRoot, "lane: packet");
        const text = yield* encodeReceipt(receiptFor(receiptHead));
        yield* writeFile(repoRoot, `${FINAL_CHECK_RECEIPT_DIR}/${nearer}.json`, text);
        yield* writeFile(repoRoot, SPEC, "# Demo\n\nstatus: completed-retained\n");
        const finalHead = yield* commitAll(repoRoot, "lane: flip packet");
        const verdict = yield* refreshAt(repoRoot, finalHead);
        assertTrue(verdict._tag === "refused");
        expect(verdict.reason).toBe("ancestor-receipt-not-passing");
        expect(verdict.receiptHead).toBe(nearer);
        expect(verdict.detail).toContain(`the final-check receipt is for ${Str.slice(0, 12)(receiptHead)}`);
      })
    );

    it.effect("returns none without receipts and ignores non-ancestor and non-JSON entries", () =>
      Effect.gen(function* () {
        const { repoRoot, receiptHead, mergeHead } = yield* makeMergedLane();
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* fs.remove(path.join(repoRoot, FINAL_CHECK_RECEIPT_DIR), { recursive: true });
        const checkFinalCheckRefresh1 = yield* checkFinalCheckRefresh(repoRoot, "main", mergeHead);
        assertNone(checkFinalCheckRefresh1);
        yield* writeFile(repoRoot, `${FINAL_CHECK_RECEIPT_DIR}/notes.txt`, "not a receipt");
        yield* writeFile(repoRoot, `${FINAL_CHECK_RECEIPT_DIR}/broken.json`, "invalid json");
        yield* git(repoRoot, ["switch", "--quiet", "-c", "unrelated", receiptHead]);
        const unrelated = yield* commitAll(repoRoot, "unrelated receipt");
        yield* writeReceipt(repoRoot, receiptFor(unrelated));
        yield* git(repoRoot, ["switch", "--quiet", "lane"]);
        const checkFinalCheckRefresh2 = yield* checkFinalCheckRefresh(repoRoot, "main", mergeHead);
        assertNone(checkFinalCheckRefresh2);
        // A head with a decodable receipt of its own is outside the rule.
        yield* writeReceipt(repoRoot, receiptFor(mergeHead));
        const checkFinalCheckRefresh3 = yield* checkFinalCheckRefresh(repoRoot, "main", mergeHead);
        assertNone(checkFinalCheckRefresh3);
      })
    );

    it.effect("refuses a nearer partial receipt even when its verdict is pass", () =>
      Effect.gen(function* () {
        const { repoRoot, mergeHead } = yield* makeMergedLane();
        yield* writeReceipt(repoRoot, receiptFor(mergeHead, { complete: false }));
        yield* writeFile(repoRoot, SPEC, "# Demo\nstatus: completed-retained\n");
        const finalHead = yield* commitAll(repoRoot, "lane: packet after partial proof");
        const verdict = yield* refreshAt(repoRoot, finalHead);
        assertTrue(verdict._tag === "refused");
        expect(verdict.reason).toBe("ancestor-receipt-not-passing");
        expect(verdict.receiptHead).toBe(mergeHead);
      })
    );

    it.effect("refuses a binary changed by both main and the lane", () =>
      Effect.gen(function* () {
        const { repoRoot } = yield* makeMergedLane();
        yield* writeFile(repoRoot, "src/data.bin", "\0lane");
        const receiptHead = yield* commitAll(repoRoot, "lane: binary");
        yield* writeReceipt(repoRoot, receiptFor(receiptHead));
        yield* git(repoRoot, ["switch", "--quiet", "main"]);
        yield* writeFile(repoRoot, "src/data.bin", "\0main");
        yield* commitAll(repoRoot, "main: binary");
        yield* git(repoRoot, ["switch", "--quiet", "lane"]);
        const merge = yield* runRepoCommandCapture("git", ["merge", "--no-ff", "--no-edit", "main"], repoRoot);
        expect(merge.exitCode).toBe(1);
        yield* writeFile(repoRoot, "src/data.bin", "\0resolved");
        const finalHead = yield* commitAll(repoRoot, "lane: resolve binary conflict");
        const verdict = yield* refreshAt(repoRoot, finalHead);
        assertTrue(verdict._tag === "refused");
        expect(verdict.reason).toBe("own-change-outside-allowlist");
        expect(verdict.detail).toContain("src/data.bin");
      })
    );

    it.effect("passes a bare main merge: main's own code and inventory changes are not the lane's", () =>
      Effect.gen(function* () {
        const { repoRoot, receiptHead, mergeHead } = yield* makeMergedLane();
        const verdict = yield* refreshAt(repoRoot, mergeHead);
        assertTrue(verdict._tag === "pass");
        expect(verdict.receipt.headSha).toBe(receiptHead);
        expect(ownPaths(verdict)).toEqual([]);
      })
    );

    it.effect("passes an inventory-only refresh after the merge", () =>
      Effect.gen(function* () {
        const { repoRoot, receiptHead } = yield* makeMergedLane();
        yield* writeFile(repoRoot, SCHEMA_FIRST, '{ "entries": ["main-0", "main-1", "lane"] }\n');
        const finalHead = yield* commitAll(repoRoot, "lane: regenerate schema-first inventory");
        const verdict = yield* refreshAt(repoRoot, finalHead);
        assertTrue(verdict._tag === "pass");
        expect(verdict.receipt.headSha).toBe(receiptHead);
        expect(ownPaths(verdict)).toEqual([SCHEMA_FIRST]);
      })
    );

    it.effect("passes a goal-packet-only change after the merge", () =>
      Effect.gen(function* () {
        const { repoRoot } = yield* makeMergedLane();
        yield* writeFile(repoRoot, SPEC, "# Demo\n\nstatus: completed-retained\n");
        const finalHead = yield* commitAll(repoRoot, "lane: flip packet");
        const verdict = yield* refreshAt(repoRoot, finalHead);
        assertTrue(verdict._tag === "pass");
        expect(ownPaths(verdict)).toEqual([SPEC]);
      })
    );

    it.effect("refuses a code change after the receipt and names the file", () =>
      Effect.gen(function* () {
        const { repoRoot, receiptHead } = yield* makeMergedLane();
        yield* writeFile(repoRoot, "src/a.ts", "export const a = 3;\n");
        yield* writeFile(repoRoot, SPEC, "# Demo\n\nstatus: completed-retained\n");
        const finalHead = yield* commitAll(repoRoot, "lane: code after the receipt");
        const verdict = yield* refreshAt(repoRoot, finalHead);
        assertTrue(verdict._tag === "refused");
        expect(verdict.reason).toBe("own-change-outside-allowlist");
        expect(verdict.receiptHead).toBe(receiptHead);
        expect(verdict.detail).toContain("src/a.ts");
        expect(verdict.detail).not.toContain(SPEC);
      })
    );

    it.effect("refuses to carry a v1 ancestor receipt across a bare main merge", () =>
      Effect.gen(function* () {
        const { repoRoot, receiptHead, mergeHead } = yield* makeMergedLane();
        yield* writeFile(repoRoot, `${FINAL_CHECK_RECEIPT_DIR}/${receiptHead}.json`, legacyV1ReceiptJson(receiptHead));
        const verdict = yield* refreshAt(repoRoot, mergeHead);
        assertTrue(verdict._tag === "refused");
        expect(verdict.reason).toBe("receipt-gate-set-mismatch");
        expect(verdict.receiptHead).toBe(receiptHead);
        assertInclude(verdict.detail, "yeet-final-check/v1");
        assertInclude(verdict.detail, "re-run `bun run beep yeet final-check`");
      })
    );

    it.effect("refuses to carry an ancestor receipt written under a smaller gate set", () =>
      Effect.gen(function* () {
        const { repoRoot, receiptHead, mergeHead } = yield* makeMergedLane();
        yield* writeReceipt(
          repoRoot,
          FinalCheckReceipt.make({ ...receiptFor(receiptHead), gateSetDigest: "cheap-gates,check" })
        );
        const verdict = yield* refreshAt(repoRoot, mergeHead);
        assertTrue(verdict._tag === "refused");
        expect(verdict.reason).toBe("receipt-gate-set-mismatch");
        assertInclude(verdict.detail, "written under another gate set (added expectation-rewrite");
      })
    );

    it.effect("refuses on the nearest ancestor receipt when it failed, never falling back to an older pass", () =>
      Effect.gen(function* () {
        const { repoRoot, receiptHead } = yield* makeMergedLane();
        yield* writeFile(repoRoot, SCHEMA_FIRST, '{ "entries": ["main-0", "main-1", "lane"] }\n');
        const failedHead = yield* commitAll(repoRoot, "lane: inventory refresh whose final-check failed");
        yield* writeReceipt(repoRoot, receiptFor(failedHead, { verdict: "fail" }));
        yield* writeFile(repoRoot, SPEC, "# Demo\n\nstatus: completed-retained\n");
        const finalHead = yield* commitAll(repoRoot, "lane: flip packet");
        const verdict = yield* refreshAt(repoRoot, finalHead);
        assertTrue(verdict._tag === "refused");
        expect(verdict.reason).toBe("ancestor-receipt-not-passing");
        expect(verdict.receiptHead).toBe(failedHead);
        expect(verdict.receiptHead).not.toBe(receiptHead);
      })
    );

    it.effect("counts a whitespace-only change to the lane's own patch as an own change", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const repoRoot = yield* fs.makeTempDirectoryScoped({ prefix: "final-check-refresh-ws-" });
        const run = (args: ReadonlyArray<string>) => git(repoRoot, args);
        const shared = (first: string, last: string) => `${first}\nb\nc\nd\ne\nf\ng\n${last}\n`;
        yield* run(["init", "--quiet", "-b", "main"]);
        yield* run(["config", "user.email", "final-check-refresh@example.invalid"]);
        yield* run(["config", "user.name", "Final Check Refresh Test"]);
        yield* run(["config", "commit.gpgsign", "false"]);
        yield* writeFile(repoRoot, ".gitignore", ".beep/\n");
        yield* writeFile(repoRoot, "src/shared.ts", shared("alpha", "omega"));
        yield* commitAll(repoRoot, "main 0");
        yield* run(["switch", "--quiet", "-c", "lane"]);
        yield* writeFile(repoRoot, "src/shared.ts", shared("const s = 'a b'", "omega"));
        const receiptHead = yield* commitAll(repoRoot, "lane: code");
        yield* writeReceipt(repoRoot, receiptFor(receiptHead));
        yield* run(["switch", "--quiet", "main"]);
        yield* writeFile(repoRoot, "src/shared.ts", shared("alpha", "OMEGA"));
        yield* commitAll(repoRoot, "main 1");
        yield* run(["switch", "--quiet", "lane"]);
        yield* run(["merge", "--quiet", "--no-ff", "--no-edit", "main"]);
        yield* writeFile(repoRoot, "src/shared.ts", shared("const s = 'a  b'", "OMEGA"));
        const finalHead = yield* commitAll(repoRoot, "lane: whitespace inside a string literal");
        const verdict = yield* refreshAt(repoRoot, finalHead);
        assertTrue(verdict._tag === "refused");
        expect(verdict.reason).toBe("own-change-outside-allowlist");
        expect(verdict.detail).toContain("src/shared.ts");
      })
    );
  }
);

const encodeText = (text: string): Uint8Array => new TextEncoder().encode(text);

const digestOf = (...chunks: ReadonlyArray<Uint8Array>) => finalCheckPatchIdentityDigest(Stream.fromIterable(chunks));

const hunkDiff = (blob: string, hunk: string, body: string) =>
  `diff --git a/f b/f\nindex ${blob}..${blob} 100644\n--- a/f\n+++ b/f\n${hunk}\n${body}`;

describe("finalCheckPatchIdentityDigest", () => {
  it.effect("matches the same edit under different headers and hunk line numbers", () =>
    Effect.gen(function* () {
      const atReceipt = yield* digestOf(encodeText(hunkDiff("1111", "@@ -1,2 +1,2 @@ ctx", " keep\n-old\n+new\n")));
      const atFinal = yield* digestOf(encodeText(hunkDiff("2222", "@@ -9,2 +9,2 @@ other", " keep\n-old\n+new\n")));
      expect(atFinal).toBe(atReceipt);
    })
  );

  it.effect("keeps whitespace and carriage returns in content lines", () =>
    Effect.gen(function* () {
      const plain = yield* digestOf(encodeText(hunkDiff("1", "@@ -1 +1 @@", "-a\n+b\n")));
      const trailingSpace = yield* digestOf(encodeText(hunkDiff("1", "@@ -1 +1 @@", "-a\n+b \n")));
      const crlf = yield* digestOf(encodeText(hunkDiff("1", "@@ -1 +1 @@", "-a\n+b\r\n")));
      expect(trailingSpace).not.toBe(plain);
      expect(crlf).not.toBe(plain);
      expect(crlf).not.toBe(trailingSpace);
    })
  );

  it.effect("keeps binary patch bytes after the marker", () =>
    Effect.gen(function* () {
      const binary = (delta: string) =>
        encodeText(`diff --git a/f b/f\nindex 1..2 100644\nGIT binary patch\n${delta}\n\nliteral 0\nHcmV?d00001\n`);
      const digestOf4 = yield* digestOf(binary("delta 14\nabc"));
      const argument = expect(digestOf4).not;
      const digestOf1 = yield* digestOf(binary("delta 14\nabd"));
      argument.toBe(digestOf1);
    })
  );

  it.effect("does not depend on where the stream splits its chunks", () =>
    Effect.gen(function* () {
      const bytes = encodeText(hunkDiff("1", "@@ -1 +1 @@ \u00e9t\u00e9", "-caf\u00e9\n+na\u00efve \u2713\n"));
      const whole = yield* digestOf(bytes);
      const splits = A.range(1, bytes.length - 1);
      const pieces = yield* Effect.forEach(splits, (at) => digestOf(bytes.subarray(0, at), bytes.subarray(at)), {
        concurrency: 1,
      });
      expect(A.dedupe(pieces)).toEqual([whole]);
    })
  );

  it.effect("tells apart content bytes that are not valid UTF-8", () =>
    Effect.gen(function* () {
      const latin1 = (byte: number) =>
        Uint8Array.from([...encodeText(hunkDiff("1", "@@ -1 +1 @@", "-caf\n+caf")), byte, NEWLINE]);
      const acute = yield* digestOf(latin1(0xe9));
      const grave = yield* digestOf(latin1(0xe8));
      expect(grave).not.toBe(acute);
    })
  );

  it.effect("streams a long line split across many chunks the same as whole", () =>
    Effect.gen(function* () {
      const long = Str.repeat(50_000)("ab");
      const bytes = encodeText(hunkDiff("1", "@@ -1 +1 @@", `-${long}\n+${long}c\n`));
      const whole = yield* digestOf(bytes);
      const chunked = yield* digestOf(
        ...A.map(A.range(0, Math.ceil(bytes.length / 7) - 1), (at) => bytes.subarray(at * 7, at * 7 + 7))
      );
      expect(chunked).toBe(whole);
      const digestOf5 = yield* digestOf(encodeText(hunkDiff("1", "@@ -1 +1 @@", `-${long}\n+${long}d\n`)));
      expect(digestOf5).not.toBe(whole);
    })
  );

  it.effect("keeps a header-shaped line once the hunk body has started", () =>
    Effect.gen(function* () {
      const withHeaderShape = yield* digestOf(encodeText(hunkDiff("1", "@@ -1 +1 @@", "-a\n--- b\n")));
      const without = yield* digestOf(encodeText(hunkDiff("1", "@@ -1 +1 @@", "-a\n")));
      expect(withHeaderShape).not.toBe(without);
    })
  );
});

const NEWLINE = 0x0a;

// A file large enough that one lane's patch exceeds the old 512 KiB capture.
const LARGE = "src/large.ts";
const LARGE_LINES = 20_000;
const largeLine = (i: number, value: string) => `export const v${i} = "${value}";`;
const largeFile = (head: ReadonlyArray<string>, value: (i: number) => string, tail: string) =>
  `${A.join([...head, ...A.map(A.range(0, LARGE_LINES - 1), (i) => largeLine(i, value(i))), "// t1", "// t2", "// t3", "// t4", "// t5", "// t6", "// t7", "// t8", tail], "\n")}\n`;
const BASE_VALUE = Str.repeat(30)("x");
const LANE_VALUE = Str.repeat(30)("y");

// The lane rewrites every generated line; main moves the base by inserting
// lines above it and edits the far tail, so the lane's patch keeps its
// content but shifts its hunk line numbers.
const makeLargeLane = Effect.fn("FinalCheckRefreshTest.makeLargeLane")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const repoRoot = yield* fs.makeTempDirectoryScoped({ prefix: "final-check-refresh-large-" });
  const run = (args: ReadonlyArray<string>) => git(repoRoot, args);
  const top = ["// h1", "// h2", "// h3", "// h4", "// h5", "// h6", "// h7", "// h8"];
  yield* run(["init", "--quiet", "-b", "main"]);
  yield* run(["config", "user.email", "final-check-refresh@example.invalid"]);
  yield* run(["config", "user.name", "Final Check Refresh Test"]);
  yield* run(["config", "commit.gpgsign", "false"]);
  yield* writeFile(repoRoot, ".gitignore", ".beep/\n");
  yield* writeFile(
    repoRoot,
    LARGE,
    largeFile(top, () => BASE_VALUE, "// end")
  );
  const base = yield* commitAll(repoRoot, "main 0");
  yield* run(["switch", "--quiet", "-c", "lane"]);
  yield* writeFile(
    repoRoot,
    LARGE,
    largeFile(top, () => LANE_VALUE, "// end")
  );
  const receiptHead = yield* commitAll(repoRoot, "lane: rewrite large file");
  yield* writeReceipt(repoRoot, receiptFor(receiptHead));
  yield* run(["switch", "--quiet", "main"]);
  const movedTop = ["// main-0", "// main-1", ...top];
  yield* writeFile(
    repoRoot,
    LARGE,
    largeFile(movedTop, () => BASE_VALUE, "// main end")
  );
  yield* commitAll(repoRoot, "main 1");
  yield* run(["switch", "--quiet", "lane"]);
  yield* run(["merge", "--quiet", "--no-ff", "--no-edit", "main"]);
  const mergeHead = yield* run(["rev-parse", "HEAD"]);
  return { repoRoot, base, receiptHead, mergeHead, movedTop };
});

const countBytes = <E>(stdout: Stream.Stream<Uint8Array, E>) =>
  stdout.pipe(
    Stream.runFold(
      () => 0,
      (total: number, chunk: Uint8Array) => total + chunk.length
    ),
    Effect.map(String)
  );

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer), { timeout: "120 seconds" })(
  "checkFinalCheckRefresh on a patch past the capture limit",
  (it) => {
    it.effect("passes the same large patch on a moved base without hitting the capture limit", () =>
      Effect.gen(function* () {
        const { repoRoot, base, receiptHead, mergeHead } = yield* makeLargeLane();
        const diffBytes = yield* runGitFoldedStdout(
          repoRoot,
          ["diff", "--binary", base, receiptHead, "--", LARGE],
          countBytes
        );
        expect(Number(diffBytes)).toBeGreaterThan(512 * 1024);
        const verdict = yield* refreshAt(repoRoot, mergeHead);
        assertTrue(verdict._tag === "pass");
        expect(verdict.receipt.headSha).toBe(receiptHead);
        expect(ownPaths(verdict)).toEqual([]);
      })
    );

    it.effect("refuses a large patch whose content changed after the receipt", () =>
      Effect.gen(function* () {
        const { repoRoot, movedTop } = yield* makeLargeLane();
        const value = (i: number) => (i === LARGE_LINES / 2 ? Str.repeat(30)("z") : LANE_VALUE);
        yield* writeFile(repoRoot, LARGE, largeFile(movedTop, value, "// main end"));
        const finalHead = yield* commitAll(repoRoot, "lane: edit inside the large patch");
        const verdict = yield* refreshAt(repoRoot, finalHead);
        assertTrue(verdict._tag === "refused");
        expect(verdict.reason).toBe("own-change-outside-allowlist");
        expect(verdict.detail).toContain(LARGE);
      })
    );

    it.effect("refuses a whitespace-only change inside a large patch", () =>
      Effect.gen(function* () {
        const { repoRoot, movedTop } = yield* makeLargeLane();
        const value = (i: number) => (i === LARGE_LINES / 2 ? `${LANE_VALUE} ` : LANE_VALUE);
        yield* writeFile(repoRoot, LARGE, largeFile(movedTop, value, "// main end"));
        const finalHead = yield* commitAll(repoRoot, "lane: whitespace inside the large patch");
        const verdict = yield* refreshAt(repoRoot, finalHead);
        assertTrue(verdict._tag === "refused");
        expect(verdict.reason).toBe("own-change-outside-allowlist");
        expect(verdict.detail).toContain(LARGE);
      })
    );
  }
);

// Every receipt head in the checkout, as if the branch had held all of them.
const receiptHeads = Effect.fn("FinalCheckRefreshTest.receiptHeads")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const entries = yield* fs.readDirectory(path.join(root, FINAL_CHECK_RECEIPT_DIR));
  return HashSet.fromIterable(A.map(A.filter(entries, Str.endsWith(".json")), Str.slice(0, -5)));
});
const checkRewrite = Effect.fn("FinalCheckRefreshTest.checkRewrite")(function* (
  root: string,
  main: string,
  finalHead: string,
  synchronizedBase: string
) {
  const context = yield* Layer.build(YeetHeadMoveClassifier.layer(root));
  const priorHeads = yield* receiptHeads(root);
  return yield* checkFinalCheckRewriteCarry(root, main, finalHead, synchronizedBase, priorHeads).pipe(
    Effect.provideContext(context)
  );
});
it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer), { timeout: "120 seconds" })(
  "rewrite receipt carry",
  (it) => {
    it.effect("never classifies a receipt for a head the branch did not have", () =>
      Effect.gen(function* () {
        const s = yield* stack();
        yield* writeReceipt(s.root, receiptFor(s.l2));
        const context = yield* Layer.build(YeetHeadMoveClassifier.layer(s.root));
        const unrelated = yield* checkFinalCheckRewriteCarry(s.root, s.squash, s.c2, s.squash, HashSet.make(s.l3)).pipe(
          Effect.provideContext(context)
        );
        assertNone(unrelated);
        const prior = yield* checkFinalCheckRewriteCarry(s.root, s.squash, s.c2, s.squash, HashSet.make(s.l2)).pipe(
          Effect.provideContext(context)
        );
        expect(O.getOrThrow(prior)).toMatchObject({ _tag: "rewrite", receipt: { headSha: s.l2 } });
      })
    );
    it.effect("carries a cascade onto main holding the squash and its later restack", () =>
      Effect.gen(function* () {
        const s = yield* stack();
        yield* writeReceipt(s.root, receiptFor(s.l2));
        const cascade = yield* checkRewrite(s.root, s.squash, s.c2, s.squash);
        expect(O.getOrThrow(cascade)).toMatchObject({ _tag: "rewrite", finalHead: s.c2, receipt: { headSha: s.l2 } });
        const restack = yield* checkRewrite(s.root, s.restackBase, s.r2, s.restackBase);
        expect(O.getOrThrow(restack)).toMatchObject({ _tag: "rewrite", finalHead: s.r2 });
      })
    );
    it.effect("refuses a restack onto an updated base layer outside main", () =>
      Effect.gen(function* () {
        const s = yield* stack();
        yield* writeReceipt(s.root, receiptFor(s.l3));
        const result = yield* checkRewrite(s.root, s.main, s.r3, s.r2);
        expect(O.getOrThrow(result)).toMatchObject({ _tag: "refused", reason: "own-change-outside-allowlist" });
      })
    );
    it.effect("does not carry changed rewrites or lane pushes", () =>
      Effect.gen(function* () {
        const s = yield* stack();
        yield* writeReceipt(s.root, receiptFor(s.l2));
        const changed = yield* commit(
          s.root,
          [s.squash],
          { [FILE_B]: O.some(`${s.b}changed\n`) },
          s.m2,
          undefined,
          "noreply@github.com"
        );
        const pushed = yield* commit(s.root, [s.c2], { "lane.md": O.some("push\n") }, "lane push");
        const changedResult = yield* checkRewrite(s.root, s.squash, changed, s.squash);
        const pushedResult = yield* checkRewrite(s.root, s.squash, pushed, s.squash);
        assertNone(changedResult);
        assertNone(pushedResult);
      })
    );
    it.effect("judges a failing newest equivalent candidate before any older pass", () =>
      Effect.gen(function* () {
        const s = yield* stack();
        yield* writeReceipt(s.root, receiptFor(s.l2));
        const later = yield* commit(s.root, [s.l2], {}, "empty receipt head");
        yield* writeReceipt(s.root, receiptFor(later, { verdict: "fail" }));
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* fs.utimes(path.join(s.root, FINAL_CHECK_RECEIPT_DIR, `${later}.json`), 2_000_000_000, 2_000_000_000);
        const result = yield* checkRewrite(s.root, s.squash, s.c2, s.squash);
        expect(O.getOrThrow(result)).toMatchObject({
          _tag: "refused",
          receiptHead: later,
          reason: "ancestor-receipt-not-passing",
        });
      })
    );
    it.effect("stops at an ancestor candidate missed by the earlier search", () =>
      Effect.gen(function* () {
        const s = yield* stack();
        yield* writeReceipt(s.root, receiptFor(s.l2));
        yield* writeReceipt(s.root, receiptFor(s.l3));
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* fs.utimes(path.join(s.root, FINAL_CHECK_RECEIPT_DIR, `${s.l3}.json`), 2_000_000_000, 2_000_000_000);
        const classifier = layerYeetHeadMoveClassifierTest((request) =>
          request.before === s.l3
            ? YeetHeadMoveChanged.make({
                ...request,
                change: "lane-push",
                detail: "ancestor search missed this receipt",
              })
            : YeetHeadMoveUnchanged.make({ ...request, commits: 1 })
        );
        const classifierContext = yield* Layer.build(classifier);
        const priorHeads = yield* receiptHeads(s.root);
        const result = yield* checkFinalCheckRewriteCarry(s.root, s.squash, s.c2, s.squash, priorHeads).pipe(
          Effect.provideContext(classifierContext)
        );
        assertNone(result);
      })
    );
    it.effect("refuses to carry a v1 receipt across an unchanged rewrite", () =>
      Effect.gen(function* () {
        const s = yield* stack();
        yield* writeFile(s.root, `${FINAL_CHECK_RECEIPT_DIR}/${s.l2}.json`, legacyV1ReceiptJson(s.l2));
        const result = yield* checkRewrite(s.root, s.squash, s.c2, s.squash);
        const verdict = O.getOrThrow(result);
        expect(verdict).toMatchObject({ _tag: "refused", receiptHead: s.l2, reason: "receipt-gate-set-mismatch" });
        assertTrue(verdict._tag === "refused");
        assertInclude(verdict.detail, "yeet-final-check/v1");
      })
    );
    it.effect("returns none when the receipt directory is absent", () =>
      Effect.gen(function* () {
        const s = yield* stack();
        const context = yield* Layer.build(YeetHeadMoveClassifier.layer(s.root));
        const result = yield* checkFinalCheckRewriteCarry(s.root, s.squash, s.c2, s.squash, HashSet.make(s.l2)).pipe(
          Effect.provideContext(context)
        );
        assertNone(result);
      })
    );
    it.effect("leaves the head's own receipt and ancestor receipts to the refresh rule", () =>
      Effect.gen(function* () {
        const s = yield* stack();
        const parent = yield* git(s.root, ["rev-parse", `${s.c2}^`]);
        yield* writeReceipt(s.root, receiptFor(s.c2));
        yield* writeReceipt(s.root, receiptFor(parent));
        const result = yield* checkRewrite(s.root, s.squash, s.c2, s.squash);
        assertNone(result);
      })
    );
    it.effect("chooses an undecodable equivalent receipt by filename and refuses it", () =>
      Effect.gen(function* () {
        const s = yield* stack();
        yield* writeFile(s.root, `${FINAL_CHECK_RECEIPT_DIR}/${s.l2}.json`, "broken");
        const result = yield* checkRewrite(s.root, s.squash, s.c2, s.squash);
        expect(O.getOrThrow(result)).toMatchObject({ _tag: "refused", receiptHead: s.l2, reason: "malformed-receipt" });
      })
    );
  }
);

const initRepo = Effect.fn("FinalCheckRefreshTest.initRepo")(function* (prefix: string) {
  const fs = yield* FileSystem.FileSystem;
  const repoRoot = yield* fs.makeTempDirectoryScoped({ prefix });
  const run = (args: ReadonlyArray<string>) => git(repoRoot, args);
  yield* run(["init", "--quiet", "-b", "main"]);
  yield* run(["config", "user.email", "final-check-refresh@example.invalid"]);
  yield* run(["config", "user.name", "Final Check Refresh Test"]);
  yield* run(["config", "commit.gpgsign", "false"]);
  yield* writeFile(repoRoot, ".gitignore", ".beep/\n");
  return repoRoot;
});

// Commits the index as it stands: `git add --all` would stage an unpopulated gitlink's deletion.
const commitIndex = Effect.fn("FinalCheckRefreshTest.commitIndex")(function* (
  repoRoot: string,
  args: ReadonlyArray<string>
) {
  yield* git(repoRoot, ["commit", "--quiet", ...args]);
  return yield* git(repoRoot, ["rev-parse", "HEAD"]);
});

const GITLINK = "sub";

// Points the gitlink at a commit that need not exist: the superproject records only its sha.
const moveGitlink = (repoRoot: string, digit: string) =>
  git(repoRoot, ["update-index", "--add", "--cacheinfo", `160000,${Str.repeat(40)(digit)},${GITLINK}`]);

// The two ways a checkout hides a moved gitlink from `git diff`.
const gitlinkHiding = [
  {
    label: "diff.ignoreSubmodules=all in git config",
    hide: (repoRoot: string) => git(repoRoot, ["config", "diff.ignoreSubmodules", "all"]),
  },
  {
    label: "a checked-out .gitmodules entry with ignore = all",
    hide: (repoRoot: string) =>
      writeFile(
        repoRoot,
        ".gitmodules",
        `[submodule "${GITLINK}"]\n\tpath = ${GITLINK}\n\turl = ./${GITLINK}\n\tignore = all\n`
      ),
  },
];

const makeGitlinkBase = Effect.fn("FinalCheckRefreshTest.makeGitlinkBase")(function* (
  hide: (typeof gitlinkHiding)[number]["hide"]
) {
  const repoRoot = yield* initRepo("final-check-refresh-gitlink-");
  yield* hide(repoRoot);
  yield* git(repoRoot, ["add", "--all"]);
  yield* moveGitlink(repoRoot, "1");
  yield* commitIndex(repoRoot, ["-m", "main 0"]);
  yield* git(repoRoot, ["switch", "--quiet", "-c", "lane"]);
  return repoRoot;
});

// 300 numbered lines; the lane and main each retag one of them, keeping every line's length.
const editedLines = (laneAt: number, mainAt: number, laneTag = "lane") =>
  `${A.join(
    A.map(A.range(100, 399), (n) => `line ${n} ${n === laneAt ? laneTag : n === mainAt ? "main" : "base"}`),
    "\n"
  )}\n`;

const makeEditLane = Effect.fn("FinalCheckRefreshTest.makeEditLane")(function* (
  file: string,
  laneAt: number,
  mainAt: number
) {
  const repoRoot = yield* initRepo("final-check-refresh-edit-");
  const run = (args: ReadonlyArray<string>) => git(repoRoot, args);
  yield* writeFile(repoRoot, file, editedLines(0, 0));
  yield* commitAll(repoRoot, "main 0");
  yield* run(["switch", "--quiet", "-c", "lane"]);
  yield* writeFile(repoRoot, file, editedLines(laneAt, 0));
  const receiptHead = yield* commitAll(repoRoot, "lane: edit");
  yield* writeReceipt(repoRoot, receiptFor(receiptHead));
  yield* run(["switch", "--quiet", "main"]);
  yield* writeFile(repoRoot, file, editedLines(0, mainAt));
  yield* commitAll(repoRoot, "main 1");
  yield* run(["switch", "--quiet", "lane"]);
  yield* run(["merge", "--quiet", "--no-ff", "--no-edit", "main"]);
  const mergeHead = yield* run(["rev-parse", "HEAD"]);
  return { repoRoot, receiptHead, mergeHead };
});

const collectText = <E>(stdout: Stream.Stream<Uint8Array, E>) => stdout.pipe(Stream.decodeText, Stream.mkString);

// Each fixture makes one pin visible: myers against histogram and patience, the indent heuristic,
// and two hunks that `diff.interHunkContext=10` would join.
const PATCH_FIXTURES = [
  { path: "algo.txt", before: "x\ncommon\ny\ncommon\nz\n", after: "common\nx\ny\nz\ncommon\n" },
  { path: "indent.txt", before: "f() {\nf() {\n  x\n", after: "f() {\nf() {\nf() {\n  x\n" },
  {
    path: "hunks.txt",
    before: "a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\nl\nm\nn\n",
    after: "A\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\nl\nm\nN\n",
  },
];

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer), { timeout: "120 seconds" })(
  "final-check refresh reads fail closed",
  (it) => {
    for (const { label, hide } of gitlinkHiding) {
      it.effect(`refuses a gitlink the lane moved after the receipt under ${label}`, () =>
        Effect.gen(function* () {
          const repoRoot = yield* makeGitlinkBase(hide);
          const receiptHead = yield* commitIndex(repoRoot, ["--allow-empty", "-m", "lane: receipt"]);
          yield* writeReceipt(repoRoot, receiptFor(receiptHead));
          yield* moveGitlink(repoRoot, "2");
          const finalHead = yield* commitIndex(repoRoot, ["-m", "lane: move the gitlink"]);
          const verdict = yield* refreshAt(repoRoot, finalHead);
          assertTrue(verdict._tag === "refused");
          expect(verdict.reason).toBe("own-change-outside-allowlist");
          expect(ownPaths(verdict)).toEqual([GITLINK]);
        })
      );

      it.effect(`refuses a lane gitlink patch that changed after main moved it under ${label}`, () =>
        Effect.gen(function* () {
          const repoRoot = yield* makeGitlinkBase(hide);
          yield* moveGitlink(repoRoot, "2");
          const receiptHead = yield* commitIndex(repoRoot, ["-m", "lane: move the gitlink"]);
          yield* writeReceipt(repoRoot, receiptFor(receiptHead));
          yield* git(repoRoot, ["switch", "--quiet", "main"]);
          yield* moveGitlink(repoRoot, "3");
          yield* commitIndex(repoRoot, ["-m", "main 1: move the gitlink"]);
          yield* git(repoRoot, ["switch", "--quiet", "lane"]);
          const merge = yield* runRepoCommandCapture("git", ["merge", "--no-ff", "--no-edit", "main"], repoRoot);
          expect(merge.exitCode).toBe(1);
          yield* moveGitlink(repoRoot, "4");
          const finalHead = yield* commitIndex(repoRoot, ["--no-edit"]);
          const verdict = yield* refreshAt(repoRoot, finalHead);
          assertTrue(verdict._tag === "refused");
          expect(verdict.reason).toBe("own-change-outside-allowlist");
          expect(ownPaths(verdict)).toEqual([GITLINK]);
        })
      );
    }

    it.effect("carries an unchanged patch the same way under a hostile git config", () =>
      Effect.gen(function* () {
        const { repoRoot, receiptHead, mergeHead } = yield* makeEditLane("src/edited.ts", 110, 390);
        const clean = yield* refreshAt(repoRoot, mergeHead);
        assertTrue(clean._tag === "pass");
        yield* configureHostileGit(repoRoot);
        const hostile = yield* refreshAt(repoRoot, mergeHead);
        assertTrue(hostile._tag === "pass");
        expect(hostile.receipt.headSha).toBe(receiptHead);
        expect(ownPaths(hostile)).toEqual([]);
      })
    );

    it.effect("refuses a patch whose context main changed, under a hostile git config too", () =>
      Effect.gen(function* () {
        const { repoRoot, mergeHead } = yield* makeEditLane("src/edited.ts", 252, 250);
        const clean = yield* refreshAt(repoRoot, mergeHead);
        assertTrue(clean._tag === "refused");
        yield* configureHostileGit(repoRoot);
        const hostile = yield* refreshAt(repoRoot, mergeHead);
        assertTrue(hostile._tag === "refused");
        expect(hostile.reason).toBe("own-change-outside-allowlist");
        expect(ownPaths(hostile)).toEqual(["src/edited.ts"]);
      })
    );

    it.effect("reads a path shaped like pathspec magic literally", () =>
      Effect.gen(function* () {
        // Read as magic, `:(top)a` names the absent top-level `a`, so both patches would be empty.
        const magic = ":(top)a";
        const { repoRoot } = yield* makeEditLane(magic, 110, 390);
        yield* writeFile(repoRoot, magic, editedLines(110, 390, "edit"));
        const finalHead = yield* commitAll(repoRoot, "lane: edit after the receipt");
        const verdict = yield* refreshAt(repoRoot, finalHead);
        assertTrue(verdict._tag === "refused");
        expect(ownPaths(verdict)).toEqual([magic]);
      })
    );

    it.effect("prints the same patch bytes under a hostile git config as under a clean one", () =>
      Effect.gen(function* () {
        const repoRoot = yield* initRepo("final-check-refresh-bytes-");
        yield* Effect.forEach(PATCH_FIXTURES, ({ path, before }) => writeFile(repoRoot, path, before), {
          concurrency: 1,
          discard: true,
        });
        yield* git(repoRoot, ["add", "--all"]);
        yield* moveGitlink(repoRoot, "1");
        const from = yield* commitIndex(repoRoot, ["-m", "before"]);
        yield* Effect.forEach(PATCH_FIXTURES, ({ path, after }) => writeFile(repoRoot, path, after), {
          concurrency: 1,
          discard: true,
        });
        yield* git(repoRoot, ["add", "--", ...A.map(PATCH_FIXTURES, ({ path }) => path)]);
        yield* moveGitlink(repoRoot, "2");
        const to = yield* commitIndex(repoRoot, ["-m", "after"]);
        yield* writeHostileGitAttributes(repoRoot);
        const hostile = A.flatMap(hostileGitConfig(repoRoot), ([key, value]) => ["-c", `${key}=${value}`]);
        const read = (config: ReadonlyArray<string>, path: string) =>
          runGitFoldedStdout(
            repoRoot,
            [...config, "--literal-pathspecs", "diff", ...PATCH_IDENTITY_DIFF_FLAGS, from, to, "--", path],
            collectText
          );
        yield* Effect.forEach(
          [GITLINK, ...A.map(PATCH_FIXTURES, ({ path }) => path)],
          Effect.fnUntraced(function* (path) {
            const clean = yield* read([], path);
            const underHostile = yield* read(hostile, path);
            assertInclude(clean, `diff --git a/${path} b/${path}`);
            expect(underHostile).toBe(clean);
          }),
          { concurrency: 1, discard: true }
        );
      })
    );

    it.effect("chooses no receipt when a nearer receipt's distance cannot be read", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const repoRoot = yield* fs.makeTempDirectoryScoped({ prefix: "final-check-refresh-distance-" });
        const [near, far, finalHead] = [Str.repeat(40)("a"), Str.repeat(40)("b"), Str.repeat(40)("f")];
        yield* writeFile(repoRoot, `${FINAL_CHECK_RECEIPT_DIR}/${near}.json`, "{}");
        yield* writeFile(repoRoot, `${FINAL_CHECK_RECEIPT_DIR}/${far}.json`, "{}");
        const distances = (unreadable: string) =>
          Git.layerTest({
            isAncestor: () => Effect.succeed(true),
            revListCount: (cwd, range) =>
              range === `${unreadable}..${finalHead}`
                ? Effect.fail(
                    GitCommandError.make({
                      kind: "failed",
                      args: ["rev-list"],
                      cwd,
                      stderr: "",
                      detail: "spawn EAGAIN",
                    })
                  )
                : Effect.succeed(Str.startsWith(near)(range) ? 1 : 9),
          });
        const readable = yield* Layer.build(distances("none"));
        const nearest = yield* findFinalCheckRefreshReceipt(repoRoot, finalHead).pipe(Effect.provideContext(readable));
        assertSome(nearest, near);
        const unreadable = yield* Layer.build(distances(near));
        const chosen = yield* findFinalCheckRefreshReceipt(repoRoot, finalHead).pipe(Effect.provideContext(unreadable));
        assertNone(chosen);
      })
    );
  }
);
