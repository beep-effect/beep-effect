import { URLStr } from "@beep/schema/URL";
import { it } from "@beep/test-runner";
import { describe } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";

describe("URL", () => {
  it.effect(
    "publishes a canonical arbitrary for URL strings",
    Effect.fnUntraced(function* () {
      const samples = yield* Arbitrary.sampleEffect(Arbitrary.schema(URLStr), { count: 20, seed: 0x5eed });
      A.forEach(samples, (sample, index) => {
        assertTrue(URLStr.is(sample), `URLStr sample ${index}: ${sample}`);
      });
    })
  );
});
