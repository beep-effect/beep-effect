/**
 * Matter lookup port of the docket intake pipeline: the mapping of the practice
 * knowledge graph's answers, and the unavailable lookup used when no bundle is
 * configured.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { KgAttributionSource, PracticeKgEpistemicStatus } from "@beep/law-practice-domain/values";
import {
  DocketIntakeError,
  DocketMatterLookup,
  MatterAmbiguous,
  MatterNotFound,
  MatterSuggested,
  MatterUnique,
} from "@beep/law-practice-use-cases/DocketIntake";
import {
  extractPracticeKgPathEvidence,
  extractPracticeKgReferences,
  PracticeKgMatterLookup,
  PracticeKgMatterLookupRequest,
  PracticeKgMatterMatchedOn,
} from "@beep/law-practice-use-cases/server";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import type { MatterLookupResult } from "@beep/law-practice-use-cases/DocketIntake";
import type { PracticeKgMatter, PracticeKgMatterLookupResult } from "@beep/law-practice-use-cases/server";

/**
 * Matter lookup that always reports the lookup as unavailable.
 *
 * **Details**
 *
 * Every lookup fails at stage `lookup` with the label
 * `practice-kg-lookup-not-wired`. The pipeline keeps the entry and marks it
 * `matter-lookup-failed`, so the attorney still sees the deadline and knows
 * the matter was not resolved. The service wires it when no practice
 * knowledge-graph bundle is configured; tests and offline runs use it too.
 *
 * **Example** (Provide the unavailable lookup)
 *
 * ```ts
 * import { DocketMatterLookupUnavailableLive } from "@beep/law-practice-server/DocketIntake";
 *
 * console.log(DocketMatterLookupUnavailableLive);
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const DocketMatterLookupUnavailableLive: Layer.Layer<DocketMatterLookup> = Layer.succeed(
  DocketMatterLookup,
  DocketMatterLookup.of({
    lookup: Effect.fn("DocketMatterLookup.lookup")(function* (references) {
      yield* Effect.annotateCurrentSpan({ docket_reference_count: A.length(references) });
      return yield* DocketIntakeError.make({ cause: "practice-kg-lookup-not-wired", stage: "lookup" });
    }),
  })
);

const isAttorneyMatterNumber = (reference: string): boolean =>
  A.isReadonlyArrayNonEmpty(extractPracticeKgPathEvidence(reference).attorneyMatterNumbers);

const lookupForms = (reference: string): ReadonlyArray<string> =>
  A.match(extractPracticeKgReferences(reference), {
    onEmpty: () => (Str.isEmpty(reference) || isAttorneyMatterNumber(reference) ? [] : [reference]),
    onNonEmpty: (forms) => forms,
  });

const namesMatter = (matter: PracticeKgMatter): boolean =>
  !A.every(matter.matchedOn, PracticeKgMatterMatchedOn.is.client);

type FormResult = { readonly form: string; readonly matters: ReadonlyArray<PracticeKgMatter> };

const familyKeysOf = (matters: ReadonlyArray<PracticeKgMatter>): ReadonlyArray<string> =>
  A.map(matters, (matter) => matter.familyKey);

const sortedKeys = (keys: ReadonlyArray<string>): ReadonlyArray<string> => A.sort(A.dedupe(keys), Order.String);

const isBareFamilyMatchBlindToClient = (matchedOn: ReadonlyArray<PracticeKgMatterMatchedOn>): boolean =>
  A.every(matchedOn, PracticeKgMatterMatchedOn.is.family);

const isFiledNumberMatch = S.is(PracticeKgMatterMatchedOn.pick(["application", "patent"]));

const uniqueMatter = (matches: A.NonEmptyReadonlyArray<PracticeKgMatter>): MatterUnique => {
  const matter = A.headNonEmpty(matches);
  const dockets = matter.dockets;
  return MatterUnique.make({
    applications: A.dedupe(A.flatMap(dockets, (docket) => docket.applicationNumbers)),
    client: O.fromNullishOr(matter.client),
    clientName: O.fromNullishOr(matter.clientName),
    dockets: A.map(dockets, (docket) => docket.docketKey),
    familyKey: matter.familyKey,
    matchedDockets: sortedKeys(
      A.flatMap(matches, (match) =>
        A.map(
          A.filter(match.dockets, (docket) => docket.matched),
          (docket) => docket.docketKey
        )
      )
    ),
    patents: A.dedupe(A.flatMap(dockets, (docket) => docket.patentNumbers)),
    verified:
      matter.client !== null &&
      !PracticeKgEpistemicStatus.is["recycled-unverified"](matter.epistemicStatus) &&
      !KgAttributionSource.is["mention-dominance"](matter.attributionSource) &&
      !isBareFamilyMatchBlindToClient(A.flatMap(matches, (match) => match.matchedOn)),
  });
};

type VerifiedNumberOnlyMembership = { readonly forms: ReadonlyArray<string>; readonly unique: MatterUnique };

type Resolved = {
  readonly answer: MatterLookupResult;
  readonly membershipToCheck: O.Option<VerifiedNumberOnlyMembership>;
};

const combine = (results: ReadonlyArray<FormResult>): O.Option<Resolved> => {
  const resolvedOnce: ReadonlyArray<FormResult> = A.filter(results, (result) => A.length(result.matters) === 1);
  const uniqueMatches: ReadonlyArray<PracticeKgMatter> = A.flatMap(resolvedOnce, (result) => result.matters);
  const several = A.filter(results, (result) => A.length(result.matters) > 1);
  const sole = O.filter(O.liftPredicate(uniqueMatches, A.isReadonlyArrayNonEmpty), (matches) => {
    const key = A.headNonEmpty(matches).familyKey;
    return (
      A.every(matches, (match) => match.familyKey === key) &&
      A.every(several, (result) => A.contains(familyKeysOf(result.matters), key))
    );
  });
  return O.orElse(
    O.map(sole, (matches): Resolved => {
      const unique = uniqueMatter(matches);
      const numberOnly = A.every(
        A.flatMap(matches, (match) => match.matchedOn),
        isFiledNumberMatch
      );
      return {
        answer: unique,
        membershipToCheck: O.liftPredicate(
          { forms: A.map(resolvedOnce, (result) => result.form), unique },
          () => unique.verified && numberOnly
        ),
      };
    }),
    () =>
      O.map(
        O.liftPredicate(
          sortedKeys(A.flatMap(results, (result) => familyKeysOf(result.matters))),
          A.isReadonlyArrayNonEmpty
        ),
        (familyKeys): Resolved => ({ answer: MatterAmbiguous.make({ familyKeys }), membershipToCheck: O.none() })
      )
  );
};

type Mentions = (form: string) => Effect.Effect<ReadonlyArray<string>, DocketIntakeError>;

const unverifyUnlabelledMentionDominance = (
  mentions: Mentions,
  resolved: Resolved
): Effect.Effect<MatterLookupResult, DocketIntakeError> =>
  O.match(resolved.membershipToCheck, {
    onNone: () => Effect.succeed(resolved.answer),
    onSome: ({ forms, unique }) =>
      Effect.map(Effect.forEach(forms, mentions, { concurrency: 1 }), (mentioned) =>
        A.some(A.flatten(mentioned), (familyKey) => familyKey !== unique.familyKey)
          ? MatterUnique.make({ ...unique, verified: false })
          : unique
      ),
  });

const lookupFailed = () => DocketIntakeError.make({ cause: "practice-kg-lookup", stage: "lookup" });

const mentionsFailed = () => DocketIntakeError.make({ cause: "practice-kg-mentions", stage: "lookup" });

const makeLookup = (kg: typeof PracticeKgMatterLookup.Service) => {
  const mentions: Mentions = (form) =>
    kg.mentions(PracticeKgMatterLookupRequest.make({ reference: form })).pipe(Effect.mapError(mentionsFailed));
  return Effect.fn("DocketMatterLookup.lookup")(function* (references: ReadonlyArray<string>) {
    const forms = A.dedupe(A.flatMap(A.map(references, Str.trim), lookupForms));
    const results = yield* Effect.forEach(
      forms,
      (form) =>
        kg.lookup(PracticeKgMatterLookupRequest.make({ reference: form })).pipe(
          Effect.mapBoth({
            onFailure: lookupFailed,
            onSuccess: (result: PracticeKgMatterLookupResult): FormResult => ({
              form,
              matters: A.filter(result.matters, namesMatter),
            }),
          })
        ),
      { concurrency: 1 }
    );
    const answer = yield* O.match(combine(results), {
      onNone: () =>
        Effect.forEach(forms, mentions, { concurrency: 1 }).pipe(
          Effect.map(
            (mentioned): MatterLookupResult =>
              A.match(sortedKeys(A.flatten(mentioned)), {
                onEmpty: () => MatterNotFound.make({}),
                onNonEmpty: (familyKeys) => MatterSuggested.make({ familyKeys }),
              })
          )
        ),
      onSome: (resolved) => unverifyUnlabelledMentionDominance(mentions, resolved),
    });
    yield* Effect.annotateCurrentSpan({
      docket_lookup_form_count: A.length(forms),
      docket_lookup_result: answer._tag,
      docket_reference_count: A.length(references),
    });
    return answer;
  });
};

/**
 * Matter lookup over the practice knowledge graph.
 *
 * **Details**
 *
 * Each verbatim reference is read with the practice KG's own reference
 * extraction, so a docket with a national-stage suffix or a foreign
 * associate's reference with a `/ <docket>` tail is looked up by the docket
 * it carries. A reference the extraction reads nothing in is looked up as
 * written, except the attorney's own `<client>.<0NNNN>` matter number, which
 * names no docket family and is skipped. A match on the client number alone
 * names no matter and is dropped.
 *
 * One matter named by every reference that resolved is `MatterUnique`; it is
 * unverified when it has no client, rests on a recycle-bin stub, matched on
 * the bare family number only, or is a `mention-dominance` member: found only
 * through application or patent numbers that other matters' documents cite
 * too. Several matters are `MatterAmbiguous`. When
 * nothing resolves, the matters whose documents mention an application or
 * patent number of the references are `MatterSuggested` (even one); otherwise
 * the answer is `MatterNotFound`. A failing lookup fails at stage `lookup`.
 *
 * **Example** (Reference the lookup layer)
 *
 * ```ts
 * import { DocketMatterLookupPracticeKg } from "@beep/law-practice-server/DocketIntake";
 * import * as Layer from "effect/Layer";
 * console.log(Layer.isLayer(DocketMatterLookupPracticeKg));
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const DocketMatterLookupPracticeKg: Layer.Layer<DocketMatterLookup, never, PracticeKgMatterLookup> =
  Layer.effect(
    DocketMatterLookup,
    Effect.gen(function* () {
      const kg = yield* PracticeKgMatterLookup;
      return DocketMatterLookup.of({ lookup: makeLookup(kg) });
    })
  );
