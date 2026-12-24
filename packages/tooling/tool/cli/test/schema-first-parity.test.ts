import { Git } from "@beep/git/Git";
import { lintCommand } from "@beep/repo-cli";
import {
  diffSchemaFirstParity,
  makeSchemaFirstEntryKey,
  SchemaFirstInventoryDocument,
  SchemaFirstInventoryEntry,
  SchemaFirstLintOptions,
  SchemaFirstParityFindings,
  SchemaFirstRender,
  schemaFirstParityEntriesFromSourceFile,
  toSchemaFirstBacklog,
} from "@beep/repo-cli/test/Lint";
import { TSMorphServiceLive } from "@beep/repo-utils";
import { FsUtilsLive } from "@beep/repo-utils/FsUtils";
import { provideScopedLayer } from "@beep/test-utils";
import { Str } from "@beep/utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as TestConsole from "effect/testing/TestConsole";
import { Project, SyntaxKind } from "ts-morph";
import { expectReportedExit } from "./support/CommandTest.ts";
import type { SourceFile } from "ts-morph";

// `Git` rides beside the platform services: repo-cli's typed git readers take it from the context (W1a).
const gitLayer = Git.layer.pipe(Layer.provide(NodeServices.layer));
const gitPlatform = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer);

const runLintCommand = Command.runWith(lintCommand, { version: "0.0.0" });
const encodeJson = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow);
const fixtureFile = "packages/example/src/Example.ts";
const ecmaScriptLibraryOnly = { lib: ["lib.es2025.d.ts"] };

const testLayer = Layer.provideMerge(
  Git.layer,
  Layer.mergeAll(
    NodeServices.layer,
    NodeCrypto.layer,
    TestConsole.layer,
    FsUtilsLive.pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer))),
    TSMorphServiceLive.pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer)))
  )
);

const parityEntriesIn = (project: Project, sourceLines: ReadonlyArray<string>) =>
  schemaFirstParityEntriesFromSourceFile(project.createSourceFile(fixtureFile, A.join(sourceLines, "\n")), {
    file: fixtureFile,
    owner: "@beep/example",
  });

const parityEntries = (sourceLines: ReadonlyArray<string>) =>
  parityEntriesIn(new Project({ useInMemoryFileSystem: true, compilerOptions: ecmaScriptLibraryOnly }), sourceLines);

// A project where `@beep/schema` resolves to declarations at the real SchemaUtils source paths, so
// detection runs through the checker rather than the unresolved-import fallback.
const schemaUtilsProject = () => {
  const project = new Project({
    useInMemoryFileSystem: true,
    compilerOptions: {
      ...ecmaScriptLibraryOnly,
      paths: { "@beep/schema": ["./packages/foundation/modeling/schema/src/index.ts"] },
    },
  });
  const schemaSource = "packages/foundation/modeling/schema/src";
  project.createSourceFile(`${schemaSource}/index.ts`, 'export * as SchemaUtils from "./SchemaUtils/index.ts";');
  project.createSourceFile(
    `${schemaSource}/SchemaUtils/index.ts`,
    A.join(
      [
        'export * from "./optionalKeyWithDefaults.ts";',
        'export * from "./withEncodeDefault.ts";',
        'export * from "./withKeyDefaults.ts";',
      ],
      "\n"
    )
  );
  project.createSourceFile(
    `${schemaSource}/SchemaUtils/optionalKeyWithDefaults.ts`,
    "export const optionalKeyWithDefault = <A>(value: A) => <S>(schema: S): S => schema;"
  );
  project.createSourceFile(
    `${schemaSource}/SchemaUtils/withEncodeDefault.ts`,
    A.join(
      [
        "export const withEncodeDefault = <S, A>(schema: S, thunk: () => A): S => schema;",
        "export const boolWithDefault = (value: boolean) => withEncodeDefault(value, () => value);",
      ],
      "\n"
    )
  );
  project.createSourceFile(
    `${schemaSource}/SchemaUtils/withKeyDefaults.ts`,
    A.join(
      [
        "export const boolKeyWithDefault = (value: boolean) => value;",
        "export const BoolKeyDefaultFalse = boolKeyWithDefault(false);",
      ],
      "\n"
    )
  );
  return project;
};

// The schema-package-relative files that declare the first identifier named `name` in a source file.
const declarationPathsOf =
  (sourceFile: SourceFile) =>
  (name: string): ReadonlyArray<string> =>
    pipe(
      sourceFile.getDescendantsOfKind(SyntaxKind.Identifier),
      A.findFirst((identifier) => identifier.getText() === name),
      O.flatMap((identifier) => O.fromUndefinedOr(identifier.getSymbol())),
      O.map((symbol) =>
        A.map(symbol.getDeclarations(), (declaration) =>
          Str.replace(/^.*\/modeling\/schema\//u, "")(declaration.getSourceFile().getFilePath())
        )
      ),
      O.getOrElse(A.empty<string>)
    );

// Anchors end in a content hash; tests compare the readable part and check the hash separately.
const readable = (entries: ReadonlyArray<SchemaFirstInventoryEntry>): ReadonlyArray<string> =>
  A.map(
    entries,
    (entry) => `${entry.ruleId ?? ""} ${Str.replace(/@[0-9a-f]{12}/u, "@<hash>")(entry.occurrence ?? "")}`
  );

// The reason a codec facade finding carries for the attached key.
const facadeReason = (key: string): string =>
  `SchemaUtils.withStatics attaches "${key}" as a codec facade over an effect/Schema codec function; call that S.* function over the schema at the use site (Effect caches parsers per AST) and keep withStatics for non-codec helpers.`;

const anchors = (entries: ReadonlyArray<SchemaFirstInventoryEntry>): ReadonlyArray<string> =>
  A.map(entries, (entry) => entry.occurrence ?? "");

const defaultWrapperSource = [
  'import * as S from "effect/Schema";',
  'import { SchemaUtils } from "@beep/schema";',
  'import { boolKeyWithDefault as emptyTags } from "@beep/schema/SchemaUtils/withKeyDefaults";',
  "export class Widget extends S.Opaque<Widget, { readonly brand: unique symbol }>()(S.Struct({",
  "  title: S.OptionFromOptionalKey(S.String).pipe(SchemaUtils.withEncodeDefault),",
  "  count: S.Finite.pipe(SchemaUtils.optionalKeyWithDefault(0)),",
  '  label: S.String.pipe(SchemaUtils.optionalKeyWithDefault("none")),',
  "  tags: S.Array(S.String).pipe(emptyTags()),",
  "})) {}",
];

// The same class after a formatter pass: wrapped arguments, trailing commas, comments, quote style.
const reformattedDefaultWrapperSource = [
  "// Reformatted: every occurrence moves down and its call is re-wrapped.",
  "",
  'import * as S from "effect/Schema";',
  "import { SchemaUtils } from '@beep/schema';",
  'import { boolKeyWithDefault as emptyTags } from "@beep/schema/SchemaUtils/withKeyDefaults";',
  "export const unrelated = 1;",
  "export class Widget extends S.Opaque<Widget, { readonly brand: unique symbol }>()(S.Struct({",
  "  title: S.OptionFromOptionalKey(",
  "    S.String, // the displayed title",
  "  ).pipe(",
  "    SchemaUtils.withEncodeDefault,",
  "  ),",
  "  count: S.Finite.pipe( SchemaUtils.optionalKeyWithDefault( 0 ) ),",
  "  label: S.String.pipe(SchemaUtils.optionalKeyWithDefault('none')),",
  "  tags: S.Array(S.String).pipe(",
  "    /* no tags by default */ emptyTags(),",
  "  ),",
  "})) {}",
];

const unionSource = (arms: ReadonlyArray<string>) => [
  'import * as S from "effect/Schema";',
  'import { SchemaUtils } from "@beep/schema";',
  "export const Widget = S.Struct({",
  "  value: S.Union([",
  ...A.map(arms, (arm) => `    S.OptionFromOptionalKey(${arm}).pipe(SchemaUtils.withEncodeDefault),`),
  "  ]),",
  "});",
];

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer), { timeout: "30 seconds" })(
  "SFV4-default-wrapper",
  (it) => {
    it.effect("flags SchemaUtils default wrappers through namespace and named imports", () =>
      Effect.gen(function* () {
        const parityEntries1 = yield* parityEntries(defaultWrapperSource);
        expect(readable(parityEntries1)).toEqual([
          "SFV4-default-wrapper Widget.title::withEncodeDefault@<hash>",
          "SFV4-default-wrapper Widget.count::optionalKeyWithDefault@<hash>",
          "SFV4-default-wrapper Widget.label::optionalKeyWithDefault@<hash>",
          "SFV4-default-wrapper Widget.tags::boolKeyWithDefault@<hash>",
        ]);
      })
    );

    it.effect("ignores upstream combinators, kept BoolKeyDefault constants, and same-named locals", () =>
      Effect.gen(function* () {
        const parityEntries2 = yield* parityEntries([
          'import * as S from "effect/Schema";',
          'import { Effect } from "effect";',
          'import { SchemaUtils } from "@beep/schema";',
          'import * as Local from "./local-defaults";',
          "const withEncodeDefault = <A>(schema: A): A => schema;",
          "export const Widget = S.Struct({",
          "  title: S.String.pipe(S.withConstructorDefault(Effect.succeed(''))),",
          "  enabled: SchemaUtils.BoolKeyDefaultFalse,",
          "  local: withEncodeDefault(S.String),",
          "  other: Local.withEncodeDefault(S.String),",
          "});",
        ]);
        expect(parityEntries2).toEqual([]);
      })
    );

    it.effect("resolves bindings: a shadowing parameter or local is not the imported wrapper", () =>
      Effect.gen(function* () {
        const parityEntries3 = yield* parityEntries([
          'import * as S from "effect/Schema";',
          'import { SchemaUtils } from "@beep/schema";',
          'import { boolKeyWithDefault as emptyTags } from "@beep/schema/SchemaUtils/withKeyDefaults";',
          "export const fromParameter = (SchemaUtils: Record<string, unknown>) => SchemaUtils.withEncodeDefault;",
          "export const fromLocal = () => {",
          "  const emptyTags = () => S.String;",
          "  return emptyTags();",
          "};",
          "export const kept = S.Array(S.String).pipe(emptyTags());",
        ]);
        expect(readable(parityEntries3)).toEqual(["SFV4-default-wrapper kept::boolKeyWithDefault@<hash>"]);
      })
    );

    it.effect("flags element-access and parenthesized receivers", () =>
      Effect.gen(function* () {
        const parityEntries4 = yield* parityEntries([
          'import * as S from "effect/Schema";',
          'import { SchemaUtils } from "@beep/schema";',
          "export const Widget = S.Struct({",
          '  byElement: S.OptionFromOptionalKey(S.String).pipe(SchemaUtils["withEncodeDefault"]),',
          "  byParens: S.OptionFromOptionalKey(S.Finite).pipe((SchemaUtils).withEncodeDefault),",
          "});",
        ]);
        expect(readable(parityEntries4)).toEqual([
          "SFV4-default-wrapper Widget.byElement::withEncodeDefault@<hash>",
          "SFV4-default-wrapper Widget.byParens::withEncodeDefault@<hash>",
        ]);
      })
    );

    it.effect("follows a barrel re-export to the @beep/schema declaration", () =>
      Effect.gen(function* () {
        const project = new Project({ useInMemoryFileSystem: true, compilerOptions: ecmaScriptLibraryOnly });
        project.createSourceFile(
          "packages/foundation/modeling/schema/src/SchemaUtils/withEncodeDefault.ts",
          "export const withEncodeDefault = <A>(schema: A): A => schema;"
        );
        project.createSourceFile(
          "packages/example/src/schema.ts",
          'export { withEncodeDefault } from "../../foundation/modeling/schema/src/SchemaUtils/withEncodeDefault";'
        );
        const parityEntriesIn5 = yield* parityEntriesIn(project, [
          'import * as S from "effect/Schema";',
          'import { withEncodeDefault } from "./schema";',
          "export const title = S.OptionFromOptionalKey(S.String).pipe(withEncodeDefault);",
        ]);
        expect(readable(parityEntriesIn5)).toEqual(["SFV4-default-wrapper title::withEncodeDefault@<hash>"]);
      })
    );
    it.effect("retains barrel symbol resolution after completed source descendants are released", () =>
      Effect.gen(function* () {
        const project = new Project({ useInMemoryFileSystem: true, compilerOptions: ecmaScriptLibraryOnly });
        project.createSourceFile(
          "packages/foundation/modeling/schema/src/SchemaUtils/withEncodeDefault.ts",
          "export const withEncodeDefault = <A>(schema: A): A => schema;"
        );
        project.createSourceFile(
          "packages/example/src/schema.ts",
          'export { withEncodeDefault } from "../../foundation/modeling/schema/src/SchemaUtils/withEncodeDefault";'
        );
        const first = yield* parityEntriesIn(project, [
          'import * as S from "effect/Schema";',
          'import { withEncodeDefault } from "./schema";',
          "export const title = S.String.pipe(withEncodeDefault);",
        ]);
        for (const file of project.getSourceFiles()) file.forgetDescendants();
        const source = project.getSourceFileOrThrow(fixtureFile);
        const repeated = yield* schemaFirstParityEntriesFromSourceFile(source, {
          file: fixtureFile,
          owner: "@beep/test",
        });
        expect(readable(repeated)).toEqual(readable(first));
        expect(readable(repeated)).toEqual(["SFV4-default-wrapper title::withEncodeDefault@<hash>"]);
      })
    );

    it.effect("names the upstream form for every live SchemaUtils default wrapper, resolved to its declaration", () =>
      Effect.gen(function* () {
        const project = schemaUtilsProject();
        const entries = yield* parityEntriesIn(project, [
          'import * as S from "effect/Schema";',
          'import { SchemaUtils } from "@beep/schema";',
          "export const Widget = S.Struct({",
          '  keyed: S.String.pipe(SchemaUtils.optionalKeyWithDefault("none")),',
          '  encoded: SchemaUtils.withEncodeDefault(S.String, () => "none"),',
          "  flag: SchemaUtils.boolWithDefault(false),",
          "  keyFlag: SchemaUtils.boolKeyWithDefault(true),",
          "  kept: SchemaUtils.BoolKeyDefaultFalse,",
          "});",
        ]);

        // Detection must come from the checker: every wrapper resolves to its SchemaUtils declaration.
        expect(
          A.map(
            ["optionalKeyWithDefault", "withEncodeDefault", "boolWithDefault", "boolKeyWithDefault"],
            declarationPathsOf(project.getSourceFileOrThrow(fixtureFile))
          )
        ).toEqual([
          ["src/SchemaUtils/optionalKeyWithDefaults.ts"],
          ["src/SchemaUtils/withEncodeDefault.ts"],
          ["src/SchemaUtils/withEncodeDefault.ts"],
          ["src/SchemaUtils/withKeyDefaults.ts"],
        ]);
        expect(readable(entries)).toEqual([
          "SFV4-default-wrapper Widget.keyed::optionalKeyWithDefault@<hash>",
          "SFV4-default-wrapper Widget.encoded::withEncodeDefault@<hash>",
          "SFV4-default-wrapper Widget.flag::boolWithDefault@<hash>",
          "SFV4-default-wrapper Widget.keyFlag::boolKeyWithDefault@<hash>",
        ]);
        expect(A.map(entries, (entry) => entry.reason)).toEqual([
          "SchemaUtils.optionalKeyWithDefault wraps an upstream schema default; use S.withDecodingDefaultTypeKey(Effect.succeed(value)) directly so the default stays on Effect's own combinators.",
          "SchemaUtils.withEncodeDefault wraps an upstream schema default; use S.withDecodingDefaultTypeKey(Effect.sync(thunk)) directly so the default stays on Effect's own combinators.",
          "SchemaUtils.boolWithDefault wraps an upstream schema default; use S.Boolean.pipe(S.withDecodingDefaultTypeKey(Effect.succeed(value))) directly so the default stays on Effect's own combinators.",
          "SchemaUtils.boolKeyWithDefault wraps an upstream schema default; use S.Boolean.pipe(S.withConstructorDefault(Effect.succeed(value)), S.withDecodingDefaultTypeKey(Effect.succeed(value))) directly so the default stays on Effect's own combinators.",
        ]);
      })
    );

    it.effect("reaches SchemaUtils through a namespace import of the @beep/schema root", () =>
      Effect.gen(function* () {
        const parityEntries6 = yield* parityEntries([
          'import * as S from "effect/Schema";',
          'import * as BeepSchema from "@beep/schema";',
          'import * as Opaque from "@beep/schema/Opaque";',
          "export const Widget = S.Struct({",
          "  byMember: S.OptionFromOptionalKey(S.String).pipe(BeepSchema.SchemaUtils.withEncodeDefault),",
          '  byElement: S.OptionFromOptionalKey(S.Finite).pipe(BeepSchema["SchemaUtils"].withEncodeDefault),',
          "  otherMember: S.OptionFromOptionalKey(S.String).pipe(BeepSchema.Other.withEncodeDefault),",
          "  computedMember: S.OptionFromOptionalKey(S.String).pipe(BeepSchema[key].withEncodeDefault),",
          "  notRoot: S.OptionFromOptionalKey(S.String).pipe(Opaque.SchemaUtils.withEncodeDefault),",
          "});",
        ]);
        expect(readable(parityEntries6)).toEqual([
          "SFV4-default-wrapper Widget.byMember::withEncodeDefault@<hash>",
          "SFV4-default-wrapper Widget.byElement::withEncodeDefault@<hash>",
        ]);
      })
    );

    it.effect("anchors a wrapper outside any named declaration at <module>", () =>
      Effect.gen(function* () {
        const parityEntries7 = yield* parityEntries([
          'import * as S from "effect/Schema";',
          'import { SchemaUtils } from "@beep/schema";',
          "void S.OptionFromOptionalKey(S.String).pipe(SchemaUtils.withEncodeDefault);",
        ]);
        expect(readable(parityEntries7)).toEqual(["SFV4-default-wrapper <module>::withEncodeDefault@<hash>"]);
      })
    );
  }
);

it.layer(gitPlatform, { timeout: "30 seconds" })("SFV4-codec-static", (it) => {
  it.effect("flags withCodecStatics and codec facades attached through withStatics, not other statics", () =>
    Effect.gen(function* () {
      const parityEntries8 = yield* parityEntries([
        'import * as S from "effect/Schema";',
        'import { SchemaUtils } from "@beep/schema";',
        'export const Count = S.FiniteFromString.pipe(SchemaUtils.withCodecStatics(["is"]));',
        "export const Label = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => ({",
        "    decodeOption: S.decodeUnknownOption(schema),",
        '    empty: "",',
        "    shout: (value: string) => value.toUpperCase(),",
        "  }))",
        ");",
      ]);
      expect(readable(parityEntries8)).toEqual([
        "SFV4-codec-static Count::withCodecStatics@<hash>",
        "SFV4-codec-static Label::decodeOption@<hash>",
      ]);
    })
  );

  it.effect("reads block-bodied callbacks, the effect Schema named import, and a named withStatics import", () =>
    Effect.gen(function* () {
      const parityEntries9 = yield* parityEntries([
        'import { Schema } from "effect";',
        'import { withStatics } from "@beep/schema/SchemaUtils/withStatics";',
        "export const Flag = Schema.Boolean.pipe(",
        "  withStatics((schema) => {",
        "    const same = Schema.toEquivalence(schema);",
        "    return { same, guard: Schema.is(schema), keep: 1 };",
        "  })",
        ");",
      ]);
      expect(readable(parityEntries9)).toEqual([
        "SFV4-codec-static Flag::same@<hash>",
        "SFV4-codec-static Flag::guard@<hash>",
      ]);
    })
  );

  it.effect("flags arrow-wrapped, curried and method codec facades", () =>
    Effect.gen(function* () {
      const parityEntries10 = yield* parityEntries([
        'import * as S from "effect/Schema";',
        'import { SchemaUtils } from "@beep/schema";',
        "export const Version = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => ({",
        "    decodeOption: (input: unknown) => S.decodeUnknownOption(schema)(input),",
        "    parse(input: unknown) {",
        "      return S.decodeUnknownSync(schema)(input);",
        "    },",
        "    describe: (input: string) => `v${input}`,",
        "  }))",
        ");",
      ]);
      expect(readable(parityEntries10)).toEqual([
        "SFV4-codec-static Version::decodeOption@<hash>",
        "SFV4-codec-static Version::parse@<hash>",
      ]);
    })
  );

  it.effect("flags the SemanticVersion arrow facade, aliased and bracket-access callees, and bound shorthands", () =>
    Effect.gen(function* () {
      const parityEntries11 = yield* parityEntries([
        'import * as S from "effect/Schema";',
        'import { SchemaUtils } from "@beep/schema";',
        'import { withStatics as attach } from "@beep/schema/SchemaUtils/withStatics";',
        "export const SemanticVersion = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => ({",
        "    decodeUnknownOption: (u: unknown) => S.decodeUnknownOption(schema)(u),",
        "  }))",
        ");",
        "export const Aliased = S.String.pipe(attach((schema) => ({ is: S.is(schema) })));",
        'export const Bracketed = S.String.pipe(SchemaUtils["withStatics"]((schema) => ({ is: S.is(schema) })));',
        "export const Bound = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => {",
        "    const decodeOption = S.decodeUnknownOption(schema);",
        "    const alias = decodeOption;",
        "    return { decodeOption, alias };",
        "  })",
        ");",
        "export const Closed = S.String.pipe(SchemaUtils.withStatics(() => ({ is: S.is(Closed) })));",
        "export const Composed = S.String.pipe(",
        "  SchemaUtils.withStatics((self) => ({ decodeJson: S.decodeUnknownEffect(S.fromJsonString(self)) }))",
        ");",
      ]);
      expect(readable(parityEntries11)).toEqual([
        "SFV4-codec-static SemanticVersion::decodeUnknownOption@<hash>",
        "SFV4-codec-static Aliased::is@<hash>",
        "SFV4-codec-static Bracketed::is@<hash>",
        "SFV4-codec-static Bound::decodeOption@<hash>",
        "SFV4-codec-static Bound::alias@<hash>",
        "SFV4-codec-static Closed::is@<hash>",
        "SFV4-codec-static Composed::decodeJson@<hash>",
      ]);
    })
  );

  it.effect("follows callback references, returned bindings, spreads and composed forwarding", () =>
    Effect.gen(function* () {
      const parityEntries12 = yield* parityEntries([
        'import * as S from "effect/Schema";',
        'import { flow, pipe, Result } from "effect";',
        'import { SchemaUtils } from "@beep/schema";',
        "const identityStatics = <Schema extends S.Top>(self: Schema) => {",
        "  const decode = S.decodeUnknownResult(self);",
        "  return {",
        "    fromString: (value: string) => Result.getOrThrow(decode(value)),",
        "    fromParts: (parts: { readonly a: string }) => Result.getOrThrow(decode(`${parts.a}::x`)),",
        "  };",
        "};",
        "export const Identity = S.String.pipe(SchemaUtils.withStatics(identityStatics));",
        "function attachGuard<Schema extends S.Top>(schema: Schema) {",
        "  const statics = { guard: S.is(schema) };",
        "  return statics;",
        "}",
        "export const Declared = S.String.pipe(SchemaUtils.withStatics(attachGuard));",
        "export const Spread = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => {",
        "    const base = { is: S.is(schema) };",
        '    return { ...base, label: "spread" };',
        "  })",
        ");",
        "export const Forms = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => ({",
        "    bound: S.is(schema).bind(undefined),",
        "    flowed: flow(S.decodeUnknownResult(schema), Result.getOrThrow),",
        "    piped: (u: unknown) => pipe(u, S.decodeUnknownResult(schema), Result.getOrThrow),",
        "    assert: (u: unknown) => S.asserts(schema, u),",
        "    get guard() {",
        "      return S.is(schema);",
        "    },",
        "  }))",
        ");",
      ]);
      expect(readable(parityEntries12)).toEqual([
        "SFV4-codec-static identityStatics::fromString@<hash>",
        "SFV4-codec-static attachGuard.statics::guard@<hash>",
        "SFV4-codec-static Spread.base::is@<hash>",
        "SFV4-codec-static Forms::bound@<hash>",
        "SFV4-codec-static Forms::flowed@<hash>",
        "SFV4-codec-static Forms::piped@<hash>",
        "SFV4-codec-static Forms::assert@<hash>",
        "SFV4-codec-static Forms::guard@<hash>",
      ]);
    })
  );

  it.effect("needs the schema itself as the codec operand, not a same-named property", () =>
    Effect.gen(function* () {
      const parityEntries13 = yield* parityEntries([
        'import * as S from "effect/Schema";',
        'import { SchemaUtils } from "@beep/schema";',
        'import { imported } from "./elsewhere";',
        "export const Holder = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => ({",
        "    ...imported,",
        "    decodeHolder: S.decodeUnknownOption(S.Struct({ schema: S.String })),",
        "    loose: S.asserts(schema),",
        '    extra: (u: unknown) => S.decodeUnknownOption(schema)(u, { errors: "all" }),',
        "    flowedWithLogic: (u: unknown) => S.is(schema)(`${u}`),",
        "    get label() {",
        '      return "holder";',
        "    },",
        "    set label(_value: string) {},",
        "  }))",
        ");",
        "const makeStatics = () => <Schema extends S.Top>(schema: Schema) => ({ is: S.is(schema) });",
        "export const FromCall = S.String.pipe(SchemaUtils.withStatics(makeStatics()));",
        "export const wrap = (attach: (schema: S.Top) => object) => S.String.pipe(SchemaUtils.withStatics(attach));",
      ]);
      expect(parityEntries13).toEqual([]);
    })
  );

  it.effect("judges the attached member: later overrides win, let bindings and shadowed schemas do not count", () =>
    Effect.gen(function* () {
      const parityEntries14 = yield* parityEntries([
        'import * as S from "effect/Schema";',
        'import { SchemaUtils } from "@beep/schema";',
        'import { importedStatics } from "./elsewhere";',
        "const domainStatics = { is: (u: unknown) => typeof u === 'string' };",
        "export const Overrides = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => ({ ...domainStatics, is: S.is(schema) }))",
        ");",
        "export const Overridden = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => ({ is: S.is(schema), ...domainStatics }))",
        ");",
        "export const Unknown = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => ({ is: S.is(schema), ...importedStatics }))",
        ");",
        "export const Reassigned = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => {",
        "    let guard = S.is(schema);",
        "    guard = (u: unknown): u is string => typeof u === 'string';",
        "    return { guard };",
        "  })",
        ");",
        "export const Shadowed = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => ({",
        "    assert(schema: S.Top, value: unknown) {",
        "      return S.asserts(schema, value);",
        "    },",
        "    check: (schema: S.Top, u: unknown) => S.asserts(schema, u),",
        "  }))",
        ");",
      ]);
      expect(readable(parityEntries14)).toEqual(["SFV4-codec-static Overrides::is@<hash>"]);
    })
  );

  it.effect("sees through type-only wrappers on callbacks, bindings and schema operands", () =>
    Effect.gen(function* () {
      const entries = yield* parityEntries([
        'import * as S from "effect/Schema";',
        'import { SchemaUtils } from "@beep/schema";',
        "export const Asserted = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => ({",
        "    cast: S.is(schema as S.Top),",
        "    nonNull: S.is(schema!),",
        "    satisfied: S.decodeUnknownResult(schema satisfies S.Top),",
        "    asserted: S.is(<S.Top>schema),",
        "    outer: S.is(schema)!,",
        "  }) as const)",
        ");",
        "export const Bound = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => {",
        "    const statics = { is: S.is(schema) } satisfies object;",
        "    return statics;",
        "  })",
        ");",
        "export const SpreadConst = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => {",
        "    const base = { guard: S.is(schema) } as const;",
        "    return { ...base };",
        "  })",
        ");",
        "const Other = S.Number;",
        "export const Foreign = S.String.pipe(SchemaUtils.withStatics(() => ({ is: S.is(Other as S.Top) })));",
      ]);
      expect(readable(entries)).toEqual([
        "SFV4-codec-static Asserted::cast@<hash>",
        "SFV4-codec-static Asserted::nonNull@<hash>",
        "SFV4-codec-static Asserted::satisfied@<hash>",
        "SFV4-codec-static Asserted::asserted@<hash>",
        "SFV4-codec-static Asserted::outer@<hash>",
        "SFV4-codec-static Bound.statics::is@<hash>",
        "SFV4-codec-static SpreadConst.base::guard@<hash>",
      ]);
      expect(A.map(entries, (entry) => entry.reason)).toEqual(
        A.map(["cast", "nonNull", "satisfied", "asserted", "outer", "is", "guard"], facadeReason)
      );
    })
  );

  it.effect("treats effect's pipe and flow as forwarding, but not a local or unrelated module's", () =>
    Effect.gen(function* () {
      const entries = yield* parityEntries([
        'import * as S from "effect/Schema";',
        'import { Effect, Result } from "effect";',
        'import * as F from "effect/Function";',
        'import { SchemaUtils } from "@beep/schema";',
        "export const Piped = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => ({",
        "    viaFunction: (u: unknown) => F.pipe(u, S.decodeUnknownResult(schema), Result.getOrThrow),",
        "    viaEffect: (u: unknown) => Effect.pipe(u, S.decodeUnknownResult(schema), Result.getOrThrow),",
        '    viaElement: (u: unknown) => F["pipe"](u, S.decodeUnknownResult(schema), Result.getOrThrow),',
        "    viaFlow: F.flow(S.decodeUnknownResult(schema), Result.getOrThrow),",
        "  }))",
        ");",
      ]);
      expect(readable(entries)).toEqual([
        "SFV4-codec-static Piped::viaFunction@<hash>",
        "SFV4-codec-static Piped::viaEffect@<hash>",
        "SFV4-codec-static Piped::viaElement@<hash>",
        "SFV4-codec-static Piped::viaFlow@<hash>",
      ]);
      expect(A.map(entries, (entry) => entry.reason)).toEqual(
        A.map(["viaFunction", "viaEffect", "viaElement", "viaFlow"], facadeReason)
      );
      const parityEntries15 = yield* parityEntries([
        'import * as S from "effect/Schema";',
        'import { Result } from "effect";',
        'import { SchemaUtils } from "@beep/schema";',
        "const pipe = (value: unknown, ..._steps: ReadonlyArray<unknown>) => value;",
        "const local = { pipe };",
        "export const Shadowed = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => ({",
        "    bare: (u: unknown) => pipe(u, S.decodeUnknownResult(schema), Result.getOrThrow),",
        "    member: (u: unknown) => local.pipe(u, S.decodeUnknownResult(schema), Result.getOrThrow),",
        "  }))",
        ");",
      ]);
      expect(parityEntries15).toEqual([]);
      const parityEntries16 = yield* parityEntries([
        'import * as S from "effect/Schema";',
        'import { Result } from "effect";',
        'import { flow, pipe } from "./pipeline";',
        'import * as U from "./pipeline";',
        'import { SchemaUtils } from "@beep/schema";',
        "export const Unrelated = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => ({",
        "    named: (u: unknown) => pipe(u, S.decodeUnknownResult(schema), Result.getOrThrow),",
        "    namespaced: (u: unknown) => U.pipe(u, S.decodeUnknownResult(schema), Result.getOrThrow),",
        "    flowed: flow(S.decodeUnknownResult(schema), Result.getOrThrow),",
        "  }))",
        ");",
      ]);
      expect(parityEntries16).toEqual([]);
    })
  );

  it.effect("compares member keys by their runtime value, quoted or computed", () =>
    Effect.gen(function* () {
      const entries = yield* parityEntries([
        'import * as S from "effect/Schema";',
        'import { SchemaUtils } from "@beep/schema";',
        'const guardKey = "guard";',
        "declare const dynamic: string;",
        "export const Keys = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => ({",
        '    "quoted": S.is(schema),',
        "    [guardKey]: S.is(schema),",
        "    [dynamic]: S.is(schema),",
        "    templated: S.is(schema),",
        "    [`templated`]: () => true,",
        "    kept: S.is(schema),",
        "    [`${dynamic}x`]: () => true,",
        "    replaced: S.is(schema),",
        '    "replaced"() {',
        "      return true;",
        "    },",
        "  }))",
        ");",
      ]);
      expect(readable(entries)).toEqual([
        "SFV4-codec-static Keys::quoted@<hash>",
        "SFV4-codec-static Keys::guard@<hash>",
        "SFV4-codec-static Keys::kept@<hash>",
      ]);
      expect(A.map(entries, (entry) => entry.reason)).toEqual(A.map(["quoted", "guard", "kept"], facadeReason));
    })
  );

  it.effect("keeps a codec member past a spread whose type does not name its key", () =>
    Effect.gen(function* () {
      const entries = yield* parityEntries([
        'import * as S from "effect/Schema";',
        'import { SchemaUtils } from "@beep/schema";',
        'import { importedStatics } from "./elsewhere";',
        "declare const metadata: { readonly label: string };",
        "declare const replacing: { readonly is: (u: unknown) => boolean };",
        "declare const record: Readonly<Record<string, unknown>>;",
        "declare const opaque: unknown;",
        "export const Survives = S.String.pipe(SchemaUtils.withStatics((schema) => ({ is: S.is(schema), ...metadata })));",
        "export const Replaced = S.String.pipe(SchemaUtils.withStatics((schema) => ({ is: S.is(schema), ...replacing })));",
        "export const Indexed = S.String.pipe(SchemaUtils.withStatics((schema) => ({ is: S.is(schema), ...record })));",
        "export const Opaque = S.String.pipe(SchemaUtils.withStatics((schema) => ({ is: S.is(schema), ...(opaque as object) })));",
        "export const Unknown = S.String.pipe(SchemaUtils.withStatics((schema) => ({ is: S.is(schema), ...opaque })));",
        "export const Imported = S.String.pipe(SchemaUtils.withStatics((schema) => ({ is: S.is(schema), ...importedStatics })));",
      ]);
      // An `object`-typed spread names no keys, so by its type it replaces nothing.
      expect(readable(entries)).toEqual([
        "SFV4-codec-static Survives::is@<hash>",
        "SFV4-codec-static Opaque::is@<hash>",
      ]);
      expect(A.map(entries, (entry) => entry.reason)).toEqual([facadeReason("is"), facadeReason("is")]);
    })
  );

  it.effect("leaves domain statics that use a codec internally unflagged", () =>
    Effect.gen(function* () {
      const parityEntries17 = yield* parityEntries([
        'import * as S from "effect/Schema";',
        'import { Result } from "effect";',
        'import { SchemaUtils } from "@beep/schema";',
        "const Other = S.String;",
        "export const Config = S.Struct({ path: S.String }).pipe(",
        "  SchemaUtils.withStatics((schema) => ({",
        '    default: Result.getOrThrow(S.decodeResult(schema)({ path: "/" })),',
        '    describe: (u: unknown) => (S.is(Other)(u) ? `other ${u}` : "none"),',
        "    widened: (u: unknown) => S.is(schema)(`${u}`),",
        "    noReturn() {},",
        "  }))",
        ");",
        "export const Shadowed = S.String.pipe(",
        "  SchemaUtils.withStatics((schema) => {",
        "    const S = { is: (value: unknown) => (candidate: unknown) => value === candidate };",
        "    return { is: S.is(schema) };",
        "  }))",
        ");",
      ]);
      expect(parityEntries17).toEqual([]);
    })
  );

  it.effect("ignores withStatics that does not come from @beep/schema and codec calls off other namespaces", () =>
    Effect.gen(function* () {
      const parityEntries18 = yield* parityEntries([
        'import * as S from "effect/Schema";',
        'import * as Local from "./local-statics";',
        'import { SchemaUtils } from "@beep/schema";',
        "const withStatics = <A>(value: A) => value;",
        "export const Local1 = S.String.pipe(Local.withStatics((schema) => ({ is: S.is(schema) })));",
        "export const Local2 = withStatics({ is: S.is(S.String) });",
        "export const Other = S.String.pipe(SchemaUtils.withStatics((schema) => ({ is: Local.is(schema) })));",
      ]);
      expect(parityEntries18).toEqual([]);
    })
  );

  it.effect("resolves withStatics through the checker to the SchemaUtils declaration", () =>
    Effect.gen(function* () {
      const project = schemaUtilsProject();
      project.createSourceFile(
        "packages/foundation/modeling/schema/src/SchemaUtils/withStatics.ts",
        "export const withStatics = <S, M>(methods: (schema: S) => M) => (schema: S): S & M => Object.assign(schema as object, methods(schema)) as S & M;"
      );
      project
        .getSourceFileOrThrow("packages/foundation/modeling/schema/src/SchemaUtils/index.ts")
        .addExportDeclaration({ moduleSpecifier: "./withStatics.ts" });
      project.createSourceFile(
        "packages/foundation/modeling/schema/src/SchemaUtils/withCodecStatics.ts",
        "export const withCodecStatics = (keys: ReadonlyArray<string>) => <S>(schema: S): S => schema;"
      );
      project
        .getSourceFileOrThrow("packages/foundation/modeling/schema/src/SchemaUtils/index.ts")
        .addExportDeclaration({ moduleSpecifier: "./withCodecStatics.ts" });
      const parityEntriesIn19 = yield* parityEntriesIn(project, [
        'import * as S from "effect/Schema";',
        'import { SchemaUtils } from "@beep/schema";',
        "export const Named = S.String.pipe(SchemaUtils.withStatics((schema) => ({ encode: S.encodeUnknownSync(schema) })));",
        'export const Coded = S.String.pipe(SchemaUtils.withCodecStatics(["is"]));',
        'export const Bracketed = S.String.pipe(SchemaUtils["withStatics"]((schema) => ({ guard: S.is(schema) })));',
      ]);
      expect(readable(parityEntriesIn19)).toEqual([
        "SFV4-codec-static Named::encode@<hash>",
        "SFV4-codec-static Coded::withCodecStatics@<hash>",
        "SFV4-codec-static Bracketed::guard@<hash>",
      ]);
      expect(declarationPathsOf(project.getSourceFileOrThrow(fixtureFile))("withCodecStatics")).toEqual([
        "src/SchemaUtils/withCodecStatics.ts",
      ]);
    })
  );

  it.effect("follows a re-keyed withStatics member to its declaration through the member's type", () =>
    Effect.gen(function* () {
      const project = schemaUtilsProject();
      project.createSourceFile(
        "packages/foundation/modeling/schema/src/SchemaUtils/withStatics.ts",
        "export const withStatics = <S, M>(methods: (schema: S) => M) => (schema: S): S & M => Object.assign(schema as object, methods(schema)) as S & M;"
      );
      project
        .getSourceFileOrThrow("packages/foundation/modeling/schema/src/SchemaUtils/index.ts")
        .addExportDeclaration({ moduleSpecifier: "./withStatics.ts" });
      const entries = yield* parityEntriesIn(project, [
        'import * as S from "effect/Schema";',
        'import { SchemaUtils } from "@beep/schema";',
        'declare const Kit: { readonly [K in "withStatics"]: typeof SchemaUtils.withStatics };',
        "const helper = <S, M>(methods: (schema: S) => M) => (schema: S): S & M => Object.assign(schema as object, methods(schema)) as S & M;",
        'declare const Helper: { readonly [K in "withStatics"]: typeof helper };',
        "const withStatics = helper;",
        'declare const Local: { readonly [K in "withStatics"]: typeof withStatics };',
        'declare const Typed: { readonly [K in "withStatics"]: <S>(methods: (schema: S) => object) => (schema: S) => S };',
        'export const Mapped = S.String.pipe(Kit["withStatics"]((schema) => ({ is: S.is(schema) })));',
        "export const ViaHelper = S.String.pipe(Helper.withStatics((schema) => ({ is: S.is(schema) })));",
        "export const ViaLocal = S.String.pipe(Local.withStatics((schema) => ({ is: S.is(schema) })));",
        "export const ViaType = S.String.pipe(Typed.withStatics((schema) => ({ is: S.is(schema) })));",
      ]);
      expect(readable(entries)).toEqual(["SFV4-codec-static Mapped::is@<hash>"]);
      expect(A.map(entries, (entry) => entry.reason)).toEqual([facadeReason("is")]);
    })
  );
});

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer), { timeout: "30 seconds" })(
  "SFV4-opaque-wrapper",
  (it) => {
    it.effect("flags Defect and OpaqueUnknown imported from @beep/schema but not native S.Defect", () =>
      Effect.gen(function* () {
        const parityEntries20 = yield* parityEntries([
          'import * as S from "effect/Schema";',
          'import { Defect, OpaqueUnknown } from "@beep/schema";',
          'export class WidgetError extends S.TaggedErrorClass<WidgetError>()("WidgetError", {',
          "  cause: Defect(),",
          "  payload: OpaqueUnknown,",
          "  native: S.Defect(),",
          "}) {}",
        ]);
        expect(readable(parityEntries20)).toEqual([
          "SFV4-opaque-wrapper WidgetError.cause::Defect@<hash>",
          "SFV4-opaque-wrapper WidgetError.payload::OpaqueUnknown@<hash>",
        ]);
      })
    );

    it.effect("treats a namespace import of the Opaque module like the SchemaUtils namespace", () =>
      Effect.gen(function* () {
        const parityEntries21 = yield* parityEntries([
          'import * as S from "effect/Schema";',
          'import * as Opaque from "@beep/schema/Opaque";',
          "export const WidgetFailure = S.Struct({ cause: Opaque.Defect({ includeStack: true }) });",
        ]);
        expect(readable(parityEntries21)).toEqual(["SFV4-opaque-wrapper WidgetFailure.cause::Defect@<hash>"]);
      })
    );

    it.effect("ignores a Defect binding that does not come from @beep/schema", () =>
      Effect.gen(function* () {
        const parityEntries22 = yield* parityEntries([
          'import { Defect } from "./local-defect";',
          'import * as S from "effect/Schema";',
          "export const WidgetFailure = S.Struct({ cause: Defect() });",
        ]);
        expect(parityEntries22).toEqual([]);
      })
    );
  }
);

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, gitLayer), { timeout: "30 seconds" })(
  "parity occurrence identity",
  (it) => {
    it.effect("keeps every anchor and membership key across line shifts and reformatting", () =>
      Effect.gen(function* () {
        const original = yield* parityEntries(defaultWrapperSource);
        const reformatted = yield* parityEntries(reformattedDefaultWrapperSource);

        expect(anchors(reformatted)).toEqual(anchors(original));
        expect(A.map(reformatted, (entry) => entry.line)).not.toEqual(A.map(original, (entry) => entry.line));
        expect(A.map(reformatted, makeSchemaFirstEntryKey)).toEqual(A.map(original, makeSchemaFirstEntryKey));

        const findings = diffSchemaFirstParity(reformatted, toSchemaFirstBacklog(original));
        expect(findings.introduced).toEqual([]);
        expect(findings.resolved).toEqual([]);
      })
    );

    it.effect("removing the earlier of two wrappers on one path resolves it and keeps the survivor", () =>
      Effect.gen(function* () {
        const twins = yield* parityEntries(unionSource(["S.String", "S.Finite"]));
        const survivor = yield* parityEntries(unionSource(["S.Finite"]));
        const [removed, kept] = anchors(twins);

        expect(A.length(A.dedupe(anchors(twins)))).toBe(2);
        expect(anchors(survivor)).toEqual([kept]);

        const findings = diffSchemaFirstParity(survivor, toSchemaFirstBacklog(twins));
        expect(findings.introduced).toEqual([]);
        expect(A.flatMap(findings.resolved, (row) => row.occurrences)).toEqual([removed]);
      })
    );

    it.effect("inserting a wrapper above an existing one flags only the new call", () =>
      Effect.gen(function* () {
        const before = yield* parityEntries(unionSource(["S.Finite"]));
        const after = yield* parityEntries(unionSource(["S.Boolean", "S.Finite"]));

        const findings = diffSchemaFirstParity(after, toSchemaFirstBacklog(before));
        expect(A.map(findings.introduced, (entry) => entry.line)).toEqual([5]);
        expect(anchors(findings.introduced)).not.toEqual(anchors(before));
        expect(findings.resolved).toEqual([]);
      })
    );

    it.effect("groups the backlog into rows sorted by file then rule, with sorted anchors", () =>
      Effect.sync(() => {
        const entry = (file: string, ruleId: "SFV4-default-wrapper" | "SFV4-opaque-wrapper", occurrence: string) =>
          SchemaFirstInventoryEntry.make({
            file,
            symbol: "Widget",
            kind: "schema-policy-advisory",
            status: "advisory",
            ruleId,
            occurrence,
            owner: "@beep/example",
            reason: "parity occurrence",
          });

        const rows = toSchemaFirstBacklog([
          entry("packages/b/src/B.ts", "SFV4-default-wrapper", "Widget::withEncodeDefault@bbbbbbbbbbbb"),
          entry("packages/a/src/A.ts", "SFV4-opaque-wrapper", "Widget::Defect@aaaaaaaaaaaa"),
          entry("packages/a/src/A.ts", "SFV4-default-wrapper", "Widget::withEncodeDefault@cccccccccccc"),
          entry("packages/a/src/A.ts", "SFV4-default-wrapper", "Widget::boolWithDefault@111111111111"),
        ]);

        expect(A.map(rows, (row) => [row.file, row.ruleId, row.occurrences])).toEqual([
          [
            "packages/a/src/A.ts",
            "SFV4-default-wrapper",
            ["Widget::boolWithDefault@111111111111", "Widget::withEncodeDefault@cccccccccccc"],
          ],
          ["packages/a/src/A.ts", "SFV4-opaque-wrapper", ["Widget::Defect@aaaaaaaaaaaa"]],
          ["packages/b/src/B.ts", "SFV4-default-wrapper", ["Widget::withEncodeDefault@bbbbbbbbbbbb"]],
        ]);
      })
    );

    it.effect("falls back to #n only for byte-identical calls on one path", () =>
      Effect.gen(function* () {
        const parityEntries23 = yield* parityEntries(unionSource(["S.String", "S.String"]));
        const [first, second] = anchors(parityEntries23);

        expect(second).toBe(`${first}#2`);
      })
    );

    it.effect("reports growth as introduced and removal as resolved per rule", () =>
      Effect.gen(function* () {
        const base = yield* parityEntries(defaultWrapperSource);
        const grown = yield* parityEntries([
          ...defaultWrapperSource,
          "export class Extra extends S.Opaque<Extra, { readonly brand: unique symbol }>()(S.Struct({",
          "  note: S.OptionFromOptionalKey(S.String).pipe(SchemaUtils.withEncodeDefault),",
          "})) {}",
        ]);

        const growth = diffSchemaFirstParity(grown, toSchemaFirstBacklog(base));
        expect(readable(growth.introduced)).toEqual(["SFV4-default-wrapper Extra.note::withEncodeDefault@<hash>"]);
        expect(growth.resolved).toEqual([]);

        const shrink = diffSchemaFirstParity(base, toSchemaFirstBacklog(grown));
        expect(shrink.introduced).toEqual([]);
        expect(A.map(shrink.rules, (rule) => [rule.ruleId, rule.live, rule.baseline, rule.resolved])).toEqual([
          ["SFV4-default-wrapper", 4, 5, 1],
          ["SFV4-opaque-wrapper", 0, 0, 0],
          ["SFV4-codec-static", 0, 0, 0],
        ]);
      })
    );
  }
);

// Each command test runs in its own temp working directory; closing the test scope restores
// the original directory before the temp directory is removed.
const enterTempWorkingDirectory = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* fs.makeTempDirectoryScoped();
  const originalDirectory = process.cwd();
  yield* Effect.acquireRelease(
    Effect.sync(() => process.chdir(directory)),
    () => Effect.sync(() => process.chdir(originalDirectory))
  );
});

const writeFixture = Effect.fn("writeParityFixture")(function* (sourceLines: ReadonlyArray<string>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.writeFileString(
    "package.json",
    `${encodeJson({ name: "@beep/test-root", private: true, type: "module", workspaces: ["packages/*"] })}\n`
  );
  yield* fs.writeFileString(
    "tsconfig.json",
    `${encodeJson({ compilerOptions: { lib: ["ES2025"], strictNullChecks: true } })}\n`
  );
  yield* fs.makeDirectory(path.dirname(fixtureFile), { recursive: true });
  yield* fs.writeFileString(fixtureFile, A.join(sourceLines, "\n"));
});

// Ratchet blocks print as one multi-line console entry; compare them line by line.
const consoleLines = (entries: ReadonlyArray<unknown>): ReadonlyArray<string> =>
  A.flatMap(A.filter(entries, P.isString), Str.split("\n"));

// Layer.fresh keeps each run's console capture apart from the outer test layer's memoized one.
const runSchemaFirst = Effect.fn("runSchemaFirst")(
  function* (args: ReadonlyArray<string>) {
    const exit = yield* Effect.exit(runLintCommand(["schema-first", ...args]));
    const logLines24 = yield* TestConsole.logLines;
    const argument = consoleLines(logLines24);
    const errorLines1 = yield* TestConsole.errorLines;
    return {
      exit,
      logLines: argument,
      errorLines: consoleLines(errorLines1),
    };
  },
  provideScopedLayer(Layer.fresh(TestConsole.layer))
);

const decodeInventory = S.decodeUnknownEffect(S.fromJsonString(SchemaFirstInventoryDocument));

const backlogAnchors = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const readFileString25 = yield* fs.readFileString("standards/schema-first.inventory.jsonc");
  const inventory = yield* decodeInventory(readFileString25);
  return A.flatMap(inventory.backlog, (row) => row.occurrences);
});

const grownDefaultWrapperSource = [
  ...defaultWrapperSource,
  "export class Extra extends S.Opaque<Extra, { readonly brand: unique symbol }>()(S.Struct({",
  "  note: S.OptionFromOptionalKey(S.String).pipe(SchemaUtils.withEncodeDefault),",
  "})) {}",
];

it.layer(testLayer, { timeout: "60 seconds" })("schema-first parity ratchet command", (it) => {
  it.effect("retains normalization and Option-struct findings through the command scan", () =>
    Effect.gen(function* () {
      yield* enterTempWorkingDirectory;
      yield* writeFixture([
        'import * as S from "effect/Schema";',
        'import * as R from "effect/Record";',
        "const Name = S.String;",
        "export function normalizeName(input: unknown): string {",
        "  return S.decodeUnknownSync(Name)(input).trim();",
        "}",
        "export function pickSomes() { return R.getSomes({ a: 1, b: 2 }); }",
      ]);
      yield* runSchemaFirst(["--write"]);
      const fs = yield* FileSystem.FileSystem;
      const readFileString26 = yield* fs.readFileString("standards/schema-first.inventory.jsonc");
      const inventory = yield* decodeInventory(readFileString26);
      expect(A.map(inventory.entries, (entry) => entry.ruleId)).toContain("SFV4-normalization");
      expect(A.map(inventory.entries, (entry) => entry.ruleId)).toContain("SFV4-getsomes-struct");
      const repeated = yield* runSchemaFirst([]);
      expect(repeated.logLines).toContain("[schema-first] missing_entries=0");
      yield* writeFixture(["export const clean = true;"]);
      const repaired = yield* runSchemaFirst([]);
      expect(repaired.logLines).toContain("[schema-first] stale_entries=2");
    })
  );

  it.effect("fails the check on an occurrence outside the committed backlog, keyed by its anchor", () =>
    Effect.gen(function* () {
      yield* enterTempWorkingDirectory;
      yield* writeFixture(defaultWrapperSource);

      const run = yield* runSchemaFirst([]);

      expectReportedExit(run.exit);
      expect(run.logLines).toContain(
        "[schema-first] sfv4_default_wrapper_occurrences=4 baseline=0 introduced=4 resolved=0"
      );
      expect(run.errorLines).toContain(
        "[schema-first] parity ratchet: 4 new occurrence(s) outside the committed backlog:"
      );
      expect(
        A.some(
          run.errorLines,
          (line) =>
            Str.startsWith(
              '[schema-first:issue] {"category":"schema-first-policy","ruleId":"SFV4-default-wrapper","severity":"error"'
            )(line) && Str.includes('"symbol":"Widget.title","occurrence":"Widget.title::withEncodeDefault@')(line)
        )
      ).toBe(true);
    })
  );

  it.effect("keeps ambient inheritance and test arbitrary coverage in separate scan phases", () =>
    Effect.gen(function* () {
      yield* enterTempWorkingDirectory;
      yield* writeFixture(["export interface Payload extends AmbientPayload {}"]);
      const fs = yield* FileSystem.FileSystem;
      yield* fs.writeFileString("packages/example/src/Ambient.d.ts", "interface AmbientPayload { id: string }");
      yield* fs.makeDirectory("packages/example/test", { recursive: true });
      yield* fs.writeFileString(
        "packages/example/test/Codec.test.ts",
        A.join(
          [
            'import * as S from "effect/Schema";',
            "S.decodeUnknownEffect(S.String);",
            "S.decodeUnknownResult(S.String);",
            "S.encodeUnknownEffect(S.String);",
          ],
          "\n"
        )
      );
      yield* runSchemaFirst(["--write"]);
      const readFileString27 = yield* fs.readFileString("standards/schema-first.inventory.jsonc");
      const inventory = yield* decodeInventory(readFileString27);
      expect(
        A.some(inventory.entries, (entry) => entry.symbol === "Payload" && entry.kind === "exported-interface")
      ).toBe(true);
      expect(
        A.some(
          inventory.entries,
          (entry) => entry.file === "packages/example/test/Codec.test.ts" && entry.ruleId === "SFV4-arbitrary-tests"
        )
      ).toBe(true);
    })
  );

  it.effect("keeps schema classes referenced only by excluded test roots", () =>
    Effect.gen(function* () {
      yield* enterTempWorkingDirectory;
      yield* writeFixture([
        'import * as S from "effect/Schema";',
        'export class Kept extends S.Class<Kept, { readonly brand: unique symbol }>($I`Kept`)({ id: S.String }, $I.annote("Kept", {})) {}',
        'export class Plain extends S.Class<Plain, { readonly brand: unique symbol }>($I`Plain`)({ id: S.String }, $I.annote("Plain", {})) {}',
      ]);
      const fs = yield* FileSystem.FileSystem;
      yield* fs.makeDirectory("packages/example/test", { recursive: true });
      yield* fs.writeFileString("packages/example/test/Kept.test.ts", "const check = value instanceof Kept;");
      yield* runSchemaFirst(["--write"]);
      const readFileString28 = yield* fs.readFileString("standards/schema-first.inventory.jsonc");
      const inventory = yield* decodeInventory(readFileString28);
      const candidates = A.filter(inventory.entries, (entry) => entry.kind === "plain-data-schema-class");
      expect(A.some(candidates, (entry) => entry.symbol === "Plain")).toBe(true);
      expect(A.some(candidates, (entry) => entry.symbol === "Kept")).toBe(false);
    })
  );

  it.effect("--write only shrinks the backlog; --admit-parity-backlog is the only way to grow it", () =>
    Effect.gen(function* () {
      yield* enterTempWorkingDirectory;
      yield* writeFixture(defaultWrapperSource);

      const refused = yield* runSchemaFirst(["--write"]);
      expectReportedExit(refused.exit);
      const backlogAnchors29 = yield* backlogAnchors;
      expect(backlogAnchors29).toEqual([]);

      const admitted = yield* runSchemaFirst(["--write", "--admit-parity-backlog"]);
      expect(admitted.errorLines).toEqual([]);
      expect(admitted.logLines).toContain(
        "[schema-first] parity backlog admitted: occurrences=4 previous_baseline=0 admitted=4"
      );
      const captured = yield* backlogAnchors;
      expect(A.length(captured)).toBe(4);

      yield* writeFixture(reformattedDefaultWrapperSource);
      const reformatted = yield* runSchemaFirst([]);
      expect(reformatted.errorLines).toEqual([]);
      expect(reformatted.logLines).toContain(
        "[schema-first] parity ratchet ok: current=4 baseline=4 introduced=0 resolved=0"
      );

      yield* writeFixture(grownDefaultWrapperSource);
      const grown = yield* runSchemaFirst(["--write"]);
      expectReportedExit(grown.exit);
      expect(A.some(grown.errorLines, Str.includes(":: Extra.note::withEncodeDefault@"))).toBe(true);
      const backlogAnchors30 = yield* backlogAnchors;
      expect(backlogAnchors30).toEqual(captured);

      yield* writeFixture(A.filter(defaultWrapperSource, (line) => !Str.startsWith("  count:")(line)));
      const shrunk = yield* runSchemaFirst([]);
      expect(shrunk.errorLines).toEqual([]);
      expect(shrunk.logLines).toContain(
        "[schema-first] tighten-baseline: 1 parity occurrence(s) resolved; run `bun run beep lint schema-first --write` to shrink the committed backlog."
      );

      const tightened = yield* runSchemaFirst(["--write"]);
      expect(tightened.errorLines).toEqual([]);
      expect(tightened.logLines).toContain(
        "[schema-first] parity backlog written: occurrences=3 previous_baseline=4 dropped=1"
      );
      const backlogAnchors31 = yield* backlogAnchors;
      expect(A.length(backlogAnchors31)).toBe(3);
    })
  );
});

const unanchoredEntry = SchemaFirstInventoryEntry.make({
  file: fixtureFile,
  symbol: "Widget",
  kind: "schema-policy-advisory",
  status: "candidate",
  owner: "@beep/example",
  reason: "Legacy entry without a rule, line, or anchor.",
});

it.layer(TestConsole.layer, { timeout: "30 seconds" })("schema-first parity rendering", (it) => {
  it.effect("keys an anchored entry without a rule id under an empty rule", () =>
    Effect.sync(() => {
      expect(
        makeSchemaFirstEntryKey(
          SchemaFirstInventoryEntry.make({ ...unanchoredEntry, occurrence: "Widget::withEncodeDefault@0123456789ab" })
        )
      ).toBe(`${fixtureFile}::::Widget::withEncodeDefault@0123456789ab`);
    })
  );

  it.effect("renders an introduced entry without a rule, line, or anchor with neutral fallbacks", () =>
    Effect.gen(function* () {
      const input = yield* SchemaFirstRender.parityRatchetInput(
        SchemaFirstParityFindings.make({
          introduced: [unanchoredEntry],
          resolved: [],
          rules: [],
          liveCount: 1,
          baselineCount: 0,
        }),
        SchemaFirstLintOptions.make({})
      );
      const [regression] = input.regressions;

      expect(regression?.present).toBe(true);
      expect(regression?.lines).toContain(
        `- ${fixtureFile}:0 :: Widget [] Legacy entry without a rule, line, or anchor.`
      );
      expect(A.some(regression?.lines ?? [], Str.includes('"ruleId":"schema-first-inventory"'))).toBe(true);
    })
  );

  it.effect("lists stale inventory entries with a policy finding each", () =>
    Effect.gen(function* () {
      yield* SchemaFirstRender.logStaleEntries([unanchoredEntry]);
      const errorLines32 = yield* TestConsole.errorLines;
      const errorLines = consoleLines(errorLines32);

      expect(errorLines).toContain("[schema-first] stale inventory entries:");
      expect(errorLines).toContain(`- ${fixtureFile} :: Widget [schema-policy-advisory]`);
    })
  );
});
