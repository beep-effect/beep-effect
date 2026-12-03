import { RuntimePackageExports } from "@beep/repo-cli/commands/IdiomIndex";
import { fcRuns } from "@beep/test-utils";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";

describe("RuntimePackageExports", () => {
  it.effect("resolves each entry to its first runtime condition the way Node does", () =>
    Effect.gen(function* () {
      const exports = yield* S.decodeEffect(RuntimePackageExports)({
        "./Schema": "./dist/Schema.js",
        "./Html": { types: "./src/Html.d.ts" },
        "./Node": { types: "./dist/Node.d.ts", import: "./dist/Node.js" },
        "./Blocked": { node: null, default: "./dist/Blocked.js" },
        "./Nested": { node: { types: "./dist/Nested.d.ts" }, default: "./dist/Nested.js" },
        "./internal/*": null,
      });
      assert.deepStrictEqual(exports, {
        "./Schema": "./dist/Schema.js",
        "./Html": null,
        "./Node": "./dist/Node.js",
        "./Blocked": null,
        "./Nested": "./dist/Nested.js",
        "./internal/*": null,
      });
    })
  );

  it.effect("refuses an invalid target under a matching condition, as Node does with ERR_INVALID_PACKAGE_TARGET", () =>
    Effect.gen(function* () {
      const exports = yield* S.decodeEffect(RuntimePackageExports)({
        "./Invalid": { node: 5, default: "./dist/Invalid.js" },
        "./Unmatched": { browser: 5, default: "./dist/Unmatched.js" },
      });
      assert.deepStrictEqual(exports, { "./Invalid": null, "./Unmatched": "./dist/Unmatched.js" });
    })
  );

  it.effect.prop(
    "a resolved export map encodes to entries that decode back to itself",
    { exports: RuntimePackageExports },
    ({ exports }) =>
      Effect.gen(function* () {
        const encoded = yield* S.encodeEffect(RuntimePackageExports)(exports);
        const decoded = yield* S.decodeEffect(RuntimePackageExports)(encoded);
        assert.deepStrictEqual(decoded, exports);
      }),
    { arbitrary: fcRuns(50) }
  );

  it.effect("encodes resolved targets back as plain string or null entries", () =>
    Effect.gen(function* () {
      const encoded = yield* S.encodeEffect(RuntimePackageExports)({
        "./Schema": "./dist/Schema.js",
        "./internal/*": null,
      });
      assert.deepStrictEqual(encoded, { "./Schema": "./dist/Schema.js", "./internal/*": null });
    })
  );
});
