/**
 * A party's review in the window: the state shown, the pictures read for it,
 * the counts by state, the operator's calls on each picture, and the groups
 * of near-identical copies.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as Semaphore from "effect/Semaphore";
import { ReviewState } from "@/core/depiction";
import { booted, LabClient, library, rereadWait, runtime } from "./Client.ts";
import { keptInPlace, ReviewPane } from "./Review.ts";
import type * as Sha256 from "@beep/schema/Sha256";
import type { PartyId } from "@beep/shared-domain/identity/Party";
import type { GroupVerdict } from "@/core/duplicate";
import type { Ruling } from "./Forms.ts";

/**
 * How many pictures the review reads at first and adds with each "Load
 * more".
 *
 * **Example** (Read four dozen pictures at a time)
 *
 * ```ts import.meta.vitest name="Read four dozen pictures at a time"
 * import { pageSize } from "@/client/Review.atoms"
 *
 * pageSize // => 48
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const pageSize = 48;

const chunk = pageSize * 4;

const supplied = ["links", "posts", "parties", library];

const turn = Semaphore.makeUnsafe(1);

const chosen = Atom.family((_: PartyId) => Atom.make<ReviewState>("unjudged").pipe(Atom.keepAlive));

const depth = Atom.family((_: PartyId) => Atom.make(pageSize).pipe(Atom.keepAlive));

/**
 * Which picture of the shown review has the keyboard, by its place.
 *
 * **Example** (Start on the first picture)
 *
 * ```ts import.meta.vitest name="Start on the first picture"
 * import { reviewFocus } from "@/client/Review.atoms"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * AtomRegistry.make().get(reviewFocus(PartyId.make(1))) // => 0
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const reviewFocus = Atom.family((_: PartyId) => Atom.make(0).pipe(Atom.keepAlive));

/**
 * The operator's calls on a party's pictures in this window, by file.
 *
 * **Details**
 *
 * A call is written once the server has stored it, and shows on the picture
 * in place of the judgement the picture was read with.
 *
 * **Example** (Start with no calls)
 *
 * ```ts import.meta.vitest name="Start with no calls"
 * import { rulings } from "@/client/Review.atoms"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 * import * as HashMap from "effect/HashMap"
 *
 * HashMap.isEmpty(AtomRegistry.make().get(rulings(PartyId.make(1)))) // => true
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const rulings = Atom.family((_: PartyId) =>
  Atom.make(HashMap.empty<Sha256.Sha256Hex, ReviewState>()).pipe(Atom.keepAlive)
);

/**
 * The copies that took a group's verdict when the operator applied it in
 * this window, by file.
 *
 * **Example** (Start with no copies carried)
 *
 * ```ts import.meta.vitest name="Start with no copies carried"
 * import { carried } from "@/client/Review.atoms"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 * import * as HashSet from "effect/HashSet"
 *
 * HashSet.size(AtomRegistry.make().get(carried(PartyId.make(1)))) // => 0
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const carried = Atom.family((_: PartyId) => Atom.make(HashSet.empty<Sha256.Sha256Hex>()).pipe(Atom.keepAlive));

/**
 * The state of a party's review shown: unjudged, depicted or absent.
 *
 * **Details**
 *
 * Choosing another state reads its first page again and puts the keyboard
 * on its first picture.
 *
 * **Example** (Show the unjudged pictures first)
 *
 * ```ts import.meta.vitest name="Show the unjudged pictures first"
 * import { reviewFilter } from "@/client/Review.atoms"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * AtomRegistry.make().get(reviewFilter(PartyId.make(1))) // => "unjudged"
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const reviewFilter = Atom.family((party: PartyId) =>
  Atom.writable(
    (get) => get(chosen(party)),
    (ctx, state: ReviewState) => {
      ctx.set(chosen(party), state);
      ctx.set(depth(party), pageSize);
      ctx.set(reviewFocus(party), 0);
    }
  )
);

/**
 * Asks for the next page of the shown state.
 *
 * **Example** (Read one more page)
 *
 * ```ts import.meta.vitest name="Read one more page"
 * import { loadMore } from "@/client/Review.atoms"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const more = (registry: AtomRegistry.AtomRegistry) => registry.set(loadMore(PartyId.make(1)), undefined)
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const loadMore = Atom.family((party: PartyId) =>
  Atom.writable(
    () => undefined,
    (ctx, _: void) => ctx.set(depth(party), ctx.get(depth(party)) + pageSize)
  )
);

const readReview = Effect.fn("Review.read")(function* (party: PartyId, state: ReviewState, wanted: number) {
  const client = yield* LabClient;
  const pages = yield* Effect.forEach(
    A.filter(A.range(0, wanted - 1), (offset) => offset % chunk === 0),
    (offset) => client("ReviewQueue", { party, window: { state, offset, limit: Num.min(chunk, wanted - offset) } }),
    { concurrency: 1 }
  );
  const items = A.flatMap(pages, (page) => page.items);
  const total = A.reduce(pages, 0, (_, page) => page.total);
  return ReviewPane.make({ state, items, more: A.length(items) < total });
});

/**
 * The pictures of the shown state as the server last answered, as deep as
 * the operator has asked to read.
 *
 * **Example** (Read a party's review)
 *
 * ```ts import.meta.vitest name="Read a party's review"
 * import { reviewRead } from "@/client/Review.atoms"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const read = (registry: AtomRegistry.AtomRegistry) => registry.get(reviewRead(PartyId.make(1)))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const reviewRead = Atom.family((party: PartyId) =>
  runtime
    .atom((get) => booted(readReview(party, get(chosen(party)), get(depth(party))))(get))
    .pipe(Atom.withReactivity(supplied))
);

/**
 * The pictures shown for the chosen state, or none while its first read is
 * on its way.
 *
 * **Details**
 *
 * A fresh read never moves a picture already shown, and a picture the
 * operator judged out of the state stays where it was until another state is
 * chosen.
 *
 * **Example** (Show nothing before the first read)
 *
 * ```ts import.meta.vitest name="Show nothing before the first read"
 * import { reviewShown } from "@/client/Review.atoms"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const shown = (registry: AtomRegistry.AtomRegistry) => registry.get(reviewShown(PartyId.make(1)))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const reviewShown = Atom.family((party: PartyId) =>
  Atom.make((get): O.Option<ReviewPane> => {
    const state = get(chosen(party));
    const ruled = get(rulings(party));
    const sameState = (pane: ReviewPane) => pane.state === state;
    const before = O.filter(O.flatten(get.self<O.Option<ReviewPane>>()), sameState);
    return O.match(O.filter(AsyncResult.value(get(reviewRead(party))), sameState), {
      onNone: () => before,
      onSome: (read) =>
        ReviewPane.makeOption({
          state,
          more: read.more,
          items: O.getOrElse(
            O.map(before, (shown) => keptInPlace(shown.items, read.items, ruled)),
            () => read.items
          ),
        }),
    });
  })
);

/**
 * How many pictures of a party's review stand where.
 *
 * **Example** (Count a party's review)
 *
 * ```ts import.meta.vitest name="Count a party's review in the window"
 * import { reviewCounts } from "@/client/Review.atoms"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const counts = (registry: AtomRegistry.AtomRegistry) => registry.get(reviewCounts(PartyId.make(1)))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const reviewCounts = Atom.family((party: PartyId) =>
  runtime.atom(booted(LabClient.use((client) => client("ReviewCounts", { party })))).pipe(Atom.withReactivity(supplied))
);

/**
 * The groups of near-identical copies among a party's pictures, each copy
 * with its posts and verdict.
 *
 * **Example** (Read a party's duplicates)
 *
 * ```ts import.meta.vitest name="Read a party's duplicates in the window"
 * import { duplicates } from "@/client/Review.atoms"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const groups = (registry: AtomRegistry.AtomRegistry) => registry.get(duplicates(PartyId.make(1)))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const duplicates = Atom.family((party: PartyId) =>
  runtime
    .atom(booted(LabClient.use((client) => client("NearGroups", { party }))))
    .pipe(Atom.withReactivity(["duplicates", ...supplied]))
);

const store = (party: PartyId, asset: Sha256.Sha256Hex) =>
  ReviewState.match({
    unjudged: () => LabClient.use((client) => client("DepictionClear", { party, asset })),
    depicted: () => LabClient.use((client) => client("DepictionJudge", { party, asset, verdict: "depicted" })),
    absent: () => LabClient.use((client) => client("DepictionJudge", { party, asset, verdict: "absent" })),
  });

const stored = (party: PartyId, asset: Sha256.Sha256Hex, state: ReviewState, get: Atom.FnContext) =>
  store(
    party,
    asset
  )(state).pipe(
    Effect.tap(() => Effect.sync(() => get.set(rulings(party), HashMap.set(get(rulings(party)), asset, state))))
  );

const carry = (party: PartyId, asset: Sha256.Sha256Hex, verdict: GroupVerdict["verdict"], get: Atom.FnContext) =>
  Effect.suspend(() =>
    O.exists(HashMap.get(get(rulings(party)), asset), (called) => called !== "unjudged")
      ? Effect.void
      : stored(party, asset, verdict, get).pipe(
          Effect.tap(() => Effect.sync(() => get.set(carried(party), HashSet.add(get(carried(party)), asset))))
        )
  );

const settled = Effect.fn("Review.settled")(function* (party: PartyId, get: Atom.FnContext) {
  get.refresh(reviewCounts(party));
  yield* Effect.timeoutOption(Effect.ignore(get.result(reviewCounts(party), { suspendOnWaiting: true })), rereadWait);
});

/**
 * Stores the operator's call on one picture: depicted, absent, or cleared
 * back to unjudged.
 *
 * **Details**
 *
 * The picture shows the call as soon as the server stores it and does not
 * move. Calls and group verdicts are stored one at a time. The call stays pending until the counts have been read again, for
 * at most {@link rereadWait}; the
 * duplicate groups are read again after it.
 *
 * **Example** (Mark a picture as showing the party)
 *
 * ```ts import.meta.vitest name="Mark a picture as showing the party"
 * import { Ruling } from "@/client/Forms"
 * import { rule } from "@/client/Review.atoms"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const asset = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * const keep = (registry: AtomRegistry.AtomRegistry) =>
 *   registry.set(rule(asset), Ruling.make({ party: PartyId.make(1), state: "depicted" }))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const rule = Atom.family((asset: Sha256.Sha256Hex) =>
  runtime.fn<Ruling>()(
    Effect.fn("Review.rule")(function* ({ party, state }: Ruling, get: Atom.FnContext) {
      yield* turn.withPermits(1)(stored(party, asset, state, get));
      yield* settled(party, get);
    }),
    { reactivityKeys: ["duplicates"] }
  )
);

/**
 * Carries the verdict a group's judged copies agree on to its unjudged
 * copies, one at a time, when the operator asks.
 *
 * **Details**
 *
 * Each copy shows its verdict as soon as the server stores it. A copy the
 * operator judged in this window, before its turn came, keeps that call. When a copy
 * cannot be stored, the copies before it keep theirs and the groups and the
 * counts are read again, so the group then offers only the copies still
 * unjudged.
 *
 * **Example** (Apply a group's verdict)
 *
 * ```ts import.meta.vitest name="Apply a group's verdict"
 * import { applyToGroup } from "@/client/Review.atoms"
 * import { GroupVerdict } from "@/core/duplicate"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const asset = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * const apply = (registry: AtomRegistry.AtomRegistry) =>
 *   registry.set(applyToGroup(PartyId.make(1)), GroupVerdict.make({ verdict: "depicted", assets: [asset] }))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const applyToGroup = Atom.family((party: PartyId) =>
  runtime.fn<GroupVerdict>()(
    Effect.fn("Review.applyToGroup")(function* ({ assets, verdict }: GroupVerdict, get: Atom.FnContext) {
      yield* Effect.forEach(assets, (asset) => turn.withPermits(1)(carry(party, asset, verdict, get)), {
        concurrency: 1,
        discard: true,
      }).pipe(
        Effect.onError(() =>
          Effect.sync(() => {
            get.refresh(duplicates(party));
            get.refresh(reviewCounts(party));
          })
        )
      );
      yield* settled(party, get);
    }),
    { reactivityKeys: ["duplicates"] }
  )
);
