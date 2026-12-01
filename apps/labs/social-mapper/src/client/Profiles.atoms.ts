/**
 * The profiles the lab keeps, read once for the whole window: the party list
 * and each party's detail come from the same read, so they always change in
 * the same frame.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as A from "effect/Array";
import * as Equal from "effect/Equal";
import * as O from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { PartyNotFound, PartyProfile } from "@/core/party";
import { booted, LabClient, library, runtime } from "./Client.ts";
import type { PartyId } from "@beep/shared-domain/identity/Party";

/**
 * Every party the lab keeps, with its reference images.
 *
 * **Details**
 *
 * It is read again whenever a party is added, renamed or its reference
 * images change, and waits out a library server that does not answer yet.
 *
 * **Example** (Read the parties)
 *
 * ```ts import.meta.vitest name="Read the parties"
 * import { parties } from "@/client/Profiles.atoms"
 * import * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const listed = (registry: AtomRegistry.AtomRegistry) => registry.get(parties)
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const parties = runtime
  .atom(booted(LabClient.use((client) => client("PartyList", {}))))
  .pipe(Atom.withReactivity(["parties", library]));

/**
 * One party's profile: the party and its reference images, taken from the
 * list of parties, or `PartyNotFound` when the list does not hold it.
 *
 * **Details**
 *
 * A party missing from a list that is being read again is still loading,
 * not gone: it may have just been added.
 *
 * **Example** (Read a party's profile)
 *
 * ```ts import.meta.vitest name="Read a party's profile"
 * import { profile } from "@/client/Profiles.atoms"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
 *
 * const read = (registry: AtomRegistry.AtomRegistry) => registry.get(profile(PartyId.make(1)))
 * ```
 *
 * @category atoms
 * @since 0.0.0
 */
export const profile = Atom.family((party: PartyId) =>
  Atom.make((get) => {
    const listed = get(parties);
    return AsyncResult.flatMap(listed, (kept) =>
      O.match(
        A.findFirst(kept, (held) => Equal.equals(PartyProfile.id(held), party)),
        {
          onNone: () =>
            listed.waiting
              ? AsyncResult.initial<PartyProfile, PartyNotFound>(true)
              : AsyncResult.fail(PartyNotFound.make({ party })),
          onSome: AsyncResult.success,
        }
      )
    );
  })
);
