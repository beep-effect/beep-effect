/**
 * Stores bytes the operator handed in and answers with the asset they are,
 * for the operations of the party contract that take a picture.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Effect from "effect/Effect";
import { AssetOrigin, Assets } from "../asset.ts";

/**
 * Ingests uploaded bytes and answers with the SHA-256 they are kept under.
 *
 * **Details**
 *
 * An upload names no media slot, so the slot check of `Assets.ingest` cannot
 * refuse it; that refusal is a defect here, not a failure the caller handles.
 * Bytes already held answer with the asset that holds them.
 *
 * **Example** (Store a reference image)
 *
 * ```ts import.meta.vitest name="Store a reference image (Upload)"
 * import { upload } from "@/core/rpcs/Upload"
 * import * as P from "effect/Predicate"
 *
 * P.isFunction(upload) // => true
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const upload = Effect.fn("PartyRpcs.upload")((bytes: Uint8Array) =>
  Assets.use((assets) => assets.ingest(bytes, AssetOrigin.cases.upload.make({}))).pipe(
    Effect.map(({ asset }) => asset.id),
    Effect.catchTag("SlotNotFound", Effect.die)
  )
);
