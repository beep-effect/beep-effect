import { it } from "@beep/test-runner";
import { fromFileUrl, toFileUrl } from "@beep/utils/NodeUrl";
import { describe, expect } from "@effect/vitest";
import * as Effect from "effect/Effect";

describe("NodeUrl helpers", () => {
  it.effect("toFileUrl and fromFileUrl round-trip an absolute path", () =>
    Effect.gen(function* () {
      const absolute = import.meta.filename;
      const url = yield* toFileUrl(absolute);
      expect(url.protocol).toBe("file:");
      const roundTripped = yield* fromFileUrl(url);
      expect(roundTripped).toBe(absolute);
    })
  );

  it.effect("fromFileUrl fails with a bare BadArgument for a non-file URL", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(fromFileUrl(new URL("https://example.com/file.txt")));
      expect(error._tag).toBe("BadArgument");
      expect(error.module).toBe("Path");
      expect(error.method).toBe("fromFileUrl");
    })
  );
});
