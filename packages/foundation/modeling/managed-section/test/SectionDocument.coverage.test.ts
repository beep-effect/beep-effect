import { SectionParseError } from "@beep/managed-section/SectionDocument";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

describe("SectionParseError optional context", () => {
  it.effect("describes missing identity and the line of the marker", () =>
    Effect.sync(() => {
      const error = SectionParseError.make({ reason: "orphanedEnd", line: 3 });
      assert.strictEqual(error.message, "End marker closes no open section at line 3");
      assert.strictEqual(error.key, undefined);
    })
  );
});
