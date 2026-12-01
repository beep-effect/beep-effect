/**
 * The shapes of a party's review as the window shows it: the pictures read
 * so far for one state, kept in place while the operator judges them, and
 * the words for their states and reasons.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import { dual } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { ReviewHint, ReviewItem, ReviewState } from "@/core/depiction";
import { listingName } from "./View.ts";
import type * as Sha256 from "@beep/schema/Sha256";
import type { ReviewSource } from "@/core/depiction";
import type { GroupVerdict } from "@/core/duplicate";

const $I = $SocialMapperId.create("client/Review");

/**
 * **Details**
 *
 * `more` says whether the server holds further pictures of the state past
 * the ones read.
 *
 * **Example** (Show an empty review)
 *
 * ```ts import.meta.vitest name="Show an empty review"
 * import { ReviewPane } from "@/client/Review"
 *
 * ReviewPane.make({ state: "unjudged", items: [], more: false }).more // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class ReviewPane extends S.Opaque<ReviewPane, { readonly brand: unique symbol }>()(
  S.Struct({
    state: ReviewState,
    items: S.Array(ReviewItem).pipe(S.annotateKey({ description: "The pictures shown, in the order shown." })),
    more: S.Boolean.pipe(S.annotateKey({ description: "Whether further pictures of the state can be read." })),
  }).pipe($I.annoteSchema("ReviewPane", { description: "The pictures of one state of a party's review read so far." }))
) {}

/**
 * Where a picture stands now: the operator's latest call on it in this
 * window, or the judgement it was read with.
 *
 * **Example** (Read the operator's call over the stored judgement)
 *
 * ```ts import.meta.vitest name="Read the operator's call over the stored judgement"
 * import { standing } from "@/client/Review"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import * as HashMap from "effect/HashMap"
 * import * as O from "effect/Option"
 *
 * const asset = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * standing({ asset, judgement: O.none() }, HashMap.make([asset, "absent"])) // => "absent"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const standing: {
  (
    ruled: HashMap.HashMap<Sha256.Sha256Hex, ReviewState>
  ): (item: Pick<ReviewItem, "asset" | "judgement">) => ReviewState;
  (item: Pick<ReviewItem, "asset" | "judgement">, ruled: HashMap.HashMap<Sha256.Sha256Hex, ReviewState>): ReviewState;
} = dual(
  2,
  (item: Pick<ReviewItem, "asset" | "judgement">, ruled: HashMap.HashMap<Sha256.Sha256Hex, ReviewState>): ReviewState =>
    O.getOrElse(HashMap.get(ruled, item.asset), () => ReviewItem.state(item))
);

/**
 * Counts the pictures of a shown state that the operator has since judged
 * out of it and that stay in place until another state is chosen.
 *
 * **Example** (Count no pictures judged away in an empty review)
 *
 * ```ts import.meta.vitest name="Count no pictures judged away in an empty review"
 * import { lingering, ReviewPane } from "@/client/Review"
 * import * as HashMap from "effect/HashMap"
 *
 * lingering(ReviewPane.make({ state: "unjudged", items: [], more: false }), HashMap.empty()) // => 0
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const lingering: {
  (ruled: HashMap.HashMap<Sha256.Sha256Hex, ReviewState>): (pane: ReviewPane) => number;
  (pane: ReviewPane, ruled: HashMap.HashMap<Sha256.Sha256Hex, ReviewState>): number;
} = dual(2, (pane: ReviewPane, ruled: HashMap.HashMap<Sha256.Sha256Hex, ReviewState>): number =>
  A.length(A.filter(pane.items, (item) => standing(item, ruled) !== pane.state))
);

/**
 * The pictures to show after a fresh read, without moving any already shown.
 *
 * **Details**
 *
 * A picture shown before keeps its place and takes its fresh copy when the
 * read still holds it. One the read no longer holds stays only when the
 * operator ruled on it in this window, so a picture judged out of the state
 * does not leave from under the pointer. Pictures new to the read follow in
 * the read's order.
 *
 * **Example** (Keep a picture judged away in its place)
 *
 * ```ts import.meta.vitest name="Keep a picture judged away in its place"
 * import { keptInPlace } from "@/client/Review"
 * import * as HashMap from "effect/HashMap"
 *
 * keptInPlace([], [], HashMap.empty()) // => []
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const keptInPlace: {
  (
    now: ReadonlyArray<ReviewItem>,
    ruled: HashMap.HashMap<Sha256.Sha256Hex, ReviewState>
  ): (before: ReadonlyArray<ReviewItem>) => ReadonlyArray<ReviewItem>;
  (
    before: ReadonlyArray<ReviewItem>,
    now: ReadonlyArray<ReviewItem>,
    ruled: HashMap.HashMap<Sha256.Sha256Hex, ReviewState>
  ): ReadonlyArray<ReviewItem>;
} = dual(
  3,
  (
    before: ReadonlyArray<ReviewItem>,
    now: ReadonlyArray<ReviewItem>,
    ruled: HashMap.HashMap<Sha256.Sha256Hex, ReviewState>
  ): ReadonlyArray<ReviewItem> => {
    const fresh = HashMap.fromIterable(A.map(now, (item) => [item.asset, item] as const));
    const shown = HashSet.fromIterable(A.map(before, ({ asset }) => asset));
    const kept = A.getSomes(
      A.map(before, (item) =>
        O.orElse(HashMap.get(fresh, item.asset), () => O.liftPredicate(item, ({ asset }) => HashMap.has(ruled, asset)))
      )
    );
    return A.appendAll(
      kept,
      A.filter(now, ({ asset }) => !HashSet.has(shown, asset))
    );
  }
);

/**
 * Names a state of the review the way the filter shows it.
 *
 * **Example** (Name the unjudged pictures)
 *
 * ```ts import.meta.vitest name="Name the unjudged pictures"
 * import { stateName } from "@/client/Review"
 *
 * stateName("unjudged") // => "Unjudged"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const stateName: (state: ReviewState) => string = ReviewState.match({
  unjudged: () => "Unjudged",
  depicted: () => "Depicted",
  absent: () => "Absent",
});

/**
 * Says in a few words why a picture is in the review.
 *
 * **Example** (Explain a tag on the picture)
 *
 * ```ts import.meta.vitest name="Explain a tag on the picture"
 * import { hintName } from "@/client/Review"
 *
 * hintName("taggedHere") // => "Tagged here"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const hintName: (hint: ReviewHint) => string = ReviewHint.match({
  taggedHere: () => "Tagged here",
  taggedInPost: () => "Tagged in post",
  coauthor: () => "Co-author",
  taggedTab: () => "On tagged tab",
  ownPost: () => "Own post",
  ownListing: () => "On own listing",
});

/**
 * Says when a picture's post went up and on which of the party's listings it
 * was found.
 *
 * **Example** (Describe an undated post found on no listing)
 *
 * ```ts import.meta.vitest name="Describe an undated post found on no listing"
 * import { postedWhere } from "@/client/Review"
 * import * as O from "effect/Option"
 *
 * postedWhere({ publishedAt: O.none(), foundOn: O.none() }) // => "Undated"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const postedWhere = ({ publishedAt, foundOn }: Pick<ReviewSource, "publishedAt" | "foundOn">): string =>
  `${O.getOrElse(O.map(publishedAt, DateTime.formatIsoDateUtc), () => "Undated")}${O.match(foundOn, {
    onNone: () => "",
    onSome: ({ listing }) => ` · found on ${listingName(listing)}`,
  })}`;

/**
 * Says what "Apply to group" would do to a group's unjudged copies.
 *
 * **Example** (Describe carrying a verdict to two copies)
 *
 * ```ts import.meta.vitest name="Describe carrying a verdict to two copies"
 * import { groupNote } from "@/client/Review"
 * import * as Sha256 from "@beep/schema/Sha256"
 *
 * const asset = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * groupNote({ verdict: "absent", assets: [asset, asset] }) // => "Marks 2 unjudged copies absent."
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const groupNote = ({ verdict, assets }: Pick<GroupVerdict, "verdict" | "assets">): string =>
  `Marks ${A.length(assets)} unjudged ${A.length(assets) === 1 ? "copy" : "copies"} ${Str.toLowerCase(stateName(verdict))}.`;

/**
 * Says how many copies of a group took the group's verdict when the operator
 * applied it.
 *
 * **Example** (Report one copy carried)
 *
 * ```ts import.meta.vitest name="Report one copy carried"
 * import { appliedNote } from "@/client/Review"
 *
 * appliedNote(1) // => "Applied to 1 copy"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const appliedNote = (copies: number): string => `Applied to ${copies} ${copies === 1 ? "copy" : "copies"}`;
