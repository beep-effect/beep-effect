/**
 * Tiered write-time identity and advisory text fingerprints.
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import * as Cache from "effect/Cache";
import * as Effect from "effect/Effect";
import { dual, pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Str from "effect/String";
import { contentHashOf } from "./NodeIdentity.digest.ts";
import { WriteIdentity } from "./WriteIdentity.models.ts";
import type { NodeId, NodeKind } from "./NodeIdentity.models.ts";
import type { ScipSymbol } from "./Scip.models.ts";
import type { IdentityEvidence, IdentityNode } from "./WriteIdentity.models.ts";

const tokens = (text: string) =>
  A.map(A.fromIterable(Str.matchAll(/[\p{L}\p{N}_./@:-]+/gu)(Str.toLowerCase(text))), (match) => match[0]);
const tokenSet = (text: string) => HashSet.fromIterable(tokens(text));
const trigramSet = (text: string) => {
  const normalized = Str.toLowerCase(Str.trim(text));
  return HashSet.fromIterable(
    A.makeBy(Math.max(0, normalized.length - 2), (index) => Str.slice(index, index + 3)(normalized))
  );
};
type Features = readonly [HashSet.HashSet<string>, HashSet.HashSet<string>];
const features = (text: string): Features => [tokenSet(text), trigramSet(text)];
const overlap = (left: HashSet.HashSet<string>, right: HashSet.HashSet<string>) => {
  const leftSize = HashSet.size(left);
  const rightSize = HashSet.size(right);
  const smaller = leftSize <= rightSize ? left : right;
  const larger = leftSize <= rightSize ? right : left;
  let intersection = 0;
  for (const token of smaller) if (HashSet.has(larger, token)) intersection++;
  const union = leftSize + rightSize - intersection;
  return union === 0 ? 0 : intersection / union;
};

const resolverWith = (featuresOf: (text: string) => Effect.Effect<Features>) =>
  Effect.fn("WriteIdentity.resolve")(function* (input: {
    readonly nodeId: NodeId;
    readonly kind: NodeKind;
    readonly text: string;
    readonly symbol: O.Option<ScipSymbol>;
    readonly evidence: IdentityEvidence;
    readonly candidates: ReadonlyArray<IdentityNode>;
  }) {
    const candidates = A.sort(
      A.filter(input.candidates, (node) => node.kind === input.kind && node.nodeId !== input.nodeId),
      Order.mapInput(Order.String, (node: IdentityNode) => node.nodeId)
    );
    if (input.evidence.kind !== "untracked") {
      const evidence = input.evidence;
      const target = A.findFirst(
        input.candidates,
        (node) => node.nodeId === evidence.nodeId && node.revisionId === evidence.revisionId && node.kind === input.kind
      );
      if (O.isSome(target))
        return WriteIdentity.cases.continued.make({ nodeId: target.value.nodeId, tier: evidence.kind });
    }
    if (input.kind === "gap")
      return WriteIdentity.cases.minted.make({ nodeId: input.nodeId, tier: "mint", candidates: [] });
    const exact = A.findFirst(candidates, (node) => node.text === input.text);
    if (O.isSome(exact))
      return WriteIdentity.cases.deferred.make({
        nodeId: input.nodeId,
        targetNodeId: exact.value.nodeId,
        contentHash: yield* contentHashOf(input.text),
      });
    const symbols = O.match(input.symbol, {
      onNone: () => [],
      onSome: (symbol) => A.filter(candidates, (node) => O.contains(node.symbol, symbol)),
    });
    if (A.isReadonlyArrayNonEmpty(symbols))
      return WriteIdentity.cases.minted.make({
        nodeId: input.nodeId,
        tier: "symbol",
        candidates: A.map(symbols, (node) => node.nodeId),
      });
    const [queryTokens, queryTrigrams] = yield* featuresOf(input.text);
    const similar = yield* Effect.filter(
      candidates,
      Effect.fnUntraced(function* (node: IdentityNode) {
        const [candidateTokens, candidateTrigrams] = yield* featuresOf(node.text);
        const tokenScore = overlap(queryTokens, candidateTokens);
        return tokenScore >= 2 / 7 && 0.7 * tokenScore + 0.3 * overlap(queryTrigrams, candidateTrigrams) >= 0.5;
      })
    );
    return WriteIdentity.cases.minted.make({
      nodeId: input.nodeId,
      tier: A.isReadonlyArrayNonEmpty(similar) ? "similarity" : "mint",
      candidates: A.map(similar, (node) => node.nodeId),
    });
  });

/**
 * Resolves a write without transferring claims on similarity evidence.
 * **Details**
 * Candidates must be live. Evidence must name their current revision and kind;
 * invalid evidence abstains. Exact text defers without losing physical bytes.
 * **Example** (Describe the resolver)
 * ```ts
 * import { resolveWriteIdentity } from "@beep/agent-memory-store"
 * console.log(resolveWriteIdentity)
 * ```
 * @category utilities
 * @since 0.0.0
 */
export const resolveWriteIdentity = resolverWith((text) => Effect.sync(() => features(text)));

/**
 * Creates a resolver whose derived text features live only in its owning layer.
 * **Example** (Own the feature cache)
 * ```ts
 * import { makeWriteIdentityResolver } from "@beep/agent-memory-store"
 * const program = makeWriteIdentityResolver()
 * console.log(program)
 * ```
 * @returns A write resolver with an isolated cache of pure text features.
 * @category constructors
 * @since 0.0.0
 */
export const makeWriteIdentityResolver = Effect.fn("WriteIdentity.makeResolver")(function* () {
  return (yield* makeWriteIdentityRuntime()).resolve;
});

const fingerprint = (token: string) => {
  let value = BigInt("14695981039346656037");
  const codePoints = pipe(A.fromIterable(token), A.map(Str.codePointAt(0)), A.getSomes);
  for (const codePoint of codePoints) value = BigInt.asUintN(64, (value ^ BigInt(codePoint)) * BigInt(1099511628211));
  return value;
};

const zero = BigInt(0);
const simhashMasks = A.makeBy(64, (bit) => BigInt(1) << BigInt(bit));

/**
 * Computes a 64-bit token simhash for advisory flags, retaining identifier tokens.
 * **Example** (Fingerprint text)
 * ```ts
 * import { textSimhash } from "@beep/agent-memory-store"
 * console.log(textSimhash("P3 identity"))
 * ```
 * @param text - Exact node text whose identifier tokens participate in the fingerprint.
 * @returns A 64-bit advisory simhash fingerprint.
 * @category utilities
 * @since 0.0.0
 */
export const textSimhash = (text: string): bigint => {
  let votes = A.replicate(0, 64);
  for (const token of tokens(text)) {
    const hash = fingerprint(token);
    votes = A.zipWith(votes, simhashMasks, (vote, mask) => vote + ((hash & mask) === zero ? -1 : 1));
  }
  return pipe(
    A.zip(votes, simhashMasks),
    A.reduce(zero, (hash, [vote, mask]) => (vote > 0 ? hash | mask : hash))
  );
};

/**
 * Counts differing bits between advisory simhash fingerprints.
 * **Example** (Compare two fingerprints)
 * ```ts
 * import { simhashDistance } from "@beep/agent-memory-store"
 * console.log(simhashDistance(BigInt(0), BigInt(3))) // 2
 * ```
 * @category utilities
 * @since 0.0.0
 */
export const simhashDistance: {
  (right: bigint): (left: bigint) => number;
  (left: bigint, right: bigint): number;
} = dual(2, (left: bigint, right: bigint): number => {
  let different = BigInt.asUintN(64, left ^ right);
  let distance = 0;
  while (different !== BigInt(0)) {
    different &= different - BigInt(1);
    distance++;
  }
  return distance;
});

const cacheCapacity = 256;
const maxCachedTextLength = 4096;

const makeTextCache = Effect.fnUntraced(function* <Value>(compute: (text: string) => Value) {
  const cache = yield* Cache.make({
    capacity: cacheCapacity,
    lookup: (text: string) => Effect.sync(() => compute(text)),
  });
  return {
    get: (text: string) =>
      text.length <= maxCachedTextLength ? Cache.get(cache, text) : Effect.sync(() => compute(text)),
    size: Cache.size(cache),
  };
});

/**
 * Owns bounded feature and fingerprint caches for one admission layer.
 * **Details**
 * Each LRU cache retains at most 256 texts of at most 4,096 UTF-16 code units.
 * Larger texts are computed without retention; eviction never changes identity.
 * **Example** (Inspect retained entry counts)
 * ```ts
 * import { makeWriteIdentityRuntime } from "@beep/agent-memory-store"
 * import * as Effect from "effect/Effect"
 * const program = Effect.gen(function* () {
 *   const runtime = yield* makeWriteIdentityRuntime()
 *   return yield* runtime.retainedEntries
 * })
 * console.log(program)
 * ```
 * @category constructors
 * @since 0.0.0
 */
export const makeWriteIdentityRuntime = Effect.fn("WriteIdentity.makeRuntime")(function* () {
  const featureCache = yield* makeTextCache(features);
  const fingerprintCache = yield* makeTextCache(textSimhash);
  return {
    resolve: resolverWith(featureCache.get),
    fingerprintOf: fingerprintCache.get,
    retainedEntries: Effect.all(
      { features: featureCache.size, fingerprints: fingerprintCache.size },
      { concurrency: 1 }
    ),
    limits: { capacity: cacheCapacity, maxTextLength: maxCachedTextLength },
  };
});
