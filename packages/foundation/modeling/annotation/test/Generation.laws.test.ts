import { AnnotationId, Generation, RunEntityId } from "@beep/annotation";
import { ActivityId } from "@beep/schema/ContentHash";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as S from "effect/Schema";

const run = RunEntityId.make("sha256:e1303854ed5d9fddcba55d0d0ae4e4dd5d9ca20c4e4738e0ba643f5696575acd");
const content = AnnotationId.make("sha256:8a816f6d07f571cb31aba23d9650d0cb67c72ce6832c12b6c89f388b6fd9ddb9");
const activity = ActivityId.make("sha256:2a2b259a63e6402ee336c2e1d4f1023b98bee9880bfa586fface844bca277388");
const encode = S.encodeEffect(Generation);

describe("@beep/annotation generations", () => {
  it.effect("L2-3 an unstated generation time is absent and a stated one is in epoch milliseconds", () =>
    Effect.gen(function* () {
      const unstated = yield* encode(Generation.make({ run, content, activity, at: O.none() }));
      expect(unstated).toStrictEqual({ run, content, activity });
      const stated = yield* encode(Generation.make({ run, content, activity, at: O.some(DateTime.makeUnsafe(7)) }));
      expect(stated).toStrictEqual({ run, content, activity, at: 7 });
    })
  );
});
