/**
 * Effect service for Microsoft Graph `v1.0` driver calls.
 *
 * **Details**
 *
 * The driver uses raw Graph REST requests through `effect/http`,
 * decodes every JSON payload with `effect/Schema`, and records only technical
 * counts/sizes in spans. It never logs tokens, mail bodies, file bytes, or
 * document content.
 *
 * Two lanes share the verbs. The delegated lane is read-only by scope. The
 * app-only lane adds mailbox writes (calendar events, categories, mail drafts
 * with attachments, and sending a draft); it never uses `/me` routes, and a
 * create or send that may or may not have reached Graph fails as
 * `"ambiguous write"` instead of being replayed.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $M365Id } from "@beep/identity";
import { LiteralKit, URLStr } from "@beep/schema";
import { addDays } from "@beep/schema/LocalDate";
import { getSomesStruct } from "@beep/utils/Option";
import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import { constTrue, dual, flow, pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import * as SchemaGetter from "effect/SchemaGetter";
import * as Str from "effect/String";
import { M365Auth } from "./M365.auth.ts";
import { M365ConfigInput, resolveM365Config } from "./M365.config.ts";
import { M365Error } from "./M365.errors.ts";
import {
  GraphAttachment,
  GraphBodyContentType,
  GraphCategoryColor,
  GraphCollection,
  GraphContact,
  GraphContactFolder,
  GraphContactProperty,
  GraphDrive,
  GraphDriveItem,
  GraphDriveItemVersion,
  GraphEvent,
  GraphEventShowAs,
  GraphListItem,
  GraphMailFolder,
  GraphMessage,
  GraphMessageAuthoredText,
  GraphOutlookCategory,
  GraphSite,
} from "./M365.schemas.ts";
import type { LocalDate } from "@beep/schema/LocalDate";
import type * as HttpClientResponse from "effect/http/HttpClientResponse";
import type { M365AuthShape, M365DelegatedAuthOptions } from "./M365.auth.ts";
import type { M365AppOnlyConfigInput } from "./M365.config.ts";

const PosInt = S.Int.check(S.isGreaterThan(0, { message: "Expected a positive integer" })).annotate({
  title: "PosInt",
  description: "An integer greater than zero.",
});

const decodeM365ConfigInput = S.decodeEffect(M365ConfigInput);

const $I = $M365Id.create("M365.service");

const QueryValue = S.Union([S.Finite, S.String]).pipe(
  $I.annoteSchema("QueryValue", {
    description: "Scalar Microsoft Graph query-parameter value.",
  })
);
type QueryValue = typeof QueryValue.Type;

const QueryParam = S.Tuple([S.String, S.Option(QueryValue)]).pipe(
  $I.annoteSchema("QueryParam", {
    description: "Microsoft Graph query-parameter key paired with its optional scalar value.",
  })
);
type QueryParam = typeof QueryParam.Type;

const decodeScopesCsv = flow(Str.split(","), A.map(Str.trim), A.filter(Str.isNonEmpty));
const encodeScopesCsv = (scopes: ReadonlyArray<string>): string => A.join(scopes, ",");

const M365ScopesFromCsv = S.String.pipe(
  S.decodeTo(M365ConfigInput.fields.scopes, {
    decode: SchemaGetter.transformEffect((value) =>
      S.decodeUnknownEffect(M365ConfigInput.fields.scopes)(decodeScopesCsv(value)).pipe(
        Effect.mapError((error) => error.issue)
      )
    ),
    encode: SchemaGetter.transform(encodeScopesCsv),
  }),
  $I.annoteSchema("M365ScopesFromCsv", {
    description: "Comma-delimited M365 scope environment value decoded to non-empty scope entries.",
  })
);
const decodeM365ScopesFromCsv = S.decodeEffect(M365ScopesFromCsv);

const M365AuthShapeFromSelf = S.declare((u: unknown): u is M365AuthShape => P.isObject(u)).pipe(
  $I.annoteSchema("M365AuthShapeFromSelf", {
    description:
      "In-process delegated Graph token-provider shape carried through the service runtime; never decoded from external input.",
  })
);

const HttpClientFromSelf = S.declare((u: unknown): u is HttpClient.HttpClient => P.isObject(u)).pipe(
  $I.annoteSchema("HttpClientFromSelf", {
    description: "In-process Effect HttpClient carried through the service runtime; never decoded from external input.",
  })
);

const M365Lane = LiteralKit(["delegated", "app-only"]).pipe(
  $I.annoteSchema("M365Lane", {
    description: "Token lane a Microsoft 365 service instance runs on.",
  })
);

class M365ServiceConfig extends S.Opaque<M365ServiceConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    graphBaseUrl: URLStr,
    lane: M365Lane,
    maxRetries: S.Natural,
  }).pipe(
    $I.annoteSchema("M365ServiceConfig", {
      description: "Lane-independent settings the Microsoft Graph request executor needs.",
    })
  )
) {}

class M365Runtime extends S.Opaque<M365Runtime, { readonly brand: unique symbol }>()(
  S.Struct({
    auth: M365AuthShapeFromSelf,
    client: HttpClientFromSelf,
    config: M365ServiceConfig,
  }).pipe(
    $I.annoteSchema("M365Runtime", {
      description: "In-process Microsoft Graph service runtime: token provider, HTTP client, and resolved config.",
    })
  )
) {}

const REQUEST_ACCEPT = "application/json";
const ALL_SITES_SEARCH = "*";
const GRAPH_DRIVE_ITEM_SELECT = "id,name,size,file,folder,@microsoft.graph.downloadUrl";
const DEFAULT_THROTTLE_RETRY_AFTER_SECONDS = 1;
const ENCRYPTED_SKIP_REASON =
  "Graph v1.0 exposes protected/sensitivity-labeled files as encrypted bytes; v1 skips content by protected extension heuristic and never requests tenant-wide decrypt grants.";
const PROTECTED_EXTENSIONS: ReadonlyArray<string> = [
  ".pfile",
  ".pdoc",
  ".pdocx",
  ".ppdf",
  ".pppt",
  ".ppptx",
  ".pxls",
  ".pxlsx",
  ".ptxt",
  ".pjpg",
  ".pjpeg",
  ".ppng",
  ".ptif",
  ".ptiff",
  ".pbmp",
  ".pgif",
];

const isGraphPathSegment = (value: string): boolean =>
  !Str.isEmpty(value) &&
  !Str.includes("/")(value) &&
  !Str.includes("\\")(value) &&
  !Str.includes("..")(value) &&
  !Str.includes("%")(value) &&
  !Str.includes("?")(value) &&
  !Str.includes("#")(value) &&
  !/[\u0000-\u001f\u007f]/u.test(value);

/**
 * A Microsoft Graph id that is safe to put in a URL path.
 *
 * **Details**
 *
 * Every id-bearing request field of the driver uses this schema. A host that
 * takes ids from an untrusted caller can use it for its own input schema, so a
 * bad id fails at that boundary instead of when the request is built.
 *
 * **Example** (Guard a Graph id)
 *
 * ```ts
 * import { GraphPathSegment } from "@beep/m365"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(GraphPathSegment)("message-id")) // true
 * console.log(S.is(GraphPathSegment)("../messages")) // false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const GraphPathSegment = S.String.check(
  S.makeFilter(
    isGraphPathSegment,
    $I.annote("GraphPathSegment", {
      title: "Graph path segment",
      description: "A Microsoft Graph path identifier that cannot traverse or inject URL path segments.",
      message:
        "Graph path identifiers must be non-empty and must not contain URL delimiters, controls, '..', or percent-encoded input.",
    })
  )
).pipe(
  $I.annoteSchema("GraphPathSegment", {
    description: "Microsoft Graph path identifier safe for URL path interpolation, excluding pre-encoded segments.",
  })
);

/**
 * **Example** (Type a Graph id)
 *
 * ```ts
 * import type { GraphPathSegment } from "@beep/m365"
 *
 * const length = (id: GraphPathSegment) => id.length
 * console.log(length)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type GraphPathSegment = typeof GraphPathSegment.Type;

/**
 * **Example** (Make empty drive collection)
 *
 * ```ts
 * import { M365DriveCollection } from "@beep/m365"
 *
 * const collection = M365DriveCollection.make({ value: [] })
 * console.log(collection.value.length)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const M365DriveCollection = GraphCollection(GraphDrive).pipe(
  $I.annoteSchema("M365DriveCollection", {
    description: "Decoded Microsoft Graph drive collection envelope.",
  })
);

/**
 * **Example** (Count collection value length)
 *
 * ```ts
 * import type { M365DriveCollection } from "@beep/m365"
 *
 * const count = (collection: M365DriveCollection) => collection.value.length
 * console.log(count)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type M365DriveCollection = typeof M365DriveCollection.Type;

/**
 * **Example** (Make empty site collection)
 *
 * ```ts
 * import { M365SiteCollection } from "@beep/m365"
 *
 * const collection = M365SiteCollection.make({ value: [] })
 * console.log(collection.value.length)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const M365SiteCollection = GraphCollection(GraphSite).pipe(
  $I.annoteSchema("M365SiteCollection", {
    description: "Decoded Microsoft Graph site collection envelope.",
  })
);

/**
 * **Example** (Count site collection length)
 *
 * ```ts
 * import type { M365SiteCollection } from "@beep/m365"
 *
 * const count = (collection: M365SiteCollection) => collection.value.length
 * console.log(count)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type M365SiteCollection = typeof M365SiteCollection.Type;

/**
 * **Example** (Make empty item collection)
 *
 * ```ts
 * import { M365DriveItemCollection } from "@beep/m365"
 *
 * const collection = M365DriveItemCollection.make({ value: [] })
 * console.log(collection.value.length)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const M365DriveItemCollection = GraphCollection(GraphDriveItem).pipe(
  $I.annoteSchema("M365DriveItemCollection", {
    description: "Decoded Microsoft Graph driveItem collection or delta envelope.",
  })
);

/**
 * **Example** (Count drive item length)
 *
 * ```ts
 * import type { M365DriveItemCollection } from "@beep/m365"
 *
 * const count = (collection: M365DriveItemCollection) => collection.value.length
 * console.log(count)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type M365DriveItemCollection = typeof M365DriveItemCollection.Type;

/**
 * **Example** (Make empty version collection)
 *
 * ```ts
 * import { M365DriveItemVersionCollection } from "@beep/m365"
 *
 * const collection = M365DriveItemVersionCollection.make({ value: [] })
 * console.log(collection.value.length)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const M365DriveItemVersionCollection = GraphCollection(GraphDriveItemVersion).pipe(
  $I.annoteSchema("M365DriveItemVersionCollection", {
    description: "Decoded Microsoft Graph driveItem version collection envelope.",
  })
);

/**
 * **Example** (Count version collection length)
 *
 * ```ts
 * import type { M365DriveItemVersionCollection } from "@beep/m365"
 *
 * const count = (collection: M365DriveItemVersionCollection) => collection.value.length
 * console.log(count)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type M365DriveItemVersionCollection = typeof M365DriveItemVersionCollection.Type;

/**
 * **Example** (Make empty message collection)
 *
 * ```ts
 * import { M365MessageCollection } from "@beep/m365"
 *
 * const collection = M365MessageCollection.make({ value: [] })
 * console.log(collection.value.length)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const M365MessageCollection = GraphCollection(GraphMessage).pipe(
  $I.annoteSchema("M365MessageCollection", {
    description: "Decoded Microsoft Graph mail message collection envelope.",
  })
);

/**
 * **Example** (Count message collection length)
 *
 * ```ts
 * import type { M365MessageCollection } from "@beep/m365"
 *
 * const count = (collection: M365MessageCollection) => collection.value.length
 * console.log(count)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type M365MessageCollection = typeof M365MessageCollection.Type;

/**
 * **Example** (Make empty event collection)
 *
 * ```ts
 * import { M365EventCollection } from "@beep/m365"
 *
 * const collection = M365EventCollection.make({ value: [] })
 * console.log(collection.value.length)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const M365EventCollection = GraphCollection(GraphEvent).pipe(
  $I.annoteSchema("M365EventCollection", {
    description: "Decoded Microsoft Graph calendar event collection envelope.",
  })
);

/**
 * **Example** (Count event collection length)
 *
 * ```ts
 * import type { M365EventCollection } from "@beep/m365"
 *
 * const count = (collection: M365EventCollection) => collection.value.length
 * console.log(count)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type M365EventCollection = typeof M365EventCollection.Type;

/**
 * **Example** (Request drives for site)
 *
 * ```ts
 * import { M365ListDrivesRequest } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365ListDrivesRequest.make({ siteId: O.some("contoso,site,web") })
 * console.log(request.siteId)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365ListDrivesRequest extends S.Opaque<M365ListDrivesRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    siteId: S.OptionFromOptionalKey(GraphPathSegment).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({
      description: "Optional SharePoint composite site id; omitted to list the signed-in user's drives.",
    }),
  }).pipe(
    $I.annoteSchema("M365ListDrivesRequest", {
      description: "Request for listing drives visible to the signed-in user or a specific site.",
    })
  )
) {}

/**
 * **Example** (Search sites by keyword)
 *
 * ```ts
 * import { M365ListSitesRequest } from "@beep/m365"
 *
 * const request = M365ListSitesRequest.make({ search: "legal" })
 * console.log(request.search)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365ListSitesRequest extends S.Opaque<M365ListSitesRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    search: S.String.pipe(
      S.withConstructorDefault(Effect.succeed(ALL_SITES_SEARCH)),
      S.annotateKey({
        description: "Optional search text; defaults to `*` because Graph v1.0 site listing is search-based.",
      }),
      S.withDecodingDefaultTypeKey(Effect.succeed(ALL_SITES_SEARCH))
    ),
  }).pipe(
    $I.annoteSchema("M365ListSitesRequest", {
      description: "Request for searching SharePoint sites.",
    })
  )
) {}

/**
 * **Example** (Get site by id)
 *
 * ```ts
 * import { M365GetSiteRequest } from "@beep/m365"
 *
 * const request = M365GetSiteRequest.make({ siteId: "contoso,site,web" })
 * console.log(request.siteId)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365GetSiteRequest extends S.Opaque<M365GetSiteRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    siteId: GraphPathSegment.annotateKey({ description: "SharePoint composite site id." }),
  }).pipe(
    $I.annoteSchema("M365GetSiteRequest", {
      description: "Request for reading one SharePoint site by id.",
    })
  )
) {}

/**
 * **Example** (Delta request by drive id)
 *
 * ```ts
 * import { M365DeltaDriveItemsRequest } from "@beep/m365"
 *
 * const request = M365DeltaDriveItemsRequest.make({ driveId: "drive-id" })
 * console.log(request.driveId)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365DeltaDriveItemsRequest extends S.Opaque<
  M365DeltaDriveItemsRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    deltaLink: S.OptionFromOptionalKey(S.String).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({
      description: "Optional Graph-provided delta continuation URL; must target the configured Graph v1.0 origin.",
    }),
    driveId: GraphPathSegment.annotateKey({
      description: "Drive id whose root delta feed is read when deltaLink is absent.",
    }),
  }).pipe(
    $I.annoteSchema("M365DeltaDriveItemsRequest", {
      description: "Request for drive item delta enumeration.",
    })
  )
) {}

/**
 * **Example** (Download content request)
 *
 * ```ts
 * import { M365DownloadDriveItemContentRequest } from "@beep/m365"
 *
 * const request = M365DownloadDriveItemContentRequest.make({ driveId: "drive-id", itemId: "item-id" })
 * console.log(request.itemId)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365DownloadDriveItemContentRequest extends S.Opaque<
  M365DownloadDriveItemContentRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    driveId: GraphPathSegment.annotateKey({ description: "Drive id containing the item." }),
    itemId: GraphPathSegment.annotateKey({ description: "Drive item id whose content should be downloaded." }),
  }).pipe(
    $I.annoteSchema("M365DownloadDriveItemContentRequest", {
      description: "Request for downloading a drive item's content.",
    })
  )
) {}

/**
 * **Example** (Get expanded list item)
 *
 * ```ts
 * import { M365GetListItemRequest } from "@beep/m365"
 *
 * const request = M365GetListItemRequest.make({ itemId: "7", listId: "list-id", siteId: "site-id" })
 * console.log(request.itemId)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365GetListItemRequest extends S.Opaque<M365GetListItemRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    itemId: GraphPathSegment.annotateKey({ description: "List item id." }),
    listId: GraphPathSegment.annotateKey({ description: "SharePoint list id." }),
    siteId: GraphPathSegment.annotateKey({ description: "SharePoint composite site id." }),
  }).pipe(
    $I.annoteSchema("M365GetListItemRequest", {
      description: "Request for reading a SharePoint list item with expanded fields.",
    })
  )
) {}

/**
 * **Example** (List item versions request)
 *
 * ```ts
 * import { M365ListDriveItemVersionsRequest } from "@beep/m365"
 *
 * const request = M365ListDriveItemVersionsRequest.make({ driveId: "drive-id", itemId: "item-id" })
 * console.log(request.driveId)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365ListDriveItemVersionsRequest extends S.Opaque<
  M365ListDriveItemVersionsRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    driveId: GraphPathSegment.annotateKey({ description: "Drive id containing the item." }),
    itemId: GraphPathSegment.annotateKey({ description: "Drive item id whose versions should be listed." }),
  }).pipe(
    $I.annoteSchema("M365ListDriveItemVersionsRequest", {
      description: "Request for listing a drive item's immutable versions.",
    })
  )
) {}

/**
 * **Example** (List messages with top)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { M365ListMessagesRequest } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const PosInt = S.Int.check(S.isGreaterThan(0))
 *
 * const request = M365ListMessagesRequest.make({ top: PosInt.makeOption(10) })
 * console.log(request.top)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365ListMessagesRequest extends S.Opaque<M365ListMessagesRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    bodyContentType: S.OptionFromOptionalKey(GraphBodyContentType)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({ description: "Optional body format to ask Graph for (`text` strips HTML)." }),
    filter: S.OptionFromOptionalKey(S.String)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({ description: "Optional Graph OData `$filter` query value." }),
    nextLink: S.OptionFromOptionalKey(S.String).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({
      description:
        "Optional `@odata.nextLink` of the previous page; must target the configured Graph origin. When present, filter, orderby, select and top are ignored.",
    }),
    orderby: S.OptionFromOptionalKey(S.String)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({ description: "Optional Graph OData `$orderby` query value." }),
    select: S.OptionFromOptionalKey(S.String)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({ description: "Optional Graph OData `$select` projection." }),
    top: S.OptionFromOptionalKey(PosInt)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({ description: "Optional Graph `$top` page size." }),
    userId: S.OptionFromOptionalKey(GraphPathSegment).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({
      description: "Optional user id/mailbox; omitted to read the signed-in user's messages.",
    }),
  }).pipe(
    $I.annoteSchema("M365ListMessagesRequest", {
      description: "Request for listing Outlook mail messages.",
    })
  )
) {}

/**
 * **Details**
 *
 * `folder` is a folder id or one of Graph's well-known folder names, such as
 * `inbox`, `sentitems`, `deleteditems` or `junkemail`. A well-known name
 * resolves to the mailbox's own folder whatever its display language.
 *
 * **Example** (Get the Deleted Items folder)
 *
 * ```ts
 * import { M365GetMailFolderRequest } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365GetMailFolderRequest.make({ folder: "deleteditems", userId: O.some("mailbox-id") })
 * console.log(request.folder)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365GetMailFolderRequest extends S.Opaque<M365GetMailFolderRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    folder: GraphPathSegment.annotateKey({ description: "Mail folder id or well-known folder name." }),
    userId: S.OptionFromOptionalKey(GraphPathSegment).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({
      description: "Mailbox user id or address; required on the app-only lane.",
    }),
  }).pipe(
    $I.annoteSchema("M365GetMailFolderRequest", {
      description: "Request for reading one Outlook mail folder by id or well-known name.",
    })
  )
) {}

/**
 * **Details**
 *
 * `select` is passed to `getMessage` as Graph's `$select`, so a caller that
 * needs a few fields does not download the body. `getMessageAuthoredText`
 * always uses its own projection and ignores it.
 *
 * **Example** (Get message by id)
 *
 * ```ts
 * import { M365GetMessageRequest } from "@beep/m365"
 *
 * const request = M365GetMessageRequest.make({ messageId: "message-id" })
 * console.log(request.messageId)
 * ```
 *
 * **Example** (Read only the subject and the link)
 *
 * ```ts
 * import { M365GetMessageRequest } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365GetMessageRequest.make({ messageId: "message-id", select: O.some("subject,webLink") })
 * console.log(request.select) // Some("subject,webLink")
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365GetMessageRequest extends S.Opaque<M365GetMessageRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    bodyContentType: S.OptionFromOptionalKey(GraphBodyContentType)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({ description: "Optional body format to ask Graph for (`text` strips HTML)." }),
    messageId: GraphPathSegment.annotateKey({ description: "Graph message id." }),
    select: S.OptionFromOptionalKey(S.String)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({ description: "Optional Graph OData `$select` projection; `getMessageAuthoredText` ignores it." }),
    userId: S.OptionFromOptionalKey(GraphPathSegment).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({
      description: "Optional user id/mailbox; omitted to read the signed-in user's message.",
    }),
  }).pipe(
    $I.annoteSchema("M365GetMessageRequest", {
      description: "Request for reading one Outlook mail message.",
    })
  )
) {}

/**
 * **Example** (List events with top)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { M365ListEventsRequest } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const PosInt = S.Int.check(S.isGreaterThan(0))
 *
 * const request = M365ListEventsRequest.make({ top: PosInt.makeOption(10) })
 * console.log(request.top)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365ListEventsRequest extends S.Opaque<M365ListEventsRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    top: S.OptionFromOptionalKey(PosInt)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({ description: "Optional Graph `$top` page size." }),
    userId: S.OptionFromOptionalKey(GraphPathSegment).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({
      description: "Optional user id/mailbox; omitted to read the signed-in user's calendar events.",
    }),
  }).pipe(
    $I.annoteSchema("M365ListEventsRequest", {
      description: "Request for listing Outlook calendar events.",
    })
  )
) {}

/**
 * **Example** (Get event by id)
 *
 * ```ts
 * import { M365GetEventRequest } from "@beep/m365"
 *
 * const request = M365GetEventRequest.make({ eventId: "event-id" })
 * console.log(request.eventId)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365GetEventRequest extends S.Opaque<M365GetEventRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    eventId: GraphPathSegment.annotateKey({ description: "Graph event id." }),
    userId: S.OptionFromOptionalKey(GraphPathSegment).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({
      description: "Optional user id/mailbox; omitted to read the signed-in user's calendar event.",
    }),
  }).pipe(
    $I.annoteSchema("M365GetEventRequest", {
      description: "Request for reading one Outlook calendar event.",
    })
  )
) {}

/**
 * **Example** (Make empty category collection)
 *
 * ```ts
 * import { M365OutlookCategoryCollection } from "@beep/m365"
 *
 * const collection = M365OutlookCategoryCollection.make({ value: [] })
 * console.log(collection.value.length)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const M365OutlookCategoryCollection = GraphCollection(GraphOutlookCategory).pipe(
  $I.annoteSchema("M365OutlookCategoryCollection", {
    description: "Decoded Microsoft Graph Outlook master-category collection envelope.",
  })
);

/**
 * **Example** (Count category collection length)
 *
 * ```ts
 * import type { M365OutlookCategoryCollection } from "@beep/m365"
 *
 * const count = (collection: M365OutlookCategoryCollection) => collection.value.length
 * console.log(count)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type M365OutlookCategoryCollection = typeof M365OutlookCategoryCollection.Type;

/**
 * **Example** (Make empty attachment collection)
 *
 * ```ts
 * import { M365AttachmentCollection } from "@beep/m365"
 *
 * const collection = M365AttachmentCollection.make({ value: [] })
 * console.log(collection.value.length)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const M365AttachmentCollection = GraphCollection(GraphAttachment).pipe(
  $I.annoteSchema("M365AttachmentCollection", {
    description: "Decoded Microsoft Graph message-attachment metadata collection envelope.",
  })
);

/**
 * **Example** (Count attachment collection length)
 *
 * ```ts
 * import type { M365AttachmentCollection } from "@beep/m365"
 *
 * const count = (collection: M365AttachmentCollection) => collection.value.length
 * console.log(count)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type M365AttachmentCollection = typeof M365AttachmentCollection.Type;

/**
 * **Details**
 *
 * The key is written to the event twice: as Graph's `transactionId`, which
 * drops a retried create inside Graph's own short window, and as a
 * single-value extended property, which {@link M365FindEventsByIdempotencyKeyRequest}
 * can look up at any later time. The alphabet is restricted so the key can be
 * embedded in an OData filter without escaping.
 *
 * **Example** (Decode an idempotency key)
 *
 * ```ts
 * import { M365IdempotencyKey } from "@beep/m365"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(M365IdempotencyKey)("docket:3f9a1c2b7d")) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const M365IdempotencyKey = S.String.check(
  S.isPattern(/^[A-Za-z0-9._:-]{8,128}$/, {
    message: "Idempotency keys are 8-128 characters of letters, digits, '.', '_', ':' or '-'.",
  })
).pipe(
  $I.annoteSchema("M365IdempotencyKey", {
    description: "Caller-supplied idempotency key stored on a created Outlook event.",
  })
);

/**
 * **Example** (Type an idempotency key)
 *
 * ```ts
 * import type { M365IdempotencyKey } from "@beep/m365"
 *
 * const length = (key: M365IdempotencyKey) => key.length
 * console.log(length)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type M365IdempotencyKey = typeof M365IdempotencyKey.Type;

/**
 * Id of the single-value extended property that carries an event's
 * {@link M365IdempotencyKey}.
 *
 * **Example** (Read the property id)
 *
 * ```ts
 * import { M365_IDEMPOTENCY_KEY_PROPERTY_ID } from "@beep/m365"
 *
 * console.log(M365_IDEMPOTENCY_KEY_PROPERTY_ID)
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const M365_IDEMPOTENCY_KEY_PROPERTY_ID =
  "String {6f1d2c1e-8a4b-4d5e-9c3f-2b7a1e0d4c59} Name BeepIdempotencyKey" as const;

/**
 * **Example** (Make a text body)
 *
 * ```ts
 * import { M365EventBody } from "@beep/m365"
 *
 * const body = M365EventBody.make({ content: "Review the source document.", contentType: "text" })
 * console.log(body.contentType) // "text"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365EventBody extends S.Opaque<M365EventBody, { readonly brand: unique symbol }>()(
  S.Struct({
    content: S.String.annotateKey({ description: "Body content (never logged in spans)." }),
    contentType: GraphBodyContentType.annotateKey({ description: "Body content type." }),
  }).pipe($I.annoteSchema("M365EventBody", { description: "Body written to an Outlook event." }))
) {}

/**
 * **Example** (Make an event date-time)
 *
 * ```ts
 * import { M365EventDateTime } from "@beep/m365"
 *
 * const start = M365EventDateTime.make({ dateTime: "2030-01-15T00:00:00", timeZone: "UTC" })
 * console.log(start.timeZone) // "UTC"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365EventDateTime extends S.Opaque<M365EventDateTime, { readonly brand: unique symbol }>()(
  S.Struct({
    dateTime: S.NonEmptyString.annotateKey({ description: "ISO-8601 local date-time without offset." }),
    timeZone: S.NonEmptyString.annotateKey({ description: "IANA or Windows time-zone name." }),
  }).pipe(
    $I.annoteSchema("M365EventDateTime", { description: "Wall-clock date-time and zone written to an Outlook event." })
  )
) {}

type M365AllDayWindow = { readonly end: M365EventDateTime; readonly start: M365EventDateTime };

/**
 * Start and end of an all-day event on one calendar date.
 *
 * **Details**
 *
 * Graph requires an all-day event to start and end at midnight in the same
 * time zone, with the end on the following day.
 *
 * **Example** (All-day window)
 *
 * ```ts
 * import { m365AllDayWindow } from "@beep/m365"
 * import { LocalDate } from "@beep/schema/LocalDate"
 *
 * const window = m365AllDayWindow(LocalDate.make({ year: 2030, month: 1, day: 31 }), "UTC")
 * console.log(window.end.dateTime) // "2030-02-01T00:00:00"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const m365AllDayWindow: {
  (timeZone: string): (date: LocalDate) => M365AllDayWindow;
  (date: LocalDate, timeZone: string): M365AllDayWindow;
} = dual(
  2,
  (date: LocalDate, timeZone: string): M365AllDayWindow => ({
    end: M365EventDateTime.make({ dateTime: `${addDays(date, 1).toISOString()}T00:00:00`, timeZone }),
    start: M365EventDateTime.make({ dateTime: `${date.toISOString()}T00:00:00`, timeZone }),
  })
);

const patchOpt = <Sch extends S.Top>(schema: Sch, description: string) =>
  S.OptionFromOptionalKey(schema).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({ description });

/**
 * **Example** (Draft an all-day tentative event)
 *
 * ```ts
 * import { m365AllDayWindow, M365EventDraft } from "@beep/m365"
 * import { LocalDate } from "@beep/schema/LocalDate"
 * import * as O from "effect/Option"
 *
 * const draft = M365EventDraft.make({
 *   ...m365AllDayWindow(LocalDate.make({ year: 2030, month: 1, day: 15 }), "UTC"),
 *   categories: ["Docket - unverified"],
 *   isAllDay: true,
 *   showAs: O.some("tentative"),
 *   subject: "Response due"
 * })
 * console.log(draft.isAllDay) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365EventDraft extends S.Opaque<M365EventDraft, { readonly brand: unique symbol }>()(
  S.Struct({
    subject: S.NonEmptyString.annotateKey({ description: "Event subject (never logged in spans)." }),
    start: M365EventDateTime.annotateKey({ description: "Event start." }),
    end: M365EventDateTime.annotateKey({ description: "Event end; the following midnight for an all-day event." }),
    isAllDay: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(false)),
      S.annotateKey({ description: "Whether the event spans whole days." }),
      S.withDecodingDefaultTypeKey(Effect.succeed(false))
    ),
    categories: S.Array(S.NonEmptyString).pipe(
      S.withConstructorDefault(Effect.succeed([])),
      S.annotateKey({ description: "Outlook category display names to apply." }),
      S.withDecodingDefaultTypeKey(Effect.succeed([]))
    ),
    body: patchOpt(M365EventBody, "Event body."),
    isReminderOn: patchOpt(S.Boolean, "Whether a reminder alert is set."),
    reminderMinutesBeforeStart: patchOpt(S.Natural, "Minutes before the start at which the reminder fires."),
    showAs: patchOpt(GraphEventShowAs, "Free/busy status to show."),
  }).pipe($I.annoteSchema("M365EventDraft", { description: "Fields of a new Outlook event." }))
) {}

/**
 * Fields to change on an existing Outlook event; absent fields are left as
 * they are.
 *
 * **Gotchas**
 *
 * `categories` replaces the event's whole category list. Read the event first
 * and keep every category the caller did not add.
 *
 * **Example** (Patch the subject)
 *
 * ```ts
 * import { M365EventPatch } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const patch = M365EventPatch.make({ subject: O.some("Response due (confirmed)") })
 * console.log(O.isSome(patch.subject)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365EventPatch extends S.Opaque<M365EventPatch, { readonly brand: unique symbol }>()(
  S.Struct({
    body: patchOpt(M365EventBody, "Replacement event body."),
    categories: patchOpt(S.Array(S.NonEmptyString), "Replacement for the whole category list."),
    end: patchOpt(M365EventDateTime, "Replacement event end."),
    isAllDay: patchOpt(S.Boolean, "Whether the event spans whole days."),
    isReminderOn: patchOpt(S.Boolean, "Whether a reminder alert is set."),
    reminderMinutesBeforeStart: patchOpt(S.Natural, "Minutes before the start at which the reminder fires."),
    showAs: patchOpt(GraphEventShowAs, "Free/busy status to show."),
    start: patchOpt(M365EventDateTime, "Replacement event start."),
    subject: patchOpt(S.NonEmptyString, "Replacement event subject."),
  }).pipe($I.annoteSchema("M365EventPatch", { description: "Fields to change on an existing Outlook event." }))
) {}

const mailboxUserId = (description: string) =>
  S.OptionFromOptionalKey(GraphPathSegment).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({
    description,
  });

/**
 * **Details**
 *
 * The create is not replayed after an ambiguous failure. Supply an
 * `idempotencyKey`, and on an `"ambiguous write"` error look the key up with
 * `findEventsByIdempotencyKey` before deciding to create again.
 *
 * **Example** (Create event request)
 *
 * ```ts
 * import { M365CreateEventRequest, M365EventDateTime, M365EventDraft } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365CreateEventRequest.make({
 *   event: M365EventDraft.make({
 *     end: M365EventDateTime.make({ dateTime: "2030-01-16T00:00:00", timeZone: "UTC" }),
 *     isAllDay: true,
 *     start: M365EventDateTime.make({ dateTime: "2030-01-15T00:00:00", timeZone: "UTC" }),
 *     subject: "Response due"
 *   }),
 *   idempotencyKey: O.some("docket:3f9a1c2b7d"),
 *   userId: O.some("mailbox-id")
 * })
 * console.log(request.event.subject)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365CreateEventRequest extends S.Opaque<M365CreateEventRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    event: M365EventDraft.annotateKey({ description: "Fields of the event to create." }),
    idempotencyKey: S.OptionFromOptionalKey(M365IdempotencyKey)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({ description: "Optional key stored on the event for retry de-duplication and later lookup." }),
    userId: mailboxUserId("Mailbox user id or address; required on the app-only lane."),
  }).pipe($I.annoteSchema("M365CreateEventRequest", { description: "Request for creating an Outlook calendar event." }))
) {}

/**
 * **Example** (Update event request)
 *
 * ```ts
 * import { M365EventPatch, M365UpdateEventRequest } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365UpdateEventRequest.make({
 *   eventId: "event-id",
 *   patch: M365EventPatch.make({ subject: O.some("Response due") }),
 *   userId: O.some("mailbox-id")
 * })
 * console.log(request.eventId)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365UpdateEventRequest extends S.Opaque<M365UpdateEventRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    eventId: GraphPathSegment.annotateKey({ description: "Graph event id." }),
    patch: M365EventPatch.annotateKey({ description: "Fields to change." }),
    userId: mailboxUserId("Mailbox user id or address; required on the app-only lane."),
  }).pipe($I.annoteSchema("M365UpdateEventRequest", { description: "Request for updating an Outlook calendar event." }))
) {}

/**
 * Request for deleting an Outlook calendar event (Outlook moves it to Deleted
 * Items).
 *
 * **Example** (Delete event request)
 *
 * ```ts
 * import { M365DeleteEventRequest } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365DeleteEventRequest.make({ eventId: "event-id", userId: O.some("mailbox-id") })
 * console.log(request.eventId)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365DeleteEventRequest extends S.Opaque<M365DeleteEventRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    eventId: GraphPathSegment.annotateKey({ description: "Graph event id." }),
    userId: mailboxUserId("Mailbox user id or address; required on the app-only lane."),
    changeKey: S.OptionFromOptionalKey(S.NonEmptyString)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({ description: "Optional version from the last event read; sent as `If-Match`." }),
  }).pipe($I.annoteSchema("M365DeleteEventRequest", { description: "Request for deleting an Outlook calendar event." }))
) {}

/**
 * **Example** (Find events by key)
 *
 * ```ts
 * import { M365FindEventsByIdempotencyKeyRequest } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365FindEventsByIdempotencyKeyRequest.make({
 *   idempotencyKey: "docket:3f9a1c2b7d",
 *   userId: O.some("mailbox-id")
 * })
 * console.log(request.idempotencyKey)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365FindEventsByIdempotencyKeyRequest extends S.Opaque<
  M365FindEventsByIdempotencyKeyRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    idempotencyKey: M365IdempotencyKey.annotateKey({ description: "Key the events were created with." }),
    userId: mailboxUserId("Mailbox user id or address; required on the app-only lane."),
  }).pipe(
    $I.annoteSchema("M365FindEventsByIdempotencyKeyRequest", {
      description: "Request for finding Outlook events by their stored idempotency key.",
    })
  )
) {}

/**
 * **Example** (List master categories)
 *
 * ```ts
 * import { M365ListMasterCategoriesRequest } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365ListMasterCategoriesRequest.make({ userId: O.some("mailbox-id") })
 * console.log(request.userId)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365ListMasterCategoriesRequest extends S.Opaque<
  M365ListMasterCategoriesRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    userId: mailboxUserId("Mailbox user id or address; required on the app-only lane."),
  }).pipe(
    $I.annoteSchema("M365ListMasterCategoriesRequest", {
      description: "Request for listing a mailbox's Outlook master categories.",
    })
  )
) {}

/**
 * A master category to create: its name and preset color.
 *
 * **Example** (Describe a category)
 *
 * ```ts
 * import { M365MasterCategoryDraft } from "@beep/m365"
 *
 * const draft = M365MasterCategoryDraft.make({ color: "preset0", displayName: "Docket - unverified" })
 * console.log(draft.color) // "preset0"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365MasterCategoryDraft extends S.Opaque<M365MasterCategoryDraft, { readonly brand: unique symbol }>()(
  S.Struct({
    color: GraphCategoryColor.pipe(
      S.withConstructorDefault(Effect.succeed("none" as const)),
      S.annotateKey({ description: "Preset color; defaults to `none`." }),
      S.withDecodingDefaultTypeKey(Effect.succeed("none" as const))
    ),
    displayName: S.NonEmptyString.annotateKey({ description: "Category name; unique in the mailbox." }),
  }).pipe($I.annoteSchema("M365MasterCategoryDraft", { description: "A master category to create." }))
) {}

/**
 * **Example** (Create master category)
 *
 * ```ts
 * import { M365CreateMasterCategoryRequest, M365MasterCategoryDraft } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365CreateMasterCategoryRequest.make({
 *   category: M365MasterCategoryDraft.make({ displayName: "Docket - unverified" }),
 *   userId: O.some("mailbox-id")
 * })
 * console.log(request.category.displayName)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365CreateMasterCategoryRequest extends S.Opaque<
  M365CreateMasterCategoryRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    category: M365MasterCategoryDraft.annotateKey({ description: "The category to create." }),
    userId: mailboxUserId("Mailbox user id or address; required on the app-only lane."),
  }).pipe(
    $I.annoteSchema("M365CreateMasterCategoryRequest", {
      description: "Request for creating one Outlook master category.",
    })
  )
) {}

/**
 * Request for making sure a set of master categories exists, creating only
 * the missing ones. Existing categories are never changed or removed.
 *
 * **Example** (Ensure master categories)
 *
 * ```ts
 * import { M365EnsureMasterCategoriesRequest, M365MasterCategoryDraft } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365EnsureMasterCategoriesRequest.make({
 *   categories: [M365MasterCategoryDraft.make({ displayName: "Docket - unverified" })],
 *   userId: O.some("mailbox-id")
 * })
 * console.log(request.categories.length) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365EnsureMasterCategoriesRequest extends S.Opaque<
  M365EnsureMasterCategoriesRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    categories: S.Array(M365MasterCategoryDraft).annotateKey({ description: "Categories that must exist." }),
    userId: mailboxUserId("Mailbox user id or address; required on the app-only lane."),
  }).pipe(
    $I.annoteSchema("M365EnsureMasterCategoriesRequest", {
      description: "Request for ensuring a set of Outlook master categories exists.",
    })
  )
) {}

/**
 * Result of {@link M365EnsureMasterCategoriesRequest}: which requested
 * categories were already present and which were created.
 *
 * **Example** (Make an ensure result)
 *
 * ```ts
 * import { M365EnsuredMasterCategories } from "@beep/m365"
 *
 * const result = M365EnsuredMasterCategories.make({ created: [], existing: [] })
 * console.log(result.created.length) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365EnsuredMasterCategories extends S.Opaque<
  M365EnsuredMasterCategories,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    created: S.Array(GraphOutlookCategory).annotateKey({ description: "Categories this call created." }),
    existing: S.Array(S.String).annotateKey({
      description: "Requested display names that were already present (or created concurrently).",
    }),
  }).pipe(
    $I.annoteSchema("M365EnsuredMasterCategories", {
      description: "Result of ensuring a set of Outlook master categories exists.",
    })
  )
) {}

/**
 * **Gotchas**
 *
 * `categories` replaces the whole list. Read the message first and keep every
 * category the caller did not add. Supplying the `changeKey` that read
 * returned makes the write conditional: Graph rejects it with HTTP 412 when
 * the message changed in between.
 *
 * **Example** (Update message categories)
 *
 * ```ts
 * import { M365UpdateMessageCategoriesRequest } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365UpdateMessageCategoriesRequest.make({
 *   categories: ["Docket - entered"],
 *   messageId: "message-id",
 *   userId: O.some("mailbox-id")
 * })
 * console.log(request.categories.length) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365UpdateMessageCategoriesRequest extends S.Opaque<
  M365UpdateMessageCategoriesRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    categories: S.Array(S.NonEmptyString).annotateKey({ description: "The complete new category list." }),
    changeKey: S.OptionFromOptionalKey(S.NonEmptyString)
      .pipe(S.withConstructorDefault(Effect.succeedNone))
      .annotateKey({ description: "Optional change key from the last read; sent as `If-Match`." }),
    messageId: GraphPathSegment.annotateKey({ description: "Graph message id." }),
    userId: mailboxUserId("Mailbox user id or address; required on the app-only lane."),
  }).pipe(
    $I.annoteSchema("M365UpdateMessageCategoriesRequest", {
      description: "Request for replacing the category list of one mail message.",
    })
  )
) {}

/**
 * Request for listing a message's attachment metadata (no bytes).
 *
 * **Example** (List attachments)
 *
 * ```ts
 * import { M365ListMessageAttachmentsRequest } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365ListMessageAttachmentsRequest.make({ messageId: "message-id", userId: O.some("mailbox-id") })
 * console.log(request.messageId)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365ListMessageAttachmentsRequest extends S.Opaque<
  M365ListMessageAttachmentsRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    messageId: GraphPathSegment.annotateKey({ description: "Graph message id." }),
    userId: mailboxUserId("Mailbox user id or address; required on the app-only lane."),
  }).pipe(
    $I.annoteSchema("M365ListMessageAttachmentsRequest", {
      description: "Request for listing a message's attachment metadata.",
    })
  )
) {}

/**
 * **Example** (Download an attachment)
 *
 * ```ts
 * import { M365DownloadMessageAttachmentRequest } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365DownloadMessageAttachmentRequest.make({
 *   attachmentId: "attachment-id",
 *   messageId: "message-id",
 *   userId: O.some("mailbox-id")
 * })
 * console.log(request.attachmentId)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365DownloadMessageAttachmentRequest extends S.Opaque<
  M365DownloadMessageAttachmentRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    attachmentId: GraphPathSegment.annotateKey({ description: "Graph attachment id." }),
    messageId: GraphPathSegment.annotateKey({ description: "Graph message id." }),
    userId: mailboxUserId("Mailbox user id or address; required on the app-only lane."),
  }).pipe(
    $I.annoteSchema("M365DownloadMessageAttachmentRequest", {
      description: "Request for downloading the raw bytes of one file attachment.",
    })
  )
) {}

/**
 * **Example** (Construct attachment content)
 *
 * ```ts
 * import { M365AttachmentContent } from "@beep/m365"
 *
 * const content = M365AttachmentContent.make({ bytes: new Uint8Array([1, 2, 3]) })
 * console.log(content.bytes.byteLength) // 3
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365AttachmentContent extends S.Opaque<M365AttachmentContent, { readonly brand: unique symbol }>()(
  S.Struct({
    bytes: S.Uint8Array.annotateKey({ description: "Attachment bytes (never logged)." }),
  }).pipe($I.annoteSchema("M365AttachmentContent", { description: "Raw bytes of a downloaded message attachment." }))
) {}

/**
 * Largest attachment, in bytes, that `addMessageAttachment` sends in one
 * request (3 MiB). Larger content goes through an upload session.
 *
 * **Example** (Read the single-request limit)
 *
 * ```ts
 * import { M365_ATTACHMENT_SINGLE_REQUEST_MAX_BYTES } from "@beep/m365"
 *
 * console.log(M365_ATTACHMENT_SINGLE_REQUEST_MAX_BYTES) // 3145728
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const M365_ATTACHMENT_SINGLE_REQUEST_MAX_BYTES: number = 3 * 1024 * 1024;

/**
 * Size, in bytes, of each upload-session chunk except the last (ten 320 KiB
 * blocks, the multiple Graph asks for).
 *
 * **Example** (Read the chunk size)
 *
 * ```ts
 * import { M365_ATTACHMENT_UPLOAD_CHUNK_BYTES } from "@beep/m365"
 *
 * console.log(M365_ATTACHMENT_UPLOAD_CHUNK_BYTES) // 3276800
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const M365_ATTACHMENT_UPLOAD_CHUNK_BYTES: number = 10 * 320 * 1024;

/**
 * Largest attachment, in bytes, that Graph accepts through an upload session
 * (150 MiB). `addMessageAttachment` rejects larger content before any HTTP
 * call.
 *
 * **Example** (Read the attachment limit)
 *
 * ```ts
 * import { M365_ATTACHMENT_MAX_BYTES } from "@beep/m365"
 *
 * console.log(M365_ATTACHMENT_MAX_BYTES) // 157286400
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const M365_ATTACHMENT_MAX_BYTES: number = 150 * 1024 * 1024;

/**
 * **Details**
 *
 * The check is deliberately shallow: no whitespace and exactly one `@` with
 * text on both sides. Exchange decides whether the address is deliverable.
 *
 * **Example** (Guard a recipient address)
 *
 * ```ts
 * import { M365MailAddress } from "@beep/m365"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(M365MailAddress)("counsel@example.test")) // true
 * console.log(S.is(M365MailAddress)("counsel at example.test")) // false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const M365MailAddress = S.String.check(
  S.isPattern(/^[^\s@]+@[^\s@]+$/, {
    message: "Mail addresses have no whitespace and exactly one '@' with text on both sides.",
  })
).pipe(
  $I.annoteSchema("M365MailAddress", {
    description: "Recipient address of an outbound mail draft (never logged in spans).",
  })
);

/**
 * **Example** (Type a recipient address)
 *
 * ```ts
 * import type { M365MailAddress } from "@beep/m365"
 *
 * const length = (address: M365MailAddress) => address.length
 * console.log(length)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type M365MailAddress = typeof M365MailAddress.Type;

/**
 * **Example** (Make a text mail body)
 *
 * ```ts
 * import { M365MailBody } from "@beep/m365"
 *
 * const body = M365MailBody.make({ content: "Please find the filing attached.", contentType: "text" })
 * console.log(body.contentType) // "text"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365MailBody extends S.Opaque<M365MailBody, { readonly brand: unique symbol }>()(
  S.Struct({
    content: S.String.annotateKey({ description: "Body content (never logged in spans)." }),
    contentType: GraphBodyContentType.annotateKey({ description: "Body content type." }),
  }).pipe($I.annoteSchema("M365MailBody", { description: "Body written to an outbound mail draft." }))
) {}

const mailRecipients = (description: string) =>
  S.Array(M365MailAddress).pipe(
    S.withConstructorDefault(Effect.succeed([])),
    S.annotateKey({ description }),
    S.withDecodingDefaultTypeKey(Effect.succeed([]))
  );

/**
 * **Example** (Draft a message to one recipient)
 *
 * ```ts
 * import { M365MailBody, M365MailDraft } from "@beep/m365"
 *
 * const draft = M365MailDraft.make({
 *   body: M365MailBody.make({ content: "Please find the filing attached.", contentType: "text" }),
 *   subject: "Filing receipt",
 *   toRecipients: ["counsel@example.test"]
 * })
 * console.log(draft.ccRecipients.length) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365MailDraft extends S.Opaque<M365MailDraft, { readonly brand: unique symbol }>()(
  S.Struct({
    subject: S.NonEmptyString.annotateKey({ description: "Message subject (never logged in spans)." }),
    body: M365MailBody.annotateKey({ description: "Message body." }),
    toRecipients: mailRecipients("Primary recipient addresses."),
    ccRecipients: mailRecipients("Carbon-copy recipient addresses."),
    bccRecipients: mailRecipients("Blind-carbon-copy recipient addresses."),
  }).pipe($I.annoteSchema("M365MailDraft", { description: "Fields of a new mail draft." }))
) {}

/**
 * Request for creating a mail draft in the mailbox's Drafts folder. Nothing
 * is sent.
 *
 * **Details**
 *
 * The create is not replayed after an ambiguous failure. On an
 * `"ambiguous write"` error, list the Drafts folder before creating again.
 *
 * **Example** (Create draft request)
 *
 * ```ts
 * import { M365CreateDraftMessageRequest, M365MailBody, M365MailDraft } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365CreateDraftMessageRequest.make({
 *   draft: M365MailDraft.make({
 *     body: M365MailBody.make({ content: "Please find the filing attached.", contentType: "text" }),
 *     subject: "Filing receipt",
 *     toRecipients: ["counsel@example.test"]
 *   }),
 *   userId: O.some("mailbox-id")
 * })
 * console.log(request.draft.toRecipients.length) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365CreateDraftMessageRequest extends S.Opaque<
  M365CreateDraftMessageRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    draft: M365MailDraft.annotateKey({ description: "Fields of the draft to create." }),
    userId: mailboxUserId("Mailbox user id or address; required on the app-only lane."),
  }).pipe($I.annoteSchema("M365CreateDraftMessageRequest", { description: "Request for creating a mail draft." }))
) {}

/**
 * **Details**
 *
 * Content of at most {@link M365_ATTACHMENT_SINGLE_REQUEST_MAX_BYTES} goes in
 * one request. Larger content uses an upload session whose chunks are
 * {@link M365_ATTACHMENT_UPLOAD_CHUNK_BYTES} long and are sent to the session
 * URL without the bearer token. Empty content and content above
 * {@link M365_ATTACHMENT_MAX_BYTES} fail with `"request encoding"` before any
 * HTTP call.
 *
 * **Example** (Attach a small file)
 *
 * ```ts
 * import { M365AddMessageAttachmentRequest } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365AddMessageAttachmentRequest.make({
 *   content: new Uint8Array([37, 80, 68, 70]),
 *   contentType: "application/pdf",
 *   messageId: "message-id",
 *   name: "receipt.pdf",
 *   userId: O.some("mailbox-id")
 * })
 * console.log(request.content.byteLength) // 4
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365AddMessageAttachmentRequest extends S.Opaque<
  M365AddMessageAttachmentRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    content: S.Uint8Array.annotateKey({ description: "Attachment bytes (never logged)." }),
    contentType: S.NonEmptyString.annotateKey({ description: "Attachment MIME type." }),
    messageId: GraphPathSegment.annotateKey({ description: "Graph id of the draft message." }),
    name: S.NonEmptyString.annotateKey({ description: "Attachment file name (never logged in spans)." }),
    userId: mailboxUserId("Mailbox user id or address; required on the app-only lane."),
  }).pipe(
    $I.annoteSchema("M365AddMessageAttachmentRequest", {
      description: "Request for attaching one file to a draft message.",
    })
  )
) {}

/**
 * **Gotchas**
 *
 * A send is not idempotent and is replayed only after an explicit 429. After
 * a transport failure or a 503 it fails as `"ambiguous write"`: read the
 * draft back before deciding anything, because a draft that has left the
 * Drafts folder was sent.
 *
 * **Example** (Send draft request)
 *
 * ```ts
 * import { M365SendDraftMessageRequest } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365SendDraftMessageRequest.make({ messageId: "message-id", userId: O.some("mailbox-id") })
 * console.log(request.messageId)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365SendDraftMessageRequest extends S.Opaque<
  M365SendDraftMessageRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    messageId: GraphPathSegment.annotateKey({ description: "Graph id of the draft message." }),
    userId: mailboxUserId("Mailbox user id or address; required on the app-only lane."),
  }).pipe(
    $I.annoteSchema("M365SendDraftMessageRequest", { description: "Request for sending an existing draft message." })
  )
) {}

/**
 * Request for deleting a draft message (Outlook moves it to Deleted Items).
 *
 * **Example** (Delete draft request)
 *
 * ```ts
 * import { M365DeleteDraftMessageRequest } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365DeleteDraftMessageRequest.make({ messageId: "message-id", userId: O.some("mailbox-id") })
 * console.log(request.messageId)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365DeleteDraftMessageRequest extends S.Opaque<
  M365DeleteDraftMessageRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    messageId: GraphPathSegment.annotateKey({ description: "Graph id of the draft message." }),
    userId: mailboxUserId("Mailbox user id or address; required on the app-only lane."),
  }).pipe($I.annoteSchema("M365DeleteDraftMessageRequest", { description: "Request for deleting a draft message." }))
) {}

/**
 * **Example** (Guard a response kind)
 *
 * ```ts
 * import { M365DraftResponseKind } from "@beep/m365"
 *
 * console.log(M365DraftResponseKind.is.forward("forward")) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const M365DraftResponseKind = LiteralKit(["reply", "reply-all", "forward"]).pipe(
  $I.annoteSchema("M365DraftResponseKind", {
    description: "How a new draft answers an existing message: reply to the sender, reply to all, or forward.",
  })
);

/**
 * **Example** (Type a response kind)
 *
 * ```ts
 * import type { M365DraftResponseKind } from "@beep/m365"
 *
 * const kind: M365DraftResponseKind = "reply-all"
 * console.log(kind)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type M365DraftResponseKind = typeof M365DraftResponseKind.Type;

/**
 * **Details**
 *
 * Graph fills the subject, the quoted original and, for a reply, the
 * recipients. A forward names its recipients here; a reply names none. The
 * create is not replayed after an ambiguous failure, and a response that
 * cannot be read counts as one. Nothing is sent.
 *
 * **Gotchas**
 *
 * Graph takes no caller-chosen identity for the new draft, so after an
 * `"ambiguous write"` error nothing ties a draft in the Drafts folder to
 * this call: another client may have answered the same message. Stop and
 * report the failure; do not adopt a listed draft or create again without a
 * person confirming which draft is which.
 *
 * **Example** (Draft a reply to all)
 *
 * ```ts
 * import { M365CreateResponseDraftRequest } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365CreateResponseDraftRequest.make({
 *   comment: O.some("Received, thank you."),
 *   kind: "reply-all",
 *   messageId: "message-id",
 *   userId: O.some("mailbox-id")
 * })
 * console.log(request.toRecipients.length) // 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365CreateResponseDraftRequest extends S.Opaque<
  M365CreateResponseDraftRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    comment: patchOpt(S.String, "Text placed above the quoted original (never logged in spans)."),
    kind: M365DraftResponseKind.annotateKey({ description: "Reply, reply to all, or forward." }),
    messageId: GraphPathSegment.annotateKey({ description: "Graph id of the message being answered." }),
    toRecipients: mailRecipients("Forward recipients: at least one for a forward, none for a reply."),
    userId: mailboxUserId("Mailbox user id or address; required on the app-only lane."),
  })
    .check(
      S.makeFilter(
        (request) => M365DraftResponseKind.is.forward(request.kind) === A.isReadonlyArrayNonEmpty(request.toRecipients),
        $I.annote("M365CreateResponseDraftRequestRecipientsCheck", {
          title: "Response draft recipients",
          description: "Graph addresses a reply itself and requires the recipients of a forward.",
          message: "Expected recipients for a forward and none for a reply",
        })
      )
    )
    .pipe(
      $I.annoteSchema("M365CreateResponseDraftRequest", {
        description: "Request for creating a reply, reply-all or forward draft from an existing message.",
      })
    )
) {}

const patchRecipients = (description: string) => patchOpt(S.Array(M365MailAddress), description);

/**
 * **Example** (Change only the subject)
 *
 * ```ts
 * import { M365MailDraftPatch } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const patch = M365MailDraftPatch.make({ subject: O.some("Filing receipt, corrected") })
 * console.log(O.isNone(patch.body)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365MailDraftPatch extends S.Opaque<M365MailDraftPatch, { readonly brand: unique symbol }>()(
  S.Struct({
    bccRecipients: patchRecipients("Replacement blind-carbon-copy list; an empty list clears it."),
    body: patchOpt(M365MailBody, "Replacement body; it replaces any quoted original too."),
    ccRecipients: patchRecipients("Replacement carbon-copy list; an empty list clears it."),
    subject: patchOpt(S.NonEmptyString, "Replacement subject (never logged in spans)."),
    toRecipients: patchRecipients("Replacement primary recipient list; an empty list clears it."),
  })
    .check(
      S.makeFilter(
        (patch) =>
          O.isSome(patch.bccRecipients) ||
          O.isSome(patch.body) ||
          O.isSome(patch.ccRecipients) ||
          O.isSome(patch.subject) ||
          O.isSome(patch.toRecipients),
        $I.annote("M365MailDraftPatchNonEmptyCheck", {
          title: "Non-empty draft patch",
          description: "A draft update changes at least one field.",
          message: "Expected at least one field to change",
        })
      )
    )
    .pipe($I.annoteSchema("M365MailDraftPatch", { description: "Fields to change on an existing mail draft." }))
) {}

/**
 * **Details**
 *
 * Graph changes these fields only on a draft and answers `400` for a sent
 * message. A stale `changeKey` fails with status `412`.
 *
 * **Gotchas**
 *
 * The update is replayed only after an explicit 429. After a transport failure
 * or a 503 it fails as `"ambiguous write"`, because a replay could overwrite an
 * edit made in Outlook in between, or report `412` for an update that was
 * stored. Read the draft back with `getMessage` before patching again.
 *
 * **Example** (Update draft request)
 *
 * ```ts
 * import { M365MailDraftPatch, M365UpdateDraftMessageRequest } from "@beep/m365"
 * import * as O from "effect/Option"
 *
 * const request = M365UpdateDraftMessageRequest.make({
 *   changeKey: O.some("change-key"),
 *   messageId: "message-id",
 *   patch: M365MailDraftPatch.make({ subject: O.some("Filing receipt, corrected") }),
 *   userId: O.some("mailbox-id")
 * })
 * console.log(request.messageId)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365UpdateDraftMessageRequest extends S.Opaque<
  M365UpdateDraftMessageRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    changeKey: patchOpt(S.NonEmptyString, "Optional change key from the last read; sent as `If-Match`."),
    messageId: GraphPathSegment.annotateKey({ description: "Graph id of the draft message." }),
    patch: M365MailDraftPatch.annotateKey({ description: "Fields to change." }),
    userId: mailboxUserId("Mailbox user id or address; required on the app-only lane."),
  }).pipe(
    $I.annoteSchema("M365UpdateDraftMessageRequest", {
      description: "Request for changing the subject, body or recipients of a draft message.",
    })
  )
) {}

/**
 * **Example** (Construct downloaded content)
 *
 * ```ts
 * import { GraphDriveItem, M365DownloadedContent } from "@beep/m365"
 *
 * const result = M365DownloadedContent.make({
 *   bytes: new Uint8Array([1, 2, 3]),
 *   item: GraphDriveItem.make({ id: "item-id" })
 * })
 * console.log(result.bytes.byteLength)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365DownloadedContent extends S.Opaque<M365DownloadedContent, { readonly brand: unique symbol }>()(
  S.TaggedStruct("M365DownloadedContent", {
    bytes: S.Uint8Array.annotateKey({ description: "Downloaded file bytes." }),
    item: GraphDriveItem.annotateKey({ description: "Graph driveItem metadata for the downloaded content." }),
  }).pipe(
    $I.annoteSchema("M365DownloadedContent", {
      description: "Successfully downloaded drive item content.",
    })
  )
) {}

/**
 * **Details**
 *
 * Graph `v1.0` does not expose a complete Purview/RMS decrypted-content signal.
 * v1 uses protected file extension heuristics (`.pfile`, `.ppdf`, `.pdocx`,
 * etc.) and intentionally avoids tenant-wide decrypt grants.
 *
 * **Example** (Skipped encrypted item result)
 *
 * ```ts
 * import { GraphDriveItem, M365SkippedEncryptedItem } from "@beep/m365"
 *
 * const result = M365SkippedEncryptedItem.make({
 *   item: GraphDriveItem.make({ id: "item-id" }),
 *   reason: "protected extension"
 * })
 * console.log(result.reason)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class M365SkippedEncryptedItem extends S.Opaque<M365SkippedEncryptedItem, { readonly brand: unique symbol }>()(
  S.TaggedStruct("M365SkippedEncryptedItem", {
    item: GraphDriveItem.annotateKey({ description: "Graph driveItem metadata for the skipped item." }),
    reason: S.String.annotateKey({ description: "Sanitized skip reason; never file content." }),
  }).pipe(
    $I.annoteSchema("M365SkippedEncryptedItem", {
      description: "Drive item content skipped because it appears protected or encrypted.",
    })
  )
) {}

/**
 * **Example** (Read download result tag)
 *
 * ```ts
 * import { M365DriveItemDownload, M365DownloadedContent } from "@beep/m365"
 *
 * const tag = (download: M365DriveItemDownload) => download._tag
 * console.log(tag)
 * console.log(M365DownloadedContent)
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const M365DriveItemDownload = S.Union([M365DownloadedContent, M365SkippedEncryptedItem]).pipe(
  S.toTaggedUnion("_tag"),
  $I.annoteSchema("M365DriveItemDownload", {
    description: "Download result for a drive item, including protected/encrypted skips.",
  })
);

/**
 * **Example** (Type download result tag)
 *
 * ```ts
 * import type { M365DriveItemDownload } from "@beep/m365"
 *
 * const tag = (download: M365DriveItemDownload) => download._tag
 * console.log(tag)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type M365DriveItemDownload = typeof M365DriveItemDownload.Type;

/**
 * **Example** (Construct M365ContactDraft)
 *
 * ```ts
 * import { M365ContactDraft } from "@beep/m365"
 * console.log(M365ContactDraft.make({ displayName: "Fixture", emailAddresses: [], businessPhones: [], categories: [], singleValueExtendedProperties: [] }))
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class M365ContactDraft extends S.Opaque<M365ContactDraft, { readonly brand: unique symbol }>()(
  S.Struct({
    displayName: S.NonEmptyString,
    givenName: S.OptionFromOptionalKey(S.String).pipe(S.withConstructorDefault(Effect.succeedNone)),
    surname: S.OptionFromOptionalKey(S.String).pipe(S.withConstructorDefault(Effect.succeedNone)),
    companyName: S.OptionFromOptionalKey(S.String).pipe(S.withConstructorDefault(Effect.succeedNone)),
    emailAddresses: S.Array(S.Struct({ address: S.NonEmptyString, name: S.String })),
    businessPhones: S.Array(S.String),
    categories: S.Array(S.NonEmptyString),
    singleValueExtendedProperties: S.Array(GraphContactProperty),
  }).pipe(
    $I.annoteSchema("M365ContactDraft", {
      description: "A contact create body; no mailbox contact update is provided.",
    })
  )
) {}

/**
 * **Example** (Construct M365CreateContactRequest)
 *
 * ```ts
 * import { M365CreateContactRequest, M365ContactDraft } from "@beep/m365"
 * console.log(M365CreateContactRequest.make({ contact: M365ContactDraft.make({ displayName: "Fixture", emailAddresses: [], businessPhones: [], categories: [], singleValueExtendedProperties: [] }) }))
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class M365CreateContactRequest extends S.Opaque<M365CreateContactRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    contact: M365ContactDraft,
    folderId: S.OptionFromOptionalKey(GraphPathSegment).pipe(S.withConstructorDefault(Effect.succeedNone)),
    userId: S.OptionFromOptionalKey(GraphPathSegment).pipe(S.withConstructorDefault(Effect.succeedNone)),
  }).pipe(
    $I.annoteSchema("M365CreateContactRequest", {
      description: "Create a contact in the default or an explicit folder.",
    })
  )
) {}

/**
 * **Example** (Construct M365ListContactsRequest)
 *
 * ```ts
 * import { M365ListContactsRequest } from "@beep/m365"
 * console.log(M365ListContactsRequest.make({}))
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class M365ListContactsRequest extends S.Opaque<M365ListContactsRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    folderId: S.OptionFromOptionalKey(GraphPathSegment).pipe(S.withConstructorDefault(Effect.succeedNone)),
    userId: S.OptionFromOptionalKey(GraphPathSegment).pipe(S.withConstructorDefault(Effect.succeedNone)),
    nextLink: S.OptionFromOptionalKey(S.String).pipe(S.withConstructorDefault(Effect.succeedNone)),
    expandMarker: S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(false))),
  }).pipe(
    $I.annoteSchema("M365ListContactsRequest", {
      description: "List a page of personal contacts with optional marker expansion.",
    })
  )
) {}

/**
 * **Example** (Construct M365CreateContactFolderRequest)
 *
 * ```ts
 * import { M365CreateContactFolderRequest } from "@beep/m365"
 * console.log(M365CreateContactFolderRequest.make({ displayName: "Fixture" }))
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class M365CreateContactFolderRequest extends S.Opaque<
  M365CreateContactFolderRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    displayName: S.NonEmptyString,
    userId: S.OptionFromOptionalKey(GraphPathSegment).pipe(S.withConstructorDefault(Effect.succeedNone)),
  }).pipe($I.annoteSchema("M365CreateContactFolderRequest", { description: "Create a dedicated contact folder." }))
) {}

/**
 * **Example** (Construct M365ListContactFoldersRequest)
 *
 * ```ts
 * import { M365ListContactFoldersRequest } from "@beep/m365"
 * console.log(M365ListContactFoldersRequest.make({}))
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class M365ListContactFoldersRequest extends S.Opaque<
  M365ListContactFoldersRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    parentFolderId: S.OptionFromOptionalKey(GraphPathSegment).pipe(S.withConstructorDefault(Effect.succeedNone)),
    userId: S.OptionFromOptionalKey(GraphPathSegment).pipe(S.withConstructorDefault(Effect.succeedNone)),
    nextLink: S.OptionFromOptionalKey(S.String).pipe(S.withConstructorDefault(Effect.succeedNone)),
  }).pipe(
    $I.annoteSchema("M365ListContactFoldersRequest", {
      description: "List root folders or one folder’s children, with pagination.",
    })
  )
) {}

/**
 * **Example** (Construct M365DeleteContactRequest)
 *
 * ```ts
 * import { M365DeleteContactRequest } from "@beep/m365"
 * console.log(M365DeleteContactRequest.make({ contactId: "fixture-contact" }))
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class M365DeleteContactRequest extends S.Opaque<M365DeleteContactRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    folderId: S.OptionFromOptionalKey(GraphPathSegment).pipe(S.withConstructorDefault(Effect.succeedNone)),
    contactId: GraphPathSegment,
    userId: S.OptionFromOptionalKey(GraphPathSegment).pipe(S.withConstructorDefault(Effect.succeedNone)),
    changeKey: S.OptionFromOptionalKey(S.String).pipe(S.withConstructorDefault(Effect.succeedNone)),
  }).pipe(
    $I.annoteSchema("M365DeleteContactRequest", {
      description: "Delete a contact, optionally conditional on its change key.",
    })
  )
) {}

/**
 * **Example** (Construct M365DeleteContactFolderRequest)
 *
 * ```ts
 * import { M365DeleteContactFolderRequest } from "@beep/m365"
 * console.log(M365DeleteContactFolderRequest.make({ folderId: "fixture-folder" }))
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class M365DeleteContactFolderRequest extends S.Opaque<
  M365DeleteContactFolderRequest,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    folderId: GraphPathSegment,
    userId: S.OptionFromOptionalKey(GraphPathSegment).pipe(S.withConstructorDefault(Effect.succeedNone)),
  }).pipe(
    $I.annoteSchema("M365DeleteContactFolderRequest", {
      description: "Remove a journal-owned folder after the job proves it empty.",
    })
  )
) {}

/** A page of GraphContact records.
 * **Example** (Inspect the collection codec)
 * ```ts
 * import { M365ContactCollection } from "@beep/m365"
 * console.log(M365ContactCollection.fields.value)
 * ```
 * @category schemas
 * @since 0.0.0
 */
export const M365ContactCollection = GraphCollection(GraphContact).pipe(
  $I.annoteSchema("M365ContactCollection", { description: "Paged GraphContact records." })
);
/**
 * A decoded contact page with its optional Graph continuation link.
 *
 * @category type-level
 * @since 0.0.0
 */
export type M365ContactCollection = typeof M365ContactCollection.Type;

/** A page of GraphContactFolder records.
 * **Example** (Inspect the collection codec)
 * ```ts
 * import { M365ContactFolderCollection } from "@beep/m365"
 * console.log(M365ContactFolderCollection.fields.value)
 * ```
 * @category schemas
 * @since 0.0.0
 */
export const M365ContactFolderCollection = GraphCollection(GraphContactFolder).pipe(
  $I.annoteSchema("M365ContactFolderCollection", { description: "Paged GraphContactFolder records." })
);
/**
 * A decoded contact-folder page with its optional Graph continuation link.
 *
 * @category type-level
 * @since 0.0.0
 */
export type M365ContactFolderCollection = typeof M365ContactFolderCollection.Type;

/** Fixed extended-property identifier for contact seeding runs.
 * **Example** (Inspect the marker name)
 * ```ts
 * import { M365_CONTACT_SEED_PROPERTY_ID } from "@beep/m365"
 * console.log(M365_CONTACT_SEED_PROPERTY_ID)
 * ```
 * @category constants
 * @since 0.0.0
 */
export const M365_CONTACT_SEED_PROPERTY_ID = "String {5e778cb1-783b-4dd6-a042-b85a873a1f18} Name beepSeedRun";

/**
 * Public Microsoft 365 driver service shape.
 *
 * **Example** (Keyof service method names)
 *
 * ```ts
 * import type { M365Shape } from "@beep/m365"
 *
 * type MethodName = keyof M365Shape
 * const method: MethodName = "listDrives"
 * console.log(method)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export type M365Shape = {
  readonly createContact: (request: M365CreateContactRequest) => Effect.Effect<GraphContact, M365Error>;
  readonly createContactFolder: (
    request: M365CreateContactFolderRequest
  ) => Effect.Effect<GraphContactFolder, M365Error>;
  readonly listContacts: (request: M365ListContactsRequest) => Effect.Effect<M365ContactCollection, M365Error>;
  readonly listContactFolders: (
    request: M365ListContactFoldersRequest
  ) => Effect.Effect<M365ContactFolderCollection, M365Error>;
  readonly deleteContact: (request: M365DeleteContactRequest) => Effect.Effect<void, M365Error>;
  readonly deleteContactFolder: (request: M365DeleteContactFolderRequest) => Effect.Effect<void, M365Error>;

  readonly addMessageAttachment: (
    request: M365AddMessageAttachmentRequest
  ) => Effect.Effect<GraphAttachment, M365Error>;
  readonly createDraftMessage: (request: M365CreateDraftMessageRequest) => Effect.Effect<GraphMessage, M365Error>;
  readonly createEvent: (request: M365CreateEventRequest) => Effect.Effect<GraphEvent, M365Error>;
  readonly createMasterCategory: (
    request: M365CreateMasterCategoryRequest
  ) => Effect.Effect<GraphOutlookCategory, M365Error>;
  readonly createResponseDraft: (request: M365CreateResponseDraftRequest) => Effect.Effect<GraphMessage, M365Error>;
  readonly deleteDraftMessage: (request: M365DeleteDraftMessageRequest) => Effect.Effect<void, M365Error>;
  readonly deleteEvent: (request: M365DeleteEventRequest) => Effect.Effect<void, M365Error>;
  readonly deltaDriveItems: (request: M365DeltaDriveItemsRequest) => Effect.Effect<M365DriveItemCollection, M365Error>;
  readonly downloadDriveItemContent: (
    request: M365DownloadDriveItemContentRequest
  ) => Effect.Effect<M365DriveItemDownload, M365Error>;
  readonly downloadMessageAttachment: (
    request: M365DownloadMessageAttachmentRequest
  ) => Effect.Effect<M365AttachmentContent, M365Error>;
  readonly ensureMasterCategories: (
    request: M365EnsureMasterCategoriesRequest
  ) => Effect.Effect<M365EnsuredMasterCategories, M365Error>;
  readonly findEventsByIdempotencyKey: (
    request: M365FindEventsByIdempotencyKeyRequest
  ) => Effect.Effect<M365EventCollection, M365Error>;
  readonly getEvent: (request: M365GetEventRequest) => Effect.Effect<GraphEvent, M365Error>;
  readonly getListItem: (request: M365GetListItemRequest) => Effect.Effect<GraphListItem, M365Error>;
  readonly getMailFolder: (request: M365GetMailFolderRequest) => Effect.Effect<GraphMailFolder, M365Error>;
  readonly getMessage: (request: M365GetMessageRequest) => Effect.Effect<GraphMessage, M365Error>;
  readonly getMessageAuthoredText: (
    request: M365GetMessageRequest
  ) => Effect.Effect<GraphMessageAuthoredText, M365Error>;
  readonly getSite: (request: M365GetSiteRequest) => Effect.Effect<GraphSite, M365Error>;
  readonly listDriveItemVersions: (
    request: M365ListDriveItemVersionsRequest
  ) => Effect.Effect<M365DriveItemVersionCollection, M365Error>;
  readonly listDrives: (request: M365ListDrivesRequest) => Effect.Effect<M365DriveCollection, M365Error>;
  readonly listEvents: (request: M365ListEventsRequest) => Effect.Effect<M365EventCollection, M365Error>;
  readonly listMasterCategories: (
    request: M365ListMasterCategoriesRequest
  ) => Effect.Effect<M365OutlookCategoryCollection, M365Error>;
  readonly listMessageAttachments: (
    request: M365ListMessageAttachmentsRequest
  ) => Effect.Effect<M365AttachmentCollection, M365Error>;
  readonly listMessages: (request: M365ListMessagesRequest) => Effect.Effect<M365MessageCollection, M365Error>;
  readonly listSites: (request: M365ListSitesRequest) => Effect.Effect<M365SiteCollection, M365Error>;
  readonly sendDraftMessage: (request: M365SendDraftMessageRequest) => Effect.Effect<void, M365Error>;
  readonly updateDraftMessage: (request: M365UpdateDraftMessageRequest) => Effect.Effect<GraphMessage, M365Error>;
  readonly updateEvent: (request: M365UpdateEventRequest) => Effect.Effect<GraphEvent, M365Error>;
  readonly updateMessageCategories: (
    request: M365UpdateMessageCategoriesRequest
  ) => Effect.Effect<GraphMessage, M365Error>;
};

const decodeRequest = <Sch extends S.Top>(schema: Sch, resource: string) => {
  const isDecodedRequest = S.is(schema);

  return (rawRequest: unknown): Effect.Effect<Sch["Type"], M365Error, Sch["DecodingServices"]> =>
    isDecodedRequest(rawRequest)
      ? Effect.succeed(rawRequest)
      : S.decodeEffect(schema)(rawRequest).pipe(
          Effect.mapError((cause) => M365Error.fromReason("request encoding", { cause, resource }))
        );
};

const queryString = (params: ReadonlyArray<QueryParam>): string => {
  const pairs = pipe(
    params,
    A.map((param) =>
      pipe(
        param[1],
        O.map((value) => `${param[0]}=${encodeURIComponent(`${value}`)}`)
      )
    ),
    A.getSomes
  );

  return A.length(pairs) === 0 ? "" : `?${A.join(pairs, "&")}`;
};

const graphUrl = (config: M365ServiceConfig, path: string, params: ReadonlyArray<QueryParam> = []): string =>
  `${config.graphBaseUrl}${path}${queryString(params)}`;

type RequestHeaders = Readonly<Record<string, string>>;

const NO_HEADERS: RequestHeaders = {};

const signedJsonGet = Effect.fnUntraced(function* (
  auth: M365AuthShape,
  url: string,
  headers: RequestHeaders = NO_HEADERS
): Effect.fn.Return<HttpClientRequest.HttpClientRequest, M365Error> {
  const token = yield* auth.acquireToken;
  return pipe(
    HttpClientRequest.get(url),
    HttpClientRequest.bearerToken(token),
    HttpClientRequest.accept(REQUEST_ACCEPT),
    HttpClientRequest.setHeaders(headers)
  );
});

const signedGetWithoutJsonAccept = Effect.fnUntraced(function* (
  auth: M365AuthShape,
  url: string
): Effect.fn.Return<HttpClientRequest.HttpClientRequest, M365Error> {
  const token = yield* auth.acquireToken;
  return pipe(HttpClientRequest.get(url), HttpClientRequest.bearerToken(token));
});

const M365WriteMethod = LiteralKit(["POST", "PATCH", "DELETE"]).pipe(
  $I.annoteSchema("M365WriteMethod", {
    description: "HTTP methods the Microsoft 365 driver uses for mailbox writes.",
  })
);
type M365WriteMethod = typeof M365WriteMethod.Type;

class M365WriteCall extends S.Opaque<M365WriteCall, { readonly brand: unique symbol }>()(
  S.Struct({
    body: S.Option(S.Unknown),
    headers: S.Record(S.String, S.String),
    method: M365WriteMethod,
    resource: S.String,
    url: S.String,
  }).pipe(
    $I.annoteSchema("M365WriteCall", {
      description: "One encoded Microsoft Graph write: method, URL, extra headers and optional JSON body.",
    })
  )
) {}

const signedWrite = Effect.fnUntraced(function* (
  auth: M365AuthShape,
  call: M365WriteCall
): Effect.fn.Return<HttpClientRequest.HttpClientRequest, M365Error> {
  const token = yield* auth.acquireToken;
  const request = pipe(
    HttpClientRequest.make(call.method)(call.url),
    HttpClientRequest.bearerToken(token),
    HttpClientRequest.accept(REQUEST_ACCEPT),
    HttpClientRequest.setHeaders(call.headers)
  );
  return yield* pipe(
    call.body,
    O.match({
      onNone: () => Effect.succeed(request),
      onSome: (body) =>
        HttpClientRequest.bodyJson(request, body).pipe(
          Effect.mapError((cause) =>
            M365Error.fromReason("request encoding", { cause, resource: call.resource, url: call.url })
          )
        ),
    })
  );
});

const AUTHORED_TEXT_SELECT = "id,internetMessageId,receivedDateTime,from,sender,uniqueBody";
const PREFER_TEXT_BODY = { Prefer: 'outlook.body-content-type="text"' };

const unsignedGet = (url: string): Effect.Effect<HttpClientRequest.HttpClientRequest, M365Error> =>
  Effect.succeed(HttpClientRequest.get(url));

const retryAfterSeconds = (response: HttpClientResponse.HttpClientResponse): O.Option<number> =>
  pipe(
    O.fromUndefinedOr(response.headers["retry-after"]),
    O.flatMap((value) => {
      const seconds = Number.parseInt(value, 10);
      return Number.isFinite(seconds) && seconds >= 0 ? O.some(seconds) : O.none<number>();
    })
  );

const ensureSuccess = Effect.fnUntraced(function* (
  response: HttpClientResponse.HttpClientResponse,
  resource: string,
  url: string
): Effect.fn.Return<HttpClientResponse.HttpClientResponse, M365Error> {
  if (response.status >= 200 && response.status < 300) {
    return response;
  }

  if (response.status === 429 || response.status === 503) {
    const retryAfter = retryAfterSeconds(response);
    return yield* M365Error.fromReason("throttled", {
      resource,
      status: response.status,
      url,
      ...getSomesStruct({ retryAfterSeconds: retryAfter }),
    });
  }

  return yield* M365Error.fromReason("response status", { resource, status: response.status, url });
});

const isThrottled = (error: M365Error): boolean => error.reason === "throttled";

const isRejectedBeforeProcessing = (error: M365Error): boolean => isThrottled(error) && O.contains(error.status, 429);

const executeWithRetry = Effect.fnUntraced(function* (
  client: HttpClient.HttpClient,
  makeRequest: Effect.Effect<HttpClientRequest.HttpClientRequest, M365Error>,
  resource: string,
  url: string,
  remaining: number,
  isRetryable: (error: M365Error) => boolean = isThrottled
): Effect.fn.Return<HttpClientResponse.HttpClientResponse, M365Error> {
  const request = yield* makeRequest;
  const response = yield* client
    .execute(request)
    .pipe(Effect.mapError((cause) => M365Error.fromReason("transport", { cause, resource, url })));

  return yield* ensureSuccess(response, resource, url).pipe(
    Effect.catchIf(
      (error) => isRetryable(error) && remaining > 0,
      (error) =>
        error.retryAfterSeconds.pipe(
          O.getOrElse(() => DEFAULT_THROTTLE_RETRY_AFTER_SECONDS),
          Duration.seconds,
          Effect.sleep,
          Effect.flatMap(() => executeWithRetry(client, makeRequest, resource, url, remaining - 1, isRetryable))
        )
    )
  );
});

const decodeJsonResponse = Effect.fnUntraced(function* <Schema extends S.Top>(
  response: HttpClientResponse.HttpClientResponse,
  schema: Schema,
  resource: string,
  url: string
): Effect.fn.Return<Schema["Type"], M365Error, Schema["DecodingServices"]> {
  const body = yield* response.json.pipe(
    Effect.mapError((cause) =>
      M365Error.fromReason("response decoding", { cause, resource, status: response.status, url })
    )
  );
  return yield* S.decodeEffect(schema)(body).pipe(
    Effect.mapError((cause) =>
      M365Error.fromReason("response decoding", { cause, resource, status: response.status, url })
    )
  );
});

const isAmbiguousCreateFailure = (error: M365Error): boolean =>
  error.reason === "transport" || (isThrottled(error) && !isRejectedBeforeProcessing(error));

const replaysToTheSameFinalState = (call: M365WriteCall): boolean => !M365WriteMethod.is.POST(call.method);

const executeWrite = Effect.fnUntraced(function* (
  runtime: M365Runtime,
  call: M365WriteCall,
  replayable: boolean = replaysToTheSameFinalState(call)
): Effect.fn.Return<HttpClientResponse.HttpClientResponse, M365Error> {
  yield* Effect.annotateCurrentSpan({
    m365_method: call.method,
    m365_resource: call.resource,
  });
  const execute = (isRetryable: (error: M365Error) => boolean) =>
    executeWithRetry(
      runtime.client,
      signedWrite(runtime.auth, call),
      call.resource,
      call.url,
      runtime.config.maxRetries,
      isRetryable
    );

  return yield* replayable
    ? execute(isThrottled)
    : execute(isRejectedBeforeProcessing).pipe(
        Effect.mapError((error) =>
          isAmbiguousCreateFailure(error)
            ? M365Error.fromReason("ambiguous write", {
                cause: error,
                resource: call.resource,
                url: call.url,
                ...getSomesStruct({ status: error.status }),
              })
            : error
        )
      );
});

const executeBodilessWrite = (
  runtime: M365Runtime,
  method: M365WriteMethod,
  resource: string,
  url: string
): Effect.Effect<HttpClientResponse.HttpClientResponse, M365Error> =>
  executeWrite(runtime, M365WriteCall.make({ body: O.none(), headers: NO_HEADERS, method, resource, url }));

const executeJsonWrite = Effect.fnUntraced(function* <Schema extends S.Top>(
  runtime: M365Runtime,
  call: M365WriteCall,
  schema: Schema,
  replayable: boolean = replaysToTheSameFinalState(call)
): Effect.fn.Return<Schema["Type"], M365Error, Schema["DecodingServices"]> {
  const response = yield* executeWrite(runtime, call, replayable);
  return yield* decodeJsonResponse(response, schema, call.resource, call.url);
});

const executeUnrepeatableJsonWrite = <Schema extends S.Top>(
  runtime: M365Runtime,
  call: M365WriteCall,
  schema: Schema
): Effect.Effect<Schema["Type"], M365Error, Schema["DecodingServices"]> =>
  executeJsonWrite(runtime, call, schema, false).pipe(
    Effect.mapError((error) =>
      error.reason === "response decoding"
        ? M365Error.fromReason("ambiguous write", { resource: call.resource })
        : error
    )
  );

const executeJson = Effect.fnUntraced(function* <Schema extends S.Top>(
  runtime: M365Runtime,
  url: string,
  schema: Schema,
  resource: string,
  headers: RequestHeaders = NO_HEADERS
): Effect.fn.Return<Schema["Type"], M365Error, Schema["DecodingServices"]> {
  yield* Effect.annotateCurrentSpan({
    m365_resource: resource,
  });
  const response = yield* executeWithRetry(
    runtime.client,
    signedJsonGet(runtime.auth, url, headers),
    resource,
    url,
    runtime.config.maxRetries
  );
  return yield* decodeJsonResponse(response, schema, resource, url);
});

const executeBytes = Effect.fnUntraced(function* (
  runtime: M365Runtime,
  url: string,
  resource: string,
  makeRequest: Effect.Effect<HttpClientRequest.HttpClientRequest, M365Error> = unsignedGet(url)
): Effect.fn.Return<Uint8Array, M365Error> {
  const response = yield* executeWithRetry(runtime.client, makeRequest, resource, url, runtime.config.maxRetries);
  const buffer = yield* response.arrayBuffer.pipe(
    Effect.mapError((cause) =>
      M365Error.fromReason("response decoding", { cause, resource, status: response.status, url })
    )
  );
  const bytes = new Uint8Array(buffer);
  yield* Effect.annotateCurrentSpan({
    m365_download_size_bytes: bytes.byteLength,
  });
  return bytes;
});

const annotateCollectionCount = Effect.fnUntraced(function* <
  Collection extends { readonly value: ReadonlyArray<unknown> },
>(collection: Collection): Effect.fn.Return<Collection> {
  yield* Effect.annotateCurrentSpan({
    m365_result_count: A.length(collection.value),
  });
  return collection;
});

const protectedByExtension = (item: GraphDriveItem): boolean =>
  pipe(
    item.name,
    O.exists((name) => {
      const lower = Str.toLowerCase(name);
      return A.some(PROTECTED_EXTENSIONS, (extension) => Str.endsWith(extension)(lower));
    })
  );

const driveItemDownloadUrl = (item: GraphDriveItem, resource: string, url: string): Effect.Effect<string, M365Error> =>
  pipe(
    item["@microsoft.graph.downloadUrl"],
    O.match({
      onNone: () =>
        M365Error.failEffectFromReason("response decoding", {
          itemId: item.id,
          resource,
          url,
        }),
      onSome: Effect.succeed,
    })
  );

const isTrustedGraphLink = (
  config: M365ServiceConfig,
  link: string,
  resource: string
): Effect.Effect<boolean, M365Error> =>
  Effect.try({
    try: () => {
      const base = new URL(config.graphBaseUrl);
      const candidate = new URL(link);
      const basePathWithBoundary = Str.endsWith("/")(base.pathname) ? base.pathname : `${base.pathname}/`;

      return (
        candidate.origin === base.origin &&
        (candidate.pathname === base.pathname || Str.startsWith(basePathWithBoundary)(candidate.pathname))
      );
    },
    catch: (cause) => M365Error.fromReason("request encoding", { cause, resource, url: link }),
  });

const trustedGraphLink = (
  config: M365ServiceConfig,
  link: string,
  resource: string
): Effect.Effect<string, M365Error> =>
  pipe(
    isTrustedGraphLink(config, link, resource),
    Effect.flatMap((isTrusted) =>
      isTrusted ? Effect.succeed(link) : M365Error.failEffectFromReason("request encoding", { resource, url: link })
    )
  );

const deltaUrl = (config: M365ServiceConfig, request: M365DeltaDriveItemsRequest): Effect.Effect<string, M365Error> =>
  pipe(
    request.deltaLink,
    O.match({
      onNone: () => Effect.succeed(graphUrl(config, `/drives/${request.driveId}/root/delta`)),
      onSome: (link) => trustedGraphLink(config, link, "driveItems"),
    })
  );

const signedInUserPath = (
  config: M365ServiceConfig,
  path: string,
  resource: string
): Effect.Effect<string, M365Error> =>
  M365Lane.is["app-only"](config.lane)
    ? M365Error.failEffectFromReason("request encoding", { resource })
    : Effect.succeed(path);

const mailboxPath = (
  config: M365ServiceConfig,
  userId: O.Option<string>,
  suffix: string,
  resource: string
): Effect.Effect<string, M365Error> =>
  pipe(
    userId,
    O.match({
      onNone: () => signedInUserPath(config, `/me/${suffix}`, resource),
      onSome: (id) => Effect.succeed(`/users/${id}/${suffix}`),
    })
  );

const mailboxUrl = (
  config: M365ServiceConfig,
  userId: O.Option<string>,
  suffix: string,
  resource: string,
  params: ReadonlyArray<QueryParam> = []
): Effect.Effect<string, M365Error> =>
  pipe(
    mailboxPath(config, userId, suffix, resource),
    Effect.map((path) => graphUrl(config, path, params))
  );

const bodyContentTypeHeaders: (bodyContentType: O.Option<GraphBodyContentType>) => RequestHeaders = O.match({
  onNone: () => NO_HEADERS,
  onSome: (contentType) => ({ prefer: `outlook.body-content-type="${contentType}"` }),
});

const encodeWriteBody = <Sch extends S.Top>(schema: Sch, resource: string) => {
  const encode = S.encodeEffect(schema);

  return (value: Sch["Type"]): Effect.Effect<Sch["Encoded"], M365Error, Sch["EncodingServices"]> =>
    encode(value).pipe(Effect.mapError((cause) => M365Error.fromReason("request encoding", { cause, resource })));
};

const encodeEventDraft = encodeWriteBody(M365EventDraft, "events");
const encodeEventPatch = encodeWriteBody(M365EventPatch, "events");
const encodeMasterCategoryDraft = encodeWriteBody(M365MasterCategoryDraft, "masterCategories");

const idempotencyKeyFields = flow(
  O.map((key: M365IdempotencyKey) => ({
    singleValueExtendedProperties: [{ id: M365_IDEMPOTENCY_KEY_PROPERTY_ID, value: key }],
    transactionId: key,
  })),
  O.getOrElse(() => ({}))
);

const idempotencyKeyFilter = (key: M365IdempotencyKey): string =>
  `singleValueExtendedProperties/Any(ep: ep/id eq '${M365_IDEMPOTENCY_KEY_PROPERTY_ID}' and ep/value eq '${key}')`;

const IDEMPOTENCY_KEY_EXPAND = `singleValueExtendedProperties($filter=id eq '${M365_IDEMPOTENCY_KEY_PROPERTY_ID}')`;
const ATTACHMENT_METADATA_SELECT = "id,name,contentType,size,isInline,lastModifiedDateTime";
const CONFLICT_STATUS = 409;

const normalizeCategoryName = flow(Str.trim, Str.toLowerCase);

const changeKeyHeaders: (changeKey: O.Option<string>) => RequestHeaders = O.match({
  onNone: () => NO_HEADERS,
  onSome: (key) => ({ "if-match": `W/"${key}"` }),
});

const graphRecipients = A.map((address: M365MailAddress) => ({ emailAddress: { address } }));

const draftMessageBody = (draft: M365MailDraft) => ({
  bccRecipients: graphRecipients(draft.bccRecipients),
  body: { content: draft.body.content, contentType: draft.body.contentType },
  ccRecipients: graphRecipients(draft.ccRecipients),
  subject: draft.subject,
  toRecipients: graphRecipients(draft.toRecipients),
});

const RESPONSE_DRAFT_ACTION = {
  forward: "createForward",
  reply: "createReply",
  "reply-all": "createReplyAll",
} satisfies Record<M365DraftResponseKind, string>;

const presentField = <A>(key: string, value: O.Option<A>): Readonly<Record<string, A>> =>
  O.match(value, { onNone: () => ({}), onSome: (present) => ({ [key]: present }) });

const responseDraftBody = (request: M365CreateResponseDraftRequest) => ({
  ...presentField("comment", request.comment),
  ...presentField(
    "toRecipients",
    pipe(request.toRecipients, O.liftPredicate(A.isReadonlyArrayNonEmpty), O.map(graphRecipients))
  ),
});

const draftPatchBody = (patch: M365MailDraftPatch) => ({
  ...presentField("bccRecipients", O.map(patch.bccRecipients, graphRecipients)),
  ...presentField(
    "body",
    O.map(patch.body, (body) => ({ content: body.content, contentType: body.contentType }))
  ),
  ...presentField("ccRecipients", O.map(patch.ccRecipients, graphRecipients)),
  ...presentField("subject", patch.subject),
  ...presentField("toRecipients", O.map(patch.toRecipients, graphRecipients)),
});

const patchRecipientCount = (patch: M365MailDraftPatch): number =>
  pipe([patch.bccRecipients, patch.ccRecipients, patch.toRecipients], A.getSomes, A.flatten, A.length);

const FILE_ATTACHMENT_ODATA_TYPE = "#microsoft.graph.fileAttachment";
const UPLOAD_CHUNK_CONTENT_TYPE = "application/octet-stream";
const UPLOAD_CHUNK_RESOURCE = "attachmentUploadChunks";

const GraphUploadUrl = S.String.check(
  S.makeFilter(
    Str.startsWith("https://"),
    $I.annote("GraphUploadUrl", {
      title: "Graph upload URL",
      description:
        "An https upload-session URL returned by Microsoft Graph. It carries its own short-lived token in the query string and receives the bytes unsigned, so any other scheme is refused.",
      message: "Upload session URLs must use https.",
    })
  )
).pipe(
  $I.annoteSchema("GraphUploadUrl", {
    description: "Pre-authenticated https upload-session URL returned by Microsoft Graph (never logged).",
  })
);

class GraphUploadSession extends S.Opaque<GraphUploadSession, { readonly brand: unique symbol }>()(
  S.Struct({
    uploadUrl: GraphUploadUrl,
  }).pipe(
    $I.annoteSchema("GraphUploadSession", {
      description: "Microsoft Graph attachment upload session (the pre-authenticated chunk URL only).",
    })
  )
) {}

class M365UploadChunk extends S.Opaque<M365UploadChunk, { readonly brand: unique symbol }>()(
  S.Struct({
    bytes: S.Uint8Array,
    start: S.Natural,
    total: S.Natural,
  }).pipe(
    $I.annoteSchema("M365UploadChunk", {
      description: "One byte range of an attachment upload session: its bytes, start offset and the total size.",
    })
  )
) {}

const uploadChunks = (content: Uint8Array): ReadonlyArray<M365UploadChunk> =>
  A.makeBy(Math.ceil(content.byteLength / M365_ATTACHMENT_UPLOAD_CHUNK_BYTES), (index) => {
    const start = index * M365_ATTACHMENT_UPLOAD_CHUNK_BYTES;
    return M365UploadChunk.make({
      bytes: content.subarray(start, start + M365_ATTACHMENT_UPLOAD_CHUNK_BYTES),
      start,
      total: content.byteLength,
    });
  });

const unsignedChunkPut = (
  uploadUrl: string,
  chunk: M365UploadChunk
): Effect.Effect<HttpClientRequest.HttpClientRequest, M365Error> =>
  Effect.succeed(
    pipe(
      HttpClientRequest.put(uploadUrl),
      HttpClientRequest.bodyUint8Array(chunk.bytes, UPLOAD_CHUNK_CONTENT_TYPE),
      HttpClientRequest.setHeader(
        "content-range",
        `bytes ${chunk.start}-${chunk.start + chunk.bytes.byteLength - 1}/${chunk.total}`
      )
    )
  );

const attachmentIdFromLocation = (location: string, uploadUrl: string): O.Option<string> =>
  pipe(
    O.liftThrowable(() => new URL(location, uploadUrl).pathname)(),
    O.flatMap(flow(Str.split("/"), A.last)),
    O.map((segment) =>
      pipe(
        Str.match(/\('([^']+)'\)$/)(segment),
        O.flatMap(A.get(1)),
        O.getOrElse(() => segment)
      )
    ),
    O.flatMap(O.liftThrowable(decodeURIComponent)),
    O.filter(Str.isNonEmpty)
  );

const uploadAttachmentInChunks = Effect.fnUntraced(function* (
  runtime: M365Runtime,
  sessionUrl: string,
  request: M365AddMessageAttachmentRequest
): Effect.fn.Return<GraphAttachment, M365Error> {
  const size = request.content.byteLength;
  const session = yield* executeJsonWrite(
    runtime,
    M365WriteCall.make({
      body: O.some({
        AttachmentItem: { attachmentType: "file", contentType: request.contentType, name: request.name, size },
      }),
      headers: NO_HEADERS,
      method: "POST",
      resource: "attachments",
      url: sessionUrl,
    }),
    GraphUploadSession
  );
  const chunks = uploadChunks(request.content);
  const tokenFreeErrorUrl = sessionUrl;
  const uploadUrlTracingDisabled = constTrue;
  yield* Effect.annotateCurrentSpan({ m365_upload_chunk_count: A.length(chunks) });
  const responses = yield* Effect.forEach(
    chunks,
    (chunk) =>
      executeWithRetry(
        runtime.client,
        unsignedChunkPut(session.uploadUrl, chunk),
        UPLOAD_CHUNK_RESOURCE,
        tokenFreeErrorUrl,
        runtime.config.maxRetries
      ),
    { concurrency: 1 }
  ).pipe(Effect.provideService(HttpClient.TracerDisabledWhen, uploadUrlTracingDisabled));
  const id = yield* pipe(
    A.last(responses),
    O.flatMapNullishOr((response) => response.headers.location),
    O.flatMap((location) => attachmentIdFromLocation(location, session.uploadUrl)),
    O.match({
      onNone: () =>
        M365Error.failEffectFromReason("response decoding", { resource: UPLOAD_CHUNK_RESOURCE, url: sessionUrl }),
      onSome: Effect.succeed,
    })
  );
  return GraphAttachment.make({
    "@odata.type": O.some(FILE_ATTACHMENT_ODATA_TYPE),
    contentType: O.some(request.contentType),
    id,
    name: O.some(request.name),
    size: O.some(size),
  });
});

const loadEnvConfig = Effect.fn("M365.loadEnvConfig")(function* () {
  const tenantId = yield* Config.String("M365_TENANT_ID");
  const clientId = yield* Config.String("M365_CLIENT_ID");
  const authority = yield* Config.String("M365_AUTHORITY").pipe(Config.option);
  const graphBaseUrl = yield* Config.String("M365_GRAPH_BASE_URL").pipe(Config.option);
  const maxRetries = yield* Config.Int("M365_MAX_RETRIES").pipe(Config.option);
  const redirectUri = yield* Config.String("M365_REDIRECT_URI").pipe(Config.option);
  const scopesText = yield* Config.String("M365_SCOPES").pipe(Config.option);
  const tokenCachePath = yield* Config.String("M365_TOKEN_CACHE_PATH").pipe(Config.option);
  const scopes = yield* pipe(
    scopesText,
    O.match({
      onNone: () => Effect.succeed(O.none<M365ConfigInput["scopes"]>()),
      onSome: (value) =>
        decodeM365ScopesFromCsv(value).pipe(
          Effect.asSome,
          Effect.mapError((cause) => M365Error.fromReason("config", { cause }))
        ),
    })
  );

  return yield* decodeM365ConfigInput({
    clientId,
    tenantId,
    ...getSomesStruct({
      authority,
      graphBaseUrl,
      maxRetries,
      redirectUri,
      scopes,
      tokenCachePath,
    }),
  }).pipe(Effect.mapError((cause) => M365Error.fromReason("config", { cause })));
});

const listMasterCategories = Effect.fnUntraced(function* (
  runtime: M365Runtime,
  userId: O.Option<string>
): Effect.fn.Return<M365OutlookCategoryCollection, M365Error> {
  const url = yield* mailboxUrl(runtime.config, userId, "outlook/masterCategories", "masterCategories");
  return yield* executeJson(runtime, url, M365OutlookCategoryCollection, "masterCategories");
});

const createMasterCategory = Effect.fnUntraced(function* (
  runtime: M365Runtime,
  userId: O.Option<string>,
  category: M365MasterCategoryDraft
): Effect.fn.Return<GraphOutlookCategory, M365Error> {
  const url = yield* mailboxUrl(runtime.config, userId, "outlook/masterCategories", "masterCategories");
  const body = yield* encodeMasterCategoryDraft(category);
  return yield* executeJsonWrite(
    runtime,
    M365WriteCall.make({
      body: O.some(body),
      headers: NO_HEADERS,
      method: "POST",
      resource: "masterCategories",
      url,
    }),
    GraphOutlookCategory
  );
});

const createMasterCategoryUnlessPresent = (
  runtime: M365Runtime,
  userId: O.Option<string>,
  category: M365MasterCategoryDraft
): Effect.Effect<O.Option<GraphOutlookCategory>, M365Error> =>
  createMasterCategory(runtime, userId, category).pipe(
    Effect.asSome,
    Effect.catchIf(
      (error) => error.reason === "response status" && O.contains(error.status, CONFLICT_STATUS),
      () => Effect.succeedNone
    )
  );

const ContactFromWire = S.Record(S.String, S.Unknown).pipe(
  S.decodeTo(S.toType(GraphContact), {
    decode: SchemaGetter.transformEffect((wire) =>
      S.decodeUnknownEffect(GraphContact)(wire).pipe(
        Effect.mapBoth({
          onFailure: (error) => error.issue,
          onSuccess: (contact) => GraphContact.make({ ...contact, rawJson: O.some(wire) }),
        })
      )
    ),
    encode: SchemaGetter.transformEffect((contact) =>
      O.match(contact.rawJson, {
        onSome: Effect.succeed,
        onNone: () => S.encodeEffect(GraphContact)(contact).pipe(Effect.mapError((error) => error.issue)),
      })
    ),
  }),
  $I.annoteSchema("ContactFromWire", {
    description:
      "Full-fidelity private contact export paired with the typed read model: the complete Graph wire object is kept for the private pre-seed backup.",
  })
);
const ContactPageFromWire = GraphCollection(ContactFromWire);

const contactSuffix = (folderId: O.Option<string>): string =>
  O.match(folderId, {
    onNone: () => "contacts",
    onSome: (id) => `contactFolders/${id}/contacts`,
  });

const contactPageUrl = Effect.fnUntraced(function* (
  runtime: M365Runtime,
  userId: O.Option<string>,
  suffix: string,
  nextLink: O.Option<string>,
  params: ReadonlyArray<QueryParam> = []
) {
  const base = yield* mailboxUrl(runtime.config, userId, suffix, "contacts", params);
  if (O.isNone(nextLink)) return base;
  const link = yield* trustedGraphLink(runtime.config, nextLink.value, "contacts");
  const staysInThisMailboxCollection = yield* Effect.try({
    try: () => {
      const candidate = new URL(link);
      const expected = new URL(base);
      return (
        decodeURIComponent(candidate.pathname) === decodeURIComponent(expected.pathname) &&
        candidate.username === "" &&
        candidate.password === ""
      );
    },
    catch: () => M365Error.fromReason("request encoding", { resource: "contacts" }),
  });
  return yield* staysInThisMailboxCollection
    ? Effect.succeed(link)
    : M365Error.failEffectFromReason("request encoding", { resource: "contacts" });
});

const createContactResource = Effect.fnUntraced(function* <Sch extends S.Top>(
  runtime: M365Runtime,
  url: string,
  body: unknown,
  schema: Sch
): Effect.fn.Return<Sch["Type"], M365Error, Sch["DecodingServices"]> {
  const noReplay = M365Runtime.make({
    ...runtime,
    config: M365ServiceConfig.make({ ...runtime.config, maxRetries: S.Natural.make(0) }),
  });
  return yield* executeUnrepeatableJsonWrite(
    noReplay,
    M365WriteCall.make({ body: O.some(body), headers: NO_HEADERS, method: "POST", resource: "contacts", url }),
    schema
  );
});

const makeService = (runtime: M365Runtime): M365Shape => ({
  createContact: Effect.fn("M365.createContact")(function* (rawRequest) {
    const request = yield* decodeRequest(M365CreateContactRequest, "contacts")(rawRequest);
    const url = yield* mailboxUrl(runtime.config, request.userId, contactSuffix(request.folderId), "contacts");
    const body = yield* encodeWriteBody(M365ContactDraft, "contacts")(request.contact);
    return yield* createContactResource(runtime, url, body, ContactFromWire);
  }),
  createContactFolder: Effect.fn("M365.createContactFolder")(function* (rawRequest) {
    const request = yield* decodeRequest(M365CreateContactFolderRequest, "contactFolders")(rawRequest);
    const url = yield* mailboxUrl(runtime.config, request.userId, "contactFolders", "contactFolders");
    return yield* createContactResource(runtime, url, { displayName: request.displayName }, GraphContactFolder);
  }),
  listContacts: Effect.fn("M365.listContacts")(function* (rawRequest) {
    const request = yield* decodeRequest(M365ListContactsRequest, "contacts")(rawRequest);
    const url = yield* contactPageUrl(runtime, request.userId, contactSuffix(request.folderId), request.nextLink, [
      [
        "$expand",
        request.expandMarker
          ? O.some(`singleValueExtendedProperties($filter=id eq '${M365_CONTACT_SEED_PROPERTY_ID}')`)
          : O.none(),
      ],
    ]);
    return yield* executeJson(runtime, url, ContactPageFromWire, "contacts");
  }),
  listContactFolders: Effect.fn("M365.listContactFolders")(function* (rawRequest) {
    const request = yield* decodeRequest(M365ListContactFoldersRequest, "contactFolders")(rawRequest);
    const suffix = O.match(request.parentFolderId, {
      onNone: () => "contactFolders",
      onSome: (id) => `contactFolders/${id}/childFolders`,
    });
    const url = yield* contactPageUrl(runtime, request.userId, suffix, request.nextLink);
    return yield* executeJson(runtime, url, M365ContactFolderCollection, "contactFolders");
  }),
  deleteContact: Effect.fn("M365.deleteContact")(function* (rawRequest) {
    const request = yield* decodeRequest(M365DeleteContactRequest, "contacts")(rawRequest);
    const url = yield* mailboxUrl(
      runtime.config,
      request.userId,
      `${contactSuffix(request.folderId)}/${request.contactId}`,
      "contacts"
    );
    yield* executeWrite(
      runtime,
      M365WriteCall.make({
        body: O.none(),
        headers: changeKeyHeaders(request.changeKey),
        method: "DELETE",
        resource: "contacts",
        url,
      })
    );
  }),
  deleteContactFolder: Effect.fn("M365.deleteContactFolder")(function* (rawRequest) {
    const request = yield* decodeRequest(M365DeleteContactFolderRequest, "contactFolders")(rawRequest);
    const url = yield* mailboxUrl(
      runtime.config,
      request.userId,
      `contactFolders/${request.folderId}`,
      "contactFolders"
    );
    yield* executeBodilessWrite(runtime, "DELETE", "contactFolders", url);
  }),
  addMessageAttachment: Effect.fn("M365.addMessageAttachment")(function* (rawRequest) {
    const request = yield* decodeRequest(M365AddMessageAttachmentRequest, "attachments")(rawRequest);
    const size = request.content.byteLength;
    const attachmentsSuffix = `messages/${request.messageId}/attachments`;
    yield* Effect.annotateCurrentSpan({ m365_attachment_size_bytes: size });
    if (size === 0 || size > M365_ATTACHMENT_MAX_BYTES) {
      return yield* M365Error.failEffectFromReason("request encoding", { resource: "attachments" });
    }
    if (size > M365_ATTACHMENT_SINGLE_REQUEST_MAX_BYTES) {
      const sessionUrl = yield* mailboxUrl(
        runtime.config,
        request.userId,
        `${attachmentsSuffix}/createUploadSession`,
        "attachments"
      );
      return yield* uploadAttachmentInChunks(runtime, sessionUrl, request);
    }
    const url = yield* mailboxUrl(runtime.config, request.userId, attachmentsSuffix, "attachments");
    return yield* executeJsonWrite(
      runtime,
      M365WriteCall.make({
        body: O.some({
          "@odata.type": FILE_ATTACHMENT_ODATA_TYPE,
          contentBytes: Base64.encode(request.content),
          contentType: request.contentType,
          name: request.name,
        }),
        headers: NO_HEADERS,
        method: "POST",
        resource: "attachments",
        url,
      }),
      GraphAttachment
    );
  }),
  createDraftMessage: Effect.fn("M365.createDraftMessage")(function* (rawRequest) {
    const request = yield* decodeRequest(M365CreateDraftMessageRequest, "messages")(rawRequest);
    const url = yield* mailboxUrl(runtime.config, request.userId, "messages", "messages");
    yield* Effect.annotateCurrentSpan({
      m365_recipient_count:
        A.length(request.draft.toRecipients) +
        A.length(request.draft.ccRecipients) +
        A.length(request.draft.bccRecipients),
    });
    return yield* executeUnrepeatableJsonWrite(
      runtime,
      M365WriteCall.make({
        body: O.some(draftMessageBody(M365MailDraft.make(request.draft))),
        headers: NO_HEADERS,
        method: "POST",
        resource: "messages",
        url,
      }),
      GraphMessage
    );
  }),
  createEvent: Effect.fn("M365.createEvent")(function* (rawRequest) {
    const request = yield* decodeRequest(M365CreateEventRequest, "events")(rawRequest);
    const url = yield* mailboxUrl(runtime.config, request.userId, "events", "events");
    const event = yield* encodeEventDraft(M365EventDraft.make(request.event));
    yield* Effect.annotateCurrentSpan({ m365_has_idempotency_key: O.isSome(request.idempotencyKey) });
    return yield* executeUnrepeatableJsonWrite(
      runtime,
      M365WriteCall.make({
        body: O.some({ ...event, ...idempotencyKeyFields(request.idempotencyKey) }),
        headers: NO_HEADERS,
        method: "POST",
        resource: "events",
        url,
      }),
      GraphEvent
    );
  }),
  createMasterCategory: Effect.fn("M365.createMasterCategory")(function* (rawRequest) {
    const request = yield* decodeRequest(M365CreateMasterCategoryRequest, "masterCategories")(rawRequest);
    return yield* createMasterCategory(runtime, request.userId, M365MasterCategoryDraft.make(request.category));
  }),
  createResponseDraft: Effect.fn("M365.createResponseDraft")(function* (rawRequest) {
    const request = yield* decodeRequest(M365CreateResponseDraftRequest, "messages")(rawRequest);
    const url = yield* mailboxUrl(
      runtime.config,
      request.userId,
      `messages/${request.messageId}/${RESPONSE_DRAFT_ACTION[request.kind]}`,
      "messages"
    );
    yield* Effect.annotateCurrentSpan({
      m365_recipient_count: A.length(request.toRecipients),
      m365_response_kind: request.kind,
    });
    return yield* executeUnrepeatableJsonWrite(
      runtime,
      M365WriteCall.make({
        body: O.some(responseDraftBody(request)),
        headers: NO_HEADERS,
        method: "POST",
        resource: "messages",
        url,
      }),
      GraphMessage
    );
  }),
  deleteDraftMessage: Effect.fn("M365.deleteDraftMessage")(function* (rawRequest) {
    const request = yield* decodeRequest(M365DeleteDraftMessageRequest, "messages")(rawRequest);
    const url = yield* mailboxUrl(runtime.config, request.userId, `messages/${request.messageId}`, "messages");
    yield* executeBodilessWrite(runtime, "DELETE", "messages", url);
  }),
  deleteEvent: Effect.fn("M365.deleteEvent")(function* (rawRequest) {
    const request = yield* decodeRequest(M365DeleteEventRequest, "events")(rawRequest);
    const url = yield* mailboxUrl(runtime.config, request.userId, `events/${request.eventId}`, "events");
    yield* executeWrite(
      runtime,
      M365WriteCall.make({
        body: O.none(),
        headers: changeKeyHeaders(request.changeKey),
        method: "DELETE",
        resource: "events",
        url,
      })
    );
  }),
  deltaDriveItems: Effect.fn("M365.deltaDriveItems")(function* (rawRequest) {
    const request = yield* decodeRequest(M365DeltaDriveItemsRequest, "driveItems")(rawRequest);
    const url = yield* deltaUrl(runtime.config, request);
    const collection = yield* executeJson(runtime, url, M365DriveItemCollection, "driveItems");
    return yield* annotateCollectionCount(collection);
  }),
  downloadDriveItemContent: Effect.fn("M365.downloadDriveItemContent")(function* (rawRequest) {
    const request = yield* decodeRequest(M365DownloadDriveItemContentRequest, "driveItems")(rawRequest);
    const url = graphUrl(runtime.config, `/drives/${request.driveId}/items/${request.itemId}`, [
      ["$select", O.some(GRAPH_DRIVE_ITEM_SELECT)],
    ]);
    const item = yield* executeJson(runtime, url, GraphDriveItem, "driveItems");
    yield* Effect.annotateCurrentSpan({
      m365_item_size_bytes: O.getOrUndefined(item.size),
    });

    if (protectedByExtension(item)) {
      return M365SkippedEncryptedItem.make({ item, reason: ENCRYPTED_SKIP_REASON });
    }

    const downloadUrl = yield* driveItemDownloadUrl(item, "driveItems", url);
    const bytes = yield* executeBytes(runtime, downloadUrl, "driveItemContent");
    return M365DownloadedContent.make({ bytes, item });
  }),
  downloadMessageAttachment: Effect.fn("M365.downloadMessageAttachment")(function* (rawRequest) {
    const request = yield* decodeRequest(M365DownloadMessageAttachmentRequest, "attachments")(rawRequest);
    const url = yield* mailboxUrl(
      runtime.config,
      request.userId,
      `messages/${request.messageId}/attachments/${request.attachmentId}/$value`,
      "attachments"
    );
    const bytes = yield* executeBytes(runtime, url, "attachmentContent", signedGetWithoutJsonAccept(runtime.auth, url));
    return M365AttachmentContent.make({ bytes });
  }),
  ensureMasterCategories: Effect.fn("M365.ensureMasterCategories")(function* (rawRequest) {
    const request = yield* decodeRequest(M365EnsureMasterCategoriesRequest, "masterCategories")(rawRequest);
    const present = yield* listMasterCategories(runtime, request.userId);
    const presentNames = HashSet.fromIterable(
      A.map(present.value, (category) => normalizeCategoryName(category.displayName))
    );
    const isPresent = (category: M365MasterCategoryDraft): boolean =>
      HashSet.has(presentNames, normalizeCategoryName(category.displayName));
    const attempts = yield* Effect.forEach(
      A.filter(request.categories, P.not(isPresent)),
      (category) =>
        createMasterCategoryUnlessPresent(runtime, request.userId, category).pipe(
          Effect.map((created) => ({ created, displayName: category.displayName }))
        ),
      { concurrency: 1 }
    );
    const created = A.getSomes(A.map(attempts, (attempt) => attempt.created));
    yield* Effect.annotateCurrentSpan({ m365_created_count: A.length(created) });
    return M365EnsuredMasterCategories.make({
      created,
      existing: pipe(
        A.filter(request.categories, isPresent),
        A.appendAll(A.filter(attempts, (attempt) => O.isNone(attempt.created))),
        A.map((category) => category.displayName)
      ),
    });
  }),
  findEventsByIdempotencyKey: Effect.fn("M365.findEventsByIdempotencyKey")(function* (rawRequest) {
    const request = yield* decodeRequest(M365FindEventsByIdempotencyKeyRequest, "events")(rawRequest);
    const url = yield* mailboxUrl(runtime.config, request.userId, "events", "events", [
      ["$expand", O.some(IDEMPOTENCY_KEY_EXPAND)],
      ["$filter", O.some(idempotencyKeyFilter(request.idempotencyKey))],
    ]);
    const collection = yield* executeJson(runtime, url, M365EventCollection, "events");
    return yield* annotateCollectionCount(collection);
  }),
  getEvent: Effect.fn("M365.getEvent")(function* (rawRequest) {
    const request = yield* decodeRequest(M365GetEventRequest, "events")(rawRequest);
    const url = yield* mailboxUrl(runtime.config, request.userId, `events/${request.eventId}`, "events");
    return yield* executeJson(runtime, url, GraphEvent, "events");
  }),
  getListItem: Effect.fn("M365.getListItem")(function* (rawRequest) {
    const request = yield* decodeRequest(M365GetListItemRequest, "listItems")(rawRequest);
    const url = graphUrl(runtime.config, `/sites/${request.siteId}/lists/${request.listId}/items/${request.itemId}`, [
      ["$expand", O.some("fields")],
    ]);
    return yield* executeJson(runtime, url, GraphListItem, "listItems");
  }),
  getMailFolder: Effect.fn("M365.getMailFolder")(function* (rawRequest) {
    const request = yield* decodeRequest(M365GetMailFolderRequest, "mailFolders")(rawRequest);
    const url = yield* mailboxUrl(runtime.config, request.userId, `mailFolders/${request.folder}`, "mailFolders");
    return yield* executeJson(runtime, url, GraphMailFolder, "mailFolders");
  }),
  getMessage: Effect.fn("M365.getMessage")(function* (rawRequest) {
    const request = yield* decodeRequest(M365GetMessageRequest, "messages")(rawRequest);
    const url = yield* mailboxUrl(runtime.config, request.userId, `messages/${request.messageId}`, "messages", [
      ["$select", request.select],
    ]);
    return yield* executeJson(runtime, url, GraphMessage, "messages", bodyContentTypeHeaders(request.bodyContentType));
  }),
  getMessageAuthoredText: Effect.fn("M365.getMessageAuthoredText")(function* (rawRequest) {
    const request = yield* decodeRequest(M365GetMessageRequest, "messages")(rawRequest);
    const url = yield* mailboxUrl(runtime.config, request.userId, `messages/${request.messageId}`, "messages", [
      ["$select", O.some(AUTHORED_TEXT_SELECT)],
    ]);
    return yield* executeJson(runtime, url, GraphMessageAuthoredText, "messages", PREFER_TEXT_BODY);
  }),
  getSite: Effect.fn("M365.getSite")(function* (rawRequest) {
    const request = yield* decodeRequest(M365GetSiteRequest, "sites")(rawRequest);
    const url = graphUrl(runtime.config, `/sites/${request.siteId}`);
    return yield* executeJson(runtime, url, GraphSite, "sites");
  }),
  listDriveItemVersions: Effect.fn("M365.listDriveItemVersions")(function* (rawRequest) {
    const request = yield* decodeRequest(M365ListDriveItemVersionsRequest, "driveItemVersions")(rawRequest);
    const url = graphUrl(runtime.config, `/drives/${request.driveId}/items/${request.itemId}/versions`);
    const collection = yield* executeJson(runtime, url, M365DriveItemVersionCollection, "driveItemVersions");
    return yield* annotateCollectionCount(collection);
  }),
  listDrives: Effect.fn("M365.listDrives")(function* (rawRequest) {
    const request = yield* decodeRequest(M365ListDrivesRequest, "drives")(rawRequest);
    const path = yield* pipe(
      request.siteId,
      O.match({
        onNone: () => signedInUserPath(runtime.config, "/me/drives", "drives"),
        onSome: (siteId) => Effect.succeed(`/sites/${siteId}/drives`),
      })
    );
    const collection = yield* executeJson(runtime, graphUrl(runtime.config, path), M365DriveCollection, "drives");
    return yield* annotateCollectionCount(collection);
  }),
  listEvents: Effect.fn("M365.listEvents")(function* (rawRequest) {
    const request = yield* decodeRequest(M365ListEventsRequest, "events")(rawRequest);
    const url = yield* mailboxUrl(runtime.config, request.userId, "events", "events", [["$top", request.top]]);
    const collection = yield* executeJson(runtime, url, M365EventCollection, "events");
    return yield* annotateCollectionCount(collection);
  }),
  listMasterCategories: Effect.fn("M365.listMasterCategories")(function* (rawRequest) {
    const request = yield* decodeRequest(M365ListMasterCategoriesRequest, "masterCategories")(rawRequest);
    const collection = yield* listMasterCategories(runtime, request.userId);
    return yield* annotateCollectionCount(collection);
  }),
  listMessageAttachments: Effect.fn("M365.listMessageAttachments")(function* (rawRequest) {
    const request = yield* decodeRequest(M365ListMessageAttachmentsRequest, "attachments")(rawRequest);
    const url = yield* mailboxUrl(
      runtime.config,
      request.userId,
      `messages/${request.messageId}/attachments`,
      "attachments",
      [["$select", O.some(ATTACHMENT_METADATA_SELECT)]]
    );
    const collection = yield* executeJson(runtime, url, M365AttachmentCollection, "attachments");
    return yield* annotateCollectionCount(collection);
  }),
  listMessages: Effect.fn("M365.listMessages")(function* (rawRequest) {
    const request = yield* decodeRequest(M365ListMessagesRequest, "messages")(rawRequest);
    const url = yield* pipe(
      request.nextLink,
      O.match({
        onNone: () =>
          mailboxUrl(runtime.config, request.userId, "messages", "messages", [
            ["$filter", request.filter],
            ["$orderby", request.orderby],
            ["$select", request.select],
            ["$top", request.top],
          ]),
        onSome: (link) => trustedGraphLink(runtime.config, link, "messages"),
      })
    );
    const collection = yield* executeJson(
      runtime,
      url,
      M365MessageCollection,
      "messages",
      bodyContentTypeHeaders(request.bodyContentType)
    );
    return yield* annotateCollectionCount(collection);
  }),
  listSites: Effect.fn("M365.listSites")(function* (rawRequest) {
    const request = yield* decodeRequest(M365ListSitesRequest, "sites")(rawRequest);
    const collection = yield* executeJson(
      runtime,
      graphUrl(runtime.config, "/sites", [["search", O.some(request.search)]]),
      M365SiteCollection,
      "sites"
    );
    return yield* annotateCollectionCount(collection);
  }),
  sendDraftMessage: Effect.fn("M365.sendDraftMessage")(function* (rawRequest) {
    const request = yield* decodeRequest(M365SendDraftMessageRequest, "messages")(rawRequest);
    const url = yield* mailboxUrl(runtime.config, request.userId, `messages/${request.messageId}/send`, "messages");
    yield* executeBodilessWrite(runtime, "POST", "messages", url);
  }),
  updateDraftMessage: Effect.fn("M365.updateDraftMessage")(function* (rawRequest) {
    const request = yield* decodeRequest(M365UpdateDraftMessageRequest, "messages")(rawRequest);
    const url = yield* mailboxUrl(runtime.config, request.userId, `messages/${request.messageId}`, "messages");
    const patch = M365MailDraftPatch.make(request.patch);
    yield* Effect.annotateCurrentSpan({ m365_recipient_count: patchRecipientCount(patch) });
    return yield* executeUnrepeatableJsonWrite(
      runtime,
      M365WriteCall.make({
        body: O.some(draftPatchBody(patch)),
        headers: changeKeyHeaders(request.changeKey),
        method: "PATCH",
        resource: "messages",
        url,
      }),
      GraphMessage
    );
  }),
  updateEvent: Effect.fn("M365.updateEvent")(function* (rawRequest) {
    const request = yield* decodeRequest(M365UpdateEventRequest, "events")(rawRequest);
    const url = yield* mailboxUrl(runtime.config, request.userId, `events/${request.eventId}`, "events");
    const body = yield* encodeEventPatch(M365EventPatch.make(request.patch));
    return yield* executeJsonWrite(
      runtime,
      M365WriteCall.make({ body: O.some(body), headers: NO_HEADERS, method: "PATCH", resource: "events", url }),
      GraphEvent
    );
  }),
  updateMessageCategories: Effect.fn("M365.updateMessageCategories")(function* (rawRequest) {
    const request = yield* decodeRequest(M365UpdateMessageCategoriesRequest, "messages")(rawRequest);
    const url = yield* mailboxUrl(runtime.config, request.userId, `messages/${request.messageId}`, "messages");
    yield* Effect.annotateCurrentSpan({ m365_category_count: A.length(request.categories) });
    return yield* executeJsonWrite(
      runtime,
      M365WriteCall.make({
        body: O.some({ categories: request.categories }),
        headers: changeKeyHeaders(request.changeKey),
        method: "PATCH",
        resource: "messages",
        url,
      }),
      GraphMessage
    );
  }),
});

/**
 * Microsoft Graph `v1.0` driver service (read verbs on both lanes; mailbox
 * writes on the app-only lane).
 *
 * **Example** (Build layer from config)
 *
 * ```ts
 * import { M365, M365ConfigInput } from "@beep/m365"
 *
 * const layer = M365.makeLayer(M365ConfigInput.make({ tenantId: "common", clientId: "client-id" }))
 * console.log(layer)
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class M365 extends Context.Service<M365, M365Shape>()($I`M365`) {
  /**
   * Construct an injected implementation while retaining older read/write test doubles.
   * Missing contact capabilities fail explicitly; live layers supply every verb.
   *
   * **Example** (Inspect the implementation constructor)
   * ```ts
   * import { M365 } from "@beep/m365"
   * console.log(M365.of)
   * ```
   * @category constructors
   * @since 0.0.0
   */
  static override of(
    this: void,
    self: Omit<
      M365Shape,
      | "createContact"
      | "createContactFolder"
      | "listContacts"
      | "listContactFolders"
      | "deleteContact"
      | "deleteContactFolder"
    > &
      Partial<
        Pick<
          M365Shape,
          | "createContact"
          | "createContactFolder"
          | "listContacts"
          | "listContactFolders"
          | "deleteContact"
          | "deleteContactFolder"
        >
      >
  ): M365Shape {
    const unavailable = () => M365Error.failEffectFromReason("request encoding", { resource: "contacts" });
    return {
      createContact: unavailable,
      createContactFolder: unavailable,
      listContacts: unavailable,
      listContactFolders: unavailable,
      deleteContact: unavailable,
      deleteContactFolder: unavailable,
      ...self,
    };
  }

  /**
   * Build a testable Microsoft Graph service layer from explicit configuration.
   *
   * **Details**
   *
   * The returned layer requires an injected {@link M365Auth} and
   * `HttpClient.HttpClient`, so unit tests can supply fixed tokens and a fake
   * HTTP transport.
   *
   * **Example** (Make testable Graph layer)
   *
   * ```ts
   * import { M365, M365ConfigInput } from "@beep/m365"
   *
   * const layer = M365.makeLayer(M365ConfigInput.make({ tenantId: "common", clientId: "client-id" }))
   * console.log(layer)
   * ```
   *
   * @category layers
   * @since 0.0.0
   */
  static readonly makeLayer = (
    config: M365ConfigInput
  ): Layer.Layer<M365, M365Error, M365Auth | HttpClient.HttpClient> =>
    Layer.effect(
      M365,
      Effect.gen(function* () {
        const auth = yield* M365Auth;
        const client = yield* HttpClient.HttpClient;
        const resolved = resolveM365Config(config);
        return M365.of(
          makeService(
            M365Runtime.make({
              auth,
              client,
              config: M365ServiceConfig.make({
                graphBaseUrl: resolved.graphBaseUrl,
                lane: "delegated",
                maxRetries: resolved.maxRetries,
              }),
            })
          )
        );
      })
    );

  /**
   * Build a testable app-only Microsoft Graph service layer.
   *
   * **Details**
   *
   * Requires an injected {@link M365Auth} and `HttpClient.HttpClient`. On this
   * lane every mailbox verb needs a `userId`: a request that would resolve to
   * a `/me` route fails with `"request encoding"` before any HTTP call.
   *
   * **Example** (Make testable app-only layer)
   *
   * ```ts
   * import { M365, M365AppOnlyConfigInput, M365ClientSecretCredential } from "@beep/m365"
   * import * as Redacted from "effect/Redacted";
   * const layer = M365.makeAppOnlyLayer(
   *   M365AppOnlyConfigInput.make({
   *     clientId: "client-id",
   *     credential: M365ClientSecretCredential.make({ clientSecret: Redacted.make("dev-secret") }),
   *     tenantId: "tenant-id"
   *   })
   * )
   * console.log(layer)
   * ```
   *
   * @category layers
   * @since 0.0.0
   */
  static readonly makeAppOnlyLayer = (
    config: M365AppOnlyConfigInput
  ): Layer.Layer<M365, never, M365Auth | HttpClient.HttpClient> =>
    Layer.effect(
      M365,
      Effect.gen(function* () {
        const auth = yield* M365Auth;
        const client = yield* HttpClient.HttpClient;
        return M365.of(
          makeService(
            M365Runtime.make({
              auth,
              client,
              config: M365ServiceConfig.make({
                graphBaseUrl: URLStr.make(config.graphBaseUrl),
                lane: "app-only",
                maxRetries: config.maxRetries,
              }),
            })
          )
        );
      })
    );

  /**
   * Build a live app-only Microsoft Graph service layer (client-credentials
   * token provider and `FetchHttpClient`).
   *
   * **Example** (Make live app-only layer)
   *
   * ```ts
   * import { M365, M365AppOnlyConfigInput, M365CertificateCredential } from "@beep/m365"
   * import * as Redacted from "effect/Redacted";
   * const layer = M365.makeAppOnlyLiveLayer(
   *   M365AppOnlyConfigInput.make({
   *     clientId: "client-id",
   *     credential: M365CertificateCredential.make({
   *       privateKey: Redacted.make("pem-private-key-from-a-protected-store"),
   *       thumbprintSha256: "AB12"
   *     }),
   *     tenantId: "tenant-id"
   *   })
   * )
   * console.log(layer)
   * ```
   *
   * @category layers
   * @since 0.0.0
   */
  static readonly makeAppOnlyLiveLayer = (config: M365AppOnlyConfigInput): Layer.Layer<M365, M365Error> =>
    M365.makeAppOnlyLayer(config).pipe(
      Layer.provide(M365Auth.makeAppOnlyLayer(config)),
      Layer.provide(FetchHttpClient.layer)
    );

  /**
   * Build a live Microsoft Graph service layer from explicit configuration.
   *
   * **Example** (Make live Graph layer)
   *
   * ```ts
   * import { M365, M365ConfigInput } from "@beep/m365"
   *
   * const layer = M365.makeLiveLayer(M365ConfigInput.make({ tenantId: "common", clientId: "client-id" }))
   * console.log(layer)
   * ```
   *
   * @category layers
   * @since 0.0.0
   */
  static readonly makeLiveLayer = (
    config: M365ConfigInput,
    options: M365DelegatedAuthOptions = {}
  ): Layer.Layer<M365, M365Error> =>
    M365.makeLayer(config).pipe(
      Layer.provide(M365Auth.makeLayer(config, options)),
      Layer.provide(FetchHttpClient.layer)
    );

  /**
   * Live Microsoft Graph layer backed by ambient Effect Config values.
   *
   * **Details**
   *
   * Required: `M365_TENANT_ID`, `M365_CLIENT_ID`. Optional:
   * `M365_AUTHORITY`, `M365_GRAPH_BASE_URL`, `M365_MAX_RETRIES`,
   * `M365_REDIRECT_URI`, `M365_SCOPES`, and `M365_TOKEN_CACHE_PATH`.
   *
   * **Example** (Ambient config live layer)
   *
   * ```ts
   * import { M365 } from "@beep/m365"
   *
   * console.log(M365.layer)
   * ```
   *
   * @category layers
   * @since 0.0.0
   */
  static readonly layer: Layer.Layer<M365, M365Error> = Layer.unwrap(
    loadEnvConfig().pipe(
      Effect.mapBoth({ onFailure: (cause) => M365Error.fromReason("config", { cause }), onSuccess: M365.makeLiveLayer })
    )
  );
}
