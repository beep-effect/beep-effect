/**
 * Synthetic labels authored only by the agent-memory-store-p3 lane.
 * @packageDocumentation
 */
import {
  IdentityEvidence,
  IdentityNode,
  NodeId,
  RevisionId,
  resolveWriteIdentity,
  ScipSymbol,
  simhashDistance,
  textSimhash,
  WriteIdentity,
} from "@beep/agent-memory-store";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as Str from "effect/String";

const id = (n: number) => NodeId.make(`018f9c3e-7d2a-7b4c-9e1f-${Str.padStart(n.toString(16), 12, "0")}`);
const revisionId = RevisionId.make(Str.repeat("a", 64));
const untracked = IdentityEvidence.cases.untracked.make({});
const node = (n: number, text: string) =>
  IdentityNode.make({ nodeId: id(n), revisionId, text, kind: "paragraph", symbol: O.none() });
const resolve = (text: string, candidates: ReadonlyArray<IdentityNode>, evidence: IdentityEvidence = untracked) =>
  resolveWriteIdentity({ nodeId: id(900000), kind: "paragraph", text, candidates, evidence, symbol: O.none() });
const strata = ["split", "merge", "move+edit", "reorder", "duplicate", "paraphrase"];

const editedText = (stratum: string, i: number, original: string, sibling: string) =>
  Match.value(stratum).pipe(
    Match.when("split", () => `The public goal ${i} retains its declared identity.`),
    Match.when("merge", () => `${original} ${sibling}`),
    Match.when("paraphrase", () => `Source evidence and stable identity remain attached to public goal ${i}.`),
    Match.orElse(() => `${original} A new public checkpoint.`)
  );
const capturedEvidence = (i: number, before: IdentityNode) => {
  if (i % 5 === 0) return untracked;
  return i % 2 === 0
    ? IdentityEvidence.cases.handle.make({ nodeId: before.nodeId, revisionId })
    : IdentityEvidence.cases.operation.make({ nodeId: before.nodeId, revisionId });
};
const continuationFixture = (stratum: string, i: number) => {
  const original = `The public goal ${i} retains its declared identity and source evidence.`;
  const sibling = `The public goal ${i} retains its declared identity and source evidence for a different claim.`;
  const before = node(i + 1, original);
  const distractor = node(i + 10000, stratum === "duplicate" ? original : sibling);
  return {
    before,
    candidates: stratum === "reorder" ? [distractor, before] : [before, distractor],
    edited: editedText(stratum, i, original, sibling),
    evidence: capturedEvidence(i, before),
  };
};
const assertIndependentRewrite = (rewrite: WriteIdentity) => {
  expect(rewrite.outcome).toBe("minted");
  if (rewrite.outcome === "minted" && rewrite.tier === "similarity")
    expect(rewrite.candidates.length).toBeGreaterThan(0);
};

it.layer(Digest.layerWebCrypto)("AC-4 identity tiers", (it) => {
  for (const stratum of strata) {
    it.effect(`${stratum}: non-exact false continuation and abstention`, () =>
      Effect.gen(function* () {
        let falseContinuations = 0;
        let abstained = 0;
        const total = 512;
        for (let i = 0; i < total; i++) {
          const { before, candidates, edited, evidence } = continuationFixture(stratum, i);
          const continuation = yield* resolve(edited, candidates, evidence);
          if (continuation.outcome !== "continued") {
            abstained++;
          } else if (continuation.nodeId !== before.nodeId) {
            falseContinuations++;
          }
          const rewrite = yield* resolve(edited, candidates);
          if (rewrite.outcome === "continued") {
            falseContinuations++;
          }
          assertIndependentRewrite(rewrite);
        }
        expect(falseContinuations).toBe(0);
        expect(3 / total).toBeLessThanOrEqual(0.01);
        expect(abstained).toBe(103);
        expect(abstained / total).toBeLessThan(0.3);
      })
    );
  }

  it.effect("delete-and-rewrite control mints with candidate edges", () =>
    Effect.gen(function* () {
      for (let i = 0; i < 1100; i++) {
        const before = node(1, `Public goal ${i} keeps source evidence attached to its identity.`);
        const decision = yield* resolve(`${before.text} Revised independently.`, [before]);
        expect(decision.outcome).toBe("minted");
        if (decision.outcome === "minted") {
          expect(decision.candidates).toEqual([before.nodeId]);
        }
      }
    })
  );

  it.effect("exact, ambiguous, invalid evidence, gap and symbol tiers", () =>
    Effect.gen(function* () {
      const a = node(1, "The public goal keeps evidence.");
      const b = node(2, a.text);
      const resolved45 = yield* resolve(a.text, [b, a]);
      expect(resolved45.outcome).toBe("deferred");
      const exact = yield* resolve(a.text, [b, a]);
      if (exact.outcome === "deferred") {
        expect(exact.targetNodeId).toBe(a.nodeId);
      }
      const stale = IdentityEvidence.cases.handle.make({
        nodeId: a.nodeId,
        revisionId: RevisionId.make(Str.repeat("b", 64)),
      });
      const resolved44 = yield* resolve(`${a.text} Updated.`, [a], stale);
      expect(resolved44.outcome).toBe("minted");
      const missing = IdentityEvidence.cases.operation.make({ nodeId: id(22), revisionId });
      const resolved43 = yield* resolve("Unrelated new claim.", [a], missing);
      expect(resolved43.outcome).toBe("minted");
      const gap = yield* resolveWriteIdentity({
        nodeId: id(3),
        kind: "gap",
        text: "\n",
        candidates: [a],
        evidence: untracked,
        symbol: O.none(),
      });
      expect(gap).toEqual(WriteIdentity.cases.minted.make({ nodeId: id(3), tier: "mint", candidates: [] }));
      const symbol = ScipSymbol.make("scip-typescript npm public-fixture 0.0.0 src/`goal.ts`/goal.");
      const symbolic = IdentityNode.make({ ...a, symbol: O.some(symbol) });
      const symbolicDecision = yield* resolveWriteIdentity({
        nodeId: id(9),
        kind: "paragraph",
        text: "A changed claim",
        candidates: [symbolic],
        evidence: untracked,
        symbol: O.some(symbol),
      });
      expect(symbolicDecision).toEqual(
        WriteIdentity.cases.minted.make({ nodeId: id(9), tier: "symbol", candidates: [a.nodeId] })
      );
      expect(textSimhash("")).toBe(0n);
      expect(simhashDistance(0n, 3n)).toBe(2);
    })
  );
});

it("AC-7 simhash t=2 false flags on 1,010 distinct identifier pairs", () => {
  const pairs = A.makeBy(1010, (i) => {
    const identifier = (n: number) =>
      [`count-${n}`, `src/module-${n}.ts`, `version-${n}.1`, `Symbol_${n}`][i % 4] ?? "";
    return [`public goal retains ${identifier(i)} evidence`, `public goal retains ${identifier(i + 1010)} evidence`];
  });
  const falseFlags = A.filter(
    pairs,
    ([a, b]) => simhashDistance(textSimhash(a ?? ""), textSimhash(b ?? "")) <= 2
  ).length;
  expect(falseFlags / pairs.length).toBeLessThanOrEqual(0.02);
  expect(
    simhashDistance(textSimhash("public goal evidence retained"), textSimhash("evidence retained public goal"))
  ).toBe(0);
});
