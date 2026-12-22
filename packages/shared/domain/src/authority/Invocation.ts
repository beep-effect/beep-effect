/**
 * Pure authority kernel language.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $SharedDomainId } from "@beep/identity/packages";
import * as A from "effect/Array";
import { dual } from "effect/Function";
import * as S from "effect/Schema";
import { AgentPrincipal, Principal, UserPrincipal } from "../entity/Principal.ts";
import { ActivityId, UserId } from "../identity/Shared/index.ts";
import { CapabilityGrant } from "./Grant.ts";
import { DelegationId, GrantId } from "./Ids.ts";

const $I = $SharedDomainId.create("authority/Invocation");

/**
 * **Example** (A process cannot be an authority root)
 * ```ts import.meta.vitest name="A process cannot be an authority root"
 * import { Root } from "@beep/shared-domain/authority/Invocation";
 * import * as S from "effect/Schema";
 * S.is(Root)({ _tag: "Process", process: "policy" }) // => false
 * ```
 * @category schemas
 * @since 0.0.0
 */
export const Root = S.TaggedUnion({
  Human: { principal: UserPrincipal },
  Agent: { principal: AgentPrincipal, run: ActivityId, accountable: UserId },
}).pipe(
  $I.annoteSchema("Root", {
    description:
      "A canonical human principal or agent principal with a provenance activity and an explicit accountable human; processes only relay.",
  })
);
/** @category models
 * @since 0.0.0
 */
export type Root = typeof Root.Type;

/**
 * **Example** (Name a relaying process)
 * ```ts import.meta.vitest name="Name a relaying process"
 * import { Relayer } from "@beep/shared-domain/authority/Invocation";
 * Relayer.cases.Process.make({ process: "AcceptClaimPolicy" })._tag // => "Process"
 * ```
 * @category schemas
 * @since 0.0.0
 */
export const Relayer = S.TaggedUnion({
  Process: { process: S.NonEmptyString },
  Agent: { principal: AgentPrincipal, run: ActivityId },
}).pipe(
  $I.annoteSchema("Relayer", {
    description: "A process or canonical agent principal relaying existing authority one hop further.",
  })
);
/** @category models
 * @since 0.0.0
 */
export type Relayer = typeof Relayer.Type;

/**
 * **Example** (Name a fact without importing its producer's authority)
 * ```ts import.meta.vitest name="Name a fact without importing its producer's authority"
 * import { Cause } from "@beep/shared-domain/authority/Invocation";
 * Cause.cases.Fact.make({ producer: "party", contract: "ClaimAccepted", version: 1, fact: "fact-1" })._tag // => "Fact"
 * ```
 * @category schemas
 * @since 0.0.0
 */
export const Cause = S.TaggedUnion({
  Event: { stream: S.NonEmptyString, seq: S.Natural, event: S.NonEmptyString },
  SagaStep: { saga: S.NonEmptyString, key: S.NonEmptyString, step: S.NonEmptyString },
  Session: { scheme: S.NonEmptyString },
  Fact: {
    producer: S.NonEmptyString,
    contract: S.NonEmptyString,
    version: S.Int.check(S.isGreaterThan(0)),
    fact: S.NonEmptyString,
  },
}).pipe(
  $I.annoteSchema("Cause", {
    description:
      "The event, saga step, admitted session or versioned integration fact that caused a hop; facts carry no authority.",
  })
);
/** @category models
 * @since 0.0.0
 */
export type Cause = typeof Cause.Type;

/**
 * **Example** (Describe a session hop)
 * ```ts import.meta.vitest name="Describe a session hop"
 * import { Hop, Relayer, Cause } from "@beep/shared-domain/authority/Invocation";
 * Hop.make({ by: Relayer.cases.Process.make({ process: "Session" }), cause: Cause.cases.Session.make({ scheme: "session" }) }).cause._tag // => "Session"
 * ```
 * @category schemas
 * @since 0.0.0
 */
export class Hop extends S.Opaque<Hop, { readonly brand: unique symbol }>()(
  S.Struct({ by: Relayer, cause: Cause }).pipe(
    $I.annoteSchema("Hop", { description: "Who relayed authority and why this step happened." })
  )
) {}

/**
 * **Details**
 *
 * Only authority's trusted boundary constructs this snapshot from live grants. The schema is language,
 * not proof of admission: schema decoding and opaque brands do not authenticate in-process callers.
 * Never store this shape in an event. Re-admit provenance through authority at every later hop.
 *
 * **Example** (Reject provenance as an admitted invocation)
 * ```ts import.meta.vitest name="Reject provenance as an admitted invocation"
 * import { Invocation } from "@beep/shared-domain/authority/Invocation";
 * import * as S from "effect/Schema";
 * S.is(Invocation)({ grants: [] }) // => false
 * ```
 * @category schemas
 * @since 0.0.0
 */
export class Invocation extends S.Opaque<Invocation, { readonly brand: unique symbol }>()(
  S.Struct({ root: Root, onBehalfOf: Principal, grants: S.Array(CapabilityGrant), chain: S.Array(Hop) }).pipe(
    $I.annoteSchema("Invocation", {
      description:
        "Admitted authority: root, represented principal, live grant terms and causal chain, constructed only by authority.",
    })
  )
) {}

/**
 * **Example** (Reference a grant without its terms)
 * ```ts import.meta.vitest name="Reference a grant without its terms"
 * import { GrantRef } from "@beep/shared-domain/authority/Invocation";
 * import { GrantId } from "@beep/shared-domain/authority/Ids";
 * import * as O from "effect/Option";
 * GrantRef.make({ grant: GrantId.make(1), delegation: O.none() }).grant // => 1
 * ```
 * @category schemas
 * @since 0.0.0
 */
export class GrantRef extends S.Opaque<GrantRef, { readonly brand: unique symbol }>()(
  S.Struct({ grant: GrantId, delegation: S.OptionFromNullOr(DelegationId) }).pipe(
    $I.annoteSchema("GrantRef", {
      description: "A grant and optional delegation id only; re-admission reads its terms live.",
    })
  )
) {}

/**
 * **Details**
 *
 * Encoding projects this schema's fields, including nested grant references. It never stores grant
 * terms. Provenance is evidence of a past decision, not permission for the next command.
 *
 * **Example** (Distinguish a grant reference from terms)
 * ```ts import.meta.vitest name="Distinguish a grant reference from terms"
 * import { GrantRef } from "@beep/shared-domain/authority/Invocation";
 * import * as S from "effect/Schema";
 * S.is(GrantRef)({ capability: "party.review", operations: null }) // => false
 * ```
 * @category schemas
 * @since 0.0.0
 */
export class Provenance extends S.Opaque<Provenance, { readonly brand: unique symbol }>()(
  S.Struct({ root: Root, onBehalfOf: Principal, grants: S.Array(GrantRef), chain: S.Array(Hop) }).pipe(
    $I.annoteSchema("Provenance", {
      description:
        "Event authority evidence: the root, represented principal, causal chain and grant ids, never grant terms.",
    })
  )
) {}

/**
 * Drop live terms explicitly before an event records authority evidence.
 *
 * **Example** (Project an admitted boundary fixture)
 * ```ts import.meta.vitest name="Project an admitted boundary fixture"
 * import { Invocation, Root, provenanceOf } from "@beep/shared-domain/authority/Invocation";
 * import { CapabilityGrant, ResourceScope } from "@beep/shared-domain/authority/Grant";
 * import { CapabilityId, GrantId } from "@beep/shared-domain/authority/Ids";
 * import { UserPrincipal } from "@beep/shared-domain/entity/Principal";
 * import { OrganizationId, UserId } from "@beep/shared-domain/identity/Shared";
 * import * as O from "effect/Option";
 * const principal = UserPrincipal.make({ userId: UserId.make(1) });
 * const grant = CapabilityGrant.make({ grant: GrantId.make(1), delegation: O.none(), principal, capability: CapabilityId.make("party.review"), operations: O.none(), resource: ResourceScope.cases.Org.make({ org: OrganizationId.make(1) }), expiresAt: O.none() });
 * const boundaryFixture = Invocation.make({ root: Root.cases.Human.make({ principal }), onBehalfOf: principal, grants: [grant], chain: [] });
 * provenanceOf(boundaryFixture).grants // => [{ grant: GrantId.make(1), delegation: O.none() }]
 * ```
 * @category getters
 * @since 0.0.0
 */
export const provenanceOf = (invocation: Invocation): Provenance =>
  Provenance.make({
    root: invocation.root,
    onBehalfOf: invocation.onBehalfOf,
    grants: A.map(invocation.grants, ({ grant, delegation }) => GrantRef.make({ grant, delegation })),
    chain: invocation.chain,
  });

/**
 * Append a hop to evidence; the caller must still ask authority to re-admit it before acting.
 *
 * **Example** (The relay helper produces evidence)
 * ```ts import.meta.vitest name="The relay helper produces evidence"
 * import { Cause, extend, Hop, Provenance, Relayer, Root } from "@beep/shared-domain/authority/Invocation";
 * import { UserPrincipal } from "@beep/shared-domain/entity/Principal";
 * import { UserId } from "@beep/shared-domain/identity/Shared";
 * const principal = UserPrincipal.make({ userId: UserId.make(1) });
 * const provenance = Provenance.make({ root: Root.cases.Human.make({ principal }), onBehalfOf: principal, grants: [], chain: [] });
 * const hop = Hop.make({ by: Relayer.cases.Process.make({ process: "Inbox" }), cause: Cause.cases.Fact.make({ producer: "party", contract: "ClaimAccepted", version: 1, fact: "fact-1" }) });
 * extend(provenance, hop).chain.length // => 1
 * ```
 * @category combinators
 * @since 0.0.0
 */
export const extend: {
  (hop: Hop): (provenance: Provenance) => Provenance;
  (provenance: Provenance, hop: Hop): Provenance;
} = dual(
  2,
  (provenance: Provenance, hop: Hop): Provenance =>
    Provenance.make({
      root: provenance.root,
      onBehalfOf: provenance.onBehalfOf,
      grants: provenance.grants,
      chain: A.append(provenance.chain, hop),
    })
);
