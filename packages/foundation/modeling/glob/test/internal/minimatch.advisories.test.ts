import { escape } from "@beep/glob/internal/escape";
import { isGuardExceeded, MAX_SPLIT_CELLS } from "@beep/glob/internal/limits";
import { braceExpand, Minimatch } from "@beep/glob/internal/minimatch";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";
import type { EngineOptionsInput } from "@beep/glob/internal/minimatch";

const matches = (pattern: string, path: string, options: EngineOptionsInput = {}): boolean =>
  new Minimatch(pattern, options).match(path);

const windowsMagicalBraces: EngineOptionsInput = { windowsPathsNoEscape: true, magicalBraces: true };

describe("minimatch 11.0.8 advisory parity", () => {
  it.effect("GHSA-c859: an escaped backslash before an escaped star stays literal through a brace group", () =>
    Effect.sync(() => {
      const pattern = `${escape("x\\*")}.{js,ts}`;
      assert.isFalse(matches(pattern, "x\\ZZZ.js"));
      assert.isTrue(matches(pattern, "x\\*.js"));
      assert.isTrue(matches(pattern, "x\\*.ts"));
    })
  );

  it.effect("GHSA-c859: an escaped empty brace group keeps the escaped star literal", () =>
    Effect.sync(() => {
      const pattern = escape("x\\*{,}");
      assert.isFalse(matches(pattern, "x\\anything"));
      assert.isTrue(matches(pattern, "x\\*"));
    })
  );

  it.effect("GHSA-c859: the same escaped star without a brace group is already literal", () =>
    Effect.sync(() => {
      const pattern = escape("x\\*");
      assert.isFalse(matches(pattern, "x\\ZZZ"));
      assert.isTrue(matches(pattern, "x\\*"));
    })
  );

  it.effect("GHSA-c859: windows bracketed braces with magicalBraces match only the literal braces", () =>
    Effect.sync(() => {
      const pattern = escape("x{a,b}", windowsMagicalBraces);
      assert.strictEqual(pattern, "x[{]a,b[}]");
      assert.deepStrictEqual(braceExpand(pattern, windowsMagicalBraces), [pattern]);
      assert.isTrue(matches(pattern, "x{a,b}", windowsMagicalBraces));
      assert.isFalse(matches(pattern, "xa", windowsMagicalBraces));
      assert.isFalse(matches(pattern, "xb", windowsMagicalBraces));
    })
  );

  it.effect("GHSA-c859: an escaped brace before a live brace group still expands the live group", () =>
    Effect.sync(() => {
      const pattern = `${escape("\\{", { magicalBraces: true })}.{js,ts}`;
      assert.isTrue(matches(pattern, "\\{.js"));
      assert.isTrue(matches(pattern, "\\{.ts"));
      assert.isFalse(matches(pattern, "{.js"));
    })
  );

  it.effect("caps the cells copied by globstar-parent splitting before the row budget is reached", () =>
    Effect.sync(() => {
      const pattern = `a/${Str.repeat(20)("**/../b/c/")}d`;
      let thrown: unknown;
      try {
        new Minimatch(pattern, { optimizationLevel: 2 });
      } catch (error) {
        thrown = error;
      }
      assert.isTrue(isGuardExceeded(thrown));
      if (isGuardExceeded(thrown)) {
        assert.strictEqual(thrown.reason, "ExpansionBudgetExceeded");
        assert.strictEqual(thrown.limit, MAX_SPLIT_CELLS);
        assert.isAbove(thrown.actual, MAX_SPLIT_CELLS);
      }
    })
  );
});
