import { Badge } from "@beep/ui/components/badge";
import { Button } from "@beep/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@beep/ui/components/card";
import { Input } from "@beep/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@beep/ui/components/native-select";
import { useAtom, useAtomValue } from "@effect/atom-react";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as O from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as S from "effect/Schema";
import { AccountEntry, EntryKind } from "@/client/Forms";
import { addAccount, confirmLink, dismissLink, displaced, entry, links, removeLink } from "@/client/Party.atoms";
import { parties } from "@/client/Profiles.atoms";
import { accountName, basisName, confirmedAccounts, partyName, shownLinks } from "@/client/View";
import { AccountLink } from "@/core/link";
import { Platform } from "@/core/locator";
import { Surfaces } from "./Surfaces.tsx";
import { Trouble } from "./Trouble.tsx";
import type { PartyId } from "@beep/shared-domain/identity/Party";
import type { DisplacedLink, LinkedAccount } from "@/core/link";
import type { PartyProfile } from "@/core/party";

const isEntryKind = S.is(EntryKind);

const isPlatform = S.is(Platform);

const accountRefusal = "account-refusal";

function AccountForm({ party }: { readonly party: PartyId }) {
  const [typed, setTyped] = useAtom(entry);
  const [state, add] = useAtom(addAccount);
  const byHandle = EntryKind.is.handle(typed.by);
  const refused = AsyncResult.isFailure(state) && !state.waiting;
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        add(party);
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect
          aria-label="Add by"
          value={typed.by}
          onChange={(event) =>
            O.map(O.liftPredicate(event.target.value, isEntryKind), (by) =>
              setTyped(AccountEntry.make({ ...typed, by }))
            )
          }
        >
          <NativeSelectOption value="url">Address</NativeSelectOption>
          <NativeSelectOption value="handle">Site and handle</NativeSelectOption>
        </NativeSelect>
        {byHandle ? (
          <NativeSelect
            aria-label="Site"
            value={typed.platform}
            onChange={(event) =>
              O.map(O.liftPredicate(event.target.value, isPlatform), (platform) =>
                setTyped(AccountEntry.make({ ...typed, platform }))
              )
            }
          >
            {A.map(Platform.literals, (platform) => (
              <NativeSelectOption key={platform} value={platform}>
                {platform}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : null}
        <Input
          className="min-w-64 flex-1"
          aria-label={byHandle ? "Handle" : "Profile address"}
          aria-invalid={refused || undefined}
          aria-describedby={refused ? accountRefusal : undefined}
          placeholder={byHandle ? "@name" : "https://www.instagram.com/name"}
          value={typed.text}
          onChange={(event) => setTyped(AccountEntry.make({ ...typed, text: event.target.value }))}
        />
        <Button type="submit" disabled={state.waiting}>
          Add account
        </Button>
      </div>
      <Trouble id={accountRefusal} result={state} />
    </form>
  );
}

function Answers({ linked, party }: { readonly linked: LinkedAccount; readonly party: PartyId }) {
  const account = linked.account.id;
  const [confirming, confirm] = useAtom(confirmLink(account));
  const [dismissing, dismiss] = useAtom(dismissLink(account));
  const [removing, remove] = useAtom(removeLink(account));
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-2">
        {AccountLink.proposed(linked.link) ? (
          <>
            <Button size="sm" disabled={confirming.waiting} onClick={() => confirm(party)}>
              Confirm
            </Button>
            <Button size="sm" variant="outline" disabled={dismissing.waiting} onClick={() => dismiss(party)}>
              Dismiss
            </Button>
          </>
        ) : null}
        <Button size="sm" variant="ghost" disabled={removing.waiting} onClick={() => remove(party)}>
          Remove
        </Button>
      </div>
      <Trouble result={confirming} />
      <Trouble result={dismissing} />
      <Trouble result={removing} />
    </div>
  );
}

function Linked({ linked, party }: { readonly linked: LinkedAccount; readonly party: PartyId }) {
  const { account, link } = linked;
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="w-20 shrink-0">
          <Badge variant="outline">{account.platform}</Badge>
        </span>
        <span className="font-medium">{accountName(account)}</span>
        {O.match(account.displayName, {
          onNone: () => null,
          onSome: (name) => <span className="text-muted-foreground">{name}</span>,
        })}
        <Badge variant="secondary">{basisName(link.basis)}</Badge>
      </div>
      <Answers linked={linked} party={party} />
    </li>
  );
}

function Notice({ claim, kept }: { readonly claim: DisplacedLink; readonly kept: ReadonlyArray<PartyProfile> }) {
  const holder = partyName(kept, claim.party);
  return (
    <li>
      {holder} had claimed {claim.absorbed}, which was merged into {claim.account} on{" "}
      {DateTime.formatIsoDateUtc(claim.at)}.
    </li>
  );
}

function Displaced({ party }: { readonly party: PartyId }) {
  const result = useAtomValue(displaced(party));
  const kept = AsyncResult.getOrElse(useAtomValue(parties), A.empty<PartyProfile>);
  const claims = AsyncResult.getOrElse(result, A.empty<DisplacedLink>);
  return A.isReadonlyArrayEmpty(claims) ? (
    <Trouble result={result} />
  ) : (
    <div role="note" className="rounded-md border border-dashed p-3 text-sm">
      <p className="font-medium">Displaced claims</p>
      <ul className="list-disc pl-5">
        {A.map(claims, (claim) => (
          <Notice key={`${claim.party}:${claim.absorbed}`} claim={claim} kept={kept} />
        ))}
      </ul>
    </div>
  );
}

/**
 * A party's accounts: the form that links one, the links with their basis
 * and answers, the claims folds displaced, and each kept account's listings.
 *
 * **Example** (Place a party's accounts)
 *
 * ```ts import.meta.vitest name="Place a party's accounts"
 * import { Accounts } from "@/view/Accounts"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import { createElement } from "react"
 *
 * createElement(Accounts, { party: PartyId.make(1) }).type === Accounts // => true
 * ```
 *
 * @category components
 * @since 0.0.0
 */
export function Accounts({ party }: { readonly party: PartyId }) {
  const result = useAtomValue(links(party));
  const all = AsyncResult.getOrElse(result, A.empty<LinkedAccount>);
  const kept = confirmedAccounts(all);
  const own = A.map(kept, ({ id }) => id);
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Accounts</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-3">
            <AccountForm party={party} />
            <Trouble result={result} />
            <ul className="flex flex-col gap-2">
              {A.map(shownLinks(all), (linked) => (
                <Linked key={linked.account.id} linked={linked} party={party} />
              ))}
            </ul>
            <Displaced party={party} />
          </div>
        </CardContent>
      </Card>
      {A.map(kept, (account) => (
        <Surfaces key={account.id} account={account} own={own} />
      ))}
    </>
  );
}
