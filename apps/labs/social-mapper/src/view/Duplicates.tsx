import { Badge } from "@beep/ui/components/badge";
import { Button } from "@beep/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@beep/ui/components/card";
import { useAtom, useAtomValue } from "@effect/atom-react";
import * as A from "effect/Array";
import * as ByteSize from "effect/ByteSize";
import * as O from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { groupNote, stateName } from "@/client/Review";
import { applyToGroup, duplicates } from "@/client/Review.atoms";
import { accountName, assetPath, postAddress } from "@/client/View";
import { ReviewItem } from "@/core/depiction";
import { DuplicateGroup, HeldCopy } from "@/core/duplicate";
import { Trouble } from "./Trouble.tsx";
import type { PartyId } from "@beep/shared-domain/identity/Party";

const posted = (count: number) => (count === 1 ? "1 post" : `${count} posts`);

function Copy({ copy, lead }: { readonly copy: HeldCopy; readonly lead: boolean }) {
  const { asset } = copy;
  const state = ReviewItem.state(copy);
  return (
    <li className="flex w-40 flex-col gap-1 text-xs" aria-label={lead ? "Lead copy" : "Copy"}>
      <img src={assetPath(asset.id)} alt="" className="aspect-square w-40 rounded-md object-cover" />
      <div className="flex flex-wrap gap-1">
        {lead ? <Badge>Lead</Badge> : null}
        <Badge variant={state === "unjudged" ? "outline" : "secondary"}>{stateName(state)}</Badge>
      </div>
      <span>{`${asset.dimensions.width} × ${asset.dimensions.height} · ${ByteSize.format(asset.bytes)}`}</span>
      <span>{posted(HeldCopy.posts(copy))}</span>
      {O.match(A.head(copy.uses), {
        onNone: () => <span className="text-muted-foreground">Uploaded</span>,
        onSome: (use) => (
          <span className="flex items-center justify-between gap-1">
            <span className="truncate">{accountName(use.author)}</span>
            <a
              className="underline-offset-4 hover:underline"
              href={postAddress(use.source)}
              target="_blank"
              rel="noreferrer"
            >
              Post
            </a>
          </span>
        ),
      })}
    </li>
  );
}

function Group({ at, group, party }: { readonly at: number; readonly group: DuplicateGroup; readonly party: PartyId }) {
  const [applying, apply] = useAtom(applyToGroup(party));
  const read = useAtomValue(duplicates(party));
  const note = `group-${party}-${at}`;
  return (
    <li className="flex flex-col gap-2" aria-label={`Group of ${A.length(DuplicateGroup.copies(group))} copies`}>
      <ul className="flex flex-wrap items-start gap-3">
        <Copy copy={group.lead} lead />
        {A.map(group.members, (copy) => (
          <Copy key={copy.asset.id} copy={copy} lead={false} />
        ))}
      </ul>
      {O.match(DuplicateGroup.agreed(group), {
        onNone: () => null,
        onSome: (agreed) => (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              aria-describedby={note}
              disabled={applying.waiting || read.waiting}
              onClick={() => apply(agreed)}
            >
              Apply to group
            </Button>
            <span id={note} className="text-muted-foreground text-xs">
              {groupNote(agreed)}
            </span>
          </div>
        ),
      })}
    </li>
  );
}

function Empty({ party }: { readonly party: PartyId }) {
  const result = useAtomValue(duplicates(party));
  return AsyncResult.match(result, {
    onInitial: () => (
      <p role="status" className="text-muted-foreground text-sm">
        Reading the duplicates
      </p>
    ),
    onFailure: () => null,
    onSuccess: () => (
      <p className="text-muted-foreground text-sm">No near-identical copies among this party's pictures.</p>
    ),
  });
}

/**
 * The groups of near-identical copies among a party's pictures, each copy
 * side by side with its size, its posts and its verdict.
 *
 * **Details**
 *
 * The card is labelled by its heading "Duplicates". When every judged copy
 * of a group agrees and some copy is unjudged, the group offers "Apply to
 * group", which carries the verdict to the unjudged copies only when
 * pressed.
 *
 * **Example** (Place a party's duplicates)
 *
 * ```ts import.meta.vitest name="Place a party's duplicates"
 * import { Duplicates } from "@/view/Duplicates"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import { createElement } from "react"
 *
 * createElement(Duplicates, { party: PartyId.make(1) }).type === Duplicates // => true
 * ```
 *
 * @category components
 * @since 0.0.0
 */
export function Duplicates({ party }: { readonly party: PartyId }) {
  const result = useAtomValue(duplicates(party));
  const applying = useAtomValue(applyToGroup(party));
  const groups = AsyncResult.getOrElse(result, A.empty<DuplicateGroup>);
  const heading = `duplicates-${party}`;
  return (
    <Card role="region" aria-labelledby={heading}>
      <CardHeader>
        <CardTitle id={heading}>Duplicates</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-3">
          <Trouble result={result} />
          <Trouble result={applying} />
          {A.isReadonlyArrayEmpty(groups) ? (
            <Empty party={party} />
          ) : (
            <ul className="flex flex-col gap-4">
              {A.map(groups, (group, at) => (
                <Group key={group.lead.asset.id} at={at} group={group} party={party} />
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
