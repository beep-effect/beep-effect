import { Button } from "@beep/ui/components/button";
import { useAtomSet, useAtomValue } from "@effect/atom-react";
import * as A from "effect/Array";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as S from "effect/Schema";
import { LibraryUnreachable, reconnect } from "@/client/Client";
import { selected } from "@/client/Parties.atoms";
import { parties } from "@/client/Profiles.atoms";
import { partyName, trouble } from "@/client/View";
import { AccountClaimed } from "@/core/link";
import type { MouseEvent } from "react";
import type { PartyProfile } from "@/core/party";

const isClaimed = S.is(AccountClaimed);

const isUnreachable = S.is(LibraryUnreachable);

type Said = { readonly id?: string | undefined };

const inPlace = (event: MouseEvent<HTMLAnchorElement>) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

function Claimed({ claimed, id }: Said & { readonly claimed: AccountClaimed }) {
  const kept = AsyncResult.getOrElse(useAtomValue(parties), A.empty<PartyProfile>);
  const open = useAtomSet(selected);
  return (
    <div role="alert" id={id} className="text-destructive text-sm">
      That account is already linked to{" "}
      <a
        href={`?party=${claimed.holder}`}
        className="text-primary underline-offset-4 hover:underline"
        onClick={(event) => {
          if (inPlace(event)) {
            event.preventDefault();
            open(O.some(claimed.holder));
          }
        }}
      >
        {partyName(kept, claimed.holder)}
      </a>
      . Remove it there first.
    </div>
  );
}

function Unreachable({ id, waiting }: Said & { readonly waiting: boolean }) {
  const again = useAtomSet(reconnect);
  return waiting ? (
    <p role="status" id={id} className="text-muted-foreground text-sm">
      Waiting for the library server
    </p>
  ) : (
    <div role="alert" id={id} className="flex flex-wrap items-center gap-2 text-destructive text-sm">
      The library server did not answer.
      <Button size="sm" variant="outline" onClick={() => again()}>
        Try again
      </Button>
    </div>
  );
}

/**
 * Shows what went wrong in a call, in plain words, or nothing.
 *
 * **Details**
 *
 * A refusal because another party already holds the account names that
 * party as an inline link to `?party=<id>`; following it opens that party in
 * place unless the click asks for a new tab or window. A read still waiting for the library server says so quietly; once it
 * gives up, it offers to try again.
 *
 * **Example** (Show the failure of a call)
 *
 * ```ts import.meta.vitest name="Show the failure of a call"
 * import { Trouble } from "@/view/Trouble"
 * import * as AsyncResult from "effect/reactivity/AsyncResult"
 * import { createElement } from "react"
 *
 * createElement(Trouble, { result: AsyncResult.initial() }).type === Trouble // => true
 * ```
 *
 * @category components
 * @since 0.0.0
 */
export function Trouble({ id, result }: Said & { readonly result: AsyncResult.AsyncResult<unknown, unknown> }) {
  const error = AsyncResult.error(result);
  return pipe(
    O.filter(error, isUnreachable),
    O.map(() => <Unreachable id={id} waiting={result.waiting} />),
    O.orElse(() => O.map(O.filter(error, isClaimed), (claimed) => <Claimed claimed={claimed} id={id} />)),
    O.orElse(() =>
      O.map(trouble(result), (message) => (
        <p role="alert" id={id} className="text-destructive text-sm">
          {message}
        </p>
      ))
    ),
    O.getOrNull
  );
}
