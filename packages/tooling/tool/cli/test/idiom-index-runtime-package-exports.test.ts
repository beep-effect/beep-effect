import { RuntimePackageExports } from "@beep/repo-cli/commands/IdiomIndex";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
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
        "./Escaping": { node: "../Escaping.js", default: "./dist/Escaping.js" },
        "./Bare": "dist/Bare.js",
        "./Vendored": "./node_modules/dep/index.js",
        "./EncodedDots": { node: "./dist/%2e%2E/Escape.js", default: "./dist/EncodedDots.js" },
        "./Percent": "./dist/100%25.js",
        "./Wildcard/*": "./dist/Wildcard/*.js",
      });
      assert.deepStrictEqual(exports, {
        "./Invalid": null,
        "./Unmatched": "./dist/Unmatched.js",
        "./Escaping": null,
        "./Bare": null,
        "./Vendored": null,
        "./EncodedDots": null,
        "./Percent": "./dist/100%25.js",
        "./Wildcard/*": "./dist/Wildcard/*.js",
      });
    })
  );

  it.effect("matches every default Node ESM condition, including node-addons and module-sync", () =>
    Effect.gen(function* () {
      const exports = yield* S.decodeEffect(RuntimePackageExports)({
        "./Addons": { "node-addons": null, default: "./dist/Addons.js" },
        "./Sync": { "module-sync": "./dist/Sync.mjs", default: "./dist/Sync.js" },
      });
      assert.deepStrictEqual(exports, { "./Addons": null, "./Sync": "./dist/Sync.mjs" });
    })
  );

  it.effect("takes the first element of an array target that resolves", () =>
    Effect.gen(function* () {
      const exports = yield* S.decodeEffect(RuntimePackageExports)({
        "./Single": { node: ["./dist/Single.js"] },
        "./Fallback": ["../invalid.js", null, { browser: "./browser.js" }, "./dist/Fallback.js"],
        "./Encoded": ["./%6eode_modules/dep.js", "./dist/Encoded.js"],
        "./Empty": { node: [], default: "./dist/Empty.js" },
        "./Refused": { node: ["../invalid.js", null], default: "./dist/Refused.js" },
        "./Unmatched": { node: [{ browser: "./browser.js" }], default: "./dist/Unmatched.js" },
      });
      assert.deepStrictEqual(exports, {
        "./Single": "./dist/Single.js",
        "./Fallback": "./dist/Fallback.js",
        "./Encoded": "./dist/Encoded.js",
        "./Empty": null,
        "./Refused": null,
        "./Unmatched": "./dist/Unmatched.js",
      });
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
