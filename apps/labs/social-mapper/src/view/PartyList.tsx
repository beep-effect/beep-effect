import { Button } from "@beep/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@beep/ui/components/card";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@beep/ui/components/empty";
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import * as A from "effect/Array";
import * as O from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { adding, selected } from "@/client/Parties.atoms";
import { parties } from "@/client/Profiles.atoms";
import { assetPath, partyKind } from "@/client/View";
import { PartyProfile } from "@/core/party";
import { Trouble } from "./Trouble.tsx";

function AddButton() {
  const open = useAtomSet(adding);
  return <Button onClick={() => open(true)}>Add party</Button>;
}

function Row({ profile }: { readonly profile: PartyProfile }) {
  const [open, choose] = useAtom(selected);
  const party = PartyProfile.id(profile);
  return (
    <li>
      <Button
        variant={O.contains(open, party) ? "secondary" : "ghost"}
        className="h-auto w-full justify-start"
        onClick={() => choose(O.some(party))}
      >
        <span className="flex w-full min-w-0 items-center gap-3 py-2">
          <img
            src={assetPath(profile.references.canonical)}
            alt={`${profile.party.label}, canonical reference`}
            className="size-10 shrink-0 rounded-md object-cover"
          />
          <span className="flex min-w-0 flex-1 flex-col text-left">
            <span className="truncate" title={profile.party.label}>
              {profile.party.label}
            </span>
            <span className="text-muted-foreground text-xs">{partyKind(profile.party)}</span>
          </span>
        </span>
      </Button>
    </li>
  );
}

/**
 * The parties the lab keeps, each with its canonical reference image, and
 * the button that adds one.
 *
 * **Example** (Place the party list)
 *
 * ```ts import.meta.vitest name="Place the party list"
 * import { PartyList } from "@/view/PartyList"
 * import { createElement } from "react"
 *
 * createElement(PartyList).type === PartyList // => true
 * ```
 *
 * @category components
 * @since 0.0.0
 */
export function PartyList() {
  const result = useAtomValue(parties);
  const kept = AsyncResult.getOrElse(result, A.empty<PartyProfile>);
  const none = AsyncResult.isSuccess(result) && A.isReadonlyArrayEmpty(kept);
  const listed = A.isReadonlyArrayNonEmpty(kept);
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>Parties</CardTitle>
        {listed ? <AddButton /> : null}
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-2">
          <Trouble result={result} />
          {none ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No parties yet</EmptyTitle>
              </EmptyHeader>
              <EmptyContent>
                <AddButton />
              </EmptyContent>
            </Empty>
          ) : (
            <ul className="flex flex-col gap-1">
              {A.map(kept, (profile) => (
                <Row key={PartyProfile.id(profile)} profile={profile} />
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
