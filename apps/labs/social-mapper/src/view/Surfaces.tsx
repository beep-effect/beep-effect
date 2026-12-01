import { Badge } from "@beep/ui/components/badge";
import { Button } from "@beep/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@beep/ui/components/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@beep/ui/components/table";
import { useAtom, useAtomValue } from "@effect/atom-react";
import * as A from "effect/Array";
import * as Equal from "effect/Equal";
import * as O from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as S from "effect/Schema";
import { chosen, download, run, stop, surfaces } from "@/client/Surface.atoms";
import { accountName, downloaded, listingName, slotTrouble, status, surfacesOf } from "@/client/View";
import { Standing } from "@/core/standing";
import { SurfaceKey } from "@/core/surface";
import { PostGrid } from "./PostGrid.tsx";
import { Trouble } from "./Trouble.tsx";
import type * as Ids from "@beep/party-domain/Ids";
import type { Account } from "@/core/account";
import type { Surface } from "@/core/surface";
import type { SlotReport } from "@/core/surface.download";

const sameKey = S.toEquivalence(SurfaceKey);

type Acting = { readonly surface: Surface };

const mapped = ({ standing }: Surface) => Standing.guards.complete(standing) || Standing.guards.partial(standing);

function Stopper({ surface }: Acting) {
  const [halting, halt] = useAtom(stop(surface.key));
  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" variant="destructive" disabled={halting.waiting} onClick={() => halt()}>
        Stop
      </Button>
      <Trouble result={halting} />
    </div>
  );
}

function Mapper({ surface }: Acting) {
  const [mapping, map] = useAtom(run(surface.key));
  const { standing } = surface;
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap justify-end gap-2">
        {Standing.guards.complete(standing) ? (
          <Button size="sm" variant="outline" disabled={mapping.waiting} onClick={() => map("incremental")}>
            Update
          </Button>
        ) : null}
        {Standing.guards.partial(standing) ? (
          <Button size="sm" variant="outline" disabled={mapping.waiting} onClick={() => map("resume")}>
            Resume
          </Button>
        ) : null}
        <Button
          size="sm"
          variant={mapped(surface) ? "outline" : "default"}
          disabled={mapping.waiting}
          onClick={() => map("fresh")}
        >
          Map
        </Button>
      </div>
      <Trouble result={mapping} />
    </div>
  );
}

function Report({ report }: { readonly report: SlotReport }) {
  return (
    <div role="status" className="flex flex-col items-end gap-1 text-right text-sm">
      <p className="text-muted-foreground">{downloaded(report)}</p>
      {A.isReadonlyArrayNonEmpty(report.failures) ? (
        <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto text-destructive">
          {A.map(report.failures, (failure) => (
            <li key={`${failure.post}:${failure.ordinal}`}>{slotTrouble(failure)}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Saver({ surface }: Acting) {
  const [saving, save] = useAtom(download(surface.key));
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant={mapped(surface) ? "default" : "outline"}
        disabled={saving.waiting}
        onClick={() => save()}
      >
        {saving.waiting ? "Downloading" : "Download"}
      </Button>
      {O.match(AsyncResult.value(saving), {
        onNone: () => null,
        onSome: (report) => <Report report={report} />,
      })}
      <Trouble result={saving} />
    </div>
  );
}

function Actions({ surface }: Acting) {
  return (
    <div className="flex flex-wrap items-start justify-end gap-2">
      {Standing.guards.mapping(surface.standing) ? <Stopper surface={surface} /> : <Mapper surface={surface} />}
      <Saver surface={surface} />
    </div>
  );
}

function Row({ surface }: { readonly surface: Surface }) {
  const [open, choose] = useAtom(chosen);
  const shown = O.exists(open, (key) => sameKey(key, surface.key));
  const { label, tone } = status(surface.standing);
  return (
    <TableRow data-state={shown ? "selected" : undefined}>
      <TableCell>
        <Button variant="link" onClick={() => choose(shown ? O.none() : O.some(surface.key))}>
          {listingName(surface.key.listing)}
        </Button>
      </TableCell>
      <TableCell>
        <Badge variant={tone}>{label}</Badge>
      </TableCell>
      <TableCell>{surface.pages}</TableCell>
      <TableCell>{A.length(surface.skipped)}</TableCell>
      <TableCell>
        <Actions surface={surface} />
      </TableCell>
    </TableRow>
  );
}

/**
 * The listings of one kept account with the standing of each crawl, the
 * runs that map and save it, and the posts of the open one.
 *
 * **Example** (Place an account's listings)
 *
 * ```ts import.meta.vitest name="Place an account's listings"
 * import { Surfaces } from "@/view/Surfaces"
 * import { Account, AccountIdentity } from "@/core/account"
 * import * as Identifier from "@beep/party-domain/Identifier"
 * import * as Ids from "@beep/party-domain/Ids"
 * import { createElement } from "react"
 *
 * const account = Account.make({
 *   id: Ids.AccountId.make("party-acct:vsco:1"),
 *   platform: "vsco",
 *   identity: AccountIdentity.cases.handle.make({ handle: Identifier.NormalizedHandle.make("dana") }),
 * })
 * createElement(Surfaces, { account, own: [account.id] }).type === Surfaces // => true
 * ```
 *
 * @category components
 * @since 0.0.0
 */
export function Surfaces({ account, own }: { readonly account: Account; readonly own: ReadonlyArray<Ids.AccountId> }) {
  const result = useAtomValue(surfaces(account.id));
  const open = useAtomValue(chosen);
  const shown = surfacesOf(account, AsyncResult.getOrElse(result, A.empty<Surface>));
  const posted = O.filter(open, ({ account: owner }) => Equal.equals(owner, account.id));
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {account.platform} {accountName(account)}
        </CardTitle>
        <CardDescription>Listings of this account the lab maps</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-3">
          <Trouble result={result} />
          <Table className="table-fixed">
            <colgroup>
              <col className="w-1/5" />
              <col className="w-1/6" />
              <col className="w-1/12" />
              <col className="w-1/12" />
              <col />
            </colgroup>
            <TableHeader>
              <TableRow>
                <TableHead>Listing</TableHead>
                <TableHead>Standing</TableHead>
                <TableHead>Pages</TableHead>
                <TableHead>Skipped</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {A.map(shown, (surface) => (
                <Row key={listingName(surface.key.listing)} surface={surface} />
              ))}
            </TableBody>
          </Table>
          {O.match(posted, { onNone: () => null, onSome: (key) => <PostGrid surface={key} own={own} /> })}
        </div>
      </CardContent>
    </Card>
  );
}
