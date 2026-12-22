/**
 * Pure authority kernel language.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $SharedDomainId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import { thunkFalse, thunkTrue } from "@beep/utils/thunk";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import { dual } from "effect/Function";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import { EntityRef } from "../entity/EntityRef.ts";
import { Principal } from "../entity/Principal.ts";
import { OrganizationId } from "../identity/Shared/index.ts";
import { CapabilityId, DelegationId, GrantId } from "./Ids.ts";

const $I = $SharedDomainId.create("authority/Grant");
type Terms = S.Struct.Type<typeof GrantTerms.fields>;

const principalEquals = S.toEquivalence(Principal);
const recordEquals = S.toEquivalence(EntityRef);

/**
 * **Example** (Reject an unknown resource kind)
 * ```ts import.meta.vitest name="Reject an unknown resource kind"
 * import { ResourceScope } from "@beep/shared-domain/authority/Grant";
 * import * as S from "effect/Schema";
 * S.is(ResourceScope)({ _tag: "Global" }) // => false
 * ```
 * @category schemas
 * @since 0.0.0
 */
export const ResourceScope = S.TaggedUnion({
  Org: { org: OrganizationId },
  Record: { org: OrganizationId, record: EntityRef },
}).pipe(
  $I.annoteSchema("ResourceScope", {
    description:
      "An organization or one typed record in it; organizations cover their records, records cover only themselves.",
  })
);
/** @category models
 * @since 0.0.0
 */
export type ResourceScope = typeof ResourceScope.Type;

/**
 * Test organization equality before applying the record boundary.
 *
 * **Example** (Cover the granted organization)
 * ```ts import.meta.vitest name="Cover the granted organization"
 * import { covers, ResourceScope } from "@beep/shared-domain/authority/Grant";
 * import { OrganizationId } from "@beep/shared-domain/identity/Shared";
 * const org = ResourceScope.cases.Org.make({ org: OrganizationId.make(1) });
 * covers(org, org) // => true
 * ```
 * @category predicates
 * @since 0.0.0
 */
export const covers: {
  (wanted: ResourceScope): (granted: ResourceScope) => boolean;
  (granted: ResourceScope, wanted: ResourceScope): boolean;
} = dual(
  2,
  (granted: ResourceScope, wanted: ResourceScope): boolean =>
    granted.org === wanted.org &&
    ResourceScope.match(granted, {
      Org: thunkTrue,
      Record: ({ record }) => ResourceScope.guards.Record(wanted) && recordEquals(record, wanted.record),
    })
);

/**
 * **Example** (Require explicit grant terms)
 * ```ts import.meta.vitest name="Require explicit grant terms"
 * import { GrantTerms } from "@beep/shared-domain/authority/Grant";
 * import * as S from "effect/Schema";
 * S.is(GrantTerms)({}) // => false
 * ```
 * @category schemas
 * @since 0.0.0
 */
export class GrantTerms extends S.Opaque<GrantTerms, { readonly brand: unique symbol }>()(
  S.Struct({
    principal: Principal,
    capability: CapabilityId,
    operations: S.NonEmptyString.pipe(S.Array, S.OptionFromNullOr),
    resource: ResourceScope,
    expiresAt: S.OptionFromNullOr(S.DateTimeUtcFromMillis),
  }).pipe(
    $I.annoteSchema("GrantTerms", {
      description:
        "Grant principal, capability, named operations, resource and expiry; null operations means all declared operations, null expiry means no deadline. No budget.",
    })
  )
) {}

/**
 * **Example** (Reject a grant without a reference)
 * ```ts import.meta.vitest name="Reject a grant without a reference"
 * import { CapabilityGrant } from "@beep/shared-domain/authority/Grant";
 * import * as S from "effect/Schema";
 * S.is(CapabilityGrant)({}) // => false
 * ```
 * @category schemas
 * @since 0.0.0
 */
export class CapabilityGrant extends S.Opaque<CapabilityGrant, { readonly brand: unique symbol }>()(
  S.Struct({ grant: GrantId, delegation: S.OptionFromNullOr(DelegationId), ...GrantTerms.fields }).pipe(
    $I.annoteSchema("CapabilityGrant", {
      description: "A grant and optional delegation reference with the live terms read by authority at admission.",
    })
  )
) {}

/**
 * **Example** (Require declared operations)
 * ```ts import.meta.vitest name="Require declared operations"
 * import { Capability } from "@beep/shared-domain/authority/Grant";
 * import { CapabilityId } from "@beep/shared-domain/authority/Ids";
 * Capability.make({ id: CapabilityId.make("party.review"), operations: ["AcceptClaim"], description: "Review claims" }).operations // => ["AcceptClaim"]
 * ```
 * @category schemas
 * @since 0.0.0
 */
export class Capability extends S.Opaque<Capability, { readonly brand: unique symbol }>()(
  S.Struct({ id: CapabilityId, operations: S.Array(S.NonEmptyString), description: S.NonEmptyString }).pipe(
    $I.annoteSchema("Capability", {
      description: "A context's declaration of the operations grouped under one capability name.",
    })
  )
) {}

/**
 * **Example** (Require a decision instant)
 * ```ts import.meta.vitest name="Require a decision instant"
 * import { Need } from "@beep/shared-domain/authority/Grant";
 * import * as S from "effect/Schema";
 * S.is(Need)({ operation: "AcceptClaim" }) // => false
 * ```
 * @category schemas
 * @since 0.0.0
 */
export class Need extends S.Opaque<Need, { readonly brand: unique symbol }>()(
  S.Struct({
    principal: Principal,
    capability: Capability,
    operation: S.NonEmptyString,
    resource: ResourceScope,
    at: S.DateTimeUtcFromMillis,
  }).pipe(
    $I.annoteSchema("Need", {
      description:
        "The represented principal, declared capability, operation, resource and decision time a command needs.",
    })
  )
) {}

/**
 * A deadline is exclusive: a grant expires at that exact instant.
 *
 * **Example** (Use an explicit decision time)
 * ```ts import.meta.vitest name="Use an explicit decision time"
 * import { inForce } from "@beep/shared-domain/authority/Grant";
 * import * as DateTime from "effect/DateTime";
 * import * as O from "effect/Option";
 * inForce({ expiresAt: O.none() }, DateTime.makeUnsafe(0)) // => true
 * ```
 * @category predicates
 * @since 0.0.0
 */
export const inForce: {
  (at: DateTime.Utc): (terms: Pick<GrantTerms, "expiresAt">) => boolean;
  (terms: Pick<GrantTerms, "expiresAt">, at: DateTime.Utc): boolean;
} = dual(2, (terms: Pick<GrantTerms, "expiresAt">, at: DateTime.Utc): boolean =>
  O.match(terms.expiresAt, { onNone: thunkTrue, onSome: (until) => DateTime.isGreaterThan(until, at) })
);

/**
 * Check the principal, declared capability operation, narrowing, resource and deadline together.
 *
 * **Example** (Build a grant predicate from a command need)
 * ```ts import.meta.vitest name="Build a grant predicate from a command need"
 * import { allows, Need, Capability, ResourceScope } from "@beep/shared-domain/authority/Grant";
 * import { CapabilityId } from "@beep/shared-domain/authority/Ids";
 * import { UserPrincipal } from "@beep/shared-domain/entity/Principal";
 * import { UserId, OrganizationId } from "@beep/shared-domain/identity/Shared";
 * import * as DateTime from "effect/DateTime";
 * const need = Need.make({ principal: UserPrincipal.make({ userId: UserId.make(1) }), capability: Capability.make({ id: CapabilityId.make("party.review"), operations: ["AcceptClaim"], description: "Review claims" }), operation: "AcceptClaim", resource: ResourceScope.cases.Org.make({ org: OrganizationId.make(1) }), at: DateTime.makeUnsafe(0) });
 * typeof allows(need) // => "function"
 * ```
 * @category predicates
 * @since 0.0.0
 */
export const allows =
  (need: Need) =>
  (grant: Terms): boolean =>
    principalEquals(grant.principal, need.principal) &&
    grant.capability === need.capability.id &&
    A.contains(need.capability.operations, need.operation) &&
    O.match(grant.operations, { onNone: thunkTrue, onSome: A.contains(need.operation) }) &&
    covers(grant.resource, need.resource) &&
    inForce(grant, need.at);

/**
 * **Example** (Name an expiry widening)
 * ```ts import.meta.vitest name="Name an expiry widening"
 * import { TermDimension } from "@beep/shared-domain/authority/Grant";
 * TermDimension.is.expiresAt("expiresAt") // => true
 * ```
 * @category schemas
 * @since 0.0.0
 */
export const TermDimension = LiteralKit(["principal", "capability", "operations", "resource", "expiresAt"]).pipe(
  $I.annoteSchema("TermDimension", { description: "The first grant term that a proposed narrowing widens." })
);
/** @category models
 * @since 0.0.0
 */
export type TermDimension = typeof TermDimension.Type;

const within: ReadonlyArray<readonly [TermDimension, (parent: Terms, child: Terms) => boolean]> = [
  ["principal", (parent, child) => principalEquals(parent.principal, child.principal)],
  ["capability", (parent, child) => parent.capability === child.capability],
  [
    "operations",
    (parent, child) =>
      O.match(parent.operations, {
        onNone: thunkTrue,
        onSome: (operations) =>
          O.match(child.operations, {
            onNone: thunkFalse,
            onSome: A.every((operation) => A.contains(operations, operation)),
          }),
      }),
  ],
  ["resource", (parent, child) => covers(parent.resource, child.resource)],
  [
    "expiresAt",
    (parent, child) =>
      O.match(parent.expiresAt, {
        onNone: thunkTrue,
        onSome: (until) =>
          O.match(child.expiresAt, {
            onNone: thunkFalse,
            onSome: (expiry) => DateTime.isLessThanOrEqualTo(expiry, until),
          }),
      }),
  ],
];

/**
 * Return the first widening, or none when every child term stays within its parent.
 *
 * **Example** (A null operation set cannot invent operations)
 * ```ts import.meta.vitest name="A null operation set cannot invent operations"
 * import { GrantTerms, ResourceScope, widens } from "@beep/shared-domain/authority/Grant";
 * import { CapabilityId } from "@beep/shared-domain/authority/Ids";
 * import { UserPrincipal } from "@beep/shared-domain/entity/Principal";
 * import { OrganizationId, UserId } from "@beep/shared-domain/identity/Shared";
 * import * as O from "effect/Option";
 * const terms = GrantTerms.make({ principal: UserPrincipal.make({ userId: UserId.make(1) }), capability: CapabilityId.make("party.review"), operations: O.some(["AcceptClaim"]), resource: ResourceScope.cases.Org.make({ org: OrganizationId.make(1) }), expiresAt: O.none() });
 * widens(terms, GrantTerms.make({ ...terms, operations: O.none() })) // => O.some("operations")
 * ```
 * @category predicates
 * @since 0.0.0
 */
export const widens: {
  (child: Terms): (parent: Terms) => O.Option<TermDimension>;
  (parent: Terms, child: Terms): O.Option<TermDimension>;
} = dual(
  2,
  (parent: Terms, child: Terms): O.Option<TermDimension> =>
    A.findFirst(within, ([, holds]) => !holds(parent, child)).pipe(O.map(([dimension]) => dimension))
);

/**
 * **Example** (Expose one refusal shape)
 * ```ts import.meta.vitest name="Expose one refusal shape"
 * import { MissingGrant } from "@beep/shared-domain/authority/Grant";
 * import { CapabilityId } from "@beep/shared-domain/authority/Ids";
 * MissingGrant.make({ capability: CapabilityId.make("party.review"), operation: "AcceptClaim" })._tag // => "MissingGrant"
 * ```
 * @category errors
 * @since 0.0.0
 */
export class MissingGrant extends S.TaggedError<MissingGrant, { readonly brand: unique symbol }>()(
  "MissingGrant",
  {
    capability: CapabilityId,
    operation: S.NonEmptyString,
  },
  $I.annote("MissingGrant", {
    description: "No admitted grant covers this principal's operation on this resource at the decision instant.",
    httpApiStatus: 403,
  })
) {}

/**
 * Select a covering grant or return the shared rejection without reading services or time.
 *
 * **Example** (Refuse an empty grant set)
 * ```ts import.meta.vitest name="Refuse an empty grant set"
 * import { checkGrant, Need, Capability, ResourceScope } from "@beep/shared-domain/authority/Grant";
 * import { CapabilityId } from "@beep/shared-domain/authority/Ids";
 * import { UserPrincipal } from "@beep/shared-domain/entity/Principal";
 * import { UserId, OrganizationId } from "@beep/shared-domain/identity/Shared";
 * import * as DateTime from "effect/DateTime";
 * import * as Result from "effect/Result";
 * const need = Need.make({ principal: UserPrincipal.make({ userId: UserId.make(1) }), capability: Capability.make({ id: CapabilityId.make("party.review"), operations: ["AcceptClaim"], description: "Review claims" }), operation: "AcceptClaim", resource: ResourceScope.cases.Org.make({ org: OrganizationId.make(1) }), at: DateTime.makeUnsafe(0) });
 * Result.isFailure(checkGrant([], need)) // => true
 * ```
 * @category validation
 * @since 0.0.0
 */
export const checkGrant: {
  (need: Need): (grants: ReadonlyArray<CapabilityGrant>) => Result.Result<CapabilityGrant, MissingGrant>;
  (grants: ReadonlyArray<CapabilityGrant>, need: Need): Result.Result<CapabilityGrant, MissingGrant>;
} = dual(
  2,
  (grants: ReadonlyArray<CapabilityGrant>, need: Need): Result.Result<CapabilityGrant, MissingGrant> =>
    O.match(A.findFirst(grants, allows(need)), {
      onNone: () => Result.fail(MissingGrant.make({ capability: need.capability.id, operation: need.operation })),
      onSome: Result.succeed,
    })
);
