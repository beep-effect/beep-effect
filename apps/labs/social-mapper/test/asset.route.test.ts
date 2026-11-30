import { describe, it } from "@effect/vitest";
import { strictEqual } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import { AssetOrigin, Assets } from "@/core/asset";
import * as AssetRoute from "../server/AssetRoute.ts";
import * as Guard from "../server/Guard.ts";
import { looks, png, TempStore } from "./store.layer.ts";

const admission = Guard.Admission.make({ token: Redacted.make("launch"), origins: [] });

const Routes = Layer.merge(AssetRoute.layer, Guard.layer(admission));

const signed = { authorization: "Bearer launch" };

const fetched = Effect.fn("test.fetched")(function* (path: string, headers: Record<string, string>) {
  const app = yield* HttpRouter.toHttpEffect(Routes);
  const request = HttpServerRequest.fromWeb(new Request(`http://localhost${path}`, { headers }));
  const response = yield* Effect.provideService(app, HttpServerRequest.HttpServerRequest, request);
  return HttpServerResponse.toWeb(response);
});

const body = (response: Response) => Effect.promise(() => response.arrayBuffer());

describe("the asset route", () => {
  it.layer(TempStore, { timeout: "10 seconds", buildPerTest: true })((it) => {
    it.effect("serves a held asset's bytes with its media type", () =>
      Effect.gen(function* () {
        const bytes = png(1, looks.flat);
        const { asset } = yield* Assets.use((assets) => assets.ingest(bytes, AssetOrigin.cases.upload.make({})));
        const response = yield* fetched(`/assets/${asset.id}`, signed);
        strictEqual(response.status, 200);
        strictEqual(response.headers.get("content-type"), "image/png");
        const served = yield* body(response);
        strictEqual(new Uint8Array(served).toString(), bytes.toString());
      })
    );

    it.effect("answers 404 for a hash that is not held and for a path that is not a hash", () =>
      Effect.gen(function* () {
        const unknown = yield* fetched(
          "/assets/ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb",
          signed
        );
        strictEqual(unknown.status, 404);
        const invalid = yield* fetched("/assets/not-a-hash", signed);
        strictEqual(invalid.status, 404);
      })
    );

    it.effect("is guarded like the rest of the router", () =>
      Effect.gen(function* () {
        const { asset } = yield* Assets.use((assets) =>
          assets.ingest(png(2, looks.flat), AssetOrigin.cases.upload.make({}))
        );
        const unsigned = yield* fetched(`/assets/${asset.id}`, {});
        strictEqual(unsigned.status, 401);
      })
    );
  });
});
