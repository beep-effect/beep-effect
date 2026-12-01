import { Badge } from "@beep/ui/components/badge";
import { Button } from "@beep/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@beep/ui/components/card";
import { Kbd } from "@beep/ui/components/kbd";
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import * as A from "effect/Array";
import * as Match from "effect/Match";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Str from "effect/String";
import { useRef } from "react";
import { ReferenceEdit, Ruling } from "@/client/Forms";
import { editReferences } from "@/client/Party.atoms";
import { profile } from "@/client/Profiles.atoms";
import { hintName, lingering, postedWhere, standing, stateName } from "@/client/Review";
import {
  loadMore,
  reviewCounts,
  reviewFilter,
  reviewFocus,
  reviewRead,
  reviewShown,
  rule,
  rulings,
} from "@/client/Review.atoms";
import { accountName, assetPath, postAddress } from "@/client/View";
import { MediaKind } from "@/core/content";
import { ReviewItem, ReviewState } from "@/core/depiction";
import { ReferenceSet } from "@/core/party";
import { Trouble } from "./Trouble.tsx";
import type { PartyId } from "@beep/shared-domain/identity/Party";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import type { ReviewPane } from "@/client/Review";

const isTile = (element: Element): element is HTMLElement => element instanceof HTMLElement;

const inMedia = (target: EventTarget) => target instanceof HTMLMediaElement;

const plain = (event: KeyboardEvent) => !event.ctrlKey && !event.metaKey && !event.altKey;

type Key = { readonly to: number } | { readonly state: ReviewState };

const keyed = (key: string, at: number, last: number): O.Option<Key> =>
  Match.value(key).pipe(
    Match.whenOr("ArrowRight", "ArrowDown", () => O.some<Key>({ to: at + 1 })),
    Match.whenOr("ArrowLeft", "ArrowUp", () => O.some<Key>({ to: at - 1 })),
    Match.when("Home", () => O.some<Key>({ to: 0 })),
    Match.when("End", () => O.some<Key>({ to: last })),
    Match.whenOr("k", "K", () => O.some<Key>({ state: ReviewState.Enum.depicted })),
    Match.whenOr("x", "X", () => O.some<Key>({ state: ReviewState.Enum.absent })),
    Match.whenOr("c", "C", () => O.some<Key>({ state: ReviewState.Enum.unjudged })),
    Match.orElse(O.none<Key>)
  );

function Filter({ party, mark }: { readonly party: PartyId; readonly mark: () => void }) {
  const [state, choose] = useAtom(reviewFilter(party));
  const counts = AsyncResult.value(useAtomValue(reviewCounts(party)));
  return (
    <div role="group" aria-label="Review filter" className="flex flex-wrap items-center gap-1">
      {A.map(ReviewState.literals, (each) => (
        <Button
          key={each}
          size="sm"
          variant={each === state ? "default" : "outline"}
          aria-pressed={each === state}
          onClick={() => {
            if (each !== state) {
              mark();
              choose(each);
            }
          }}
        >
          {stateName(each)}{" "}
          <span className="tabular-nums opacity-70">
            {O.match(counts, { onNone: () => "…", onSome: (tally) => `${tally[each]}` })}
          </span>
        </Button>
      ))}
    </div>
  );
}

function Held({ on, children }: { readonly on: boolean; readonly children: ReactNode }) {
  return <span className={on ? "inline-flex opacity-50" : "inline-flex"}>{children}</span>;
}

function Keys() {
  return (
    <p className="flex flex-wrap items-center gap-1 text-muted-foreground text-xs">
      <Kbd>←</Kbd>
      <Kbd>→</Kbd> move, <Kbd>K</Kbd> depicted, <Kbd>X</Kbd> absent, <Kbd>C</Kbd> clear
    </p>
  );
}

function Media({ item }: { readonly item: ReviewItem }) {
  return MediaKind.is.video(item.kind) ? (
    <video src={assetPath(item.asset)} muted controls className="aspect-square w-full rounded-md object-cover" />
  ) : (
    <img src={assetPath(item.asset)} alt="" className="aspect-square w-full rounded-md object-cover" />
  );
}

function Source({ item }: { readonly item: ReviewItem }) {
  const lead = ReviewItem.lead(item);
  const others = A.length(item.sources) - 1;
  return (
    <div className="flex flex-col gap-1 text-xs">
      <div className="flex items-center justify-between gap-1">
        <span className="truncate">{accountName(lead.author)}</span>
        <a
          className="underline-offset-4 hover:underline"
          href={postAddress(lead.source)}
          target="_blank"
          rel="noreferrer"
        >
          Post
        </a>
      </div>
      <span className="text-muted-foreground">{postedWhere(lead)}</span>
      <div className="flex flex-wrap gap-1">
        <Badge variant="secondary">{hintName(lead.hint)}</Badge>
        {others > 0 ? <Badge variant="outline">{`+${others} more`}</Badge> : null}
      </div>
    </div>
  );
}

const toOwnItem = (event: MouseEvent<HTMLElement>) => event.currentTarget.closest("li")?.focus();

function Promote({
  item,
  party,
  held,
  state,
}: {
  readonly item: ReviewItem;
  readonly party: PartyId;
  readonly held: boolean;
  readonly state: ReviewState;
}) {
  const [editing, edit] = useAtom(editReferences(party));
  const absent = state === "absent";
  const reason = `held-${party}-${item.asset}`;
  return (
    <div className="flex min-h-7 items-center">
      {held ? (
        <Badge variant="outline">Reference</Badge>
      ) : (
        <Held on={absent || editing.waiting}>
          <Button
            size="sm"
            variant="outline"
            aria-disabled={absent || editing.waiting || undefined}
            aria-describedby={absent ? reason : undefined}
            onClick={(event) => {
              if (!absent && !editing.waiting) {
                toOwnItem(event);
                edit(ReferenceEdit.cases.promote.make({ asset: item.asset }));
              }
            }}
          >
            Use as reference image
          </Button>
        </Held>
      )}
    </div>
  );
}

const focusTile = (tile: HTMLLIElement, to: number, last: number) =>
  O.map(
    O.filter(O.fromNullishOr(tile.parentElement?.children.item(Num.clamp(to, { minimum: 0, maximum: last }))), isTile),
    (next) => next.focus()
  );

const onTileKey =
  (at: number, last: number, put: (state: ReviewState) => void) => (event: KeyboardEvent<HTMLLIElement>) =>
    O.map(
      O.filter(keyed(event.key, at, last), () => plain(event) && !event.defaultPrevented && !inMedia(event.target)),
      (key) => {
        event.preventDefault();
        if ("to" in key) {
          focusTile(event.currentTarget, key.to, last);
        } else {
          put(key.state);
        }
      }
    );

function Verdict({
  label,
  state,
  current,
  busy,
  put,
}: {
  readonly label: string;
  readonly state: ReviewState;
  readonly current: ReviewState;
  readonly busy: boolean;
  readonly put: (state: ReviewState) => void;
}) {
  return (
    <Held on={busy}>
      <Button
        size="sm"
        variant={current === state ? "default" : "outline"}
        aria-pressed={current === state}
        aria-disabled={busy || undefined}
        onClick={() => put(state)}
      >
        {label}
      </Button>
    </Held>
  );
}

function Judgement({
  state,
  busy,
  put,
}: {
  readonly state: ReviewState;
  readonly busy: boolean;
  readonly put: (state: ReviewState) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Judgement">
      <Verdict label="Depicted" state="depicted" current={state} busy={busy} put={put} />
      <Verdict label="Absent" state="absent" current={state} busy={busy} put={put} />
      <Held on={busy || state === "unjudged"}>
        <Button
          size="sm"
          variant="outline"
          aria-disabled={busy || state === "unjudged" || undefined}
          onClick={() => put("unjudged")}
        >
          Clear judgement
        </Button>
      </Held>
    </div>
  );
}

function Seen({ item, lingering }: { readonly item: ReviewItem; readonly lingering: boolean }) {
  return (
    <div className={lingering ? "flex flex-col gap-2 opacity-60" : "flex flex-col gap-2"}>
      <Media item={item} />
      <Source item={item} />
    </div>
  );
}

function Still({
  busy,
  item,
  party,
  references,
  state,
}: {
  readonly busy: boolean;
  readonly item: ReviewItem;
  readonly party: PartyId;
  readonly references: ReadonlyArray<string>;
  readonly state: ReviewState;
}) {
  const image = MediaKind.is.image(item.kind);
  return (
    <>
      {image ? <Promote item={item} party={party} held={A.contains(references, item.asset)} state={state} /> : null}
      <div className="relative min-h-8 text-muted-foreground text-xs">
        <span className={busy ? "absolute top-0 left-0" : "invisible absolute top-0 left-0"}>Saving</span>
        {image && state === "absent" ? (
          <span id={`held-${party}-${item.asset}`} className={busy ? "invisible" : undefined}>
            Judged absent. Clear the judgement to use it.
          </span>
        ) : null}
      </div>
    </>
  );
}

function Picture({
  at,
  focused,
  item,
  last,
  party,
  references,
  shown,
}: {
  readonly at: number;
  readonly focused: boolean;
  readonly item: ReviewItem;
  readonly last: number;
  readonly party: PartyId;
  readonly references: ReadonlyArray<string>;
  readonly shown: ReviewState;
}) {
  const ruled = useAtomValue(rulings(party));
  const [ruling, decide] = useAtom(rule(item.asset));
  const setFocus = useAtomSet(reviewFocus(party));
  const state = standing(item, ruled);
  const busy = ruling.waiting;
  const put = (target: ReviewState) => {
    if (!busy && target !== state) {
      decide(Ruling.make({ party, state: target }));
    }
  };
  return (
    <li
      tabIndex={focused ? 0 : -1}
      aria-label={`Picture ${at + 1}, ${stateName(state)}`}
      aria-busy={busy || undefined}
      data-state={state}
      className="flex flex-col gap-2 rounded-lg p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onFocus={() => setFocus(at)}
      onKeyDown={onTileKey(at, last, put)}
    >
      <Seen item={item} lingering={state !== shown} />
      <Judgement state={state} busy={busy} put={put} />
      <Still busy={busy} item={item} party={party} references={references} state={state} />
      <Trouble result={ruling} />
    </li>
  );
}

function Pictures({ pane, party }: { readonly pane: ReviewPane; readonly party: PartyId }) {
  const focus = useAtomValue(reviewFocus(party));
  const held = AsyncResult.value(useAtomValue(profile(party)));
  const references = O.match(held, {
    onNone: A.empty<string>,
    onSome: ({ references }) => ReferenceSet.all(references),
  });
  const last = A.length(pane.items) - 1;
  const focused = Num.clamp(focus, { minimum: 0, maximum: last });
  return A.isReadonlyArrayEmpty(pane.items) ? (
    <p className="text-muted-foreground text-sm">{`No ${Str.toLowerCase(stateName(pane.state))} pictures.`}</p>
  ) : (
    <ul aria-label="Pictures to review" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {A.map(pane.items, (item, at) => (
        <Picture
          key={item.asset}
          at={at}
          focused={at === focused}
          item={item}
          last={last}
          party={party}
          references={references}
          shown={pane.state}
        />
      ))}
    </ul>
  );
}

function Lingering({ pane, party }: { readonly pane: ReviewPane; readonly party: PartyId }) {
  const judged = lingering(pane, useAtomValue(rulings(party)));
  return (
    <p className="min-h-4 text-muted-foreground text-xs">
      {judged === 0 ? null : `${judged} judged here ${judged === 1 ? "stays" : "stay"} until you change the filter.`}
    </p>
  );
}

function More({ party }: { readonly party: PartyId }) {
  const read = useAtomValue(reviewRead(party));
  const more = useAtomSet(loadMore(party));
  return (
    <Button variant="outline" size="sm" className="self-start" disabled={read.waiting} onClick={() => more()}>
      {read.waiting ? "Loading" : "Load more"}
    </Button>
  );
}

function Unread({ party }: { readonly party: PartyId }) {
  const read = useAtomValue(reviewRead(party));
  return AsyncResult.isFailure(read) && !read.waiting ? null : (
    <p role="status" className="text-muted-foreground text-sm">
      Reading the review
    </p>
  );
}

/**
 * The tagged review of a party: its pictures of one state, each with where
 * it was posted, why it is here and its verdict, and the keys to judge them.
 *
 * **Details**
 *
 * The filter labelled "Review filter" chooses the state and shows each
 * state's count. Each picture is a list item that holds the keyboard in
 * turn (keys pressed on a video's own controls are left to the video): the
 * arrow keys, Home and End move between pictures; K marks the
 * picture depicted, X absent and C clears it. The buttons "Depicted" and
 * "Absent" show the verdict with `aria-pressed`; "Clear judgement" returns
 * it to unjudged; "Use as reference image" adds a still picture to the
 * party's reference images, and is held back with its reason while the
 * picture is judged absent. A control that cannot act says so with
 * `aria-disabled` and keeps the keyboard. A judged picture stays in place,
 * its image and source dimmed, until another state is chosen, and a line under the filter counts
 * them. Choosing a state holds the card's height until the page next
 * scrolls, so a shorter list does not move the filter. A party with nothing
 * to review shows one line in place of the filter.
 *
 * **Example** (Place a party's review)
 *
 * ```ts
 * import { Review } from "@/view/Review"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import { createElement } from "react"
 *
 * createElement(Review, { party: PartyId.make(1) }).type === Review // => true
 * ```
 *
 * @category components
 * @since 0.0.0
 */
export function Review({ party }: { readonly party: PartyId }) {
  const shown = useAtomValue(reviewShown(party));
  const read = useAtomValue(reviewRead(party));
  const counts = useAtomValue(reviewCounts(party));
  const body = useRef<HTMLDivElement>(null);
  const holdHeight = () =>
    O.map(O.fromNullishOr(body.current), (held) => {
      held.style.minHeight = `${held.getBoundingClientRect().height}px`;
      window.addEventListener("scroll", () => held.style.removeProperty("min-height"), { once: true });
    });
  const heading = `review-${party}`;
  const none = O.exists(AsyncResult.value(counts), (tally) =>
    A.every(ReviewState.literals, (each) => tally[each] === 0)
  );
  return (
    <Card role="region" aria-labelledby={heading}>
      <CardHeader>
        <CardTitle id={heading}>Tagged review</CardTitle>
      </CardHeader>
      <CardContent>
        {AsyncResult.isInitial(counts) ? (
          <p role="status" className="text-muted-foreground text-sm">
            Reading the review
          </p>
        ) : none ? (
          <p className="text-muted-foreground text-sm">
            No pictures to review yet. Map and download a listing to find some.
          </p>
        ) : (
          <div ref={body} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Filter party={party} mark={holdHeight} />
              <Keys />
            </div>
            <Trouble result={counts} />
            <Trouble result={read} />
            {O.match(shown, {
              onNone: () => <Unread party={party} />,
              onSome: (pane) => (
                <>
                  <Lingering pane={pane} party={party} />
                  <Pictures pane={pane} party={party} />
                  {pane.more ? <More party={party} /> : null}
                </>
              ),
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
