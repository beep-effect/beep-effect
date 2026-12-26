/**
 * Immutable append-prefix validation and explicit supersession.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Eq from "effect/Equal";
import { constTrue, dual } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import { ValidTime } from "./Claim/index.ts";
import { AppendResult, ClaimLogViolation } from "./ClaimLog.schema.ts";
import type { ClaimId } from "./ClaimCore.schema.ts";
import type { ClaimLogEntry } from "./ClaimLog.schema.ts";

const V = ClaimLogViolation.cases;
const samePartition = (left: ClaimLogEntry, right: ClaimLogEntry): boolean =>
  Eq.equals(left.scope, right.scope) && Eq.equals(left.logicalKey, right.logicalKey);
const startsBefore = (start: DateTime.Utc, end: O.Option<DateTime.Utc>): boolean =>
  O.match(end, { onNone: constTrue, onSome: (end) => DateTime.isLessThan(start, end) });
const validOverlap = (left: ClaimLogEntry, right: ClaimLogEntry): boolean =>
  ValidTime.guards.Interval(left.valid) &&
  ValidTime.guards.Interval(right.valid) &&
  startsBefore(left.valid.validFrom, right.valid.validTo) &&
  startsBefore(right.valid.validFrom, left.valid.validTo);

const supersedersIn = (log: ReadonlyArray<ClaimLogEntry>, superseded: ClaimId): HashSet.HashSet<ClaimId> =>
  HashSet.fromIterable(
    A.map(
      A.filter(log, (row) => O.contains(row.supersedes, superseded)),
      (row) => row.claim
    )
  );
const scannedPrefix = (log: ReadonlyArray<ClaimLogEntry>) => {
  const byClaim = HashMap.fromIterable(A.map(log, (row): readonly [ClaimId, ClaimLogEntry] => [row.claim, row]));
  const superseded = HashSet.fromIterable(A.getSomes(A.map(log, (row) => row.supersedes)));
  return {
    get: (claim: ClaimId) => HashMap.get(byClaim, claim),
    last: A.last(log),
    superseders: (claim: ClaimId) => supersedersIn(log, claim),
    isSuperseded: (claim: ClaimId) => HashSet.has(superseded, claim),
    current: (entry: ClaimLogEntry): ReadonlyArray<ClaimLogEntry> =>
      A.filter(log, (row) => !HashSet.has(superseded, row.claim) && samePartition(row, entry)),
  };
};
type PrefixView = ReturnType<typeof scannedPrefix>;
type Partitions = HashMap.HashMap<ClaimLogEntry["scope"], HashMap.HashMap<string, ReadonlyArray<ClaimLogEntry>>>;
const emptyIndex = () => ({
  last: O.none<ClaimLogEntry>(),
  byClaim: HashMap.empty<ClaimId, ClaimLogEntry>(),
  superseders: HashMap.empty<ClaimId, HashSet.HashSet<ClaimId>>(),
  intervals: HashMap.empty<ClaimLogEntry["scope"], HashMap.HashMap<string, ReadonlyArray<ClaimLogEntry>>>(),
});
type PrefixIndex = ReturnType<typeof emptyIndex>;
const partitionOf = (intervals: Partitions, entry: ClaimLogEntry) =>
  O.getOrElse(HashMap.get(intervals, entry.scope), HashMap.empty<string, ReadonlyArray<ClaimLogEntry>>);
const currentIntervals = (intervals: Partitions, entry: ClaimLogEntry): ReadonlyArray<ClaimLogEntry> =>
  O.getOrElse(HashMap.get(partitionOf(intervals, entry), entry.logicalKey), A.empty<ClaimLogEntry>);
const indexedPrefix = (index: PrefixIndex): PrefixView => ({
  get: (claim) => HashMap.get(index.byClaim, claim),
  last: index.last,
  superseders: (claim) => O.getOrElse(HashMap.get(index.superseders, claim), HashSet.empty<ClaimId>),
  isSuperseded: (claim) => HashMap.has(index.superseders, claim),
  current: (entry) => currentIntervals(index.intervals, entry),
});
const accept = (index: PrefixIndex, entry: ClaimLogEntry): PrefixIndex => {
  const kept = A.filter(currentIntervals(index.intervals, entry), (row) => !O.contains(entry.supersedes, row.claim));
  return {
    last: O.some(entry),
    byClaim: HashMap.set(index.byClaim, entry.claim, entry),
    superseders: O.match(entry.supersedes, {
      onNone: () => index.superseders,
      onSome: (superseded) =>
        HashMap.set(
          index.superseders,
          superseded,
          HashSet.add(indexedPrefix(index).superseders(superseded), entry.claim)
        ),
    }),
    intervals: HashMap.set(
      index.intervals,
      entry.scope,
      HashMap.set(
        partitionOf(index.intervals, entry),
        entry.logicalKey,
        ValidTime.guards.Interval(entry.valid) ? A.append(kept, entry) : kept
      )
    ),
  };
};
const appendViolations = (prefix: PrefixView, entry: ClaimLogEntry): ReadonlyArray<ClaimLogViolation> => {
  if (O.isSome(prefix.get(entry.claim))) return [V.DuplicateId.make({ claim: entry.claim })];
  const violations: Array<ClaimLogViolation> = [];
  if (O.exists(prefix.last, (row) => DateTime.isLessThan(entry.knowledgeStart, row.knowledgeStart))) {
    O.map(prefix.last, (row) =>
      violations.push(V.KnowledgeStartRegression.make({ claim: entry.claim, previous: row.claim }))
    );
  }
  if (DateTime.isLessThan(entry.knowledgeStart, entry.generatedAt)) {
    violations.push(V.StartsBeforeGeneration.make({ claim: entry.claim }));
  }
  O.map(entry.supersedes, (superseded) => {
    O.match(prefix.get(superseded), {
      onNone: () =>
        violations.push(
          Eq.equals(entry.claim, superseded)
            ? V.PredecessorNotEarlier.make({ claim: entry.claim, superseded })
            : V.SupersededMissing.make({ claim: entry.claim, superseded })
        ),
      onSome: (prior) => {
        if (!samePartition(entry, prior))
          violations.push(V.SupersededAcrossPartitions.make({ claim: entry.claim, superseded }));
        if (DateTime.isLessThan(entry.knowledgeStart, prior.knowledgeStart))
          violations.push(V.StartsBeforeSuperseded.make({ claim: entry.claim, superseded }));
      },
    });
    const superseders = prefix.superseders(superseded);
    if (!HashSet.isEmpty(superseders)) {
      violations.push(V.SupersessionFork.make({ superseded, superseders: HashSet.add(superseders, entry.claim) }));
    }
  });
  A.forEach(A.fromIterable(entry.derivedFrom), (parent) => {
    O.match(prefix.get(parent), {
      onNone: () => violations.push(V.ParentMissing.make({ claim: entry.claim, parent })),
      onSome: (row) => {
        if (DateTime.isGreaterThan(row.knowledgeStart, entry.knowledgeStart))
          violations.push(V.ParentStartsLater.make({ claim: entry.claim, parent }));
      },
    });
  });
  if (!prefix.isSuperseded(entry.claim) && !O.contains(entry.supersedes, entry.claim)) {
    A.forEach(prefix.current(entry), (row) => {
      if (!O.contains(entry.supersedes, row.claim) && validOverlap(row, entry)) {
        violations.push(V.ValidTimeOverlap.make({ left: row.claim, right: entry.claim }));
      }
    });
  }
  return violations;
};

/**
 * Validate one append against its entire already accepted prefix.
 *
 * **Example** (Append a first entry to an empty log)
 *
 * ```ts
 * import { ClaimId } from "@beep/epistemics/ClaimCore.schema"
 * import { appendProjection } from "@beep/epistemics/ClaimLog"
 * import { ClaimLogEntry } from "@beep/epistemics/ClaimLog.schema"
 * import * as DateTime from "effect/DateTime"
 * import * as HashSet from "effect/HashSet"
 * import * as O from "effect/Option"
 *
 * const entry = ClaimLogEntry.make({
 *   claim: ClaimId.make("sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"),
 *   scope: "fixture",
 *   logicalKey: "subject:1",
 *   supersedes: O.none(),
 *   derivedFrom: HashSet.empty(),
 *   knowledgeStart: DateTime.makeUnsafe(10),
 *   generatedAt: DateTime.makeUnsafe(0),
 *   valid: { _tag: "Unknown" },
 * })
 *
 * console.log(appendProjection([], entry)._tag) // "Appended"
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export const appendProjection: {
  (other: ClaimLogEntry): (self: ReadonlyArray<ClaimLogEntry>) => AppendResult;
  (self: ReadonlyArray<ClaimLogEntry>, other: ClaimLogEntry): AppendResult;
} = dual(
  2,
  (log: ReadonlyArray<ClaimLogEntry>, entry: ClaimLogEntry): AppendResult =>
    A.match(appendViolations(scannedPrefix(log), entry), {
      onEmpty: () => AppendResult.cases.Appended.make({ log: [...log, entry] }),
      onNonEmpty: (violations) => ({ _tag: "Refused", log, violations }),
    })
);

/**
 * Fold accepted prefixes so a future superseder cannot hide a historical overlap.
 *
 * **Example** (Check an empty history)
 *
 * ```ts
 * import { checkClaimLog } from "@beep/epistemics/ClaimLog"
 * console.log(checkClaimLog([]).length)
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export const checkClaimLog = (log: ReadonlyArray<ClaimLogEntry>): ReadonlyArray<ClaimLogViolation> => {
  const positions = A.reduce(log, HashMap.empty<ClaimId, number>(), (index, entry, at) =>
    HashMap.has(index, entry.claim) ? index : HashMap.set(index, entry.claim, at)
  );
  const violations: Array<ClaimLogViolation> = [];
  A.reduce(log, emptyIndex(), (index, entry, at) =>
    A.match(appendViolations(indexedPrefix(index), entry), {
      onEmpty: () => accept(index, entry),
      onNonEmpty: (refused) => {
        violations.push(
          ...A.map(refused, (violation) =>
            ClaimLogViolation.guards.SupersededMissing(violation) &&
            O.exists(HashMap.get(positions, violation.superseded), (position) => position >= at)
              ? V.PredecessorNotEarlier.make({ claim: violation.claim, superseded: violation.superseded })
              : violation
          )
        );
        return index;
      },
    })
  );
  return violations;
};

/**
 * Append result and refusal schemas.
 *
 * **Example** (Inspect append result cases)
 *
 * ```ts
 * import { AppendResult } from "@beep/epistemics/ClaimLog"
 * console.log(AppendResult.cases.Appended.make({ log: [] })._tag)
 * ```
 *
 * @category exports
 * @since 0.0.0
 */
export * from "./ClaimLog.schema.ts";
