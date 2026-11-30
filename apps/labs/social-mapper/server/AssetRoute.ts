/**
 * Serves the bytes of a held asset by its SHA-256 over loopback HTTP.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $SocialMapperId } from "@beep/identity/packages";
import * as Sha256 from "@beep/schema/Sha256";
import * as ByteSize from "effect/ByteSize";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { Assets } from "../src/core/asset.ts";
import type * as Layer from "effect/Layer";

const $I = $SocialMapperId.create("server/AssetRoute");

/**
 * **Example** (Address an asset)
 *
 * ```ts
 * import * as Sha256 from "@beep/schema/Sha256"
 * import { AssetAddress } from "./AssetRoute.ts"
 *
 * const address = AssetAddress.make({
 *   sha256: Sha256.Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"),
 * })
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class AssetAddress extends S.Opaque<AssetAddress, { readonly brand: unique symbol }>()(
  S.Struct({
    sha256: Sha256.Sha256Hex.pipe(S.annotateKey({ description: "The SHA-256 the file is kept under." })),
  }).pipe($I.annoteSchema("AssetAddress", { description: "The path parameters of a request for an asset's bytes." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace AssetAddress {
  /**
   * @category type-level
   * @since 0.0.0
   */
  export interface Encoded {
    readonly sha256: string;
  }
}

const notFound = () => Effect.succeed(HttpServerResponse.empty({ status: 404 }));

const unreadable = () => Effect.succeed(HttpServerResponse.empty({ status: 500 }));

/**
 * The path the route answers on.
 *
 * @category constants
 * @since 0.0.0
 */
export const path = "/assets/:sha256";

/**
 * Adds `GET /assets/:sha256` to the router.
 *
 * **Details**
 *
 * The body streams from the file the asset store keeps, with the asset's
 * media type as `Content-Type`. A path that is not a SHA-256, or one no asset
 * is held under, answers 404. An asset's bytes never change under its hash,
 * so the response may be cached for good. The route sits on the same router
 * as the guard, which is global middleware, so it is guarded like `/rpc`.
 *
 * **Example** (Add the route to the router)
 *
 * ```ts
 * import { layer } from "./AssetRoute.ts"
 *
 * const route = layer
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const layer: Layer.Layer<never, never, HttpRouter.HttpRouter | Assets | FileSystem.FileSystem> = HttpRouter.use(
  Effect.fn("AssetRoute.layer")(function* (router: HttpRouter.HttpRouter) {
    const assets = yield* Assets;
    const fs = yield* FileSystem.FileSystem;
    const serve = HttpRouter.schemaPathParams(AssetAddress).pipe(
      Effect.flatMap(({ sha256 }) => assets.locate(sha256)),
      Effect.map((held) =>
        HttpServerResponse.stream(fs.stream(held.path), {
          contentType: held.asset.mediaType,
          contentLength: O.getOrUndefined(ByteSize.toNumber(held.asset.bytes)),
          headers: { "cache-control": "private, max-age=31536000, immutable" },
        })
      ),
      Effect.catchTags({ SchemaError: notFound, AssetNotFound: notFound, StorageFailed: unreadable }),
      Effect.withSpan("AssetRoute.serve")
    );
    yield* router.add("GET", path, serve);
  })
);
