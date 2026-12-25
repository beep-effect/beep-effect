import {
  literalKitFacetsRule,
  literalKitMatchRenameRule,
  planSchemaParityCodemodFile,
  renderSchemaParityCodemodEdits,
  runSchemaParityCodemod,
  SchemaParityCodemodEdit,
  SchemaParityCodemodError,
  SchemaParityCodemodFileOutcome,
  SchemaParityCodemodOptions,
  SchemaParityCodemodRule,
  SchemaParityCodemodRuleContext,
  SchemaParityCodemodRulePlan,
  sortSchemaParityCodemodEdits,
} from "@beep/repo-cli/test/Lint";
import { FsUtilsLive } from "@beep/repo-utils/FsUtils";
import { A, Str } from "@beep/utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { assert, describe, it, layer } from "@effect/vitest";
import { assertInstanceOf, assertTrue, strictEqual } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as TestConsole from "effect/testing/TestConsole";
import { Project, ts } from "ts-morph";

const KIT_MODULE = "packages/foundation/modeling/schema/src/LiteralKit/LiteralKit.schema.ts";
const STATICS_MODULE = "packages/foundation/modeling/schema/src/SchemaUtils/withLiteralKitStatics.ts";
const FIXTURE_MODULE = "packages/example/src/fixture.ts";
const KIT_IMPORT = '"../../foundation/modeling/schema/src/LiteralKit/LiteralKit.schema.ts"';
const STATICS_IMPORT = '"../../foundation/modeling/schema/src/SchemaUtils/withLiteralKitStatics.ts"';

// A pre-trim LiteralKit surface at the owner module path: the rule resolves
// facets by declaration module, so the stub stands in for the real kit.
const KIT_STUB = `type LiteralValue = string | number | boolean;
export type Literals = readonly [LiteralValue, ...Array<LiteralValue>];
type LiteralToKey<L extends LiteralValue> = L extends boolean
  ? L extends true ? "true" : "false"
  : L extends number ? \`number\${L}\` : L & string;
export interface HashSet<A> { readonly value: A }
export interface LiteralKit<L extends Literals> {
  readonly literals: L;
  readonly Options: L;
  readonly HashSet: HashSet<L[number]>;
  readonly Enum: { readonly [K in L[number] as LiteralToKey<K>]: K };
  readonly thunk: { readonly [K in L[number] as LiteralToKey<K>]: () => K };
  pick<const L2 extends ReadonlyArray<L[number]>>(literals: L2): { readonly literals: L2 };
  pickOptions<S extends readonly [L[number], ...Array<L[number]>]>(subset: S): S;
  omitOptions<S extends readonly [L[number], ...Array<L[number]>]>(
    subset: S
  ): readonly [Exclude<L[number], S[number]>, ...Array<Exclude<L[number], S[number]>>];
}
export declare function LiteralKit<const L extends Literals>(literals: L): LiteralKit<L>;
export declare function brand<S extends object>(schema: S): { readonly branded: S };
`;

const STATICS_STUB = `import type { LiteralKit, Literals } from "../LiteralKit/LiteralKit.schema.ts";
export declare function withLiteralKitStatics<const L extends Literals>(
  kit: LiteralKit<L>
): <S extends object>(schema: S) => S & Pick<LiteralKit<L>, "Options" | "HashSet" | "Enum" | "thunk" | "pickOptions">;
`;

const MAPPED_MODULE = "packages/foundation/modeling/schema/src/MappedLiteralKit/MappedLiteralKit.schema.ts";
const MAPPED_IMPORT = '"../../foundation/modeling/schema/src/MappedLiteralKit/MappedLiteralKit.schema.ts"';

const MAPPED_STUB = `import type { Literals } from "../LiteralKit/LiteralKit.schema.ts";
export interface Direction<L extends Literals> {
  readonly Options: L;
}
export declare function MappedLiteralKit<const L extends Literals>(from: L): Direction<L> & { readonly To: Direction<L> };
`;

const compilerOptions = {
  strict: true,
  target: ts.ScriptTarget.ES2022,
  lib: ["lib.es2022.d.ts"],
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  allowImportingTsExtensions: true,
  noEmit: true,
};

const makeProject = (extraFiles: ReadonlyArray<readonly [string, string]> = []): Project => {
  const project = new Project({ useInMemoryFileSystem: true, compilerOptions });
  project.createSourceFile(`/repo/${KIT_MODULE}`, KIT_STUB);
  project.createSourceFile(`/repo/${STATICS_MODULE}`, STATICS_STUB);
  project.createSourceFile(`/repo/${MAPPED_MODULE}`, MAPPED_STUB);
  A.forEach(
    extraFiles,
    ([filePath, text]) => void project.createSourceFile(`/repo/${filePath}`, text, { overwrite: true })
  );
  return project;
};

const planFixture = (
  text: string,
  extraFiles: ReadonlyArray<readonly [string, string]> = [],
  rules: ReadonlyArray<SchemaParityCodemodRule> = [literalKitFacetsRule]
): SchemaParityCodemodFileOutcome => {
  const project = makeProject(extraFiles);
  const sourceFile = project.createSourceFile(`/repo/${FIXTURE_MODULE}`, text);
  return planSchemaParityCodemodFile(sourceFile, rules, FIXTURE_MODULE);
};

const plannedText = (outcome: SchemaParityCodemodFileOutcome): string => {
  assert.strictEqual(outcome._tag, "Planned");
  return SchemaParityCodemodFileOutcome.guards.Planned(outcome) ? outcome.nextText : "";
};

const residueReasons = (outcome: SchemaParityCodemodFileOutcome): ReadonlyArray<string> =>
  SchemaParityCodemodFileOutcome.guards.Planned(outcome) ? A.map(outcome.plan.residue, (entry) => entry.reason) : [];

const kitImport = `import { LiteralKit } from ${KIT_IMPORT};\n`;
const statusDeclaration = 'export const Status = LiteralKit(["draft", "live", "gone"]);\n';
const kitHeader = `${kitImport}${statusDeclaration}`;

describe("schema-parity codemod edits", () => {
  it("renders insertions and replacements in plan order", () => {
    const text = "Status.HashSet";
    const rendered = renderSchemaParityCodemodEdits(text, 0, text.length, [
      SchemaParityCodemodEdit.make({ start: 0, end: 0, text: "HashSet.fromIterable(" }),
      SchemaParityCodemodEdit.make({ start: 7, end: 14, text: "literals" }),
      SchemaParityCodemodEdit.make({ start: 14, end: 14, text: ")" }),
    ]);
    assert.strictEqual(rendered, "HashSet.fromIterable(Status.literals)");
  });

  it("orders edits that share a start offset by their end offset", () => {
    const sorted = sortSchemaParityCodemodEdits([
      SchemaParityCodemodEdit.make({ start: 7, end: 14, text: "literals" }),
      SchemaParityCodemodEdit.make({ start: 7, end: 7, text: "(" }),
    ]);
    assert.deepStrictEqual(
      A.map(sorted, (edit) => edit.text),
      ["(", "literals"]
    );
  });
});

describe("SchemaParityCodemodError", () => {
  it.effect(
    "appends the failure cause to the step message",
    Effect.fnUntraced(function* () {
      const error = yield* Effect.fail("biome exited 1").pipe(
        SchemaParityCodemodError.mapError("Failed to run biome check --write."),
        Effect.flip
      );
      assertInstanceOf(error, SchemaParityCodemodError);
      strictEqual(error._tag, "SchemaParityCodemodError");
      strictEqual(error.message, "Failed to run biome check --write.: biome exited 1");
    })
  );
});

describe("literal-kit-facets rule", () => {
  it("rewrites Options to the upstream literals member", () => {
    const outcome = planFixture(`${kitHeader}export const all = Status.Options;\n`);
    assert.strictEqual(plannedText(outcome), `${kitHeader}export const all = Status.literals;\n`);
  });

  it("rewrites pickOptions to pick(...).literals", () => {
    const outcome = planFixture(`${kitHeader}export const open = Status.pickOptions(["draft", "live"]);\n`);
    assert.strictEqual(
      plannedText(outcome),
      `${kitHeader}export const open = Status.pick(["draft", "live"]).literals;\n`
    );
  });

  it("rewrites omitOptions to an ordered pick of the complement", () => {
    const outcome = planFixture(`${kitHeader}export const closed = Status.omitOptions(["live"]);\n`);
    assert.strictEqual(
      plannedText(outcome),
      `${kitHeader}export const closed = Status.pick(["draft", "gone"]).literals;\n`
    );
  });

  it("lets an omitOptions complement consume the sites inside its argument", () => {
    const header = `${kitHeader}const Closed = LiteralKit(["gone"]);\n`;
    const outcome = planFixture(`${header}export const open = Status.omitOptions(Closed.Options);\n`);
    assert.strictEqual(plannedText(outcome), `${header}export const open = Status.pick(["draft", "live"]).literals;\n`);
  });

  it("rewrites HashSet to a call-site HashSet.fromIterable and adds a namespace import", () => {
    const outcome = planFixture(`${kitHeader}export const set = Status.HashSet;\n`);
    assert.strictEqual(
      plannedText(outcome),
      `${kitImport}import * as HashSet from "effect/HashSet";\n\n${statusDeclaration}export const set = HashSet.fromIterable(Status.literals);\n`
    );
  });

  it("adds HashSet to an existing named effect import", () => {
    const header = `import { Effect } from "effect";\n${kitHeader}`;
    const outcome = planFixture(`${header}export const set = [Effect, Status.HashSet];\n`);
    assert.strictEqual(
      plannedText(outcome),
      `import { Effect, HashSet } from "effect";\n${kitHeader}export const set = [Effect, HashSet.fromIterable(Status.literals)];\n`
    );
  });

  it("rewrites thunk members to F.constant over Enum and invoked thunks to Enum", () => {
    const outcome = planFixture(
      `${kitHeader}export const a = Status.thunk.draft;\nexport const b = Status.thunk["live"];\nexport const c = Status.thunk.gone();\n`
    );
    assert.strictEqual(
      plannedText(outcome),
      `${kitImport}import * as F from "effect/Function";\n\n${statusDeclaration}export const a = F.constant(Status.Enum.draft);\nexport const b = F.constant(Status.Enum["live"]);\nexport const c = Status.Enum.gone;\n`
    );
  });

  it("reuses an existing effect/Function named import for constant", () => {
    const header = `import { dual } from "effect/Function";\n${kitHeader}`;
    const outcome = planFixture(`${header}export const a = [dual, Status.thunk.draft];\n`);
    assert.strictEqual(
      plannedText(outcome),
      `import { dual, constant } from "effect/Function";\n${kitHeader}export const a = [dual, constant(Status.Enum.draft)];\n`
    );
  });

  it("reads decorated schemas through their same-module base kit", () => {
    const text = `import { brand, LiteralKit } from ${KIT_IMPORT};
import { withLiteralKitStatics } from ${STATICS_IMPORT};
const StatusBase = LiteralKit(["draft", "live"]);
export const Status = withLiteralKitStatics(StatusBase)(brand(StatusBase));
export const all = Status.Options;
export const draft = Status.thunk.draft;
`;
    const outcome = planFixture(text);
    const next = plannedText(outcome);
    assert.include(next, "export const all = StatusBase.literals;");
    assert.include(next, "export const draft = F.constant(Status.Enum.draft);");
  });

  it("imports a cross-module decorated base from the receiver's module", () => {
    const owner: readonly [string, string] = [
      "packages/example/src/owner.ts",
      `import { brand, LiteralKit } from ${KIT_IMPORT};
import { withLiteralKitStatics } from ${STATICS_IMPORT};
export const ModeBase = LiteralKit(["fast", "slow"]);
export const Mode = withLiteralKitStatics(ModeBase)(brand(ModeBase));
`,
    ];
    const outcome = planFixture(`import { Mode } from "./owner.ts";\nexport const modes = Mode.Options;\n`, [owner]);
    assert.strictEqual(
      plannedText(outcome),
      `import { Mode, ModeBase } from "./owner.ts";\nexport const modes = ModeBase.literals;\n`
    );
  });

  it("reports decorated receivers whose base kit cannot be reached as residue", () => {
    const owner = (body: string): readonly [string, string] => [
      "packages/example/src/owner.ts",
      `import { brand, LiteralKit } from ${KIT_IMPORT};
import { withLiteralKitStatics } from ${STATICS_IMPORT};
${body}`,
    ];
    const readMode = 'import { Mode } from "./owner.ts";\nexport const modes = Mode.Options;\n';

    assert.deepStrictEqual(
      residueReasons(
        planFixture(readMode, [
          owner(
            'const ModeBase = LiteralKit(["fast", "slow"]);\nexport const Mode = withLiteralKitStatics(ModeBase)(brand(ModeBase));\n'
          ),
        ])
      ),
      ["decorated-base-not-exported"]
    );
    assert.deepStrictEqual(
      residueReasons(
        planFixture(readMode, [
          owner(
            'export const Mode = withLiteralKitStatics(LiteralKit(["fast", "slow"]))(brand(LiteralKit(["fast", "slow"])));\n'
          ),
        ])
      ),
      ["decorated-base-not-identifier"]
    );
    assert.deepStrictEqual(
      residueReasons(
        planFixture(readMode, [owner('export declare const Mode: Pick<LiteralKit<readonly ["fast"]>, "Options">;\n')])
      ),
      ["receiver-without-literals"]
    );
    assert.deepStrictEqual(
      residueReasons(
        planFixture(`${readMode}const ModeBase = 1;\nexport const other = ModeBase;\n`, [
          owner(
            'export const ModeBase = LiteralKit(["fast", "slow"]);\nexport const Mode = withLiteralKitStatics(ModeBase)(brand(ModeBase));\n'
          ),
        ])
      ),
      ["decorated-base-name-conflict"]
    );
  });

  it("does not emit a name a parameter shadows at the use site", () => {
    const text = `${kitHeader}export const read = (F: number, HashSet: number) => [F, HashSet, Status.thunk.draft, Status.HashSet];\n`;
    const outcome = planFixture(text);
    assert.strictEqual(plannedText(outcome), text);
    assert.deepStrictEqual(residueReasons(outcome), ["Function-binding-conflict", "HashSet-binding-conflict"]);

    const header = `import * as F from "effect/Function";\n${kitHeader}`;
    const shadowed = `${header}export const inner = (F: number) => [F, Status.thunk.draft];\nexport const outer = Status.thunk.live;\n`;
    assert.strictEqual(
      plannedText(planFixture(shadowed)),
      `${header}export const inner = (F: number) => [F, Status.thunk.draft];\nexport const outer = F.constant(Status.Enum.live);\n`
    );
  });

  it("keeps a decorated-base rewrite only where the base name resolves to the base", () => {
    const sameModule = `import { brand, LiteralKit } from ${KIT_IMPORT};
import { withLiteralKitStatics } from ${STATICS_IMPORT};
const StatusBase = LiteralKit(["draft", "live"]);
export const Status = withLiteralKitStatics(StatusBase)(brand(StatusBase));
export const read = (StatusBase: number) => [StatusBase, Status.Options];
`;
    assert.deepStrictEqual(residueReasons(planFixture(sameModule)), ["decorated-base-shadowed"]);

    const owner: readonly [string, string] = [
      "packages/example/src/owner.ts",
      `import { brand, LiteralKit } from ${KIT_IMPORT};
import { withLiteralKitStatics } from ${STATICS_IMPORT};
export const ModeBase = LiteralKit(["fast", "slow"]);
export const Mode = withLiteralKitStatics(ModeBase)(brand(ModeBase));
`,
    ];
    const imported =
      'import { Mode } from "./owner.ts";\nexport const read = (ModeBase: number) => [ModeBase, Mode.Options];\n';
    assert.deepStrictEqual(residueReasons(planFixture(imported, [owner])), ["decorated-base-name-conflict"]);
  });

  it("reports every member use of a stored thunk object", () => {
    const text = `${kitHeader}const thunks = Status.thunk;\nexport const a = thunks.draft;\nexport const b = thunks["live"]();\n`;
    const outcome = planFixture(text);
    assert.strictEqual(plannedText(outcome), text);
    assert.deepStrictEqual(residueReasons(outcome), [
      "thunk-used-as-value",
      "thunk-alias-member",
      "thunk-alias-member",
    ]);
  });

  it("requires a tuple omitOptions argument", () => {
    const text = `${kitHeader}declare const which: readonly ["draft"] | readonly ["gone"];\nexport const rest = Status.omitOptions(which);\n`;
    assert.deepStrictEqual(residueReasons(planFixture(text)), ["omitOptions-argument-not-a-tuple"]);
  });

  it("reports MappedLiteralKit directions as having no literals", () => {
    const text = `import { MappedLiteralKit } from ${MAPPED_IMPORT};\nconst Codes = MappedLiteralKit(["a", "b"]);\nexport const all = [Codes.Options, Codes.To.Options];\n`;
    assert.deepStrictEqual(residueReasons(planFixture(text)), [
      "mapped-literal-kit-direction-has-no-literals",
      "mapped-literal-kit-direction-has-no-literals",
    ]);
  });

  it("never rewrites same-named members owned by other modules", () => {
    const outcome = planFixture(
      `const bag = { Options: [1], HashSet: 2, thunk: { a: () => 1 } };\nexport const x = [bag.Options, bag.HashSet, bag.thunk.a];\n`
    );
    assert.strictEqual(outcome._tag, "Unchanged");
  });

  it("reports whole-object thunk reads as residue and leaves the text alone", () => {
    const text = `${kitHeader}export const thunks = Status.thunk;\n`;
    const outcome = planFixture(text);
    assert.strictEqual(plannedText(outcome), text);
    const reasons = SchemaParityCodemodFileOutcome.guards.Planned(outcome)
      ? A.map(outcome.plan.residue, (entry) => entry.reason)
      : [];
    assert.deepStrictEqual(reasons, ["thunk-used-as-value"]);
  });

  it("quarantines a file whose rule planning throws", () => {
    const throwing = SchemaParityCodemodRule.make({
      ...literalKitFacetsRule,
      plan: () => {
        throw new Error("boom");
      },
    });
    const outcome = planFixture(`${kitHeader}export const all = Status.Options;\n`, [], [throwing]);
    assert.strictEqual(outcome._tag, "Quarantined");
  });

  it("quarantines overlapping edits instead of guessing an order", () => {
    const overlapping = SchemaParityCodemodRule.make({
      ...literalKitFacetsRule,
      plan: () =>
        SchemaParityCodemodRulePlan.make({
          edits: [
            SchemaParityCodemodEdit.make({ start: 0, end: 5, text: "a" }),
            SchemaParityCodemodEdit.make({ start: 3, end: 8, text: "b" }),
          ],
          sites: literalKitFacetsRule.plan(
            makeProject().createSourceFile(
              `/repo/${FIXTURE_MODULE}`,
              `${kitHeader}export const all = Status.Options;\n`
            ),
            SchemaParityCodemodRuleContext.make({ filePath: FIXTURE_MODULE })
          ).sites,
        }),
    });
    const outcome = planFixture(`${kitHeader}export const all = Status.Options;\n`, [], [overlapping]);
    assert.strictEqual(outcome._tag, "Quarantined");
    const reason = SchemaParityCodemodFileOutcome.guards.Quarantined(outcome) ? outcome.quarantine.reason : "";
    assert.isTrue(Str.startsWith("overlapping edits")(reason), reason);
  });
});

const ECMASCRIPT_ONLY_TSCONFIG = '{ "compilerOptions": { "strict": true, "lib": ["ES2025"] } }\n';

const TestLayer = Layer.mergeAll(
  NodeServices.layer,
  NodeCrypto.layer,
  TestConsole.layer,
  FsUtilsLive.pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)))
);

layer(TestLayer, { timeout: "60 seconds" })("schema-parity codemod run", (it) => {
  it.effect("writes planned rewrites and reports per-facet counts", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "schema-parity-codemod-" });
      const write = Effect.fnUntraced(function* (relative: string, text: string) {
        yield* fs.makeDirectory(path.dirname(path.join(root, relative)), { recursive: true });
        yield* fs.writeFileString(path.join(root, relative), text);
      });
      yield* write(
        "tsconfig.json",
        '{ "compilerOptions": { "strict": true, "target": "ES2022", "lib": ["ES2022"], "module": "ESNext", "moduleResolution": "Bundler", "allowImportingTsExtensions": true, "noEmit": true } }\n'
      );
      yield* write(KIT_MODULE, KIT_STUB);
      yield* write(STATICS_MODULE, STATICS_STUB);
      yield* write(
        FIXTURE_MODULE,
        `${kitHeader}export const all = Status.Options;\nexport const one = Status.thunk.live();\n`
      );
      yield* write("packages/example/src/untouched.ts", "export const value = 1;\n");

      const report = yield* runSchemaParityCodemod(
        SchemaParityCodemodOptions.make({
          rules: ["literal-kit-facets"],
          paths: ["packages/example"],
          root,
          write: true,
          format: false,
        })
      );

      assert.strictEqual(report.mode, "write");
      assert.strictEqual(report.filesScanned, 2);
      assert.strictEqual(report.candidateFiles, 1);
      assert.deepStrictEqual(report.filesChanged, [FIXTURE_MODULE]);
      assert.deepStrictEqual(
        A.map(report.facetCounts, (count) => [count.facet, count.sites]),
        [
          ["Options", 1],
          ["thunk", 1],
        ]
      );
      const readFileString1 = yield* fs.readFileString(path.join(root, FIXTURE_MODULE));
      assert.strictEqual(
        readFileString1,
        `${kitHeader}export const all = Status.literals;\nexport const one = Status.Enum.live;\n`
      );
      const readDirectory2 = yield* fs.readDirectory(path.join(root, "packages/example/src"));
      const leftovers = A.filter(readDirectory2, (name) => Str.includes(".schema-parity-codemod-staged")(name));
      assert.deepStrictEqual(leftovers, []);
    })
  );

  it.effect("does not follow or remove a planted predictable staging symlink", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "schema-parity-stage-link-" });
      const outside = yield* fs.makeTempDirectoryScoped({ prefix: "schema-parity-outside-" });
      const sentinel = path.join(outside, "sentinel.ts");
      const original = `${kitHeader}export const all = Status.Options;\n`;
      yield* fs.makeDirectory(path.join(root, path.dirname(KIT_MODULE)), { recursive: true });
      yield* fs.makeDirectory(path.join(root, path.dirname(FIXTURE_MODULE)), { recursive: true });
      yield* fs.writeFileString(path.join(root, "tsconfig.json"), ECMASCRIPT_ONLY_TSCONFIG);
      yield* fs.writeFileString(path.join(root, KIT_MODULE), KIT_STUB);
      yield* fs.writeFileString(path.join(root, FIXTURE_MODULE), original);
      yield* fs.writeFileString(sentinel, "outside untouched\n");
      const predictable = path.join(root, Str.replace(".ts", ".schema-parity-codemod-staged.ts")(FIXTURE_MODULE));
      yield* fs.symlink(sentinel, predictable);

      const report = yield* runSchemaParityCodemod(
        SchemaParityCodemodOptions.make({
          rules: ["literal-kit-facets"],
          paths: ["packages/example"],
          root,
          write: true,
          format: false,
        })
      );

      assert.deepStrictEqual(report.filesChanged, [FIXTURE_MODULE]);
      const readFileString3 = yield* fs.readFileString(sentinel);
      assert.strictEqual(readFileString3, "outside untouched\n");
      const readLink4 = yield* fs.readLink(predictable);
      assert.strictEqual(readLink4, sentinel);
      const readFileString5 = yield* fs.readFileString(path.join(root, FIXTURE_MODULE));
      assert.include(readFileString5, "Status.literals");
    })
  );

  it.effect("leaves files untouched on a dry run", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "schema-parity-codemod-" });
      const original = `${kitHeader}export const all = Status.Options;\n`;
      yield* fs.makeDirectory(path.join(root, path.dirname(KIT_MODULE)), { recursive: true });
      yield* fs.makeDirectory(path.join(root, path.dirname(FIXTURE_MODULE)), { recursive: true });
      yield* fs.writeFileString(path.join(root, "tsconfig.json"), ECMASCRIPT_ONLY_TSCONFIG);
      yield* fs.writeFileString(path.join(root, KIT_MODULE), KIT_STUB);
      yield* fs.writeFileString(path.join(root, FIXTURE_MODULE), original);

      const report = yield* runSchemaParityCodemod(
        SchemaParityCodemodOptions.make({ rules: ["literal-kit-facets"], paths: ["packages/example"], root })
      );

      assert.strictEqual(report.mode, "dry-run");
      assert.deepStrictEqual(report.filesChanged, [FIXTURE_MODULE]);
      const readFileString6 = yield* fs.readFileString(path.join(root, FIXTURE_MODULE));
      assert.strictEqual(readFileString6, original);
    })
  );

  it.effect(
    "fails with SchemaParityCodemodError when the report cannot be written",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "schema-parity-codemod-" });
      const original = `${kitHeader}export const all = Status.Options;\n`;
      yield* fs.makeDirectory(path.join(root, path.dirname(KIT_MODULE)), { recursive: true });
      yield* fs.makeDirectory(path.join(root, path.dirname(FIXTURE_MODULE)), { recursive: true });
      yield* fs.writeFileString(path.join(root, "tsconfig.json"), ECMASCRIPT_ONLY_TSCONFIG);
      yield* fs.writeFileString(path.join(root, KIT_MODULE), KIT_STUB);
      yield* fs.writeFileString(path.join(root, FIXTURE_MODULE), original);
      // The report directory would sit under a regular file, so creating it fails.
      const report = `${FIXTURE_MODULE}/report.jsonc`;

      const error = yield* Effect.flip(
        runSchemaParityCodemod(
          SchemaParityCodemodOptions.make({ rules: ["literal-kit-facets"], paths: ["packages/example"], root, report })
        )
      );

      assertInstanceOf(error, SchemaParityCodemodError);
      assertTrue(Str.startsWith(`Failed to write ${report}: `)(error.message), error.message);
      const readFileString7 = yield* fs.readFileString(path.join(root, FIXTURE_MODULE));
      strictEqual(readFileString7, original);
    })
  );
});

describe("literal-kit-match-rename rule", () => {
  // The renamed kit surface at the owner module path: the rule resolves the
  // receiver's `Enum` and `is` by declaration module.
  const matchKitStub = `export interface MatchKit {
  readonly literals: readonly ["draft", "live"];
  readonly Enum: { readonly draft: "draft"; readonly live: "live" };
  readonly is: { readonly draft: (u: unknown) => u is "draft"; readonly live: (u: unknown) => u is "live" };
  $match(...args: ReadonlyArray<unknown>): unknown;
  pick<const P extends ReadonlyArray<"draft" | "live">>(literals: P): { readonly literals: P };
}
export declare function LiteralKit<const L extends readonly [string, ...Array<string>]>(literals: L): MatchKit;
`;
  const kitTyped = `import type { MatchKit } from ${KIT_IMPORT};
declare const Status: MatchKit;
`;
  const taggedEnum = `declare const Shape: { readonly $is: (tag: string) => boolean; $match(...args: ReadonlyArray<unknown>): unknown };
`;
  const plan = (text: string) => planFixture(text, [[KIT_MODULE, matchKitStub]], [literalKitMatchRenameRule]);

  it("renames $match on kit-typed receivers in both call forms", () => {
    const text = `${kitTyped}export const a = Status.$match("draft", { draft: () => 1, live: () => 2 });
export const b = Status.$match({ draft: () => 1, live: () => 2 });
`;
    assert.strictEqual(plannedText(plan(text)), Str.replaceAll("Status.$match(", "Status.match(")(text));
  });

  it("leaves $match alone on receivers without the kit records", () => {
    assert.strictEqual(plan(`${taggedEnum}export const a = Shape.$match(1, {});\n`)._tag, "Unchanged");
  });

  it("leaves $match alone on a local object that only mimics the kit records", () => {
    const text = `const other = { Enum: {}, is: {}, $match: () => 1 };
export const a = other.$match();
`;
    assert.strictEqual(plan(text)._tag, "Unchanged");
  });

  it("renames aliases and decorated receivers while rejecting locally replaced kit records", () => {
    const text = `${kitTyped}type Direction = MatchKit;
declare const Mapped: Direction;
declare const Decorated: MatchKit & { readonly annotations: object };
declare const Replaced: Omit<MatchKit, "Enum"> & { readonly Enum: {} };
export const a = Mapped.$match();
export const b = Decorated.$match();
export const c = Replaced.$match();
`;
    assert.strictEqual(
      plannedText(plan(text)),
      pipe(text, Str.replace("Mapped.$match", "Mapped.match"), Str.replace("Decorated.$match", "Decorated.match"))
    );
  });

  it("unwraps LiteralKit(X.pick([...]).literals) to X.pick([...])", () => {
    const text = `${kitImport}${kitTyped}export const Open = LiteralKit(Status.pick(["draft"]).literals);
export const Piped = LiteralKit(Status.pick(["live"]).literals).pipe((s) => s);
`;
    assert.strictEqual(
      plannedText(plan(text)),
      `${kitImport}${kitTyped}export const Open = Status.pick(["draft"]);
export const Piped = Status.pick(["live"]).pipe((s) => s);
`
    );
  });

  it("leaves a re-wrap alone when a local LiteralKit shadows the factory", () => {
    const text = `${kitTyped}const LiteralKit = (literals: ReadonlyArray<string>) => literals.length;
export const n = LiteralKit(Status.pick(["draft"]).literals);
`;
    assert.strictEqual(plan(text)._tag, "Unchanged");
  });

  it("leaves an unresolved LiteralKit call alone", () => {
    const text = `${kitTyped}export const n = LiteralKit(Status.pick(["draft"]).literals);
`;
    assert.strictEqual(plan(text)._tag, "Unchanged");
  });

  it("leaves a LiteralKit call without exactly one argument alone", () => {
    const text = `${kitImport}${kitTyped}export const none = LiteralKit();
export const two = LiteralKit(Status.pick(["draft"]).literals, Status.pick(["live"]).literals);
`;
    assert.strictEqual(plan(text)._tag, "Unchanged");
  });

  it("reports a re-wrap with explicit type arguments and a $match element read as residue", () => {
    const text = `${kitImport}${kitTyped}export const Open = LiteralKit<readonly ["draft"]>(Status.pick(["draft"]).literals);
export const m = Status["$match"];
`;
    const outcome = plan(text);
    assert.strictEqual(plannedText(outcome), text);
    assert.deepStrictEqual(residueReasons(outcome), ["match-element-access", "pick-rewrap-explicit-type-arguments"]);
  });
});
