/**
 * Accounts as entities of their own: one per account a site shows, with or
 * without a party behind it.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Identifier from "@beep/party-domain/Identifier";
import * as Ids from "@beep/party-domain/Ids";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Tuple from "effect/Tuple";
import { CollectionLocator, Platform } from "./locator.ts";
import type { Account as SeenAccount } from "./content.ts";
import type { StorageFailed } from "./storage.ts";

const $I = $SocialMapperId.create("core/account");

const IdentityKind = LiteralKit(["native", "handle"]).pipe(
  $I.annoteSchema("IdentityKind", { description: "What an account is known by: the site's own id, or its handle." })
);

class ByNative extends S.Opaque<ByNative, { readonly brand: unique symbol }>()(
  S.Struct({
    by: S.tag("native"),
    native: Identifier.IdentifierValue.pipe(
      S.annotateKey({ description: "Identifier the site assigned, which survives a rename." })
    ),
    handle: Identifier.NormalizedHandle.pipe(
      S.annotateKey({ description: "Current handle, once a fetch or a payload has shown it." }),
      S.OptionFromOptionalKey,
      S.withConstructorDefault(Effect.succeedNone)
    ),
  }).pipe($I.annoteSchema("ByNative", { description: "An account keyed by the id its site assigned." }))
) {}

declare namespace ByNative {
  export interface Encoded {
    readonly by: "native";
    readonly handle?: string;
    readonly native: string;
  }
}

class ByHandle extends S.Opaque<ByHandle, { readonly brand: unique symbol }>()(
  S.Struct({
    by: S.tag("handle"),
    handle: Identifier.NormalizedHandle.pipe(S.annotateKey({ description: "Handle the account is known by." })),
  }).pipe(
    $I.annoteSchema("ByHandle", {
      description: "An account keyed by its handle, until a fetch shows its id or on a site that exposes none.",
    })
  )
) {}

declare namespace ByHandle {
  export interface Encoded {
    readonly by: "handle";
    readonly handle: string;
  }
}

/**
 * **Details**
 *
 * An account added by URL or handle starts `handle` and becomes `native` on
 * the first fetch that shows its id. On a site that exposes no id it stays
 * `handle`, and a rename there is a new key for the same entity.
 *
 * **Example** (Read the handle of either identity)
 *
 * ```ts import.meta.vitest name="Read the handle of either identity"
 * import { AccountIdentity } from "@/core/account"
 * import * as Identifier from "@beep/party-domain/Identifier"
 * import * as O from "effect/Option"
 *
 * const identity = AccountIdentity.cases.native.make({ native: Identifier.IdentifierValue.make("25025320") })
 * AccountIdentity.guards.native(identity) // => true
 * O.isNone(identity.handle) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const AccountIdentity = IdentityKind.mapMembers(() => Tuple.make(ByNative, ByHandle)).pipe(
  S.toTaggedUnion("by"),
  $I.annoteSchema("AccountIdentity", {
    description: "The key an account is found by and its current handle, discriminated by `by`.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type AccountIdentity = typeof AccountIdentity.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace AccountIdentity {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = ByNative.Encoded | ByHandle.Encoded;
}

/**
 * **Details**
 *
 * `id` is the lab's own and never changes. `platform` and `identity` say
 * which account on which site this is; the handle inside `identity` is an
 * attribute a rename replaces. An account holds no party: a link joins them.
 *
 * **Example** (Rename an account the site keys by id)
 *
 * ```ts import.meta.vitest name="Rename an account the site keys by id"
 * import { Account, AccountIdentity } from "@/core/account"
 * import * as Identifier from "@beep/party-domain/Identifier"
 * import * as Ids from "@beep/party-domain/Ids"
 * import * as O from "effect/Option"
 *
 * const account = Account.make({
 *   id: Ids.AccountId.make("party-acct:1"),
 *   platform: "instagram",
 *   identity: AccountIdentity.cases.native.make({
 *     native: Identifier.IdentifierValue.make("25025320"),
 *     handle: O.some(Identifier.NormalizedHandle.make("before")),
 *   }),
 * })
 * const renamed = Account.rename(account, Identifier.NormalizedHandle.make("after"))
 * Account.handle(renamed) // => O.some("after")
 * Account.native(renamed) // => O.some("25025320")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Account extends S.Opaque<Account, { readonly brand: unique symbol }>()(
  S.Struct({
    id: Ids.AccountId,
    platform: Platform,
    identity: AccountIdentity,
    displayName: S.NonEmptyString.pipe(
      S.annotateKey({ description: "Name the account shows beside its handle." }),
      S.OptionFromOptionalKey,
      S.withConstructorDefault(Effect.succeedNone)
    ),
  }).pipe($I.annoteSchema("Account", { description: "One account on one site, as the lab keeps it." }))
) {
  static readonly handle = ({ identity }: Account): O.Option<Identifier.NormalizedHandle> =>
    AccountIdentity.match(identity, {
      native: ({ handle }) => handle,
      handle: ({ handle }) => O.some(handle),
    });

  static readonly native = ({ identity }: Account): O.Option<Identifier.IdentifierValue> =>
    AccountIdentity.match(identity, {
      native: ({ native }) => O.some(native),
      handle: () => O.none(),
    });

  static readonly rename = (account: Account, handle: Identifier.NormalizedHandle): Account =>
    Account.make({
      id: account.id,
      platform: account.platform,
      displayName: account.displayName,
      identity: AccountIdentity.match(account.identity, {
        native: ({ native }) => AccountIdentity.cases.native.make({ native, handle: O.some(handle) }),
        handle: () => AccountIdentity.cases.handle.make({ handle }),
      }),
    });
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace Account {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly displayName?: string;
    readonly id: string;
    readonly identity: AccountIdentity.Encoded;
    readonly platform: Platform.Encoded;
  }
}

const QueryKind = LiteralKit(["url", "handle"]).pipe(
  $I.annoteSchema("QueryKind", { description: "Whether an account is asked for by a URL or by a handle." })
);

/**
 * @category models
 * @since 0.0.0
 */
export class ByUrl extends S.Opaque<ByUrl, { readonly brand: unique symbol }>()(
  S.Struct({ by: S.tag("url"), locator: CollectionLocator }).pipe(
    $I.annoteSchema("ByUrl", { description: "An account asked for by the URL of one of its listings." })
  )
) {}

export declare namespace ByUrl {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly by: "url";
    readonly locator: typeof CollectionLocator.Encoded;
  }
}

/**
 * @category models
 * @since 0.0.0
 */
export class ByPlatformHandle extends S.Opaque<ByPlatformHandle, { readonly brand: unique symbol }>()(
  S.Struct({ by: S.tag("handle"), platform: Platform, handle: Identifier.NormalizedHandle }).pipe(
    $I.annoteSchema("ByPlatformHandle", { description: "An account asked for by its handle on one site." })
  )
) {}

export declare namespace ByPlatformHandle {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly by: "handle";
    readonly handle: string;
    readonly platform: Platform.Encoded;
  }
}

/**
 * **Example** (Ask for an account by handle)
 *
 * ```ts import.meta.vitest name="Ask for an account by handle"
 * import { AccountQuery } from "@/core/account"
 * import * as Identifier from "@beep/party-domain/Identifier"
 *
 * const query = AccountQuery.cases.handle.make({
 *   platform: "instagram",
 *   handle: Identifier.NormalizedHandle.make("example"),
 * })
 * AccountQuery.guards.url(query) // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const AccountQuery = QueryKind.mapMembers(() => Tuple.make(ByUrl, ByPlatformHandle)).pipe(
  S.toTaggedUnion("by"),
  $I.annoteSchema("AccountQuery", { description: "What the operator typed to add an account, discriminated by `by`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type AccountQuery = typeof AccountQuery.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace AccountQuery {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = ByUrl.Encoded | ByPlatformHandle.Encoded;
}

/**
 * **Example** (Report an account that is not held)
 *
 * ```ts import.meta.vitest name="Report an account that is not held"
 * import { AccountNotFound } from "@/core/account"
 * import * as Ids from "@beep/party-domain/Ids"
 *
 * const error = AccountNotFound.make({ account: Ids.AccountId.make("party-acct:1") })
 * error._tag // => "AccountNotFound"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class AccountNotFound extends S.TaggedError<AccountNotFound, { readonly brand: unique symbol }>(
  $I`AccountNotFound`
)(
  "AccountNotFound",
  { account: Ids.AccountId },
  $I.annoteError<AccountNotFound>("AccountNotFound", { description: "No account with this id is held." })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace AccountNotFound {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "AccountNotFound";
    readonly account: string;
  }
}

/**
 * **Details**
 *
 * A URL that names no account, such as an Instagram highlight, or a payload
 * whose id or handle does not normalise, ends here.
 *
 * **Example** (Explain why an account could not be resolved)
 *
 * ```ts import.meta.vitest name="Explain why an account could not be resolved"
 * import { AccountUnresolved } from "@/core/account"
 *
 * const error = AccountUnresolved.make({ platform: "instagram", detail: "a highlight names no account" })
 * error.detail // => "a highlight names no account"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class AccountUnresolved extends S.TaggedError<AccountUnresolved, { readonly brand: unique symbol }>(
  $I`AccountUnresolved`
)(
  "AccountUnresolved",
  { platform: Platform, detail: S.String },
  $I.annoteError<AccountUnresolved>("AccountUnresolved", {
    description: "The input names no account the lab can key.",
  })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace AccountUnresolved {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "AccountUnresolved";
    readonly detail: string;
    readonly platform: Platform.Encoded;
  }
}

/**
 * **Details**
 *
 * An account known only by its handle carries no evidence that it is the
 * account another one already holds that handle for, so renaming it onto that
 * handle is refused rather than folding the two together. An account keyed by
 * the site's own id may take the handle, since the id shows which account it
 * is.
 *
 * **Example** (Refuse a rename onto a handle another account holds)
 *
 * ```ts import.meta.vitest name="Refuse a rename onto a handle another account holds"
 * import { HandleTaken } from "@/core/account"
 * import * as Identifier from "@beep/party-domain/Identifier"
 * import * as Ids from "@beep/party-domain/Ids"
 *
 * const error = HandleTaken.make({
 *   account: Ids.AccountId.make("party-acct:tiktok:1"),
 *   handle: Identifier.NormalizedHandle.make("taken"),
 *   holder: Ids.AccountId.make("party-acct:tiktok:2"),
 * })
 * error.holder // => "party-acct:tiktok:2"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class HandleTaken extends S.TaggedError<HandleTaken, { readonly brand: unique symbol }>($I`HandleTaken`)(
  "HandleTaken",
  { account: Ids.AccountId, handle: Identifier.NormalizedHandle, holder: Ids.AccountId },
  $I.annoteError<HandleTaken>("HandleTaken", {
    description: "An account known only by its handle cannot be renamed onto a handle another account holds.",
  })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace HandleTaken {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "HandleTaken";
    readonly account: string;
    readonly handle: string;
    readonly holder: string;
  }
}

/**
 * **Details**
 *
 * `observe` is how fetched data reaches the store: every author, tag,
 * mention and co-author a reader decodes is upserted here, with no party.
 * An observation carrying an id upgrades an account held by the same handle
 * to `native`, and carries its newer handle and display name. `resolve` finds
 * or adds the account the operator asked for, keyed by handle until a fetch
 * shows its id. An account folded into another one leaves its id behind as an
 * alias, so `get` and `recordHandleChange` given that id reach the account
 * that absorbed it; ids are never handed out twice.
 *
 * **Example** (Record a handle change)
 *
 * ```ts import.meta.vitest name="Record a handle change"
 * import { Accounts } from "@/core/account"
 * import * as Identifier from "@beep/party-domain/Identifier"
 * import * as Ids from "@beep/party-domain/Ids"
 * import * as Effect from "effect/Effect"
 *
 * const renamed = Effect.gen(function* () {
 *   const accounts = yield* Accounts
 *   return yield* accounts.recordHandleChange(Ids.AccountId.make("party-acct:1"), Identifier.NormalizedHandle.make("after"))
 * })
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class Accounts extends Context.Service<
  Accounts,
  {
    readonly observe: (
      platform: Platform,
      seen: SeenAccount
    ) => Effect.Effect<Account, AccountUnresolved | StorageFailed>;
    readonly resolve: (query: AccountQuery) => Effect.Effect<Account, AccountUnresolved | StorageFailed>;
    readonly get: (account: Ids.AccountId) => Effect.Effect<Account, AccountNotFound | StorageFailed>;
    readonly recordHandleChange: (
      account: Ids.AccountId,
      handle: Identifier.NormalizedHandle
    ) => Effect.Effect<Account, AccountNotFound | HandleTaken | StorageFailed>;
  }
>()($I`Accounts`) {}
