/**
 * Matter scope bindings: which scope keys belong to one matter, and which
 * matters a principal is staffed on.
 *
 * **Details**
 *
 * Each walled path already carries a scope key: text paths a `scopeRef`,
 * Practice KG rows a client-qualified family key, email rows a mail archive
 * and folder. A {@link MatterScope} binds keys of each kind to one matter and
 * a {@link MatterGrant} staffs a principal on matters (decision
 * `matter-authority-port-principal-and-scope-bindings`).
 *
 * @packageDocumentation
 * @category value-objects
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as HashSet from "effect/HashSet"
import * as O from "effect/Option"
import * as Order from "effect/Order"
import * as S from "effect/Schema"
import * as SchemaTransformation from "effect/SchemaTransformation"
import * as Str from "effect/String"

import { LiteralKit } from "@beep/schema"
import { CanonicalHashSet } from "@beep/schema/CanonicalHashSet"
import { EntityIdValue } from "@beep/shared-domain/entity/EntityId"
import * as LawPractice from "@beep/shared-domain/identity/LawPractice"
import * as Shared from "@beep/shared-domain/identity/Shared"
import { StoredMatterIdentity } from "@beep/shared-domain/identity/StoredIdentity"
import { SourceTextIdentity } from "@beep/text/SourceTextIdentity"

/**
 * The capture scope reference bound to a matter.
 *
 * **Example** (Check a scope reference)
 *
 * ```ts
 * import { ScopeRef } from "@beep/matters-domain/Access/values/MatterScope.value"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(ScopeRef)("matter:example")) // true
 * ```
 *
 * @category value-objects
 */
export const ScopeRef = SourceTextIdentity.fields.scopeRef

/**
 * Type of {@link ScopeRef}.
 *
 * @category value-objects
 */
export type ScopeRef = typeof ScopeRef.Type

/**
 * **Details**
 *
 * The decoded type is `Shared.UserId`'s, so a host's user id passes as is.
 *
 * **Example** (Brand a principal)
 *
 * ```ts
 * import { LawPrincipalId } from "@beep/matters-domain/Access/values/MatterScope.value"
 *
 * console.log(LawPrincipalId.make(7)) // 7
 * ```
 *
 * @category value-objects
 */
export const LawPrincipalId = EntityIdValue.pipe(
  S.brand("SharedUserId"),
  S.annotate({ ...StoredMatterIdentity.LawPrincipalId, description: "The shared user id of a matter principal." })
)

/**
 * @category value-objects
 */
export type LawPrincipalId = typeof LawPrincipalId.Type

/**
 * **Example** (Check an access kind)
 *
 * ```ts import.meta.vitest name="Check an access kind"
 * import { MatterAccessKind } from "@beep/matters-domain/Access/values/MatterScope.value"
 *
 * MatterAccessKind.is["graph-query"]("graph-query") // => true
 * ```
 *
 * @category value-objects
 */
export const MatterAccessKind = LiteralKit([
  "source-retrieval",
  "anchor-resolution",
  "graph-query",
  "search",
  "cache-lookup",
  "draft-assembly"
]).pipe(
  S.annotate({ ...StoredMatterIdentity.MatterAccessKind, description: "The kind of access a walled path asks for." })
)

/**
 * @category value-objects
 */
export type MatterAccessKind = typeof MatterAccessKind.Type

const FamilyKeyPart = S.NonEmptyString.check(
  S.isPattern(/^[^.]+$/, {
    message: "Expected a family key part without a dot",
    description: "One part of a client-qualified Practice KG family key; the client part holds no dot."
  })
)

const FamilyKeyFields = S.Struct({
  client: FamilyKeyPart.annotateKey({ description: "Client part of the family key." }),
  family: S.NonEmptyString.annotateKey({ description: "Docket family part of the family key." })
})

/**
 * **Details**
 *
 * Decoding splits at the first dot, so the client part holds no dot. A row
 * whose client or family is missing has no key: an empty part is refused.
 * Two clients sharing a family string are two keys.
 *
 * **Example** (Decode a family key)
 *
 * ```ts
 * import { PracticeKgFamilyKey } from "@beep/matters-domain/Access/values/MatterScope.value"
 * import * as S from "effect/Schema"
 *
 * const key = S.decodeUnknownSync(PracticeKgFamilyKey)("acme.US-2024-001")
 * console.log(key.client, key.family) // acme US-2024-001
 * ```
 *
 * @category value-objects
 */
export class PracticeKgFamilyKey extends S.Opaque<PracticeKgFamilyKey, { readonly brand: unique symbol }>()(
  S.String.pipe(
    S.decodeTo(
      FamilyKeyFields,
      SchemaTransformation.transform({
        decode: (spelled: string) =>
          O.match(Str.indexOf(".")(spelled), {
            onNone: () => ({ client: spelled, family: "" }),
            onSome: (dot) => ({ client: Str.slice(0, dot)(spelled), family: Str.slice(dot + 1)(spelled) })
          }),
        encode: (key: typeof FamilyKeyFields.Type): string => `${key.client}.${key.family}`
      })
    ),
    S.annotate({
      ...StoredMatterIdentity.PracticeKgFamilyKey,
      description: "Client-qualified Practice KG family key, spelled client.family."
    })
  )
) {}

const MailFolderBindingFields = S.Struct({
  archive: S.NonEmptyString.annotateKey({ description: "Digest of the mail archive the messages came from." }),
  folderPrefix: S.NonEmptyString.annotateKey({ description: "Folder path prefix the bound messages sit under." })
})

/**
 * Binds the messages of one mail archive under one folder path prefix to a
 * matter; email rows carry no docket or client, so this is their only key.
 *
 * **Example** (Build a binding)
 *
 * ```ts
 * import { MailFolderBinding } from "@beep/matters-domain/Access/values/MatterScope.value"
 *
 * const binding = MailFolderBinding.make({ archive: "sha256-archive", folderPrefix: "Matters/A" })
 * console.log(binding.folderPrefix) // "Matters/A"
 * ```
 *
 * @category value-objects
 */
export class MailFolderBinding extends S.Opaque<MailFolderBinding, { readonly brand: unique symbol }>()(
  MailFolderBindingFields.pipe(
    S.annotate({
      ...StoredMatterIdentity.MailFolderBinding,
      description: "Binds the messages of one mail archive under one folder prefix to a matter."
    })
  )
) {}

const mailFolderOrder: Order.Order<typeof MailFolderBinding.Encoded> = Order.combine(
  Order.mapInput(Order.String, (binding: typeof MailFolderBinding.Encoded) => binding.archive),
  Order.mapInput(Order.String, (binding: typeof MailFolderBinding.Encoded) => binding.folderPrefix)
)

const orderedHashSet = <Item extends S.Top>(item: Item, order: Order.Order<Item["Encoded"]>) =>
  item.pipe(
    S.toEncoded,
    S.Array,
    S.decodeTo(
      S.HashSet(item),
      SchemaTransformation.transform({
        decode: (members: ReadonlyArray<Item["Encoded"]>) => HashSet.fromIterable(members),
        encode: (members: HashSet.HashSet<Item["Encoded"]>): ReadonlyArray<Item["Encoded"]> =>
          A.sort(A.fromIterable(members), order)
      })
    )
  )

const MailFolderBindings = orderedHashSet(MailFolderBinding, mailFolderOrder).pipe(
  S.annotate({
    ...StoredMatterIdentity.MailFolderBindings,
    description: "A set of mail folder bindings encoded sorted by archive, then folder prefix."
  })
)

const MatterScopeFields = S.Struct({
  matter: LawPractice.MatterId,
  scopeRefs: CanonicalHashSet(ScopeRef).annotateKey({ description: "Capture scope references bound to the matter." }),
  familyKeys: CanonicalHashSet(PracticeKgFamilyKey).annotateKey({
    description: "Practice KG family keys bound to the matter."
  }),
  mailFolders: MailFolderBindings.annotateKey({ description: "Mail folder bindings bound to the matter." })
})

/**
 * Binds the scope keys each walled path carries to one matter; at least one
 * key set is non-empty.
 *
 * **Example** (Bind a scope reference to a matter)
 *
 * ```ts
 * import * as HashSet from "effect/HashSet"
 * import { MatterScope } from "@beep/matters-domain/Access/values/MatterScope.value"
 * import * as LawPractice from "@beep/shared-domain/identity/LawPractice"
 *
 * const scope = MatterScope.make({
 *   matter: LawPractice.MatterId.make(1),
 *   scopeRefs: HashSet.make("matter:a"),
 *   familyKeys: HashSet.empty(),
 *   mailFolders: HashSet.empty(),
 * })
 *
 * console.log(HashSet.size(scope.scopeRefs)) // 1
 * ```
 *
 * @category value-objects
 */
export class MatterScope extends S.Opaque<MatterScope, { readonly brand: unique symbol }>()(
  MatterScopeFields.check(
    S.makeFilter(
      (scope: typeof MatterScopeFields.Type) =>
        HashSet.size(scope.scopeRefs) + HashSet.size(scope.familyKeys) + HashSet.size(scope.mailFolders) > 0,
      {
        ...StoredMatterIdentity.MatterScopeBindsAKey,
        title: "Matter Scope Binds A Key",
        description: "A matter scope binds at least one scope reference, family key or mail folder.",
        message: "Expected at least one scope reference, family key or mail folder binding"
      }
    )
  ).pipe(S.annotate({ ...StoredMatterIdentity.MatterScope, description: "The scope keys bound to one matter." }))
) {}

/**
 * **Example** (Staff a principal on a matter)
 *
 * ```ts
 * import * as HashSet from "effect/HashSet"
 * import { MatterGrant } from "@beep/matters-domain/Access/values/MatterScope.value"
 * import * as LawPractice from "@beep/shared-domain/identity/LawPractice"
 * import * as Shared from "@beep/shared-domain/identity/Shared"
 *
 * const grant = MatterGrant.make({
 *   principal: Shared.UserId.make(7),
 *   matters: HashSet.make(LawPractice.MatterId.make(1)),
 * })
 *
 * console.log(HashSet.size(grant.matters)) // 1
 * ```
 *
 * @category value-objects
 */
export class MatterGrant extends S.Opaque<MatterGrant, { readonly brand: unique symbol }>()(
  S.Struct({
    principal: Shared.UserId,
    matters: orderedHashSet(LawPractice.MatterId, Order.Number).annotateKey({
      description: "Matters the principal is staffed on."
    })
  }).pipe(S.annotate({ ...StoredMatterIdentity.MatterGrant, description: "The matters one principal is staffed on." }))
) {}

/**
 * **Example** (Grant nothing)
 *
 * ```ts
 * import * as HashSet from "effect/HashSet"
 * import { GrantedScopes } from "@beep/matters-domain"
 *
 * const none = GrantedScopes.make({
 *   scopeRefs: HashSet.empty(),
 *   familyKeys: HashSet.empty(),
 *   mailFolders: HashSet.empty(),
 * })
 * console.log(HashSet.size(none.scopeRefs)) // 0
 * ```
 *
 * @category models
 */
export class GrantedScopes extends S.Opaque<GrantedScopes, { readonly brand: unique symbol }>()(
  S.Struct({
    scopeRefs: MatterScope.fields.scopeRefs,
    familyKeys: MatterScope.fields.familyKeys,
    mailFolders: MatterScope.fields.mailFolders
  }).annotate({
    ...StoredMatterIdentity.GrantedScopes,
    description: "Every scope key bound to a matter the principal is staffed on."
  })
) {}
