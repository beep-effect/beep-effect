import {
  isPlainRegistrationLine,
  isPropertyTestFile,
  isPropertyTestSource,
  moduleGraphRunsPropertiesInline,
  plainRegistrationLines,
  relativeImportCandidates,
  relativeImportSpecifiers,
  runsPropertiesInline,
} from "@beep/test-runner/PropertySelection";
import { describe, expect, it } from "@effect/vitest";
import { assertNone } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as R from "effect/Record";
import * as Str from "effect/String";

const graph = (files: Record<string, string>) => ({
  read: (path: string) => R.get(files, path),
  resolve: (_importer: string, specifier: string) =>
    A.map(relativeImportCandidates(specifier), (candidate) => `/t/${Str.replace(/^\.{1,2}\//, "")(candidate)}`),
});

const propertyCode: ReadonlyArray<readonly [form: string, source: string]> = [
  ["a default import of fast-check", 'import fc from "fast-check";'],
  ["a namespace import of fast-check", "import * as fc from 'fast-check';"],
  ["a named import of fast-check", 'import { assert as check, property } from "fast-check";'],
  ["a dynamic import of fast-check", 'const load = () => import("fast-check");'],
  ["a re-export of fast-check", 'export * from "fast-check";'],
  ["Effect's FastCheck module", 'import * as Fuzz from "effect/testing/FastCheck";'],
  ["fc from a local module", 'import { fc } from "./support.ts";\nfc.assert(fc.property(values, check));'],
  ["it.prop", 'it.prop("law", [S.Int], check);'],
  ["it.effect.prop", 'it.effect.prop("law", [S.Int], check);'],
  ["it.live.prop", 'it.live.prop("law", [S.Int], check);'],
  ["a conditional law", 'it.effect.prop.skipIf(isWindows)("law", [S.Int], check);'],
  ["a law split over lines", 'it.effect\n  .prop("law", [S.Int], check);'],
  ["a renamed it", 'import { it as rootIt } from "@effect/vitest";\nrootIt.prop("law", [S.Int], check);'],
  ["the it of a layer", 'it.layer(services)("suite", (layered) => layered.effect.prop("law", [S.Int], check));'],
  ["the prop function", 'import { prop } from "@effect/vitest";\nprop("law", [S.Int], check);'],
  ["a renamed prop function", 'import { prop as law } from "@effect/vitest";\nlaw("adds", [S.Int], check);'],
  ["Arbitrary.checkEffect", "const law = Arbitrary.checkEffect(values, check);"],
  ["Arbitrary.sampleEffect", "const samples = Arbitrary.sampleEffect(values);"],
  ["Arbitrary.schema", "const values = Arbitrary.schema(S.Int);"],
  [
    "a renamed Arbitrary module",
    'import * as Arb from "effect/Arbitrary";\nconst law = Arb.checkEffect(values, check);',
  ],
  [
    "a renamed Arbitrary module called over two lines",
    'import * as Arb from "effect/Arbitrary";\nconst law = Arb\n  .checkEffect(values, check);',
  ],
  [
    "a renamed Arbitrary module sampled over two lines",
    'import * as $Arb from "effect/Arbitrary";\nconst some = $Arb\n  .sampleEffect(values);',
  ],
  [
    "a renamed Arbitrary module deriving over two lines",
    'import * as Arb from "effect/Arbitrary";\nconst values = Arb\n  .schema(S.Int);',
  ],
  [
    "a named import of checkEffect",
    'import { checkEffect } from "effect/Arbitrary";\nconst law = checkEffect(values, check);',
  ],
  [
    "a renamed import of sampleEffect",
    'import { sampleEffect as draw } from "effect/Arbitrary";\nconst some = draw(values);',
  ],
  ["a named import of schema", 'import { schema } from "effect/Arbitrary";\nconst values = schema(S.Int);'],
  ["a re-export of effect/Arbitrary", 'export * as Arb from "effect/Arbitrary";'],
  ["a named re-export of effect/Arbitrary", 'export { checkEffect as law } from "effect/Arbitrary";'],
  ["the shared schema law", "const law = assertSchemaArbitraryDecodesToSelf(Model);"],
  ["the shared schema law renamed", 'import { assertSchemaArbitraryDecodesToSelf as law } from "@beep/test-runner";'],
  ["fcRuns handed to a helper", "const law = runLaw(values, fcRuns(10));"],
  ["fcRunsCapped handed to a helper", "const law = runLaw(values, fcRunsCapped(10));"],
  [
    "a renamed fcRuns",
    'import { fcRuns as deep } from "@beep/test-runner/FastCheckRuns";\nconst law = runLaw(values, deep(10));',
  ],
  ["a call inside a template", "const title = `law ${Arbitrary.checkEffect(values, check)}`;"],
  ["a call inside JSX", "const view = <p>{Arbitrary.checkEffect(values, check)}</p>;"],
  ["code beside a string that names no law", 'it.prop("https://example.test // law", [S.Int], check);'],
  ["a source that does not parse", 'it.effect.prop("law", [S.Int], check'],
];

const wordsWithoutCode: ReadonlyArray<readonly [form: string, source: string]> = [
  ["a plain test", 'it.effect("adds", () => Effect.void);'],
  ["a test title", 'it("bans it.effect.prop and fast-check", check);'],
  ["a string", "const banned = 'fc.assert(law); Arbitrary.checkEffect(values, check)';"],
  ["a quoted import", "const banned = 'import fc from \"fast-check\";';"],
  ["a template", 'const source = `it.prop("law", [S.Int], check); fcRuns(10)`;'],
  ["a template around code", 'const source = `import "fast-check"; ${name}; it.prop("law")`;'],
  ["a line comment", '// Arbitrary.checkEffect(values, check)\nit("adds", check);'],
  ["a block comment", "/** Runs it.effect.prop with fcRuns(10). */\nconst total = 1;"],
  ["a regular expression", "const law = /it\\.prop|fast-check/u;"],
  [
    "a name that only ends in the Arbitrary module's",
    'import * as Ar from "effect/Arbitrary";\nconst values = myAr.schema(S.Int);',
  ],
  ["JSX text", "const view = <p>it.prop, fast-check</p>;"],
  ["a JSX attribute", 'const view = <Law name="Arbitrary.schema" />;'],
];

describe("isPlainRegistrationLine", () => {
  it("recognises plain registrations and their non-property modifiers", () => {
    const plain = [
      'it("decodes", () => {',
      '  it.effect("decodes", () =>',
      '    it.live("spawns", () =>',
      'it.scoped("opens", () =>',
      'it.effect.scopedLive("x", () =>',
      'test("x", () => {',
      'it.concurrent("x", async () => {',
      'it.sequential("x", () => {',
      'it.fails("x", () => {',
      'it.effect.skip("x", () =>',
      'it.effect.skipIf(isWindows)("x", () =>',
      'it.runIf(process.platform === "linux")("x", () => {',
      'it.effect.each([["a", 1], ["b", 2]])("x %s", ([name]) =>',
      'it.for(cases)("x $name", (c) => {',
      "it.effect(",
    ];
    expect(A.filter(plain, (line) => !isPlainRegistrationLine(line))).toEqual([]);
  });

  it("never treats a .prop registration as plain", () => {
    const property = [
      'it.prop("law", [arb], (input) => {',
      '  it.effect.prop("law", [arb], (input) =>',
      'it.effect.prop.skipIf(isWindows)("law", [arb], f)',
      'it.effect("mentions it.effect.prop( in its name", () =>',
      'prop("law", [arb], f)',
    ];
    expect(A.filter(property, isPlainRegistrationLine)).toEqual([]);
  });

  it("keeps every shape it cannot positively recognise", () => {
    const unknown = [
      'layerIt.effect("x", () =>',
      'caseFor("x", input)',
      '  "decodes the receipt",',
      ')("continuation", () =>',
      'it.effect.skipIf(!hasBun())("x", () =>',
      'it.effect.each(cases.map((c) => c.name))("x", f)',
      'describe("suite", () => {',
      'return it.effect("x", () =>',
      "const it = makeIt()",
      "",
    ];
    expect(A.filter(unknown, isPlainRegistrationLine)).toEqual([]);
  });
});

describe("plainRegistrationLines", () => {
  it("returns 1-based line numbers of plain registrations only", () => {
    const source = A.join(
      [
        'describe("suite", () => {',
        '  it.effect("plain", () => Effect.void)',
        '  it.effect.prop("law", [arb], f, { arbitrary: fcRuns(20) })',
        "  it.effect(",
        '    "multi-line plain",',
        "    () => Effect.void",
        "  )",
        "})",
      ],
      "\r\n"
    );
    expect(plainRegistrationLines(source)).toEqual([2, 4]);
  });
});

describe("runsPropertiesInline", () => {
  it("matches every inline execution marker", () => {
    const retiredPathSpelledInPieces = A.join(["effect", "unstable", "arbitrary", "Arbitrary"], "/");
    const markers = [
      'import * as FastCheck from "effect/testing/FastCheck"',
      'import fc from "fast-check"',
      "yield* assertSchemaArbitraryDecodesToSelf(Schema)",
      "yield* Arbitrary.checkEffect(arb, f)",
      "const samples = yield* Arbitrary.sampleEffect(arb, { count: 3 })",
      `import * as Arbitrary from "${retiredPathSpelledInPieces}"`,
      "fc.assert(fc.property(arb, f))",
      "fc.sample(arb, 5)",
    ];
    expect(A.filter(markers, (source) => !runsPropertiesInline(source))).toEqual([]);
  });

  it("admits fcRuns only as the arbitrary option of a .prop registration", () => {
    expect(runsPropertiesInline('it.effect.prop("law", [arb], f, { arbitrary: fcRuns(20) })')).toBe(false);
    expect(runsPropertiesInline("it.prop('law', [arb], f, { arbitrary : fcRunsCapped(5) })")).toBe(false);
    expect(runsPropertiesInline('import { fcRuns } from "@beep/test-runner/FastCheckRuns"')).toBe(false);
    expect(runsPropertiesInline("yield* runLaw(arb, fcRuns(10))")).toBe(true);
    expect(runsPropertiesInline("ctx.expect.assertions(fcRuns(10).runs)")).toBe(true);
    expect(
      runsPropertiesInline(
        A.join(["it.effect.prop('a', [arb], f, { arbitrary: fcRuns(20) })", "helper(fcRunsCapped(3))"], "\n")
      )
    ).toBe(true);
  });

  it("leaves a plain .prop file and an Arbitrary.schema derivation non-inline", () => {
    expect(runsPropertiesInline('const arb = Arbitrary.schema(S.String)\nit.prop("law", [arb], f)')).toBe(false);
  });

  it("does not count an inline call that code only names, beside a real .prop registration", () => {
    const law = 'it.prop("law", [S.Int], check);';
    expect(A.filter(wordsWithoutCode, ([, source]) => runsPropertiesInline(A.join([source, law], "\n")))).toEqual([]);
  });

  it("counts a renamed effect/Arbitrary and a module that re-exports it", () => {
    const inline = [
      'import * as Arb from "effect/Arbitrary";\nconst law = Arb.checkEffect(values, check);',
      'import { checkEffect as law } from "effect/Arbitrary";',
      'export { sampleEffect } from "effect/Arbitrary";',
      'import { fcRuns as deep } from "@beep/test-runner/FastCheckRuns";',
    ];
    expect(A.filter(inline, (source) => !runsPropertiesInline(source))).toEqual([]);
    expect(runsPropertiesInline('import * as Arb from "effect/Arbitrary";\nconst values = Arb.schema(S.Int);')).toBe(
      false
    );
  });
});

describe("relative imports", () => {
  it("lists relative specifiers once, in source order", () => {
    const source = A.join(
      [
        'import { a } from "./support/A.ts";',
        "import { b } from '../b';",
        'import * as S from "effect/Schema";',
        'export * from "./support/A.ts";',
        'const lazy = await import("./lazy.ts");',
        'import "./side-effect.ts";',
      ],
      "\n"
    );
    expect(relativeImportSpecifiers(source)).toEqual(["./support/A.ts", "../b", "./lazy.ts", "./side-effect.ts"]);
  });

  it("lists only what the module imports, unless its source does not parse", () => {
    const quoted = "const example = 'import \"./law.ts\"';";
    expect(relativeImportSpecifiers(quoted)).toEqual([]);
    expect(relativeImportSpecifiers(`// import "./law.ts"\nimport "./real.ts";\n${quoted}`)).toEqual(["./real.ts"]);
    expect(relativeImportSpecifiers('import "./law.ts";\nit("adds", check')).toEqual(["./law.ts"]);
  });

  it("expands specifiers to the repository's resolution candidates", () => {
    expect(relativeImportCandidates("./A.ts")).toEqual(["./A.ts", "./A.tsx"]);
    expect(relativeImportCandidates("./A.js")).toEqual(["./A.js"]);
    expect(relativeImportCandidates("../A")).toEqual(["../A", "../A.ts", "../A.tsx", "../A/index.ts"]);
  });
});

describe("moduleGraphRunsPropertiesInline", () => {
  it("is false for a graph of plain registrations and .prop options", () => {
    const { read, resolve } = graph({
      "/t/a.test.ts": 'import { fixture } from "./fixture"\nit.effect.prop("law", [arb], f, { arbitrary: fcRuns(9) })',
      "/t/fixture.ts": 'import { deeper } from "./deeper.ts"\nexport const fixture = 1',
      "/t/deeper.ts": "export const deeper = 2",
    });
    expect(
      moduleGraphRunsPropertiesInline({ entry: "/t/a.test.ts", readSource: read, resolveCandidates: resolve })
    ).toBe(false);
  });

  it("detects an inline helper through relative imports, transitively", () => {
    const { read, resolve } = graph({
      "/t/a.test.ts": 'import { law } from "./support.ts"\nit.effect("a", () => law)',
      "/t/support.ts": 'export { law } from "./law"',
      "/t/law.tsx": "export const law = Arbitrary.checkEffect(arb, f, fcRuns(5))",
    });
    expect(
      moduleGraphRunsPropertiesInline({ entry: "/t/a.test.ts", readSource: read, resolveCandidates: resolve })
    ).toBe(true);
  });

  it("terminates on import cycles", () => {
    const { read, resolve } = graph({
      "/t/a.test.ts": 'import "./b.ts"',
      "/t/b.ts": 'import "./a.test.ts"',
    });
    expect(
      moduleGraphRunsPropertiesInline({ entry: "/t/a.test.ts", readSource: read, resolveCandidates: resolve })
    ).toBe(false);
  });

  it("keeps an unreadable entry and ignores an unresolvable import", () => {
    const { read, resolve } = graph({ "/t/a.test.ts": 'import data from "./missing.json"' });
    expect(
      moduleGraphRunsPropertiesInline({ entry: "/t/gone.test.ts", readSource: read, resolveCandidates: resolve })
    ).toBe(true);
    expect(
      moduleGraphRunsPropertiesInline({ entry: "/t/a.test.ts", readSource: read, resolveCandidates: resolve })
    ).toBe(false);
    assertNone(read("/t/missing.json"));
  });
});

describe("isPropertyTestSource", () => {
  it.each(propertyCode)("sees %s", (_form, source) => {
    expect(isPropertyTestSource(source)).toBe(true);
  });

  it.each(wordsWithoutCode)("does not see %s", (_form, source) => {
    expect(isPropertyTestSource(source)).toBe(false);
  });
});

describe("isPropertyTestFile", () => {
  const ENTRY = "/t/a.test.ts";
  const isSelected = (files: Record<string, string>): boolean => {
    const { read, resolve } = graph(files);
    return isPropertyTestFile({ entry: ENTRY, readSource: read, resolveCandidates: resolve });
  };
  const importer = 'import { law } from "./support.ts";\nlaw("adds");';

  const supportWithALaw: ReadonlyArray<readonly [form: string, support: Record<string, string>]> = [
    [
      "registers the law",
      { "/t/support.ts": "export const law = (name: string) => it.effect.prop(name, [S.Int], check);" },
    ],
    [
      "runs the law inline",
      {
        "/t/support.ts": "export const law = (name: string) => it.effect(name, () => Arbitrary.checkEffect(ints, f));",
      },
    ],
    [
      "re-exports the law of another",
      {
        "/t/support.ts": 'export { law } from "./law.ts";',
        "/t/law.tsx": "export const law = (name: string) => rootIt.prop(name, [S.Int], check);",
      },
    ],
    ["re-exports fast-check", { "/t/support.ts": 'export { assert as law } from "fast-check";' }],
  ];
  it.each(supportWithALaw)("counts a file whose support module %s", (_form, support) => {
    expect(isSelected({ [ENTRY]: importer, ...support })).toBe(true);
  });

  const supportWithoutALaw: ReadonlyArray<readonly [form: string, support: Record<string, string>]> = [
    ["only derives an arbitrary", { "/t/support.ts": "export const law = Arbitrary.schema(S.Int);" }],
    ["only names a law", { "/t/support.ts": 'export const law = (name: string) => `it.prop("${name}")`;' }],
    [
      "imports its own importer",
      { "/t/support.ts": 'import "./a.test.ts";\nexport const law = (name: string) => name;' },
    ],
    ["cannot be read", {}],
  ];
  it.each(supportWithoutALaw)("leaves out a file whose support module %s", (_form, support) => {
    expect(isSelected({ [ENTRY]: importer, ...support })).toBe(false);
  });

  it("leaves out a file that only quotes an import of a support module with a law", () => {
    const support = { "/t/support.ts": "export const law = (name: string) => it.effect.prop(name, [S.Int], check);" };
    const quoting = 'const example = \'import { law } from "./support.ts";\';\nit("adds", check);';
    expect(isSelected({ [ENTRY]: quoting, ...support })).toBe(false);
  });

  it("counts a file by its own code and leaves out one that cannot be read", () => {
    expect(isSelected({ [ENTRY]: "const values = Arbitrary.schema(S.Int);" })).toBe(true);
    expect(isSelected({})).toBe(false);
  });
});
