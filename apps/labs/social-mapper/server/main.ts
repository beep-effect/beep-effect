/**
 * Serves the library to the desktop window over loopback HTTP.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as O from "@beep/utils/Option";
import * as BunHttpServer from "@effect/platform-bun/BunHttpServer";
import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as RpcServer from "effect/rpc/RpcServer";
import * as S from "effect/Schema";
import { layer as chromium } from "../src/core/browser.playwright.ts";
import { Placement } from "../src/core/browser.ts";
import { Catalog } from "../src/core/catalog.ts";
import { Downloads } from "../src/core/download.ts";
import { Options } from "../src/core/feed.ts";
import { GalleryDl } from "../src/core/gallery.ts";
import { Library } from "../src/core/library.ts";
import { LibraryHandlers, ReaderHandlers } from "../src/core/protocol.layer.ts";
import { LibraryRpcs, ReaderRpcs } from "../src/core/protocol.ts";
import { Sessions } from "../src/core/session.ts";
import * as Instagram from "../src/core/sites/instagram.ts";
import * as OnlyFans from "../src/core/sites/onlyfans.ts";
import * as TikTok from "../src/core/sites/tiktok.ts";
import { layer as unmapped } from "../src/core/sites/unmapped.ts";
import * as Vsco from "../src/core/sites/vsco.ts";
import { Inventories } from "../src/core/store.ts";
import * as Guard from "./Guard.ts";

const bunMaxIdleTimeoutSeconds = 255;

const browsed = (site: string) =>
  Config.all({
    origin: Config.option(Config.URL(`SOCIAL_MAPPER_${site}_ORIGIN`)),
    entry: Config.option(Config.NonEmptyString(`SOCIAL_MAPPER_${site}_ENTRY`)),
    media: Config.option(Config.Array(S.NonEmptyString, `SOCIAL_MAPPER_${site}_MEDIA`)),
  }).pipe(
    Config.map(({ entry, media, origin }) =>
      Options.make({ origin, ...O.getSomesStruct({ entry }), ...O.getSomesStruct({ media }) })
    )
  );

const Settings = Config.all({
  port: Config.Port("SOCIAL_MAPPER_PORT").pipe(Config.withDefault(3941)),
  token: Config.Redacted("SOCIAL_MAPPER_TOKEN"),
  origins: Config.Array(S.NonEmptyString, "SOCIAL_MAPPER_ORIGINS").pipe(
    Config.withDefault(["http://social-mapper.labs.beep.localhost:1355"])
  ),
  data: Config.option(Config.NonEmptyString("SOCIAL_MAPPER_DATA")),
  home: Config.NonEmptyString("HOME"),
  window: Config.schema(Placement, "SOCIAL_MAPPER_WINDOW").pipe(Config.withDefault(Placement.Enum.offscreen)),
  instagram: browsed("INSTAGRAM"),
  onlyfans: browsed("ONLYFANS"),
  tiktok: browsed("TIKTOK"),
  vsco: browsed("VSCO"),
});

const Main = Layer.unwrap(
  Effect.gen(function* () {
    const settings = yield* Settings;
    const path = yield* Path.Path;
    const root = O.getOrElse(settings.data, () => path.join(settings.home, ".local", "share", "beep-social-mapper"));
    const Services = Downloads.layer(path.join(root, "files")).pipe(
      Layer.provide(FetchHttpClient.layer),
      Layer.provideMerge(Library.layer()),
      Layer.provideMerge(Inventories.layer),
      Layer.provide(KeyValueStore.layerFileSystem(path.join(root, "store"))),
      Layer.provideMerge(
        Layer.mergeAll(
          Instagram.layer(settings.instagram),
          OnlyFans.layer(settings.onlyfans),
          TikTok.layer(settings.tiktok),
          Vsco.layer(settings.vsco),
          unmapped
        )
      ),
      Layer.provideMerge(Sessions.layer(path.join(root, "sessions"), settings.window)),
      Layer.provide(chromium),
      Layer.provide(GalleryDl.layer),
      Layer.provideMerge(
        Layer.succeed(Catalog, {
          installed: [
            Instagram.installed(settings.instagram),
            OnlyFans.installed(settings.onlyfans),
            TikTok.installed(settings.tiktok),
            Vsco.installed(settings.vsco),
          ],
        })
      )
    );
    const Served = RpcServer.layer(LibraryRpcs.merge(ReaderRpcs)).pipe(
      Layer.provide(Layer.merge(LibraryHandlers, ReaderHandlers)),
      Layer.provide(Services)
    );
    const Routes = Layer.merge(
      RpcServer.layerProtocolHttp({ path: "/rpc" }).pipe(Layer.provide(HttpRouter.layer)),
      Guard.layer(Guard.Admission.make({ token: settings.token, origins: settings.origins })).pipe(
        Layer.provide(HttpRouter.layer)
      )
    );
    return HttpRouter.serve(Served.pipe(Layer.provideMerge(Routes)), { disableLogger: true }).pipe(
      Layer.provide(
        BunHttpServer.layer({ hostname: "127.0.0.1", port: settings.port, idleTimeout: bunMaxIdleTimeoutSeconds })
      ),
      Layer.provide(RpcSerialization.layerNdjson)
    );
  })
).pipe(Layer.provide(BunServices.layer));

Main.pipe(Layer.launch, BunRuntime.runMain);
