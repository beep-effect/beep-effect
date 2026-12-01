/**
 * The `Duplicates` reader: the asset store's near groups, each copy filled in
 * with its stored uses and the party's verdict.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import { Accounts } from "./account.ts";
import { Asset, Assets } from "./asset.ts";
import { Depictions } from "./depiction.ts";
import { AssetUse, DuplicateGroup, Duplicates, HeldCopy } from "./duplicate.ts";
import { Posts } from "./post.ts";
import { StorageFailed } from "./storage.ts";
import type * as Ids from "@beep/party-domain/Ids";
import type * as Sha256 from "@beep/schema/Sha256";
import type { PartyId } from "@beep/shared-domain/identity/Party";
import type { NearGroup } from "./asset.ts";
import type { Judgement } from "./depiction.ts";

const missing = (detail: string) => () => Effect.fail(StorageFailed.make({ detail }));

/**
 * **Details**
 *
 * The groups are `Assets.nearGroups` of the party, in its order. A copy's
 * uses are read from every stored post holding the file, whoever posted it,
 * so a copy reached only through a reference still shows the posts it came
 * from.
 *
 * **Example** (Provide the duplicates reader)
 *
 * ```ts import.meta.vitest name="Provide the duplicates reader"
 * import { DuplicatesLayer } from "@/core/duplicate.layer"
 * import * as Layer from "effect/Layer"
 *
 * Layer.isLayer(DuplicatesLayer) // => true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const DuplicatesLayer: Layer.Layer<Duplicates, never, Assets | Posts | Accounts | Depictions> = Layer.effect(
  Duplicates,
  Effect.gen(function* () {
    const assets = yield* Assets;
    const posts = yield* Posts;
    const accounts = yield* Accounts;
    const depictions = yield* Depictions;

    const authorOf = (author: Ids.AccountId) =>
      accounts
        .get(author)
        .pipe(Effect.catchTag("AccountNotFound", missing(`The author ${author} of a stored post is not on file.`)));

    const usesOf = Effect.fn("Duplicates.usesOf")(function* (asset: Sha256.Sha256Hex) {
      const holding = yield* posts.holding(asset);
      const uses = yield* Effect.forEach(
        holding,
        (post) =>
          Effect.map(authorOf(post.author), (author) =>
            A.map(
              A.filter(post.slots, (slot) => O.contains(slot.asset, asset)),
              (slot) =>
                AssetUse.make({
                  post: post.id,
                  source: post.source,
                  author,
                  slot: slot.ordinal,
                  publishedAt: post.publishedAt,
                })
            )
          ),
        { concurrency: 1 }
      );
      return A.sort(A.flatten(uses), AssetUse.order);
    });

    const copyOf = (judged: HashMap.HashMap<Sha256.Sha256Hex, Judgement>) =>
      Effect.fn("Duplicates.copyOf")(function* (asset: Sha256.Sha256Hex) {
        const held = yield* assets
          .describe(asset)
          .pipe(
            Effect.catchTag("AssetNotFound", missing(`The grouped asset ${asset} is not on file.`)),
            Effect.filterOrElse(Asset.guards.image, missing(`The grouped asset ${asset} is not a still image.`))
          );
        const uses = yield* usesOf(asset);
        return HeldCopy.make({ asset: held, uses, judgement: HashMap.get(judged, asset) });
      });

    const detailed = (judged: HashMap.HashMap<Sha256.Sha256Hex, Judgement>) =>
      Effect.fn("Duplicates.detailed")(function* ({ lead, members }: NearGroup) {
        const copy = copyOf(judged);
        const first = yield* copy(lead);
        const rest = yield* Effect.forEach(members, copy, { concurrency: 1 });
        return DuplicateGroup.make({ lead: first, members: rest });
      });

    const groups = Effect.fn("Duplicates.groups")(function* (party: PartyId) {
      const near = yield* assets.nearGroups(party);
      const judged = yield* depictions.judgements(party);
      return yield* Effect.forEach(near, detailed(judged), { concurrency: 1 });
    });

    return { groups };
  })
);
