/**
 * The party list's choice and the add-party dialog: which party is open and
 * shown, and the dialog's fields and submission.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as O from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as S from "effect/Schema";
import { PartyProfile } from "@/core/party";
import { LabClient, runtime } from "./Client.ts";
import { draftOf, fieldOf, PictureMissing } from "./Forms.ts";
import { forgetDrafts } from "./Party.atoms.ts";
import { parties, profile } from "./Profiles.atoms.ts";
import { readPicture } from "./Upload.ts";
import type { DialogField, PartyKind } from "./Forms.ts";

const addressed = S.decodeUnknownOption(S.fromJsonString(PartyId));

const inAddress = (): O.Option<PartyId> =>
  typeof window === "undefined"
    ? O.none()
    : O.flatMap(O.fromNullishOr(new URLSearchParams(window.location.search).get("party")), addressed);

const toAddress = (party: O.Option<PartyId>) => {
  if (typeof window !== "undefined") {
    const address = new URL(window.location.href);
    O.match(party, {
      onNone: () => address.searchParams.delete("party"),
      onSome: (open) => address.searchParams.set("party", `${open}`),
    });
    window.history.replaceState(window.history.state, "", address);
  }
};

const choice = Atom.writable(inAddress, (ctx, party: O.Option<PartyId>) => ctx.setSelf(party)).pipe(Atom.keepAlive);

/**
 * The party the operator chose, if any.
 *
 * **Details**
 *
 * Choosing another party forgets the drafts typed for the one open before;
 * choosing the open one again keeps them. The choice is kept in the page address as `?party=<id>`, so a reload opens the
 * same party.
 *
 * **Example** (Open no party at first)
 *
 * ```ts import.meta.vitest name="Open no party at first"
 * import { selected } from "@/client/Parties.atoms"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 * import * as O from "effect/Option"
 *
 * O.isNone(AtomRegistry.make().get(selected)) // => true
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const selected = Atom.writable(
  (get) => get(choice),
  (ctx, party: O.Option<PartyId>) => {
    if (!Equal.equals(ctx.get(choice), party)) {
      ctx.set(forgetDrafts, undefined);
      ctx.set(choice, party);
      toAddress(party);
    }
  }
).pipe(Atom.keepAlive);

/**
 * The party whose detail is shown: the chosen one once its profile has been
 * read, and until then the one shown before.
 *
 * **Example** (Show no party at first)
 *
 * ```ts import.meta.vitest name="Show no party at first"
 * import { shown } from "@/client/Parties.atoms"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 * import * as O from "effect/Option"
 *
 * O.isNone(AtomRegistry.make().get(shown)) // => true
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const shown = Atom.make(
  (get): O.Option<PartyId> =>
    O.flatMap(get(selected), (party) =>
      AsyncResult.isInitial(get(profile(party))) ? O.flatten(get.self<O.Option<PartyId>>()) : O.some(party)
    )
).pipe(Atom.keepAlive);

/**
 * The kind of party the dialog adds.
 *
 * **Example** (Add a person unless told otherwise)
 *
 * ```ts import.meta.vitest name="Add a person unless told otherwise"
 * import { kind } from "@/client/Parties.atoms"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * AtomRegistry.make().get(kind) // => "Person"
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const kind = Atom.make<PartyKind>("Person").pipe(Atom.keepAlive);

const typedName = Atom.make("").pipe(Atom.keepAlive);

const chosenPicture = Atom.make(O.none<File>()).pipe(Atom.keepAlive);

const isOpen = Atom.make(false).pipe(Atom.keepAlive);

/**
 * Whether the add-party dialog is open.
 *
 * **Details**
 *
 * Opening it starts the form over, so nothing is cleared while it closes.
 *
 * **Example** (Start with the dialog closed)
 *
 * ```ts import.meta.vitest name="Start with the dialog closed"
 * import { adding } from "@/client/Parties.atoms"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * AtomRegistry.make().get(adding) // => false
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const adding = Atom.writable(
  (get) => get(isOpen),
  (ctx, open: boolean) => {
    ctx.set(isOpen, open);
    if (open) {
      ctx.set(kind, "Person");
      ctx.set(typedName, "");
      ctx.set(chosenPicture, O.none());
      ctx.set(create, Atom.Reset);
    }
  }
).pipe(Atom.keepAlive);

const settled = <A>(ctx: Atom.WriteContext<A>, field: DialogField) => {
  const result = ctx.get(create);
  if (!result.waiting && O.contains(O.flatMap(AsyncResult.error(result), fieldOf), field)) {
    ctx.set(create, Atom.Reset);
  }
};

/**
 * The name typed into the dialog.
 *
 * **Details**
 *
 * Typing clears a refusal of the name.
 *
 * **Example** (Start with no name)
 *
 * ```ts import.meta.vitest name="Start with no name"
 * import { label } from "@/client/Parties.atoms"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * AtomRegistry.make().get(label) // => ""
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const label = Atom.writable(
  (get) => get(typedName),
  (ctx, name: string) => {
    ctx.set(typedName, name);
    settled(ctx, "name");
  }
).pipe(Atom.keepAlive);

/**
 * The picture chosen in the dialog, which becomes the canonical reference
 * image.
 *
 * **Details**
 *
 * Choosing one clears a refusal of the picture.
 *
 * **Example** (Start with no picture)
 *
 * ```ts import.meta.vitest name="Start with no picture"
 * import { picture } from "@/client/Parties.atoms"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 * import * as O from "effect/Option"
 *
 * O.isNone(AtomRegistry.make().get(picture)) // => true
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const picture = Atom.writable(
  (get) => get(chosenPicture),
  (ctx, chosen: O.Option<File>) => {
    ctx.set(chosenPicture, chosen);
    settled(ctx, "picture");
  }
).pipe(Atom.keepAlive);

/**
 * Adds the party the dialog describes, then opens it.
 *
 * **Details**
 *
 * The party and its canonical reference image are made in one call. Once
 * it is made the party is chosen and the dialog closes, before the list is
 * read again, so the draft cannot be sent twice; a list that cannot be read
 * shows in the party list. The fields stay as they were so they do not
 * clear while the dialog fades, and opening it again starts them over. On a
 * refusal the failure is the atom's result.
 *
 * **Example** (Submit the dialog)
 *
 * ```ts import.meta.vitest name="Submit the dialog"
 * import { create } from "@/client/Parties.atoms"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const submit = (registry: AtomRegistry.AtomRegistry) => registry.set(create, undefined)
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const create = runtime.fn<void>()(
  Effect.fn("Parties.create")(function* (_: void, get: Atom.FnContext) {
    const draft = yield* draftOf(get(kind), get(typedName));
    const file = yield* Effect.mapError(Effect.fromOption(get(chosenPicture)), () => PictureMissing.make({}));
    const image = yield* readPicture(file);
    const made = yield* LabClient.use((client) => client("PartyCreate", { draft, image }));
    get.refresh(parties);
    get.set(selected, O.some(PartyProfile.id(made)));
    get.set(adding, false);
    return made;
  })
);
