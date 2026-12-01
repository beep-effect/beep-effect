/**
 * Links between a party and its accounts, and why each link exists.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Ids from "@beep/party-domain/Ids";
import { LiteralKit } from "@beep/schema/LiteralKit";
import { PartyId } from "@beep/shared-domain/identity/Party";
import * as Context from "effect/Context";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Tuple from "effect/Tuple";
import { Account } from "./account.ts";
import type * as DateTime from "effect/DateTime";
import type * as Effect from "effect/Effect";
import type { AccountNotFound } from "./account.ts";
import type { PartyNotFound } from "./party.ts";
import type { StorageFailed } from "./storage.ts";

const $I = $SocialMapperId.create("core/link");

const StandingKind = LiteralKit(["proposed", "confirmed", "dismissed"]).pipe(
  $I.annoteSchema("StandingKind", {
    description: "Where a suggestion stands: awaiting the operator, kept, or turned down.",
  })
);

class Proposed extends S.Opaque<Proposed, { readonly brand: unique symbol }>()(
  S.Struct({ standing: S.tag("proposed") }).pipe(
    $I.annoteSchema("Proposed", { description: "The operator has not answered the suggestion." })
  )
) {}

declare namespace Proposed {
  export interface Encoded {
    readonly standing: "proposed";
  }
}

class Confirmed extends S.Opaque<Confirmed, { readonly brand: unique symbol }>()(
  S.Struct({
    standing: S.tag("confirmed"),
    at: S.DateTimeUtcFromMillis.pipe(S.annotateKey({ description: "Instant the operator kept the suggestion." })),
  }).pipe($I.annoteSchema("Confirmed", { description: "The operator kept the suggestion." }))
) {}

declare namespace Confirmed {
  export interface Encoded {
    readonly at: number;
    readonly standing: "confirmed";
  }
}

class Dismissed extends S.Opaque<Dismissed, { readonly brand: unique symbol }>()(
  S.Struct({
    standing: S.tag("dismissed"),
    at: S.DateTimeUtcFromMillis.pipe(
      S.annotateKey({ description: "Instant the operator turned the suggestion down." })
    ),
  }).pipe(
    $I.annoteSchema("Dismissed", {
      description: "The operator turned the suggestion down; it is kept so it is not suggested again.",
    })
  )
) {}

declare namespace Dismissed {
  export interface Encoded {
    readonly at: number;
    readonly standing: "dismissed";
  }
}

/**
 * **Example** (Await the operator's answer)
 *
 * ```ts import.meta.vitest name="Await the operator's answer"
 * import { SuggestionStanding } from "@/core/link"
 *
 * SuggestionStanding.guards.proposed(SuggestionStanding.cases.proposed.make({})) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const SuggestionStanding = StandingKind.mapMembers(() => Tuple.make(Proposed, Confirmed, Dismissed)).pipe(
  S.toTaggedUnion("standing"),
  $I.annoteSchema("SuggestionStanding", { description: "The operator's answer to a suggested link." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type SuggestionStanding = typeof SuggestionStanding.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace SuggestionStanding {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = Proposed.Encoded | Confirmed.Encoded | Dismissed.Encoded;
}

/**
 * **Example** (Point at the bio link a suggestion came from)
 *
 * ```ts import.meta.vitest name="Point at the bio link a suggestion came from"
 * import { OutboundLink } from "@/core/link"
 * import * as O from "effect/Option"
 * import * as S from "effect/Schema"
 *
 * const from = S.decodeUnknownOption(OutboundLink)({ account: "party-acct:1", url: "https://x.com/example" })
 * O.map(from, ({ url }) => url.hostname) // => O.some("x.com")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class OutboundLink extends S.Opaque<OutboundLink, { readonly brand: unique symbol }>()(
  S.Struct({
    account: Ids.AccountId.pipe(S.annotateKey({ description: "Account whose profile carries the link." })),
    url: S.URLFromString.pipe(S.annotateKey({ description: "The URL the profile points to." })),
  }).pipe(
    $I.annoteSchema("OutboundLink", { description: "A link one account's profile points at another account with." })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace OutboundLink {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly account: string;
    readonly url: string;
  }
}

const BasisKind = LiteralKit(["declared", "suggested"]).pipe(
  $I.annoteSchema("BasisKind", { description: "Whether the operator made a link or the app suggested it." })
);

class Declared extends S.Opaque<Declared, { readonly brand: unique symbol }>()(
  S.Struct({
    basis: S.tag("declared"),
    at: S.DateTimeUtcFromMillis.pipe(S.annotateKey({ description: "Instant the operator made the link." })),
  }).pipe($I.annoteSchema("Declared", { description: "The operator made the link, so it stands confirmed." }))
) {}

declare namespace Declared {
  export interface Encoded {
    readonly at: number;
    readonly basis: "declared";
  }
}

class Suggested extends S.Opaque<Suggested, { readonly brand: unique symbol }>()(
  S.Struct({
    basis: S.tag("suggested"),
    from: OutboundLink,
    at: S.DateTimeUtcFromMillis.pipe(S.annotateKey({ description: "Instant the app made the suggestion." })),
    standing: SuggestionStanding,
  }).pipe($I.annoteSchema("Suggested", { description: "The app suggested the link from what a profile points to." }))
) {}

declare namespace Suggested {
  export interface Encoded {
    readonly at: number;
    readonly basis: "suggested";
    readonly from: OutboundLink.Encoded;
    readonly standing: SuggestionStanding.Encoded;
  }
}

/**
 * **Details**
 *
 * A declared link has no standing: the operator made it, so it is
 * confirmed. Only a suggestion asks the operator a question.
 *
 * **Example** (Tell a declared link from a suggestion)
 *
 * ```ts import.meta.vitest name="Tell a declared link from a suggestion"
 * import { LinkBasis } from "@/core/link"
 * import * as DateTime from "effect/DateTime"
 *
 * const basis = LinkBasis.cases.declared.make({ at: DateTime.makeUnsafe(0) })
 * LinkBasis.guards.suggested(basis) // => false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const LinkBasis = BasisKind.mapMembers(() => Tuple.make(Declared, Suggested)).pipe(
  S.toTaggedUnion("basis"),
  $I.annoteSchema("LinkBasis", { description: "Why a party and an account are linked, discriminated by `basis`." })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type LinkBasis = typeof LinkBasis.Type;

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace LinkBasis {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = Declared.Encoded | Suggested.Encoded;
}

const answered = (link: AccountLink, standing: SuggestionStanding): O.Option<AccountLink> =>
  pipe(
    O.liftPredicate(link.basis, LinkBasis.guards.suggested),
    O.filter(({ standing: current }) => SuggestionStanding.guards.proposed(current)),
    O.map(({ from, at }) =>
      AccountLink.make({
        party: link.party,
        account: link.account,
        basis: LinkBasis.cases.suggested.make({ from, at, standing }),
      })
    )
  );

/**
 * **Details**
 *
 * One link per party and account. On promotion to the party slice a confirmed
 * link maps onto an `AccountControl` assertion.
 *
 * **Example** (Confirm a proposed suggestion)
 *
 * ```ts import.meta.vitest name="Confirm a proposed suggestion"
 * import { AccountLink, LinkBasis, OutboundLink, SuggestionStanding } from "@/core/link"
 * import * as Ids from "@beep/party-domain/Ids"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as DateTime from "effect/DateTime"
 * import * as O from "effect/Option"
 *
 * const link = AccountLink.make({
 *   party: PartyId.make(1),
 *   account: Ids.AccountId.make("party-acct:2"),
 *   basis: LinkBasis.cases.suggested.make({
 *     from: OutboundLink.make({ account: Ids.AccountId.make("party-acct:1"), url: new URL("https://x.com/example") }),
 *     at: DateTime.makeUnsafe(0),
 *     standing: SuggestionStanding.cases.proposed.make({}),
 *   }),
 * })
 * O.map(AccountLink.confirm(link, DateTime.makeUnsafe(1)), AccountLink.confirmed) // => O.some(true)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AccountLink extends S.Opaque<AccountLink, { readonly brand: unique symbol }>()(
  S.Struct({
    party: PartyId,
    account: Ids.AccountId,
    basis: LinkBasis,
  }).pipe($I.annoteSchema("AccountLink", { description: "A party joined to one of its accounts." }))
) {
  static readonly confirmed = ({ basis }: AccountLink): boolean =>
    LinkBasis.match(basis, {
      declared: () => true,
      suggested: ({ standing }) => SuggestionStanding.guards.confirmed(standing),
    });

  static readonly proposed = ({ basis }: AccountLink): boolean =>
    LinkBasis.match(basis, {
      declared: () => false,
      suggested: ({ standing }) => SuggestionStanding.guards.proposed(standing),
    });

  static readonly confirm = (link: AccountLink, at: DateTime.Utc): O.Option<AccountLink> =>
    answered(link, SuggestionStanding.cases.confirmed.make({ at }));

  static readonly dismiss = (link: AccountLink, at: DateTime.Utc): O.Option<AccountLink> =>
    answered(link, SuggestionStanding.cases.dismissed.make({ at }));
}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace AccountLink {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly account: string;
    readonly basis: LinkBasis.Encoded;
    readonly party: number;
  }
}

/**
 * **Details**
 *
 * When an account known only by its handle is folded into the account that
 * takes that handle, and each was confirmed for a different party, the
 * survivor's link stands and the absorbed account's claim is kept here
 * instead of being dropped, for the operator to settle.
 *
 * **Example** (Read whose claim a fold displaced)
 *
 * ```ts import.meta.vitest name="Read whose claim a fold displaced"
 * import { DisplacedLink, LinkBasis } from "@/core/link"
 * import * as Ids from "@beep/party-domain/Ids"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as DateTime from "effect/DateTime"
 *
 * const displaced = DisplacedLink.make({
 *   party: PartyId.make(2),
 *   account: Ids.AccountId.make("party-acct:instagram:1"),
 *   absorbed: Ids.AccountId.make("party-acct:instagram:2"),
 *   basis: LinkBasis.cases.declared.make({ at: DateTime.makeUnsafe(0) }),
 *   at: DateTime.makeUnsafe(1),
 * })
 * displaced.absorbed // => "party-acct:instagram:2"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DisplacedLink extends S.Opaque<DisplacedLink, { readonly brand: unique symbol }>()(
  S.Struct({
    party: PartyId,
    account: Ids.AccountId.pipe(S.annotateKey({ description: "Account that survived the fold and is claimed." })),
    absorbed: Ids.AccountId.pipe(S.annotateKey({ description: "Account the claim was made on before the fold." })),
    basis: LinkBasis.pipe(S.annotateKey({ description: "Why the displaced link existed." })),
    at: S.DateTimeUtcFromMillis.pipe(S.annotateKey({ description: "Instant the fold displaced the claim." })),
  }).pipe(
    $I.annoteSchema("DisplacedLink", {
      description: "A confirmed link a fold could not keep because the survivor is confirmed for another party.",
    })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace DisplacedLink {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly absorbed: string;
    readonly account: string;
    readonly at: number;
    readonly basis: LinkBasis.Encoded;
    readonly party: number;
  }
}

/**
 * **Details**
 *
 * One row of a party's links as the window lists it: the link with its basis
 * and the account it names, so a suggestion can be answered and a declared
 * link removed without a second read per account.
 *
 * **Example** (Pair a declared link with its account)
 *
 * ```ts import.meta.vitest name="Pair a declared link with its account"
 * import { Account, AccountIdentity } from "@/core/account"
 * import { AccountLink, LinkBasis, LinkedAccount } from "@/core/link"
 * import * as Identifier from "@beep/party-domain/Identifier"
 * import * as Ids from "@beep/party-domain/Ids"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as DateTime from "effect/DateTime"
 *
 * const id = Ids.AccountId.make("party-acct:instagram:1")
 * const linked = LinkedAccount.make({
 *   link: AccountLink.make({
 *     party: PartyId.make(1),
 *     account: id,
 *     basis: LinkBasis.cases.declared.make({ at: DateTime.makeUnsafe(0) }),
 *   }),
 *   account: Account.make({
 *     id,
 *     platform: "instagram",
 *     identity: AccountIdentity.cases.handle.make({ handle: Identifier.NormalizedHandle.make("dana") }),
 *   }),
 * })
 * AccountLink.confirmed(linked.link) // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class LinkedAccount extends S.Opaque<LinkedAccount, { readonly brand: unique symbol }>()(
  S.Struct({
    link: AccountLink,
    account: Account,
  }).pipe(
    $I.annoteSchema("LinkedAccount", {
      description:
        "One link of a party, with why it exists and how it was answered, together with the account it names.",
    })
  )
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace LinkedAccount {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly account: Account.Encoded;
    readonly link: AccountLink.Encoded;
  }
}

/**
 * **Example** (Report a link that does not exist)
 *
 * ```ts import.meta.vitest name="Report a link that does not exist"
 * import { LinkNotFound } from "@/core/link"
 * import * as Ids from "@beep/party-domain/Ids"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * LinkNotFound.make({ party: PartyId.make(1), account: Ids.AccountId.make("party-acct:2") })._tag // => "LinkNotFound"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class LinkNotFound extends S.TaggedError<LinkNotFound, { readonly brand: unique symbol }>($I`LinkNotFound`)(
  "LinkNotFound",
  { party: PartyId, account: Ids.AccountId },
  $I.annoteError<LinkNotFound>("LinkNotFound", { description: "The party and the account are not linked." })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace LinkNotFound {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "LinkNotFound";
    readonly account: string;
    readonly party: number;
  }
}

/**
 * **Example** (Refuse to confirm a link that is not a pending suggestion)
 *
 * ```ts import.meta.vitest name="Refuse to confirm a link that is not a pending suggestion"
 * import { LinkSettled } from "@/core/link"
 * import * as Ids from "@beep/party-domain/Ids"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * LinkSettled.make({ party: PartyId.make(1), account: Ids.AccountId.make("party-acct:2") })._tag // => "LinkSettled"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class LinkSettled extends S.TaggedError<LinkSettled, { readonly brand: unique symbol }>($I`LinkSettled`)(
  "LinkSettled",
  { party: PartyId, account: Ids.AccountId },
  $I.annoteError<LinkSettled>("LinkSettled", {
    description: "Only a proposed suggestion can be confirmed or dismissed, and this link is not one.",
  })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace LinkSettled {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "LinkSettled";
    readonly account: string;
    readonly party: number;
  }
}

/**
 * **Details**
 *
 * An account belongs to at most one party at a time. Unlink it first to move
 * it to another.
 *
 * **Example** (Refuse an account another party holds)
 *
 * ```ts import.meta.vitest name="Refuse an account another party holds"
 * import { AccountClaimed } from "@/core/link"
 * import * as Ids from "@beep/party-domain/Ids"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 *
 * const error = AccountClaimed.make({ account: Ids.AccountId.make("party-acct:2"), holder: PartyId.make(3) })
 * error.holder // => PartyId.make(3)
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class AccountClaimed extends S.TaggedError<AccountClaimed, { readonly brand: unique symbol }>(
  $I`AccountClaimed`
)(
  "AccountClaimed",
  { account: Ids.AccountId, holder: PartyId },
  $I.annoteError<AccountClaimed>("AccountClaimed", {
    description: "The account is already confirmed as another party's.",
  })
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace AccountClaimed {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly _tag: "AccountClaimed";
    readonly account: string;
    readonly holder: number;
  }
}

/**
 * **Details**
 *
 * `accountsOf` and `partyOf` read confirmed links only: a declared link, or a
 * suggestion the operator kept. `linksOf` reads every link of the party,
 * proposed and dismissed suggestions included, each with its account, in the
 * order the accounts were first seen. A dismissed suggestion stays stored so the
 * app does not suggest it again; `unlink` removes a link of any basis.
 * `displaced` lists the confirmed claims a fold of accounts could not keep
 * on the account. An id an account fold absorbed reaches the account that
 * survived it.
 *
 * **Example** (Declare an account as a party's)
 *
 * ```ts import.meta.vitest name="Declare an account as a party's"
 * import { Links } from "@/core/link"
 * import * as Ids from "@beep/party-domain/Ids"
 * import { PartyId } from "@beep/shared-domain/identity/Party"
 * import * as Effect from "effect/Effect"
 *
 * const declared = Effect.gen(function* () {
 *   const links = yield* Links
 *   return yield* links.declare(PartyId.make(1), Ids.AccountId.make("party-acct:2"))
 * })
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class Links extends Context.Service<
  Links,
  {
    readonly declare: (
      party: PartyId,
      account: Ids.AccountId
    ) => Effect.Effect<AccountLink, PartyNotFound | AccountNotFound | AccountClaimed | StorageFailed>;
    readonly suggest: (
      party: PartyId,
      account: Ids.AccountId,
      from: OutboundLink
    ) => Effect.Effect<AccountLink, PartyNotFound | AccountNotFound | StorageFailed>;
    readonly confirm: (
      party: PartyId,
      account: Ids.AccountId
    ) => Effect.Effect<AccountLink, LinkNotFound | LinkSettled | AccountClaimed | StorageFailed>;
    readonly dismiss: (
      party: PartyId,
      account: Ids.AccountId
    ) => Effect.Effect<AccountLink, LinkNotFound | LinkSettled | StorageFailed>;
    readonly unlink: (party: PartyId, account: Ids.AccountId) => Effect.Effect<void, LinkNotFound | StorageFailed>;
    readonly accountsOf: (party: PartyId) => Effect.Effect<ReadonlyArray<Account>, PartyNotFound | StorageFailed>;
    readonly linksOf: (party: PartyId) => Effect.Effect<ReadonlyArray<LinkedAccount>, PartyNotFound | StorageFailed>;
    readonly partyOf: (account: Ids.AccountId) => Effect.Effect<O.Option<PartyId>, StorageFailed>;
    readonly displaced: (account: Ids.AccountId) => Effect.Effect<ReadonlyArray<DisplacedLink>, StorageFailed>;
  }
>()($I`Links`) {}
