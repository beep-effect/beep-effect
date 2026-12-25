import { fromDataset, toDataset } from "@beep/rdf/SourceTextEntity";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { SourceTextIdentity } from "@beep/text/SourceTextIdentity";
import { expect } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import { checkPartialLens } from "./support/lensLaws.ts";

const L62 = "L6-2 projection is deterministic and kept fields satisfy GetPut and PutGet";

const options = { arbitrary: fcRuns(50) };
const sweepTimeoutMs = options.arbitrary.runs * 1_000;
const runs = sweepTimeoutMs > 300_000 ? { ...options, timeout: sweepTimeoutMs } : options;

const identity = Arbitrary.schema(SourceTextIdentity);

const sourceTextLens = {
  get: toDataset,
  put: fromDataset,
  omitted: (source: SourceTextIdentity) => source.scopeRef,
  quotient: Equal.equals,
};

it.layer(Digest.layerWebCrypto, { timeout: "120 seconds" })(L62, (it) => {
  it.effect.prop(
    `${L62}: SourceTextEntity`,
    [identity, identity],
    ([source, other]) =>
      Effect.gen(function* () {
        const { accepted } = yield* checkPartialLens(sourceTextLens, source, other);
        expect(accepted).toBeGreaterThanOrEqual(1);
      }),
    runs
  );
});
