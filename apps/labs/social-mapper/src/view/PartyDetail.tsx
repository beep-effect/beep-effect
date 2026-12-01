import { Badge } from "@beep/ui/components/badge";
import { Button } from "@beep/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@beep/ui/components/card";
import { Field, FieldLabel } from "@beep/ui/components/field";
import { Input } from "@beep/ui/components/input";
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import * as A from "effect/Array";
import * as Equal from "effect/Equal";
import * as O from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useCallback, useRef } from "react";
import { ReferenceEdit } from "@/client/Forms";
import { editReferences, relabel, renaming, tiles, uploads } from "@/client/Party.atoms";
import { profile } from "@/client/Profiles.atoms";
import { firstFile } from "@/client/Upload";
import { assetPath, partyKind } from "@/client/View";
import { Accounts } from "./Accounts.tsx";
import { Duplicates } from "./Duplicates.tsx";
import { Review } from "./Review.tsx";
import { Trouble } from "./Trouble.tsx";
import type * as Sha256 from "@beep/schema/Sha256";
import type { PartyId } from "@beep/shared-domain/identity/Party";
import type { ReactNode } from "react";
import type { PartyProfile } from "@/core/party";

const grab = (node: HTMLInputElement | null) => {
  if (node !== null) {
    node.focus();
    node.select();
  }
};

function RenameForm({ name, party }: { readonly name: string; readonly party: PartyId }) {
  const setTyped = useAtomSet(renaming);
  const [state, save] = useAtom(relabel);
  const close = () => setTyped(O.none());
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        save(party);
      }}
    >
      <Input
        ref={grab}
        aria-label="New name"
        value={name}
        readOnly={state.waiting}
        onChange={(event) => setTyped(O.some(event.target.value))}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !state.waiting) {
            close();
          }
        }}
      />
      <Button type="submit" size="sm" className="min-w-16" disabled={state.waiting}>
        {state.waiting ? "Saving" : "Save"}
      </Button>
      <Button type="button" size="sm" variant="ghost" disabled={state.waiting} onClick={close}>
        Cancel
      </Button>
    </form>
  );
}

function Header({ held }: { readonly held: PartyProfile }) {
  const [typed, setTyped] = useAtom(renaming);
  const state = useAtomValue(relabel);
  const returning = useRef(false);
  const backToRename = useCallback((node: HTMLButtonElement | null) => {
    if (node !== null && returning.current) {
      returning.current = false;
      node.focus();
    }
  }, []);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-9 items-center">
        {O.match(typed, {
          onNone: () => (
            <div className="flex items-center gap-3">
              <h2 className="font-semibold text-xl">{held.party.label}</h2>
              <Badge variant="outline">{partyKind(held.party)}</Badge>
              <Button
                ref={backToRename}
                size="sm"
                variant="ghost"
                onClick={() => {
                  returning.current = true;
                  setTyped(O.some(held.party.label));
                }}
              >
                Rename
              </Button>
            </div>
          ),
          onSome: (name) => <RenameForm name={name} party={held.party.id} />,
        })}
      </div>
      <Trouble result={state} />
    </div>
  );
}

const keptNote = (asset: Sha256.Sha256Hex) => `canonical-${asset}`;

const lifted = "w-full rounded-lg ring-1 ring-transparent hover:bg-accent hover:ring-foreground/30";

const still = "w-full rounded-lg";

function Lift({ active, children }: { readonly active: boolean; readonly children: ReactNode }) {
  return <div className={active ? lifted : still}>{children}</div>;
}

function Reference({
  asset,
  canonical,
  party,
}: {
  readonly asset: Sha256.Sha256Hex;
  readonly canonical: boolean;
  readonly party: PartyId;
}) {
  const [editing, edit] = useAtom(editReferences(party));
  const busy = editing.waiting;
  return (
    <li
      tabIndex={-1}
      className="flex w-40 flex-col gap-2 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-busy={busy || undefined}
    >
      <img src={assetPath(asset)} alt="Reference" className="aspect-square w-40 rounded-md object-cover" />
      <div className="flex h-7 items-center">
        {canonical ? (
          <Badge>Canonical</Badge>
        ) : (
          <Lift active={!busy}>
            <Button
              size="sm"
              variant="outline"
              className="w-full"
              disabled={busy}
              onClick={(event) => {
                event.currentTarget.closest("li")?.focus();
                edit(ReferenceEdit.cases.canonical.make({ asset }));
              }}
            >
              Make canonical
            </Button>
          </Lift>
        )}
      </div>
      <Lift active={!(canonical || busy)}>
        <Button
          key={canonical ? "kept" : "free"}
          size="sm"
          variant="outline"
          className="w-full"
          disabled={canonical || busy}
          aria-describedby={canonical ? keptNote(asset) : undefined}
          onClick={(event) => {
            event.currentTarget.closest("ul")?.focus();
            edit(ReferenceEdit.cases.remove.make({ asset }));
          }}
        >
          Remove
        </Button>
      </Lift>
      {canonical ? (
        <p id={keptNote(asset)} className="text-muted-foreground text-xs">
          Make another image canonical to remove this one.
        </p>
      ) : null}
    </li>
  );
}

function References({ held }: { readonly held: PartyProfile }) {
  const party = held.party.id;
  const [editing, edit] = useAtom(editReferences(party));
  const added = useAtomValue(uploads(party));
  const order = useAtomValue(tiles(party));
  return (
    <Card>
      <CardHeader>
        <CardTitle>Reference images</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-3">
          <ul
            tabIndex={-1}
            aria-label="Reference images"
            className="flex flex-wrap items-start gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {A.map(order, (asset) => (
              <Reference
                key={asset}
                asset={asset}
                canonical={Equal.equals(asset, held.references.canonical)}
                party={party}
              />
            ))}
          </ul>
          <Trouble result={editing} />
          <Field>
            <FieldLabel htmlFor={`reference-${party}`}>Add another</FieldLabel>
            <Input
              key={added}
              id={`reference-${party}`}
              type="file"
              accept="image/*"
              disabled={editing.waiting}
              onChange={(event) =>
                O.map(firstFile(event.target.files), (file) => edit(ReferenceEdit.cases.add.make({ file })))
              }
            />
          </Field>
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * One party in full: its name and kind, its reference images, its accounts
 * with their listings, its tagged review and its duplicates.
 *
 * **Example** (Place a party's detail)
 *
 * ```ts import.meta.vitest name="Place a party's detail"
 * import { PartyDetail } from "@/view/PartyDetail"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import { createElement } from "react"
 *
 * createElement(PartyDetail, { party: PartyId.make(1) }).type === PartyDetail // => true
 * ```
 *
 * @category components
 * @since 0.0.0
 */
export function PartyDetail({ party }: { readonly party: PartyId }) {
  const result = useAtomValue(profile(party));
  return (
    <section className="flex flex-col gap-4">
      <Trouble result={result} />
      {O.match(AsyncResult.value(result), {
        onNone: () => null,
        onSome: (held) => (
          <>
            <Header held={held} />
            <References held={held} />
            <Accounts party={party} />
            <Review party={party} />
            <Duplicates party={party} />
          </>
        ),
      })}
    </section>
  );
}
