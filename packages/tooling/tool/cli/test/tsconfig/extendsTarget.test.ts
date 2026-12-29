import { resolveExports, resolveExtendsTarget } from "@beep/repo-cli/commands/Gate/extendsTarget";
import { assert, describe, it, layer } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import { identity } from "effect/Function";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import { fixtureLayer, tree } from "./fixtures.ts";

const UnknownJson = S.fromJsonString(S.Unknown);

const EMPTY = "{}";

layer(fixtureLayer(tree(["/proj/base.json", EMPTY])), { timeout: "30 seconds" })(
  "resolveExtendsTarget, relative .json retry",
  (it) => {
    it.effect("appends .json when the extensionless file is absent", () =>
      Effect.gen(function* () {
        const result = yield* resolveExtendsTarget("./base", "/proj/tsconfig.json");
        assertSome(result, "/proj/base.json");
      })
    );
  }
);

layer(fixtureLayer(tree(["/proj/base", EMPTY], ["/proj/base.json", "SHADOWED"])), { timeout: "30 seconds" })(
  "resolveExtendsTarget, extensionless exact match",
  (it) => {
    it.effect("accepts an existing extensionless file verbatim, before the .json retry", () =>
      Effect.gen(function* () {
        const result = yield* resolveExtendsTarget("./base", "/proj/tsconfig.json");
        assertSome(result, "/proj/base");
      })
    );
  }
);

layer(fixtureLayer(tree(["/proj/dir/tsconfig.json", EMPTY])), { timeout: "30 seconds" })(
  "resolveExtendsTarget, no directory fallback",
  (it) => {
    it.effect("a relative path to a directory never tries <dir>/tsconfig.json", () =>
      Effect.gen(function* () {
        const result = yield* resolveExtendsTarget("./dir", "/proj/tsconfig.json");
        assertNone(result);
      })
    );
  }
);

layer(fixtureLayer(tree(["/proj/base.json", EMPTY])), { timeout: "30 seconds" })(
  "resolveExtendsTarget, parent-relative target",
  (it) => {
    it.effect("resolves a ../ target against the extending config directory", () =>
      Effect.gen(function* () {
        const result = yield* resolveExtendsTarget("../base", "/proj/sub/tsconfig.json");
        assertSome(result, "/proj/base.json");
      })
    );
  }
);

layer(fixtureLayer(tree(["/abs/base.json", EMPTY])), { timeout: "30 seconds" })(
  "resolveExtendsTarget, rooted target",
  (it) => {
    it.effect("accepts an absolute target verbatim", () =>
      Effect.gen(function* () {
        const result = yield* resolveExtendsTarget("/abs/base.json", "/proj/tsconfig.json");
        assertSome(result, "/abs/base.json");
      })
    );
  }
);

layer(fixtureLayer(tree(["/proj/node_modules/foo/package.json", EMPTY], ["/proj/node_modules/foo/bar.json", EMPTY])), {
  timeout: "30 seconds",
})("resolveExtendsTarget, foo/bar.json is bare not relative", (it) => {
  it.effect("resolves a slash-bearing spec with no ./ through node_modules", () =>
    Effect.gen(function* () {
      const result = yield* resolveExtendsTarget("foo/bar.json", "/proj/tsconfig.json");
      assertSome(result, "/proj/node_modules/foo/bar.json");
    })
  );
});

layer(
  fixtureLayer(tree(["/proj/node_modules/pkg/package.json", EMPTY], ["/proj/node_modules/pkg/tsconfig.json", EMPTY])),
  { timeout: "30 seconds" }
)("resolveExtendsTarget, walk up ancestors", (it) => {
  it.effect("finds the package two ancestors up when nearer dirs have no node_modules", () =>
    Effect.gen(function* () {
      const result = yield* resolveExtendsTarget("pkg", "/proj/a/b/tsconfig.json");
      assertSome(result, "/proj/node_modules/pkg/tsconfig.json");
    })
  );
});

layer(
  fixtureLayer(
    tree(
      ["/proj/node_modules/node_modules/pkg/package.json", EMPTY],
      ["/proj/node_modules/node_modules/pkg/tsconfig.json", EMPTY]
    )
  ),
  { timeout: "30 seconds" }
)("resolveExtendsTarget, skip node_modules-named ancestors", (it) => {
  it.effect("does not probe under an ancestor literally named node_modules", () =>
    Effect.gen(function* () {
      const result = yield* resolveExtendsTarget("pkg", "/proj/node_modules/tsconfig.json");
      assertNone(result);
    })
  );
});

layer(
  fixtureLayer(
    tree(
      ["/proj/node_modules/@tsconfig/node20/package.json", EMPTY],
      ["/proj/node_modules/@tsconfig/node20/tsconfig.json", EMPTY]
    )
  ),
  { timeout: "30 seconds" }
)("resolveExtendsTarget, scoped subpath exact hit", (it) => {
  it.effect("resolves @tsconfig/node20/tsconfig.json to the exact file", () =>
    Effect.gen(function* () {
      const result = yield* resolveExtendsTarget("@tsconfig/node20/tsconfig.json", "/proj/tsconfig.json");
      assertSome(result, "/proj/node_modules/@tsconfig/node20/tsconfig.json");
    })
  );
});

layer(fixtureLayer(tree(["/proj/node_modules/pkg/package.json", EMPTY], ["/proj/node_modules/pkg/base.json", EMPTY])), {
  timeout: "30 seconds",
})("resolveExtendsTarget, subpath .json retry", (it) => {
  it.effect("pkg/base resolves to node_modules/pkg/base.json", () =>
    Effect.gen(function* () {
      const result = yield* resolveExtendsTarget("pkg/base", "/proj/tsconfig.json");
      assertSome(result, "/proj/node_modules/pkg/base.json");
    })
  );
});

layer(
  fixtureLayer(
    tree(
      ["/proj/node_modules/withfield/package.json", '{"tsconfig":"./tsconfigs/base.json"}'],
      ["/proj/node_modules/withfield/tsconfigs/base.json", EMPTY],
      ["/proj/node_modules/withfield/tsconfig.json", "SHADOWED"]
    )
  ),
  { timeout: "30 seconds" }
)("resolveExtendsTarget, bare package tsconfig field", (it) => {
  it.effect("respects the package.json tsconfig field over the default tsconfig.json", () =>
    Effect.gen(function* () {
      const result = yield* resolveExtendsTarget("withfield", "/proj/tsconfig.json");
      assertSome(result, "/proj/node_modules/withfield/tsconfigs/base.json");
    })
  );
});

layer(
  fixtureLayer(
    tree(["/proj/node_modules/plain/package.json", EMPTY], ["/proj/node_modules/plain/tsconfig.json", EMPTY])
  ),
  { timeout: "30 seconds" }
)("resolveExtendsTarget, bare package default tsconfig.json", (it) => {
  it.effect("falls back to <pkg>/tsconfig.json when there is no tsconfig field", () =>
    Effect.gen(function* () {
      const result = yield* resolveExtendsTarget("plain", "/proj/tsconfig.json");
      assertSome(result, "/proj/node_modules/plain/tsconfig.json");
    })
  );
});

layer(
  fixtureLayer(
    tree(
      ["/proj/node_modules/exp/package.json", '{"exports":{"./tsconfig.json":"./cfg/base.json"}}'],
      ["/proj/node_modules/exp/cfg/base.json", EMPTY],
      ["/proj/node_modules/exp/tsconfig.json", "SHADOWED"]
    )
  ),
  { timeout: "30 seconds" }
)("resolveExtendsTarget, exports resolution wins", (it) => {
  it.effect("an exports map redirects the subpath and beats the plain file", () =>
    Effect.gen(function* () {
      const result = yield* resolveExtendsTarget("exp/tsconfig.json", "/proj/tsconfig.json");
      assertSome(result, "/proj/node_modules/exp/cfg/base.json");
    })
  );
});

layer(
  fixtureLayer(
    tree(
      ["/proj/node_modules/exp/package.json", '{"exports":{"./other.json":"./x.json"}}'],
      ["/proj/node_modules/exp/tsconfig.json", "NEVER-PROBED"]
    )
  ),
  { timeout: "30 seconds" }
)("resolveExtendsTarget, exports blocks all fallbacks", (it) => {
  it.effect("an exports map that fails to resolve the subpath yields none, no tsconfig.json probe", () =>
    Effect.gen(function* () {
      const result = yield* resolveExtendsTarget("exp", "/proj/tsconfig.json");
      assertNone(result);
    })
  );
});

layer(
  fixtureLayer(
    tree(
      ["/proj/node_modules/src-exp/package.json", '{"exports":{"./*":"./src/*.ts"}}'],
      ["/proj/node_modules/src-exp/tsconfig.json", "NEVER-PROBED"],
      ["/proj/node_modules/root-exp/package.json", '{"exports":{"./*":"./*.ts"}}'],
      ["/proj/node_modules/root-exp/tsconfig.json", EMPTY]
    )
  ),
  { timeout: "30 seconds" }
)("resolveExtendsTarget, a .ts export target is read as its .json sibling", (it) => {
  it.effect("a source-only pattern blocks the tsconfig.json fallback, as tsc does", () =>
    Effect.gen(function* () {
      const resolvedExtendsTarget = yield* resolveExtendsTarget("src-exp/tsconfig", "/proj/tsconfig.json");
      assertNone(resolvedExtendsTarget);
      const resolvedExtendsTarget1 = yield* resolveExtendsTarget("src-exp/tsconfig.json", "/proj/tsconfig.json");
      assertNone(resolvedExtendsTarget1);
    })
  );

  it.effect("a root pattern reaches the package's tsconfig.json through the .ts target", () =>
    Effect.gen(function* () {
      const result = yield* resolveExtendsTarget("root-exp/tsconfig", "/proj/tsconfig.json");
      assertSome(result, "/proj/node_modules/root-exp/tsconfig.json");
    })
  );
});

layer(
  fixtureLayer(
    tree(["/proj/node_modules/bad/package.json", "{ not json"], ["/proj/node_modules/bad/tsconfig.json", EMPTY])
  ),
  { timeout: "30 seconds" }
)("resolveExtendsTarget, malformed manifest coerced to empty", (it) => {
  it.effect("a hostile package.json falls through to the tsconfig.json probe, never a defect", () =>
    Effect.gen(function* () {
      const result = yield* resolveExtendsTarget("bad", "/proj/tsconfig.json");
      assertSome(result, "/proj/node_modules/bad/tsconfig.json");
    })
  );
});

layer(
  fixtureLayer(
    tree(
      ["/proj/node_modules/badfield/package.json", '{"tsconfig":"./nope.json"}'],
      ["/proj/node_modules/badfield/tsconfig.json", EMPTY]
    )
  ),
  { timeout: "30 seconds" }
)("resolveExtendsTarget, tsconfig field pointing at a missing file", (it) => {
  it.effect("falls through to the tsconfig.json probe when the field target does not exist", () =>
    Effect.gen(function* () {
      const result = yield* resolveExtendsTarget("badfield", "/proj/tsconfig.json");
      assertSome(result, "/proj/node_modules/badfield/tsconfig.json");
    })
  );
});

layer(
  fixtureLayer(
    tree(
      ["/proj/node_modules/emptyfield/package.json", '{"tsconfig":""}'],
      ["/proj/node_modules/emptyfield/tsconfig.json", EMPTY]
    )
  ),
  { timeout: "30 seconds" }
)("resolveExtendsTarget, empty-string tsconfig field falls through", (it) => {
  it.effect("treats an empty tsconfig field as falsy, per tsc's packageFile && loader(...) parity", () =>
    Effect.gen(function* () {
      const result = yield* resolveExtendsTarget("emptyfield", "/proj/tsconfig.json");
      assertSome(result, "/proj/node_modules/emptyfield/tsconfig.json");
    })
  );
});

layer(
  fixtureLayer(tree(["/proj/node_modules/arr/package.json", "[]"], ["/proj/node_modules/arr/tsconfig.json", EMPTY])),
  { timeout: "30 seconds" }
)("resolveExtendsTarget, non-object manifest coerced to empty", (it) => {
  it.effect("a non-object package.json falls through to the tsconfig.json probe", () =>
    Effect.gen(function* () {
      const result = yield* resolveExtendsTarget("arr", "/proj/tsconfig.json");
      assertSome(result, "/proj/node_modules/arr/tsconfig.json");
    })
  );
});

layer(fixtureLayer(tree(["/proj/node_modules/nomanifest/tsconfig.json", EMPTY])), { timeout: "30 seconds" })(
  "resolveExtendsTarget, package with no package.json at all",
  (it) => {
    it.effect("probes tsconfig.json even when the manifest is absent", () =>
      Effect.gen(function* () {
        const result = yield* resolveExtendsTarget("nomanifest", "/proj/tsconfig.json");
        assertSome(result, "/proj/node_modules/nomanifest/tsconfig.json");
      })
    );
  }
);

layer(
  fixtureLayer(
    tree(
      ["/proj/a/node_modules/dual/package.json", EMPTY],
      ["/proj/node_modules/dual/package.json", EMPTY],
      ["/proj/node_modules/dual/tsconfig.json", EMPTY]
    )
  ),
  { timeout: "30 seconds" }
)("resolveExtendsTarget, walk continues past an unresolved candidate", (it) => {
  it.effect("a nearer copy that does not resolve does not shadow a farther one that does", () =>
    Effect.gen(function* () {
      const result = yield* resolveExtendsTarget("dual", "/proj/a/tsconfig.json");
      assertSome(result, "/proj/node_modules/dual/tsconfig.json");
    })
  );
});

const walked = (...targets: ReadonlyArray<string>) => ({ targets, blocked: false });

describe("resolveExports", () => {
  it("resolves a bare string exports target for the root subpath", () => {
    assert.deepStrictEqual(resolveExports("./tsconfig.json", "."), walked("./tsconfig.json"));
  });

  it("walks conditions in map insertion order (require before default)", () => {
    const exports = { ".": { require: "./r.json", default: "./d.json" } };
    assert.deepStrictEqual(resolveExports(exports, "."), walked("./r.json", "./d.json"));
  });

  it("walks a fallback array through every resolvable entry", () => {
    const exports = { ".": [{ unknowncond: "./a.json" }, "./b.json"] };
    assert.deepStrictEqual(resolveExports(exports, "."), walked("./b.json"));
  });

  it("substitutes a single-star subpath pattern", () => {
    const exports = { "./*": "./cfg/*" };
    assert.deepStrictEqual(resolveExports(exports, "./node20.json"), walked("./cfg/node20.json"));
  });

  it("rejects a non-.json target", () => {
    assert.deepStrictEqual(resolveExports({ ".": "./tsconfig" }, "."), walked());
    assert.deepStrictEqual(resolveExports({ ".": "./tsconfig.mjs" }, "."), walked());
  });

  it("reads a .d.ts, .ts or .js target as its .json sibling, as tsc's config lookup does", () => {
    assert.deepStrictEqual(resolveExports({ ".": "./base.d.ts" }, "."), walked("./base.json"));
    assert.deepStrictEqual(resolveExports({ "./*": "./*.ts" }, "./tsconfig"), walked("./tsconfig.json"));
    assert.deepStrictEqual(resolveExports({ ".": { types: "./base.js" } }, "."), walked("./base.json"));
  });

  it("reads a top-level fallback array as the root target", () => {
    assert.deepStrictEqual(resolveExports(["./a.json"], "."), walked("./a.json"));
  });

  it("walks nothing for a non-object, non-string exports value", () => {
    assert.deepStrictEqual(resolveExports(42, "."), walked());
  });

  it("walks nothing when a subpath map has no matching key or pattern", () => {
    assert.deepStrictEqual(resolveExports({ "./a.json": "./x.json" }, "./b.json"), walked());
  });

  it("substitutes a wildcard into a nested condition object", () => {
    const exports = { "./*": { types: "./cfg/*.json" } };
    assert.deepStrictEqual(resolveExports(exports, "./node20"), walked("./cfg/node20.json"));
  });

  it("substitutes a wildcard into a fallback array target", () => {
    const exports = { "./*": ["./cfg/*.json"] };
    assert.deepStrictEqual(resolveExports(exports, "./node20"), walked("./cfg/node20.json"));
  });

  it("picks the pattern with the longest base prefix, not the first in key order", () => {
    const exports = { "./*.json": "./generic/*.json", "./cfg/*.json": "./specific/*.json" };
    assert.deepStrictEqual(resolveExports(exports, "./cfg/node20.json"), walked("./specific/node20.json"));
  });

  it("skips a __proto__ condition key", () => {
    const exports = Result.getOrThrowWith(
      S.decodeResult(UnknownJson)('{".":{"__proto__":"./evil.json","default":"./safe.json"}}'),
      identity
    );
    assert.deepStrictEqual(resolveExports(exports, "."), walked("./safe.json"));
  });

  const deepConditions = (depth: number): unknown => {
    let node: unknown = "./deep.json";
    for (let i = 0; i < depth; i += 1) node = { types: node };
    return { ".": node };
  };

  it("resolves shallow condition nesting", () => {
    assert.deepStrictEqual(resolveExports(deepConditions(5), "."), walked("./deep.json"));
  });

  it("walks nothing past the depth guard", () => {
    assert.deepStrictEqual(resolveExports(deepConditions(100), "."), walked());
  });
});
