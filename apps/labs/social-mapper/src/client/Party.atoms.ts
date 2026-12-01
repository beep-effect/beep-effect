/**
 * One party's detail: the order of its reference images, its linked accounts
 * and the claims folds displaced, with the operations that change them.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as S from "effect/Schema";
import { ReferenceSet } from "@/core/party";
import { booted, LabClient, library, rereadWait, runtime } from "./Client.ts";
import { AccountEntry, queryOf, ReferenceEdit } from "./Forms.ts";
import { parties, profile } from "./Profiles.atoms.ts";
import { readPicture } from "./Upload.ts";
import { steadyOrder } from "./View.ts";
import type * as Ids from "@beep/party-domain/Ids";
import type * as Sha256 from "@beep/schema/Sha256";
import type { PartyId } from "@beep/shared-domain/identity/Party";

/**
 * A party's reference images in the order they are shown: an image keeps
 * its place while it is held, whichever one is canonical.
 *
 * **Example** (Read the order a party's images are shown in)
 *
 * ```ts import.meta.vitest name="Read the order a party's images are shown in"
 * import { tiles } from "@/client/Party.atoms"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const order = (registry: AtomRegistry.AtomRegistry) => registry.get(tiles(PartyId.make(1)))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const tiles = Atom.family((party: PartyId) =>
  Atom.make(
    (get): ReadonlyArray<Sha256.Sha256Hex> =>
      steadyOrder(
        O.getOrElse(get.self<ReadonlyArray<Sha256.Sha256Hex>>(), A.empty<Sha256.Sha256Hex>),
        O.match(AsyncResult.value(get(profile(party))), {
          onNone: A.empty<Sha256.Sha256Hex>,
          onSome: ({ references }) => ReferenceSet.all(references),
        })
      )
  )
);

/**
 * Every link of a party with the account it names, suggestions included.
 *
 * **Example** (Read a party's links)
 *
 * ```ts import.meta.vitest name="Read a party's links"
 * import { links } from "@/client/Party.atoms"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const read = (registry: AtomRegistry.AtomRegistry) => registry.get(links(PartyId.make(1)))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const links = Atom.family((party: PartyId) =>
  runtime
    .atom(booted(LabClient.use((client) => client("PartyLinks", { party }))))
    .pipe(Atom.withReactivity(["links", library]))
);

/**
 * The claims folds displaced from the accounts linked to a party: another
 * party that held one of them before it was merged.
 *
 * **Example** (Read the displaced claims on a party's accounts)
 *
 * ```ts import.meta.vitest name="Read the displaced claims on a party's accounts"
 * import { displaced } from "@/client/Party.atoms"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const read = (registry: AtomRegistry.AtomRegistry) => registry.get(displaced(PartyId.make(1)))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const displaced = Atom.family((party: PartyId) =>
  runtime
    .atom(
      booted(
        Effect.gen(function* () {
          const client = yield* LabClient;
          const linked = yield* client("PartyLinks", { party });
          const claims = yield* Effect.forEach(
            linked,
            ({ account }) => client("LinkDisplaced", { account: account.id }),
            {
              concurrency: 4,
            }
          );
          return A.flatten(claims);
        }).pipe(Effect.withSpan("Party.displaced"))
      )
    )
    .pipe(Atom.withReactivity(["links", library]))
);

/**
 * The name typed while a party is being renamed, or none while it is not.
 *
 * **Example** (Start without renaming)
 *
 * ```ts import.meta.vitest name="Start without renaming"
 * import { renaming } from "@/client/Party.atoms"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 * import * as O from "effect/Option"
 *
 * O.isNone(AtomRegistry.make().get(renaming)) // => true
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const renaming = Atom.make(O.none<string>()).pipe(Atom.keepAlive);

/**
 * Renames a party to the name being typed, then ends the renaming.
 *
 * **Details**
 *
 * The renaming ends once the party list has been read again, so the old name
 * does not show in between. A list that cannot be read shows in the party
 * list; the rename itself stands.
 *
 * **Example** (Rename a party)
 *
 * ```ts import.meta.vitest name="Rename a party"
 * import { relabel } from "@/client/Party.atoms"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const rename = (registry: AtomRegistry.AtomRegistry) => registry.set(relabel, PartyId.make(1))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const relabel = runtime.fn<PartyId>()(
  Effect.fn("Party.relabel")(function* (party: PartyId, get: Atom.FnContext) {
    const label = yield* get.some(renaming);
    const renamed = yield* LabClient.use((client) => client("PartyRelabel", { party, label }));
    get.refresh(parties);
    yield* Effect.timeoutOption(Effect.ignore(get.result(parties, { suspendOnWaiting: true })), rereadWait);
    get.set(renaming, O.none());
    return renamed;
  }),
  { reactivityKeys: ["parties"] }
);

/**
 * How many pictures have been added to a party's reference images since the
 * window opened; the file chooser starts empty again whenever it grows.
 *
 * **Example** (Start with no uploads)
 *
 * ```ts import.meta.vitest name="Start with no uploads"
 * import { uploads } from "@/client/Party.atoms"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * AtomRegistry.make().get(uploads(PartyId.make(1))) // => 0
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const uploads = Atom.family((_: PartyId) => Atom.make(0).pipe(Atom.keepAlive));

const applied = (party: PartyId, get: Atom.FnContext) =>
  ReferenceEdit.match({
    add: ({ file }) =>
      readPicture(file).pipe(
        Effect.flatMap((bytes) =>
          LabClient.use((client) => client("ReferenceAdd", { party, source: { from: "upload", bytes } }))
        ),
        Effect.tap(() => Effect.sync(() => get.set(uploads(party), get(uploads(party)) + 1)))
      ),
    canonical: ({ asset }) => LabClient.use((client) => client("ReferenceCanonical", { party, asset })),
    promote: ({ asset }) =>
      LabClient.use((client) => client("ReferenceAdd", { party, source: { from: "held", asset } })),
    remove: ({ asset }) => LabClient.use((client) => client("ReferenceRemove", { party, asset })),
  });

/**
 * Changes a party's reference images: adds a chosen picture or one the lab
 * already holds, makes one image canonical or drops one.
 *
 * **Details**
 *
 * Every change of one party's images shares this one result, so a refusal
 * stays only until the next change succeeds. A change stays pending until the
 * party list has been read again, so the tiles and the list's thumbnail change
 * together; a list that cannot be read shows in the party list and the change
 * itself stands.
 *
 * **Example** (Make a reference image canonical)
 *
 * ```ts import.meta.vitest name="Make a reference image canonical"
 * import { ReferenceEdit } from "@/client/Forms"
 * import { editReferences } from "@/client/Party.atoms"
 * import * as Sha256 from "@beep/schema/Sha256"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const asset = Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
 * const promote = (registry: AtomRegistry.AtomRegistry) =>
 *   registry.set(editReferences(PartyId.make(1)), ReferenceEdit.cases.canonical.make({ asset }))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const editReferences = Atom.family((party: PartyId) =>
  runtime.fn<ReferenceEdit>()(
    Effect.fn("Party.editReferences")(function* (edit: ReferenceEdit, get: Atom.FnContext) {
      const changed = yield* applied(party, get)(edit);
      get.refresh(parties);
      yield* Effect.timeoutOption(Effect.ignore(get.result(parties, { suspendOnWaiting: true })), rereadWait);
      return changed;
    }),
    { reactivityKeys: ["parties"] }
  )
);

const settledFailure = <A, E>(result: AsyncResult.AsyncResult<A, E>) =>
  AsyncResult.isFailure(result) && !result.waiting;

const unwritten = AccountEntry.make({ by: "url", text: "", platform: "instagram" });

const sameEntry = S.toEquivalence(AccountEntry);

const typedEntry = Atom.make(unwritten).pipe(Atom.keepAlive);

/**
 * The account form as the operator left it.
 *
 * **Details**
 *
 * Changing it clears a refusal of what was typed before.
 *
 * **Example** (Start the account form on an address)
 *
 * ```ts import.meta.vitest name="Start the account form on an address"
 * import { entry } from "@/client/Party.atoms"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * AtomRegistry.make().get(entry).by // => "url"
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const entry = Atom.writable(
  (get) => get(typedEntry),
  (ctx, typed: AccountEntry) => {
    ctx.set(typedEntry, typed);
    if (settledFailure(ctx.get(addAccount))) {
      ctx.set(addAccount, Atom.Reset);
    }
  }
).pipe(Atom.keepAlive);

/**
 * Finds the account the form names and links it to a party as declared.
 *
 * **Details**
 *
 * The account is resolved first, which keys it if the lab has not seen it,
 * then declared. On success the typed text is cleared, unless the form was
 * changed while the account was being added.
 *
 * **Example** (Link the account the form names)
 *
 * ```ts import.meta.vitest name="Link the account the form names"
 * import { addAccount } from "@/client/Party.atoms"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const link = (registry: AtomRegistry.AtomRegistry) => registry.set(addAccount, PartyId.make(1))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const addAccount = runtime.fn<PartyId>()(
  Effect.fn("Party.addAccount")(function* (party: PartyId, get: Atom.FnContext) {
    const typed = get(typedEntry);
    const query = yield* queryOf(typed);
    const client = yield* LabClient;
    const account = yield* client("AccountResolve", { query });
    const link = yield* client("LinkDeclare", { party, account: account.id });
    yield* Effect.when(
      Effect.sync(() => get.set(typedEntry, AccountEntry.make({ ...typed, text: "" }))),
      Effect.sync(() => sameEntry(get(typedEntry), typed))
    );
    return link;
  }),
  { reactivityKeys: ["links"] }
);

/**
 * Forgets what was being typed for the open party: a rename, the account
 * form and the outcome of both.
 *
 * **Details**
 *
 * Opening another party writes it, so a draft never carries from one party
 * to the next.
 *
 * **Example** (Forget the open party's drafts)
 *
 * ```ts import.meta.vitest name="Forget the open party's drafts"
 * import { entry, forgetDrafts } from "@/client/Party.atoms"
 * import { AccountEntry } from "@/client/Forms"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const registry = AtomRegistry.make()
 * registry.set(entry, AccountEntry.make({ by: "handle", text: "dana", platform: "x" }))
 * registry.set(forgetDrafts, undefined)
 * registry.get(entry).text // => ""
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const forgetDrafts = Atom.writable(
  () => undefined,
  (ctx, _: void) => {
    ctx.set(renaming, O.none());
    ctx.set(relabel, Atom.Reset);
    ctx.set(typedEntry, unwritten);
    ctx.set(addAccount, Atom.Reset);
  }
);

/**
 * Keeps a suggested link of an account to the party given.
 *
 * **Example** (Keep a suggestion)
 *
 * ```ts import.meta.vitest name="Keep a suggestion"
 * import { confirmLink } from "@/client/Party.atoms"
 * import * as Ids from "@beep/party-domain/Ids"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const keep = (registry: AtomRegistry.AtomRegistry) =>
 *   registry.set(confirmLink(Ids.AccountId.make("party-acct:1")), PartyId.make(1))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const confirmLink = Atom.family((account: Ids.AccountId) =>
  runtime.fn<PartyId>()(
    Effect.fn("Party.confirmLink")(function* (party: PartyId) {
      return yield* LabClient.use((client) => client("LinkConfirm", { party, account }));
    }),
    { reactivityKeys: ["links"] }
  )
);

/**
 * Turns down a suggested link of an account to the party given.
 *
 * **Example** (Turn a suggestion down)
 *
 * ```ts import.meta.vitest name="Turn a suggestion down"
 * import { dismissLink } from "@/client/Party.atoms"
 * import * as Ids from "@beep/party-domain/Ids"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const refuse = (registry: AtomRegistry.AtomRegistry) =>
 *   registry.set(dismissLink(Ids.AccountId.make("party-acct:1")), PartyId.make(1))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const dismissLink = Atom.family((account: Ids.AccountId) =>
  runtime.fn<PartyId>()(
    Effect.fn("Party.dismissLink")(function* (party: PartyId) {
      return yield* LabClient.use((client) => client("LinkDismiss", { party, account }));
    }),
    { reactivityKeys: ["links"] }
  )
);

/**
 * Removes the link of an account to the party given, kept or suggested.
 *
 * **Example** (Remove a link)
 *
 * ```ts import.meta.vitest name="Remove a link"
 * import { removeLink } from "@/client/Party.atoms"
 * import * as Ids from "@beep/party-domain/Ids"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const unlink = (registry: AtomRegistry.AtomRegistry) =>
 *   registry.set(removeLink(Ids.AccountId.make("party-acct:1")), PartyId.make(1))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const removeLink = Atom.family((account: Ids.AccountId) =>
  runtime.fn<PartyId>()(
    Effect.fn("Party.removeLink")(function* (party: PartyId) {
      return yield* LabClient.use((client) => client("LinkRemove", { party, account }));
    }),
    { reactivityKeys: ["links"] }
  )
);
