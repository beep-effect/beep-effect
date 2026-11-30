import {
  BEEP_MODULE_OVERLAY,
  EFFECT_IDIOM_HINT_LIMIT,
  EFFECT_IDIOM_SOURCE_LIMIT,
  EFFECT_IDIOM_TELLS,
  EFFECT_MODULE_NEEDS,
  EffectIdiomHint,
  effectIdiomHintsOfParse,
  effectIdiomScanner,
  isEffectIdiomHintPath,
  renderEffectIdiomHintMessage,
} from "@beep/repo-cli/commands/EffectIdioms";
import { IdiomScanSource, parseIdiomSource } from "@beep/repo-cli/commands/IdiomHook";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Str from "effect/String";

const CLAMP = "export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));";

const ESCAPE =
  'export function escapeRegExp(text: string) { return text.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&"); }';

const hintsOf = (
  text: string,
  file = "src/Fixture.ts",
  written: O.Option<A.NonEmptyReadonlyArray<string>> = O.none()
): ReadonlyArray<string> =>
  A.map(
    effectIdiomHintsOfParse(IdiomScanSource.make({ file, text, written }), parseIdiomSource(file, text)),
    (hint) => `L${hint.line} ${hint.name} ${hint.tell}`
  );

const hintOf = (line: number, name: string): EffectIdiomHint =>
  EffectIdiomHint.make({ line, name, tell: "number-helpers", module: "effect/Number", exports: ["clamp"] });

describe("the effect idiom tell table", () => {
  it("names only curated, installed Effect modules that the repo has not overlaid", () => {
    for (const tell of EFFECT_IDIOM_TELLS) {
      expect(R.has(EFFECT_MODULE_NEEDS, tell.module), tell.id).toBe(true);
      expect(R.has(BEEP_MODULE_OVERLAY, tell.module), tell.id).toBe(false);
      expect(A.contains(tell.quietWhen, tell.module), tell.id).toBe(true);
    }
    expect(A.dedupe(A.map(EFFECT_IDIOM_TELLS, (tell) => tell.id))).toHaveLength(A.length(EFFECT_IDIOM_TELLS));
  });

  it.effect("names exports the installed module ships", () =>
    Effect.forEach(
      EFFECT_IDIOM_TELLS,
      (tell) =>
        Effect.promise(() => import(tell.module)).pipe(
          Effect.map((shipped: Record<string, unknown>) =>
            A.forEach(tell.exports, (name) => expect(P.isFunction(shipped[name]), `${tell.module}.${name}`).toBe(true))
          )
        ),
      { concurrency: "unbounded" }
    )
  );
});

describe("effectIdiomHintsOfParse", () => {
  it("hints declared functions, consts, classes and methods by name", () => {
    expect(
      hintsOf(
        A.join(
          [
            CLAMP,
            ESCAPE,
            "export class Mean {}",
            "export const ops = { run() {} };",
            "export class Stats { sum(values: ReadonlyArray<number>) { return values.length; } }",
            "export const average = 3;",
            "",
          ],
          "\n"
        )
      )
    ).toEqual(["L1 clamp number-helpers", "L2 escapeRegExp escape-regexp", "L5 sum number-helpers"]);
  });

  it("passes over anonymous declarations and class members that are not methods", () => {
    expect(hintsOf("export default function () {}\n")).toEqual([]);
    expect(hintsOf("export default class {}\n")).toEqual([]);
    expect(hintsOf('export class Stats { constructor() {} get sum() { return 0; } ["mean"]() {} }\n')).toEqual([]);
  });

  it("hints a const whose initializer wraps a function", () => {
    expect(hintsOf('export const between = Effect.fn("between")(function* () {});\n')).toEqual([
      "L1 between number-helpers",
    ]);
  });

  it("stays quiet when the file already imports a quieting module", () => {
    expect(hintsOf(`import * as N from "effect/Number";\n${CLAMP}\n${ESCAPE}\n`)).toEqual([
      "L3 escapeRegExp escape-regexp",
    ]);
    expect(hintsOf(`import * as A from "effect/Array";\n${CLAMP}\n`)).toEqual([]);
    expect(hintsOf(`import * as RegExp from "effect/RegExp";\n${ESCAPE}\n`)).toEqual([]);
  });

  it("returns no hints once the imports quiet every tell", () => {
    const imports = A.map(
      A.dedupe(A.flatMap(EFFECT_IDIOM_TELLS, (tell) => tell.quietWhen)),
      (module, index) => `import * as M${index} from "${module}";`
    );
    expect(hintsOf(A.join([...imports, CLAMP, ESCAPE, ""], "\n"))).toEqual([]);
  });

  it("reads only TypeScript source that parses", () => {
    expect(hintsOf(`${CLAMP}\n`, "packages/demo/test/Layout.test.ts")).toEqual([]);
    expect(hintsOf(`${CLAMP}\n`, "src/Layout.gen.ts")).toEqual([]);
    expect(hintsOf(`${CLAMP}\n`, "src/Layout.md")).toEqual([]);
    expect(hintsOf(`${CLAMP}\nexport const = ;\n`)).toEqual([]);
  });

  it("reads only the population the tells were measured on", () => {
    for (const file of [
      "packages/demo/src/helpers.generated.ts",
      "packages/demo/src/generated/helpers.ts",
      "packages/demo/src/helpers.stories.tsx",
      "packages/demo/src/helpers.bench.ts",
      "packages/demo/fixtures/helpers.ts",
      "packages/demo/e2e/helpers.ts",
      "packages/demo/dist/helpers.ts",
      "packages/demo/src/helpers.mts",
    ]) {
      expect(isEffectIdiomHintPath(file), file).toBe(false);
      expect(hintsOf(`${CLAMP}\n`, file), file).toEqual([]);
    }
    expect(isEffectIdiomHintPath("packages/demo/src/helpers.tsx")).toBe(true);
    expect(hintsOf(`${CLAMP}\n${Str.repeat(EFFECT_IDIOM_SOURCE_LIMIT)(" ")}\n`)).toEqual([]);
  });

  it("counts lines at every TypeScript line break", () => {
    expect(hintsOf(`// a\r${CLAMP}\r\n// b ${ESCAPE}\n`)).toEqual([
      "L2 clamp number-helpers",
      "L4 escapeRegExp escape-regexp",
    ]);
  });

  it("scopes an Edit to the fragment it wrote", () => {
    const text = `${CLAMP}\n${ESCAPE}\n`;
    expect(hintsOf(text, "src/Fixture.ts", O.some([ESCAPE]))).toEqual(["L2 escapeRegExp escape-regexp"]);
    expect(hintsOf(`${CLAMP}\n${CLAMP}\n`, "src/Fixture.ts", O.some([CLAMP]))).toEqual([]);
    expect(hintsOf(text, "src/Fixture.ts", O.some(["not in the file"]))).toEqual([]);
  });
});

describe("the effect idiom scanner", () => {
  it("leads its keys with the scanner id", () => {
    expect(effectIdiomScanner.id).toBe("effect-idiom");
    expect(effectIdiomScanner.keyParts(hintOf(1, "clamp"))).toEqual(["effect-idiom", "clamp", "number-helpers"]);
  });

  it("renders one advisory message with the lookup for each need", () => {
    const lines = Str.split(renderEffectIdiomHintMessage([hintOf(3, "clamp")]), "\n");
    expect(lines).toEqual([
      "[effect-idiom] Advisory: the installed effect package may already ship these. Skip any line that does not fit the domain.",
      "L3 clamp: effect/Number ships clamp",
      "More by need: bun run beep effect-idioms lookup numbers",
    ]);
  });

  it("folds hints past the limit into one line", () => {
    const hints = A.makeBy(EFFECT_IDIOM_HINT_LIMIT + 2, (n) => hintOf(n + 1, `clamp${n}`));
    const lines = Str.split(renderEffectIdiomHintMessage(hints), "\n");
    expect(A.length(lines)).toBe(EFFECT_IDIOM_HINT_LIMIT + 3);
    expect(lines[EFFECT_IDIOM_HINT_LIMIT + 1]).toBe("and 2 more");
  });
});
