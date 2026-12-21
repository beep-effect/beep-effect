/**
 * Synthetic cache fixtures labelled only by agent-memory-store-p3.
 * @packageDocumentation
 */
import {
  IdentityEvidence,
  IdentityNode,
  makeWriteIdentityResolver,
  makeWriteIdentityRuntime,
  NodeId,
  RevisionId,
  resolveWriteIdentity,
  ScipSymbol,
  textSimhash,
} from "@beep/agent-memory-store";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Str from "effect/String";

const nodeId = NodeId.make("018f9c3e-7d2a-7b4c-9e1f-000000000001");
const candidate = IdentityNode.make({
  nodeId: NodeId.make("018f9c3e-7d2a-7b4c-9e1f-000000000002"),
  revisionId: RevisionId.make(Str.repeat("a", 64)),
  kind: "paragraph",
  text: "shared public goal cache control",
  symbol: O.none(),
});
const input = (text: string) => ({
  nodeId,
  kind: candidate.kind,
  text,
  symbol: O.none(),
  evidence: IdentityEvidence.cases.untracked.make({}),
  candidates: [candidate],
});

it.layer(Digest.layerWebCrypto)("bounded identity caches on synthetic writes", (it) => {
  it.effect("bounds retained texts, tokens, trigrams and fingerprints across repeated eviction cycles", () =>
    Effect.gen(function* () {
      const runtime = yield* makeWriteIdentityRuntime();
      const retained60 = yield* runtime.retainedEntries;
      expect(retained60).toEqual({ features: 0, fingerprints: 0 });
      const controls = [
        input(candidate.text),
        input("shared public goal cache control changed"),
        {
          ...input(candidate.text),
          evidence: IdentityEvidence.cases.handle.make({ nodeId: candidate.nodeId, revisionId: candidate.revisionId }),
        },
      ];
      const expected = yield* Effect.forEach(controls, resolveWriteIdentity, { concurrency: 1 });
      for (let cycle = 0; cycle < 4; cycle++) {
        for (let index = 0; index < runtime.limits.capacity + 16; index++) {
          const write = input(`shared public goal ${cycle}/${index} cache control`);
          const resolved58 = yield* runtime.resolve(write);
          const resolved59 = yield* resolveWriteIdentity(write);
          expect(resolved58).toEqual(resolved59);
          const fingerprint57 = yield* runtime.fingerprintOf(write.text);
          expect(fingerprint57).toBe(textSimhash(write.text));
        }
        const retained56 = yield* runtime.retainedEntries;
        expect(retained56).toEqual({
          features: runtime.limits.capacity,
          fingerprints: runtime.limits.capacity,
        });
        const resolved55 = yield* Effect.forEach(controls, runtime.resolve, { concurrency: 1 });
        expect(resolved55).toEqual(expected);
      }
      const resolve = yield* makeWriteIdentityResolver();
      const resolved54 = yield* resolve(input(candidate.text));
      expect(resolved54).toEqual(expected[0]);
    })
  );

  it.effect("preserves empty, short-text, self-node, wrong-kind and unmatched-symbol decisions", () =>
    Effect.gen(function* () {
      const runtime = yield* makeWriteIdentityRuntime();
      const wrongKind = IdentityNode.make({ ...candidate, kind: "listItem" });
      const self = IdentityNode.make({ ...candidate, nodeId });
      const symbol = ScipSymbol.make("scip-typescript npm public-fixture 0.0.0 src/`other.ts`/other.");
      const writes = [
        { ...input(""), candidates: [IdentityNode.make({ ...candidate, text: " " })] },
        { ...input("a"), candidates: [IdentityNode.make({ ...candidate, text: "a " })] },
        { ...input(candidate.text), candidates: [self, wrongKind] },
        {
          ...input(candidate.text),
          candidates: [wrongKind],
          evidence: IdentityEvidence.cases.handle.make({ nodeId: candidate.nodeId, revisionId: candidate.revisionId }),
        },
        { ...input("shared public goal changed"), symbol: O.some(symbol) },
      ];
      for (const write of writes) {
        const resolved52 = yield* runtime.resolve(write);
        const resolved53 = yield* resolveWriteIdentity(write);
        expect(resolved52).toEqual(resolved53);
      }
    })
  );

  it.effect("retains the original ASCII, empty and Unicode simhash fingerprints", () =>
    Effect.gen(function* () {
      const runtime = yield* makeWriteIdentityRuntime();
      for (const { text, expected } of A.make(
        { text: "P3 identity", expected: "577885737091983120" },
        { text: "goal 17 path/src version 2", expected: "13826497286037538999" },
        { text: "", expected: "0" },
        { text: "goal 𝒜 claim", expected: "10446226140563501023" }
      )) {
        const fingerprint51 = yield* runtime.fingerprintOf(text);
        expect(fingerprint51).toBe(BigInt(expected));
      }
    })
  );

  it.effect("bypasses retention for oversized texts while retaining boundary-sized entries", () =>
    Effect.gen(function* () {
      const runtime = yield* makeWriteIdentityRuntime();
      const boundary = Str.repeat("x", runtime.limits.maxTextLength);
      yield* runtime.resolve({ ...input(boundary), candidates: [] });
      yield* runtime.fingerprintOf(boundary);
      const retained50 = yield* runtime.retainedEntries;
      expect(retained50).toEqual({ features: 1, fingerprints: 1 });
      for (let cycle = 0; cycle < 4; cycle++) {
        const write = { ...input(`${boundary}${cycle}`), candidates: [] };
        const resolved48 = yield* runtime.resolve(write);
        const resolved49 = yield* resolveWriteIdentity(write);
        expect(resolved48).toEqual(resolved49);
        const fingerprint47 = yield* runtime.fingerprintOf(write.text);
        expect(fingerprint47).toBe(textSimhash(write.text));
        const retained46 = yield* runtime.retainedEntries;
        expect(retained46).toEqual({ features: 1, fingerprints: 1 });
      }
    })
  );
});
