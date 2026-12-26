/**
 * The final-check refresh rule (operator ruling 2026-10-28): a head F with no
 * receipt of its own is still final when an ancestor head R carries a
 * complete, passing `yeet final-check` receipt and, outside what `main`
 * brought in, the lane's own changes between R and F touch only allowed files.
 *
 * **Details**
 *
 * The typical F is R plus a main merge and the inventory re-runs that merge
 * forces (`beep lint schema-first --write` and friends), or a goal-packet
 * flip. Re-running the ~45 minute final-check for that buys nothing: the
 * lane's code is the code R proved, and main's own changes were proved by
 * main's CI.
 *
 * Own changes are computed against MBR = merge-base(R, base) and
 * MBF = merge-base(F, base). A path in `git diff R F` is the lane's own change
 * when it is absent from `git diff MBR MBF`, or when the lane's patch for it
 * differs (`MBR..R` against `MBF..F`, compared verbatim after dropping
 * per-file identity headers and hunk line numbers). Both reads pin every diff
 * option local git config could change (`--ignore-submodules=none` on the path
 * lists, `PATCH_IDENTITY_DIFF_FLAGS` on the patches), so diff config can
 * neither hide a moved gitlink nor change the verdict. Every own change must be on the
 * allowlist: the tool-regenerated standards inventories, or goal-packet
 * `SPEC.md`, `PLAN.md`, `README.md`, `ops/manifest.json` and reuse ledgers.
 * Code, tests and config always need a full final-check.
 *
 * The effect-vitest inventory has one extra hazard: taking main's copy and
 * re-running `--write` can silently reopen or drop findings. When it is an own
 * change, the lane's net count per finding status (count at the head minus
 * count at its merge base) must match between R and F.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import { $RepoCliId } from "@beep/identity/packages";
import { Jsonc } from "@beep/jsonc/Jsonc";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { constFalse, constTrue } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { EffectVitestInventoryPath } from "../../Lint/Lint.schemas.ts";
import { YeetHeadMoveRequest } from "../../Pr/internal/HeadMove.schemas.ts";
import { YeetHeadMoveClassifier } from "../../Pr/internal/HeadMove.ts";
import { finalCheckPatchIdentityDigest, PATCH_IDENTITY_DIFF_FLAGS } from "../../Pr/internal/PatchIdentity.ts";
import {
  FINAL_CHECK_RECEIPT_DIR,
  finalCheckGateSetRefusal,
  finalCheckRefusal,
  readFinalCheckReceipt,
  YEET_FINAL_CHECK_COMMAND,
} from "./FinalCheck.ts";
import {
  FinalCheckRefreshFacts,
  FinalCheckRefreshOwnChange,
  FinalCheckRefreshPass,
  FinalCheckRefreshRefused,
  FinalCheckRefreshRewrite,
  FinalCheckStatusDrift,
} from "./FinalCheckRefresh.schemas.ts";
import {
  changedYeetPaths,
  countYeetRevisions,
  resolveYeetMergeBase,
  runGitFoldedStdout,
  YeetChangedPathsQuery,
} from "./GitExec.ts";
import type * as Digest from "effect/crypto/Digest";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type { YeetHeadMoveUnchanged } from "../../Pr/internal/HeadMove.schemas.ts";
import type { YeetCommandError } from "../Yeet.errors.ts";
import type { FinalCheckReceipt } from "./FinalCheck.schemas.ts";
import type { FinalCheckRefreshAllowance, FinalCheckRefreshVerdict } from "./FinalCheckRefresh.schemas.ts";

/**
 * The tool-regenerated standards inventories a lane may refresh after its
 * receipt without a new final-check.
 *
 * **Example** (Check an inventory path)
 *
 * ```ts
 * import { FINAL_CHECK_REFRESH_INVENTORIES } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(FINAL_CHECK_REFRESH_INVENTORIES.includes("standards/schema-first.inventory.jsonc")) // true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const FINAL_CHECK_REFRESH_INVENTORIES: ReadonlyArray<string> = [
  EffectVitestInventoryPath,
  "standards/schema-first.inventory.jsonc",
  "standards/fallow.boundaries.generated.jsonc",
  "standards/effect-laws.allowlist.jsonc",
];

const inventorySet = HashSet.fromIterable(FINAL_CHECK_REFRESH_INVENTORIES);

// Packet files below `goals/<slug>/` a lane flips as its work lands.
const packetFiles = HashSet.fromIterable(["SPEC.md", "PLAN.md", "README.md", "ops/manifest.json"]);

const REUSE_LEDGER = "reuse-ledger.md";

const isGoalPacketFile = (path: string): boolean => {
  const segments = Str.split("/")(path);
  if (A.length(segments) < 3 || segments[0] !== "goals") return false;
  const inPacket = A.join(A.drop(segments, 2), "/");
  return HashSet.has(packetFiles, inPacket) || O.contains(A.last(segments), REUSE_LEDGER);
};

/**
 * Classify a repository-relative path under the refresh allowlist.
 *
 * **Example** (Classify three paths)
 *
 * ```ts
 * import { finalCheckRefreshAllowance } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(finalCheckRefreshAllowance("standards/fallow.boundaries.generated.jsonc")) // Some("standards-inventory")
 * console.log(finalCheckRefreshAllowance("goals/demo/ops/manifest.json")) // Some("goal-packet")
 * console.log(finalCheckRefreshAllowance("packages/demo/src/index.ts")) // None
 * ```
 *
 * @param path - Repository-relative path with `/` separators.
 * @returns The allowance that admits the path, or none for code, tests and config.
 * @category policies
 * @since 0.0.0
 */
export const finalCheckRefreshAllowance = (path: string): O.Option<FinalCheckRefreshAllowance> =>
  HashSet.has(inventorySet, path)
    ? O.some("standards-inventory")
    : isGoalPacketFile(path)
      ? O.some("goal-packet")
      : O.none();

const renderDrift = (drift: FinalCheckStatusDrift): string =>
  `${drift.status} ${drift.atReceipt >= 0 ? "+" : ""}${drift.atReceipt} at the receipt, ${drift.atFinal >= 0 ? "+" : ""}${drift.atFinal} at the final head`;

/**
 * Judge the refresh facts: pass only when every own change is allowed and the
 * effect-vitest status counts the lane owns held.
 *
 * **Example** (A code change refuses)
 *
 * ```ts
 * import {
 *   decideFinalCheckRefresh,
 *   FINAL_CHECK_GATE_SET_DIGEST,
 *   FinalCheckReceipt,
 *   FinalCheckRefreshFacts,
 * } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const verdict = decideFinalCheckRefresh(
 *   FinalCheckRefreshFacts.make({
 *     receipt: FinalCheckReceipt.make({
 *       schemaVersion: "yeet-final-check/v2", gateSetDigest: FINAL_CHECK_GATE_SET_DIGEST,
 *       headSha: "r".repeat(40), mergeBase: "m".repeat(40), base: "origin/main",
 *       complete: true, verdict: "pass", startedAt: "2026-10-28T00:00:00.000Z",
 *       finishedAt: "2026-10-28T00:40:00.000Z", steps: [], expectationRewrites: [],
 *     }),
 *     finalHead: "f".repeat(40),
 *     ownChanges: ["packages/demo/src/index.ts"],
 *     effectVitestStatusDrift: [],
 *     effectVitestUnreadable: O.none(),
 *   })
 * )
 * console.log(verdict._tag) // "refused"
 * ```
 *
 * @param facts - What git says about the receipt head and the final head.
 * @returns Pass with the classified own changes, or the first refusal.
 * @category policies
 * @since 0.0.0
 */
export const decideFinalCheckRefresh = (facts: FinalCheckRefreshFacts): FinalCheckRefreshVerdict => {
  const ownChanges = A.map(facts.ownChanges, (path) =>
    FinalCheckRefreshOwnChange.make({ path, allowance: finalCheckRefreshAllowance(path) })
  );
  const refuse = (reason: FinalCheckRefreshRefused["reason"], detail: string) =>
    FinalCheckRefreshRefused.make({
      receiptHead: facts.receipt.headSha,
      finalHead: facts.finalHead,
      reason,
      ownChanges,
      detail,
    });
  const disallowed = A.filter(ownChanges, (change) => O.isNone(change.allowance));
  if (A.isReadonlyArrayNonEmpty(disallowed)) {
    return refuse(
      "own-change-outside-allowlist",
      `the lane changed ${A.length(disallowed)} file(s) outside the refresh allowlist after the receipt: ${A.join(
        A.map(disallowed, (change) => change.path),
        ", "
      )}; code, tests and config need a full final-check`
    );
  }
  if (O.isSome(facts.effectVitestUnreadable)) {
    return refuse(
      "effect-vitest-status-drift",
      `could not decode ${EffectVitestInventoryPath} at ${facts.effectVitestUnreadable.value}, so its status counts cannot be compared`
    );
  }
  if (A.isReadonlyArrayNonEmpty(facts.effectVitestStatusDrift)) {
    return refuse(
      "effect-vitest-status-drift",
      `the lane's effect-vitest status counts changed after the receipt (${A.join(
        A.map(facts.effectVitestStatusDrift, renderDrift),
        "; "
      )}); take main's inventory and re-run \`bun run beep lint effect-vitest --write\` without changing statuses, or run a full final-check`
    );
  }
  return FinalCheckRefreshPass.make({ receipt: facts.receipt, finalHead: facts.finalHead, ownChanges });
};

type GitServices = Digest.Digest | ChildProcessSpawner.ChildProcessSpawner | Git;

// `diff.ignoreSubmodules` or a checked-out `.gitmodules` `ignore = all` hides a moved gitlink from
// the path list, so `none` is pinned; textconv, external diff, colour, context and the algorithm
// never change a `--name-only` list, and `--no-relative` and `--no-renames` are already pinned.
const changedPaths = (repoRoot: string, from: string, to: string) =>
  changedYeetPaths(
    repoRoot,
    YeetChangedPathsQuery.make({ base: from, head: to, noRenames: true, ignoreSubmodules: "none" })
  ).pipe(Effect.map(HashSet.fromIterable));

// KEEP (D-18): a streamed byte fold; the patch identity keeps every byte, invalid UTF-8 included, and the kit buffers decoded text.
// The pinned flags keep local config from hiding or reshaping the patch; `--literal-pathspecs`
// keeps a path such as `:(top)a` from being read as pathspec magic.
const filePatch = (repoRoot: string, from: string, to: string, path: string) =>
  runGitFoldedStdout(
    repoRoot,
    ["--literal-pathspecs", "diff", ...PATCH_IDENTITY_DIFF_FLAGS, from, to, "--", path],
    finalCheckPatchIdentityDigest
  );

const StatusCountDocument = S.Struct({ findings: S.Array(S.Struct({ status: S.String })) });

const decodeStatusCountDocument = Jsonc.bind(StatusCountDocument).decode;

// Finding count per status at one revision. Only a file absent at that revision has no findings;
// a read that fails (an unknown revision, or output past the kit's bound) and an undecodable
// document are both none, so the caller fails closed. The inventory outgrew the old 512 KiB
// line capture, which failed every read and made each revision look like it had no findings.
const statusCounts = Effect.fn("Yeet.finalCheckRefreshStatusCounts")(function* (repoRoot: string, revision: string) {
  const git = yield* Git;
  const read = yield* git.show(repoRoot, revision, EffectVitestInventoryPath).pipe(Effect.option);
  if (O.isNone(read)) return O.none<HashMap.HashMap<string, number>>();
  if (O.isNone(read.value)) return O.some(HashMap.empty<string, number>());
  const document = yield* decodeStatusCountDocument(read.value.value).pipe(Effect.option);
  return O.map(document, ({ findings }) =>
    A.reduce(findings, HashMap.empty<string, number>(), (counts, finding) =>
      HashMap.set(counts, finding.status, O.getOrElse(HashMap.get(counts, finding.status), () => 0) + 1)
    )
  );
});

const countOf = (counts: HashMap.HashMap<string, number>, status: string): number =>
  O.getOrElse(HashMap.get(counts, status), () => 0);

const laneDelta = (head: HashMap.HashMap<string, number>, base: HashMap.HashMap<string, number>, status: string) =>
  countOf(head, status) - countOf(base, status);

const noDrift = { drift: A.empty<FinalCheckStatusDrift>(), unreadable: O.none<string>() };

const effectVitestDrift = Effect.fn("Yeet.finalCheckRefreshEffectVitestDrift")(function* (
  repoRoot: string,
  revisions: { readonly mbr: string; readonly r: string; readonly mbf: string; readonly f: string }
) {
  const read = (revision: string) =>
    statusCounts(repoRoot, revision).pipe(
      Effect.flatMap(O.match({ onNone: () => Effect.fail(revision), onSome: Effect.succeed }))
    );
  const all = yield* Effect.all([read(revisions.mbr), read(revisions.r), read(revisions.mbf), read(revisions.f)], {
    concurrency: 1,
  }).pipe(Effect.result);
  if (Result.isFailure(all)) return { drift: A.empty<FinalCheckStatusDrift>(), unreadable: O.some(all.failure) };
  const [mbr, r, mbf, f] = all.success;
  const statuses = A.sort(
    A.dedupe(A.flatMap([mbr, r, mbf, f], (map) => map.pipe(HashMap.keys, A.fromIterable))),
    Order.String
  );
  const drift = A.flatMap(statuses, (status) => {
    const atReceipt = laneDelta(r, mbr, status);
    const atFinal = laneDelta(f, mbf, status);
    return atReceipt === atFinal ? [] : [FinalCheckStatusDrift.make({ status, atReceipt, atFinal })];
  });
  return { drift, unreadable: O.none<string>() };
});

/**
 * Read the refresh facts for a receipt head R and a final head F against a base ref.
 *
 * **Example** (Build the facts read)
 *
 * ```ts
 * import { collectFinalCheckRefreshFacts } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(typeof collectFinalCheckRefreshFacts) // "function"
 * ```
 *
 * @param repoRoot - Checkout holding both heads.
 * @param base - Base ref main merges come from, usually `origin/main`.
 * @param receipt - The passing receipt recorded for R.
 * @param finalHead - The head the flip would mark ready.
 * @returns The own changes and effect-vitest status drift between R and F.
 * @category io
 * @since 0.0.0
 */
export const collectFinalCheckRefreshFacts = Effect.fn("Yeet.collectFinalCheckRefreshFacts")(function* (
  repoRoot: string,
  base: string,
  receipt: FinalCheckReceipt,
  finalHead: string
): Effect.fn.Return<FinalCheckRefreshFacts, YeetCommandError, GitServices | SecureRandom.SecureRandom> {
  const r = receipt.headSha;
  const mbr = yield* resolveYeetMergeBase(repoRoot, r, base);
  const mbf = yield* resolveYeetMergeBase(repoRoot, finalHead, base);
  const changed = yield* changedPaths(repoRoot, r, finalHead);
  const mainChanged = yield* changedPaths(repoRoot, mbr, mbf);
  const ownChanges = yield* Effect.filter(
    A.sort(A.fromIterable(changed), Order.String),
    Effect.fnUntraced(function* (path) {
      if (!HashSet.has(mainChanged, path)) return true;
      const atReceipt = yield* filePatch(repoRoot, mbr, r, path);
      const atFinal = yield* filePatch(repoRoot, mbf, finalHead, path);
      return atReceipt !== atFinal;
    })
  );
  const ev = A.contains(ownChanges, EffectVitestInventoryPath)
    ? yield* effectVitestDrift(repoRoot, { mbr, r, mbf, f: finalHead })
    : noDrift;
  return FinalCheckRefreshFacts.make({
    receipt,
    finalHead,
    ownChanges,
    effectVitestStatusDrift: ev.drift,
    effectVitestUnreadable: ev.unreadable,
  });
});

// `Git.isAncestor` answers `false` for a non-ancestor; an unknown object, a non-repository or a
// spawn failure also reads as `false` here, the probe-unreliable answer the capture gave.
const isAncestor = (repoRoot: string, ancestor: string, head: string) =>
  Effect.flatMap(Git, (git) => git.isAncestor(repoRoot, ancestor, head)).pipe(Effect.orElseSucceed(constFalse));

/**
 * Find the nearest strict ancestor of a head that carries a final-check receipt
 * of any verdict.
 *
 * **Details**
 *
 * Lists the receipt files under `.beep/yeet/final-check/`, keeps those named
 * by a strict ancestor of `finalHead`, and returns the head with the fewest
 * commits to `finalHead`. The choice is made by file name before any decode,
 * so a nearer failing, partial or malformed receipt is the one judged and
 * refuses; an older passing receipt never stands in for it. A distance that
 * cannot be read chooses none for the same reason. Subset-run receipts sit
 * under the `subsets/` directory, which is not a `.json` entry, so they are
 * never candidates.
 *
 * **Example** (Build the receipt search)
 *
 * ```ts
 * import { findFinalCheckRefreshReceipt } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(findFinalCheckRefreshReceipt("/repo", "f".repeat(40)))) // true
 * ```
 *
 * @param repoRoot - Checkout holding `.beep/yeet/final-check/`.
 * @param finalHead - The head the flip would mark ready.
 * @returns The head of the nearest ancestor receipt file, or none.
 * @category io
 * @since 0.0.0
 */
export const findFinalCheckRefreshReceipt = Effect.fn("Yeet.findFinalCheckRefreshReceipt")(function* (
  repoRoot: string,
  finalHead: string
): Effect.fn.Return<
  O.Option<string>,
  never,
  FileSystem.FileSystem | Path.Path | GitServices | SecureRandom.SecureRandom
> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const entries = yield* fs
    .readDirectory(path.join(repoRoot, FINAL_CHECK_RECEIPT_DIR))
    .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []));
  const heads = A.flatMap(entries, (entry) =>
    Str.endsWith(".json")(entry) ? [Str.slice(0, -".json".length)(entry)] : []
  );
  const ancestors = yield* Effect.filter(
    A.filter(heads, (head) => head !== finalHead),
    (head) => isAncestor(repoRoot, head, finalHead)
  );
  // An unread distance may be the nearest receipt's, so the whole choice fails closed to none.
  const distances = yield* Effect.forEach(
    ancestors,
    (head) => countYeetRevisions(repoRoot, `${head}..${finalHead}`).pipe(Effect.map((count) => [count, head] as const)),
    { concurrency: 1 }
  ).pipe(Effect.option);
  return O.flatMap(distances, (rows) =>
    A.head(
      A.map(
        A.sort(
          rows,
          Order.mapInput(Order.Number, ([distance]: readonly [number, string]) => distance)
        ),
        ([, head]) => head
      )
    )
  );
});

// A probe that cannot answer counts as present, so the caller fails closed.
const receiptFileExists = Effect.fn("Yeet.finalCheckRefreshReceiptFileExists")(function* (
  repoRoot: string,
  headSha: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fs
    .exists(path.join(repoRoot, FINAL_CHECK_RECEIPT_DIR, `${headSha}.json`))
    .pipe(Effect.orElseSucceed(constTrue));
});

const gateSetMismatch = (receiptHead: string, finalHead: string, detail: string) =>
  FinalCheckRefreshRefused.make({
    receiptHead,
    finalHead,
    reason: "receipt-gate-set-mismatch",
    ownChanges: [],
    detail,
  });

/**
 * Apply the refresh rule to a head with no receipt of its own.
 *
 * **Details**
 *
 * Returns none when no strict ancestor carries a receipt, so the caller keeps
 * its ordinary "no final-check receipt" refusal. A receipt file for the head
 * itself that exists but does not decode refuses (`malformed-receipt`), as
 * does an undecodable, failing or partial receipt on the nearest ancestor; a
 * nearest-ancestor receipt written under another schema version or gate set
 * refuses (`receipt-gate-set-mismatch`);
 * otherwise the rule judges the lane's own changes since that receipt.
 *
 * **Example** (Build the refresh check)
 *
 * ```ts
 * import { checkFinalCheckRefresh } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(checkFinalCheckRefresh("/repo", "origin/main", "f".repeat(40)))) // true
 * ```
 *
 * @param repoRoot - Checkout holding the heads and the receipts.
 * @param base - Base ref main merges come from, usually `origin/main`.
 * @param finalHead - The head the flip would mark ready.
 * @returns The verdict for the nearest ancestor receipt of any verdict, or none.
 * @category workflows
 * @since 0.0.0
 */
export const checkFinalCheckRefresh = Effect.fn("Yeet.checkFinalCheckRefresh")(function* (
  repoRoot: string,
  base: string,
  finalHead: string
): Effect.fn.Return<
  O.Option<FinalCheckRefreshVerdict>,
  YeetCommandError,
  FileSystem.FileSystem | Path.Path | GitServices | SecureRandom.SecureRandom
> {
  const malformed = (receiptHead: string, which: string) =>
    // biome-ignore lint/plugin/prefer-schema-make-option: Fail closed: None reads as a pass here, so a refused input must throw
    O.some(
      FinalCheckRefreshRefused.make({
        receiptHead,
        finalHead,
        reason: "malformed-receipt",
        ownChanges: [],
        detail: `the final-check receipt for ${which} ${Str.slice(0, 12)(receiptHead)} exists but does not decode; re-run \`${YEET_FINAL_CHECK_COMMAND}\` instead of falling back to an older receipt`,
      })
    );
  // The rule covers only a head with no receipt of its own. A decodable one
  // is judged on its own (none here); a file that is there but unreadable must
  // refuse, never fall through to an ancestor.
  if (yield* receiptFileExists(repoRoot, finalHead)) {
    const own = yield* readFinalCheckReceipt(repoRoot, finalHead);
    return O.isSome(own) ? O.none() : malformed(finalHead, "head");
  }
  const receiptHead = yield* findFinalCheckRefreshReceipt(repoRoot, finalHead);
  if (O.isNone(receiptHead)) return O.none();
  const receipt = yield* readFinalCheckReceipt(repoRoot, receiptHead.value);
  if (O.isNone(receipt)) return malformed(receiptHead.value, "ancestor");
  // A receipt written under an older schema version or gate set never
  // carries, however its own verdict reads.
  const gateSet = finalCheckGateSetRefusal(receipt.value);
  if (O.isSome(gateSet)) return O.some(gateSetMismatch(receiptHead.value, finalHead, gateSet.value));
  // The file name chose this receipt, so it is the head the receipt must
  // record: a receipt copied or renamed under another sha is refused here.
  const notPassing = finalCheckRefusal(receipt, receiptHead.value);
  if (O.isSome(notPassing)) {
    // biome-ignore lint/plugin/prefer-schema-make-option: Fail closed: None reads as a pass here, so a refused input must throw
    return O.some(
      FinalCheckRefreshRefused.make({
        receiptHead: receiptHead.value,
        finalHead,
        reason: "ancestor-receipt-not-passing",
        ownChanges: [],
        detail: `the nearest ancestor receipt does not pass (${notPassing.value}); an older passing receipt never stands in for it`,
      })
    );
  }
  const facts = yield* collectFinalCheckRefreshFacts(repoRoot, base, receipt.value, finalHead);
  return O.some(decideFinalCheckRefresh(facts));
});

const $I = $RepoCliId.create("commands/Yeet/internal/FinalCheckRefresh");
class RewriteReceiptCandidate extends S.Opaque<RewriteReceiptCandidate, { readonly brand: unique symbol }>()(
  S.Struct({ head: S.NonEmptyString, mtime: S.Finite }).pipe(
    $I.annoteSchema("RewriteReceiptCandidate", {
      description: "Receipt filename and modification instant used before decoding its contents.",
    })
  )
) {}

const rewriteReceiptCandidates = Effect.fn("Yeet.rewriteReceiptCandidates")(function* (
  repoRoot: string,
  finalHead: string,
  priorHeads: HashSet.HashSet<string>
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = path.join(repoRoot, FINAL_CHECK_RECEIPT_DIR);
  const entries = yield* fs.readDirectory(directory);
  const candidates = yield* Effect.forEach(
    // Only heads this pull request's branch actually had can carry; every other
    // receipt in the shared directory is skipped before any git work.
    A.filter(entries, (entry) => Str.endsWith(".json")(entry) && HashSet.has(priorHeads, Str.slice(0, -5)(entry))),
    Effect.fnUntraced(function* (entry) {
      const head = Str.slice(0, -5)(entry);
      if (head === finalHead || (yield* isAncestor(repoRoot, head, finalHead))) return O.none();
      const stat = yield* fs.stat(path.join(directory, entry));
      const mtime = yield* Effect.fromOption(stat.mtime);
      return RewriteReceiptCandidate.makeOption({ head, mtime: DateTime.toEpochMillis(DateTime.makeUnsafe(mtime)) });
    }),
    { concurrency: 1 }
  );
  return A.sort(
    A.getSomes(candidates),
    Order.mapInput(Order.flip(Order.Number), (candidate: RewriteReceiptCandidate) => candidate.mtime)
  );
});

const judgeRewriteReceipt = Effect.fn("Yeet.judgeRewriteReceipt")(function* (
  repoRoot: string,
  base: string,
  finalHead: string,
  move: YeetHeadMoveUnchanged
) {
  const receipt = yield* readFinalCheckReceipt(repoRoot, move.before);
  const gateSet = O.flatMap(receipt, finalCheckGateSetRefusal);
  if (O.isSome(gateSet)) return gateSetMismatch(move.before, finalHead, gateSet.value);
  const refusal = finalCheckRefusal(receipt, move.before);
  if (O.isSome(refusal))
    return FinalCheckRefreshRefused.make({
      receiptHead: move.before,
      finalHead,
      reason: O.isNone(receipt) ? "malformed-receipt" : "ancestor-receipt-not-passing",
      ownChanges: [],
      detail: refusal.value,
    });
  const passing = O.getOrThrow(receipt);
  const facts = yield* collectFinalCheckRefreshFacts(repoRoot, base, passing, finalHead);
  const verdict = decideFinalCheckRefresh(facts);
  return verdict._tag === "pass" ? FinalCheckRefreshRewrite.make({ receipt: passing, finalHead, move }) : verdict;
});

/**
 * Carry the newest equivalent non-ancestor receipt across a GitHub rewrite.
 *
 * **Details**
 * File name and modification time choose a candidate before decoding. A failing
 * selected receipt refuses; an older passing receipt never replaces it.
 *
 * **Example** (Reference the GitHub-free carry check)
 * ```ts
 * import { checkFinalCheckRewriteCarry } from "@beep/repo-cli/test/Yeet"
 * console.log(typeof checkFinalCheckRewriteCarry) // "function"
 * ```
 * @param repoRoot - Checkout containing receipt files and pinned objects.
 * @param base - Main ref used to judge own changes.
 * @param finalHead - Head whose receipt is required.
 * @param synchronizedBase - Pull base at its last synchronization.
 * @param priorHeads - Heads the pull request's branch had (its repository activity); receipts for any other head are never classified.
 * @returns The first proven candidate verdict, or none when proof is unavailable.
 * @category workflows
 * @since 0.0.0
 */
export const checkFinalCheckRewriteCarry = Effect.fn("Yeet.checkFinalCheckRewriteCarry")(function* (
  repoRoot: string,
  base: string,
  finalHead: string,
  synchronizedBase: string,
  priorHeads: HashSet.HashSet<string>
) {
  const classifier = yield* YeetHeadMoveClassifier;
  const candidates = yield* rewriteReceiptCandidates(repoRoot, finalHead, priorHeads).pipe(Effect.option);
  if (O.isNone(candidates)) return O.none<FinalCheckRefreshVerdict>();
  for (const candidate of candidates.value) {
    const move = yield* classifier.classify(
      YeetHeadMoveRequest.make({ before: candidate.head, after: finalHead, base: synchronizedBase })
    );
    if (move._tag === "changed" && move.change === "lane-push") return O.none<FinalCheckRefreshVerdict>();
    if (move._tag === "unchanged") {
      const verdict = yield* judgeRewriteReceipt(repoRoot, base, finalHead, move);
      return O.some(verdict);
    }
  }
  return O.none<FinalCheckRefreshVerdict>();
});
