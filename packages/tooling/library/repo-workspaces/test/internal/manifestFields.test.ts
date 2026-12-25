import { ALL_DEPENDENCY_FIELDS } from "@beep/repo-workspaces/internal/dependencyFields";
import { dependencyBlocksOf } from "@beep/repo-workspaces/internal/manifestFields";
import { assert, describe, it } from "@effect/vitest";
import * as Struct from "effect/Struct";

const blocks = {
  dependencies: { a: "1.0.0" },
  devDependencies: { b: "2.0.0" },
  peerDependencies: { c: "^3.0.0" },
  optionalDependencies: { d: "4.0.0" },
};

describe("dependencyBlocksOf", () => {
  it("keeps every usable block, under the declared fields in manifest order", () => {
    const kept = dependencyBlocksOf({ name: "@x/all", ...blocks });
    assert.deepStrictEqual(kept, blocks);
    assert.deepStrictEqual(Struct.keys(kept), [...ALL_DEPENDENCY_FIELDS]);
  });

  it("drops a block of another shape and keeps its neighbours", () => {
    assert.deepStrictEqual(
      dependencyBlocksOf({ ...blocks, dependencies: ["a"], devDependencies: 42, peerDependencies: { c: 3 } }),
      { optionalDependencies: { d: "4.0.0" } }
    );
  });

  it("leaves an absent block absent", () => {
    assert.deepStrictEqual(dependencyBlocksOf({ name: "@x/none" }), {});
  });
});
