import { RuntimePackageExports } from "@beep/repo-cli/commands/IdiomIndex";
import { assert, describe, it } from "@effect/vitest";
import * as S from "effect/Schema";

describe("RuntimePackageExports", () => {
  it("resolves each entry to its first runtime condition the way Node does", () => {
    const exports = S.decodeUnknownSync(RuntimePackageExports)({
      "./Schema": "./dist/Schema.js",
      "./Html": { types: "./src/Html.d.ts" },
      "./Node": { types: "./dist/Node.d.ts", import: "./dist/Node.js" },
      "./Blocked": { node: null, default: "./dist/Blocked.js" },
      "./Nested": { node: { types: "./dist/Nested.d.ts" }, default: "./dist/Nested.js" },
      "./Malformed": { node: 5, default: "./dist/Malformed.js" },
      "./internal/*": null,
    });
    assert.deepStrictEqual(exports, {
      "./Schema": "./dist/Schema.js",
      "./Html": null,
      "./Node": "./dist/Node.js",
      "./Blocked": null,
      "./Nested": "./dist/Nested.js",
      "./Malformed": "./dist/Malformed.js",
      "./internal/*": null,
    });
  });

  it("encodes resolved targets back as plain string or null entries", () => {
    const encoded = S.encodeSync(RuntimePackageExports)({ "./Schema": "./dist/Schema.js", "./internal/*": null });
    assert.deepStrictEqual(encoded, { "./Schema": "./dist/Schema.js", "./internal/*": null });
  });
});
