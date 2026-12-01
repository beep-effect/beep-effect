import { Badge } from "@beep/ui/components/badge";
import { useAtomValue } from "@effect/atom-react";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as O from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { posts } from "@/client/Surface.atoms";
import { assetPath, tilesOf } from "@/client/View";
import { MediaKind } from "@/core/content";
import { Trouble } from "./Trouble.tsx";
import type * as Ids from "@beep/party-domain/Ids";
import type { Tile } from "@/client/View";
import type { StoredPost } from "@/core/post";
import type { SurfaceKey } from "@/core/surface";

function Picture({ tile }: { readonly tile: Tile }) {
  return O.match(tile.asset, {
    onNone: () => (
      <div className="flex aspect-square w-full items-center justify-center rounded-md bg-muted text-muted-foreground text-xs">
        Not saved
      </div>
    ),
    onSome: (asset) =>
      MediaKind.is.video(tile.kind) ? (
        <video src={assetPath(asset)} muted controls className="aspect-square w-full rounded-md object-cover" />
      ) : (
        <img src={assetPath(asset)} alt="" className="aspect-square w-full rounded-md object-cover" />
      ),
  });
}

function Slot({ tile }: { readonly tile: Tile }) {
  return (
    <li className="flex flex-col gap-1 text-xs">
      <Picture tile={tile} />
      <div className="flex items-center justify-between gap-1">
        <span>{O.getOrElse(O.map(tile.publishedAt, DateTime.formatIsoDateUtc), () => "Undated")}</span>
        <a className="underline-offset-4 hover:underline" href={tile.address} target="_blank" rel="noreferrer">
          Post
        </a>
      </div>
      {tile.taggedHere ? <Badge variant="secondary">Tagged here</Badge> : null}
    </li>
  );
}

function NoTiles({ result }: { readonly result: AsyncResult.AsyncResult<unknown, unknown> }) {
  return AsyncResult.match(result, {
    onInitial: () => (
      <p role="status" className="text-muted-foreground text-sm">
        Reading the posts
      </p>
    ),
    onFailure: () => null,
    onSuccess: () => <p className="text-muted-foreground text-sm">No posts kept for this listing yet.</p>,
  });
}

/**
 * The media slots of a surface's posts as a grid: a thumbnail where the file
 * is saved, a placeholder where it is not, each with its date, a link to its
 * post, and a mark where its tags name one of the party's accounts.
 *
 * **Example** (Place a surface's posts)
 *
 * ```ts import.meta.vitest name="Place a surface's posts"
 * import { PostGrid } from "@/view/PostGrid"
 * import { SurfaceKey, SurfaceListing } from "@/core/surface"
 * import * as Ids from "@beep/party-domain/Ids"
 * import { createElement } from "react"
 *
 * const surface = SurfaceKey.make({
 *   account: Ids.AccountId.make("party-acct:vsco:1"),
 *   listing: SurfaceListing.cases.vsco.make({}),
 * })
 * createElement(PostGrid, { surface, own: [] }).type === PostGrid // => true
 * ```
 *
 * @category components
 * @since 0.0.0
 */
export function PostGrid({
  own,
  surface,
}: {
  readonly surface: SurfaceKey;
  readonly own: ReadonlyArray<Ids.AccountId>;
}) {
  const result = useAtomValue(posts(surface));
  const tiles = tilesOf(AsyncResult.getOrElse(result, A.empty<StoredPost>), own);
  return (
    <div className="flex flex-col gap-2">
      <Trouble result={result} />
      {A.isReadonlyArrayEmpty(tiles) ? (
        <NoTiles result={result} />
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {A.map(tiles, (tile) => (
            <Slot key={`${tile.post}:${tile.ordinal}`} tile={tile} />
          ))}
        </ul>
      )}
    </div>
  );
}
