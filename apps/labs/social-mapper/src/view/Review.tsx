import { Badge } from "@beep/ui/components/badge";
import { Button } from "@beep/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@beep/ui/components/card";
import { Kbd } from "@beep/ui/components/kbd";
import { ToggleGroup, ToggleGroupItem } from "@beep/ui/components/toggle-group";
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import * as A from "effect/Array";
import * as Match from "effect/Match";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { ReferenceEdit, Ruling } from "@/client/Forms";
import { editReferences } from "@/client/Party.atoms";
import { profile } from "@/client/Profiles.atoms";
import { hintName, postedWhere, standing, stateName } from "@/client/Review";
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
import type { KeyboardEvent } from "react";
import type { ReviewPane } from "@/client/Review";

const isState = S.is(ReviewState);

const isTile = (element: Element): element is HTMLElement => element instanceof HTMLElement;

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

function Filter({ party }: { readonly party: PartyId }) {
  const [state, choose] = useAtom(reviewFilter(party));
  const counts = AsyncResult.value(useAtomValue(reviewCounts(party)));
  return (
    <ToggleGroup
      aria-label="Review filter"
      variant="outline"
      size="sm"
      value={[state]}
      onValueChange={(values) => O.map(O.filter(A.head(values), isState), choose)}
    >
      {A.map(ReviewState.literals, (each) => (
        <ToggleGroupItem key={each} value={each}>
          {stateName(each)}{" "}
          <span className="text-muted-foreground tabular-nums">
            {O.match(counts, { onNone: () => "…", onSome: (tally) => `${tally[each]}` })}
          </span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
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

function Promote({
  item,
  party,
  held,
}: {
  readonly item: ReviewItem;
  readonly party: PartyId;
  readonly held: boolean;
}) {
  const [editing, edit] = useAtom(editReferences(party));
  return held ? (
    <Badge variant="outline">Reference</Badge>
  ) : (
    <Button
      size="sm"
      variant="ghost"
      disabled={editing.waiting}
      onClick={() => edit(ReferenceEdit.cases.promote.make({ asset: item.asset }))}
    >
      Use as reference image
    </Button>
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
      O.filter(keyed(event.key, at, last), () => plain(event)),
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
    <Button
      size="sm"
      variant={current === state ? "default" : "outline"}
      aria-pressed={current === state}
      disabled={busy}
      onClick={() => put(state)}
    >
      {label}
    </Button>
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
      <Button size="sm" variant="ghost" disabled={busy || state === "unjudged"} onClick={() => put("unjudged")}>
        Clear judgement
      </Button>
    </div>
  );
}

function Picture({
  at,
  focused,
  item,
  last,
  party,
  references,
}: {
  readonly at: number;
  readonly focused: boolean;
  readonly item: ReviewItem;
  readonly last: number;
  readonly party: PartyId;
  readonly references: ReadonlyArray<string>;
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
      <Media item={item} />
      <Source item={item} />
      <Judgement state={state} busy={busy} put={put} />
      {MediaKind.is.image(item.kind) ? (
        <Promote item={item} party={party} held={A.contains(references, item.asset)} />
      ) : null}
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
        />
      ))}
    </ul>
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
 * turn: the arrow keys, Home and End move between pictures; K marks the
 * picture depicted, X absent and C clears it. The buttons "Depicted" and
 * "Absent" show the verdict with `aria-pressed`; "Clear judgement" returns
 * it to unjudged; "Use as reference image" adds a still picture to the
 * party's reference images. A judged picture stays in place until another
 * state is chosen.
 *
 * **Example** (Place a party's review)
 *
 * ```ts import.meta.vitest name="Place a party's review"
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
  const heading = `review-${party}`;
  return (
    <Card role="region" aria-labelledby={heading}>
      <CardHeader>
        <CardTitle id={heading}>Tagged review</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Filter party={party} />
            <Keys />
          </div>
          <Trouble result={counts} />
          <Trouble result={read} />
          {O.match(shown, {
            onNone: () => <Unread party={party} />,
            onSome: (pane) => (
              <>
                <Pictures pane={pane} party={party} />
                {pane.more ? <More party={party} /> : null}
              </>
            ),
          })}
        </div>
      </CardContent>
    </Card>
  );
}
