import { M365Auth, M365ConfigInput } from "@beep/m365";
import { it } from "@beep/test-runner";
import { describe } from "@effect/vitest";
import { strictEqual } from "@effect/vitest/utils";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

const config = M365ConfigInput.make({ tenantId: "organizations", clientId: "00000000-0000-0000-0000-000000000002" });

describe("M365Auth delegated lane", () => {
  it.effect("fails as auth when the token cache holds no account", () =>
    Effect.gen(function* () {
      const services = yield* Layer.build(M365Auth.makeLayer(config));
      const error = yield* Effect.flip(Context.get(services, M365Auth).acquireToken);

      strictEqual(error.reason, "auth");
    })
  );
});
