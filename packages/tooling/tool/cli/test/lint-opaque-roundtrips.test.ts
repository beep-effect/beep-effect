import { Git, GitCommandError } from "@beep/git/Git";
import { LsFilesEntry } from "@beep/git/Git.models";
import { detectOpaqueRoundtrips, lintOpaqueRoundtripsCommand } from "@beep/repo-cli/commands/Lint/OpaqueRoundtrips";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import { assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { memoize } from "effect/Function";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { Project } from "ts-morph";
import { NodeTestLayer } from "./support/CommandTest.ts";

const detectorFixtures = {
  rawSample: `
      FastCheck.assert(FastCheck.property(Arbitrary.schema(Value), (sample) => {
        const decoded = Result.getOrThrow(S.decodeUnknownResult(Value)(sample));
        expect(decoded).toStrictEqual(sample);
      }));
    `,
  hoistedArbitrary: `
      const arb = Arbitrary.schema(Value);
      FastCheck.assert(FastCheck.property(arb, (sample) => {
        const decoded = Result.getOrThrow(S.decodeUnknownResult(Value)(sample));
        expect(decoded).toStrictEqual(sample);
      }));
    `,
  hoistedArbitraryArray: `
      const arbitraries = [Arbitrary.schema(Value)] as const;
      const prop = (arbs: typeof arbitraries, run: (values: readonly [Value]) => void) => run;
      prop(arbitraries, ([sample]) => {
        const decoded = Result.getOrThrow(S.decodeUnknownResult(Value)(sample));
        expect(decoded).toStrictEqual(sample);
      });
    `,
  constAlias: `
      FastCheck.assert(FastCheck.property(Arbitrary.schema(Value), (sample) => {
        const decoded = Result.getOrThrow(S.decodeUnknownResult(Value)(sample));
        const alias = sample;
        expect(decoded).toStrictEqual(alias);
      }));
    `,
  destructuringAlias: `
      FastCheck.assert(FastCheck.property(Arbitrary.schema(S.Tuple([Value])), (pair) => {
        const [first] = pair;
        expect(Result.getOrThrow(S.decodeUnknownResult(Value)(first))).toStrictEqual(first);
      }));
    `,
  aliasThroughCall: `
      const identity = <A>(value: A): A => value;
      FastCheck.assert(FastCheck.property(Arbitrary.schema(Value), (sample) => {
        const decoded = Result.getOrThrow(S.decodeUnknownResult(Value)(sample));
        const fresh = identity(sample);
        expect(decoded).toStrictEqual(fresh);
      }));
    `,
  normalisedWithMake: `
      FastCheck.assert(FastCheck.property(Arbitrary.schema(Value), (sample) => {
        expect(Result.getOrThrow(S.decodeUnknownResult(Value)(sample))).toStrictEqual(Value.make(sample));
      }));
    `,
  literalEmptyArray: `
      FastCheck.assert(FastCheck.property(Arbitrary.schema(Value), (sample) => {
        const decoded = Value.make(sample);
        expect([decoded]).toStrictEqual([]);
      }));
    `,
  nonOpaqueStruct: `
      FastCheck.assert(FastCheck.property(Arbitrary.schema(Plain), (sample) => {
        expect(Result.getOrThrow(S.decodeUnknownResult(Plain)(sample))).toStrictEqual(sample);
      }));
    `,
  compoundTypes: `
      class Other extends S.Opaque<Other, { readonly brand: unique symbol }>()(S.Struct({ other: S.String })) {}
      const property = (...args: ReadonlyArray<unknown>) => undefined;
      property(Arbitrary.schema(Value), (sample: Value | Other) => {
        expect(sample).toStrictEqual({});
      });
      property(Arbitrary.schema(Value), (sample: Value & { extra: string }) => {
        expect({}).toStrictEqual(sample);
      });
      property(Arbitrary.schema(Value), (sample: ReadonlyArray<Value>) => {
        expect(sample).toStrictEqual([]);
      });
      property(Arbitrary.schema(Value), (sample: readonly [Value, Other?]) => {
        expect([]).toStrictEqual(sample);
      });
      property(Arbitrary.schema(Value), (sample: { outer: { inner: Value } }) => {
        expect(sample).toStrictEqual({});
      });
    `,
  destructuredParameters: `
      const property = (...args: ReadonlyArray<unknown>) => undefined;
      const wrap = (callback: unknown) => callback;
      property(Arbitrary.schema(Value), ({ value: sample }: { value: Value }) => {
        expect(sample).toStrictEqual(Value.make(sample));
      });
      property(Arbitrary.schema(Value), wrap(function ([, sample]: readonly [string, Value]) {
        expect(Value.make(sample)).toStrictEqual(sample);
      }));
      property(Arbitrary.schema(Value), function (sample: Value) {
        expect(Value.make(sample)).toStrictEqual(sample);
      });
      // A non-function argument and a nested non-function leave the scope unchanged.
      property(Arbitrary.schema(Value), wrap("literal"));
    `,
  brandCycleAndDepth: `
      const property = (...args: ReadonlyArray<unknown>) => undefined;
      type Recursive = { next?: Recursive; value: Value };
      type Branded = { brand: Value; text: string };
      property(Arbitrary.schema(Value), (sample: Branded) => {
        expect(sample).toStrictEqual({ text: "x" });
      });
      property(Arbitrary.schema(Value), (sample: Recursive) => {
        expect(sample).toStrictEqual({});
      });
      property(Arbitrary.schema(Value), (sample: { a: { b: { c: { d: { e: { f: { g: { h: Value } } } } } } } }) => {
        expect(sample).toStrictEqual({});
      });
      property(Arbitrary.schema(Value), (sample: { a: { b: { c: { d: { e: { f: { g: { h: { i: Value } } } } } } } } }) => {
        expect(sample).toStrictEqual({});
      });
    `,
  inferredArbitrary: `
      const arbitraryFor = (schema: typeof Value) => Arbitrary.schema(schema);
      const Alias = Value;
      type AliasType = Value;
      const check = (run: () => void) => run();
      FastCheck.assert(FastCheck.property(arbitraryFor(Alias), (sample: AliasType) => {
        const decoded = Result.getOrThrow(S.decodeUnknownResult(Alias)(sample));
        check(() => {
          [decoded].forEach((value) => {
            expect(value).toStrictEqual(sample);
          });
        });
      }));
      FastCheck.assert(FastCheck.property(arbitraryFor(Alias), (sample: AliasType) => {
        expect(Alias.make(sample)).toStrictEqual(Alias.make(sample));
      }));
    `,
  unassertedCall: `
      const property = (...args: ReadonlyArray<unknown>) => undefined;
      property(Arbitrary.schema(Value), (sample: Value) => {
        const unused = sample;
      });
      property(Arbitrary.schema(Value), (sample: Value) => {
        expect(Value.make(sample)).toStrictEqual(sample);
      });
    `,
  assertionScope: `
      const sample = Value.make({ value: "outside" });
      expect(Value.make(sample)).toStrictEqual(sample);
      const property = (...args: ReadonlyArray<unknown>) => undefined;
      property(Arbitrary.schema(Value), (sample: Value) => {
        expect(sample).toStrictEqual(sample);
        expect(Value.make(sample)).toStrictEqual(Value.make(sample));
        expect(sample.value).toStrictEqual("literal");
        expect(sample).toStrictEqual();
        expect().toStrictEqual(sample);
        expect(sample).toEqual(Value.make(sample));
        other(sample).toStrictEqual(Value.make(sample));
        object.expect(sample).toStrictEqual(Value.make(sample));
        object.toStrictEqual(sample);
        expect(sample)["toStrictEqual"](Value.make(sample));
        expect({ sample, again: sample }).toStrictEqual(Value.make(sample));
        expect(sample).toStrictEqual(identity(sample));
      });
      property(Value, (sample: Value) => {
        expect(Value.make(sample)).toStrictEqual(sample);
      });
    `,
};

type DetectorFixture = keyof typeof detectorFixtures;

const compileFixtures = memoize((fixtures: typeof detectorFixtures) => {
  const project = new Project({ tsConfigFilePath: "test/tsconfig.json", skipAddingFilesFromTsConfig: true });
  const sources = R.map(fixtures, (body, name) =>
    project.createSourceFile(
      `test/__opaque_roundtrip_fixture_${name}.test.ts`,
      `
    import * as S from "effect/Schema";
    import * as Result from "effect/Result";
    import * as Arbitrary from "effect/Arbitrary";
    import * as FastCheck from "effect/testing/FastCheck";
    class Value extends S.Opaque<Value, { readonly brand: unique symbol }>()(S.Struct({ value: S.String })) {}
    const Plain = S.Struct({ value: S.String });
    const expect = (actual: unknown) => ({ toStrictEqual: (expected: unknown) => undefined });
    ${body}
  `
    )
  );
  return { program: project.getProgram().compilerObject, sources };
});

const compiledFixture = (name: DetectorFixture) => {
  const { program, sources } = compileFixtures(detectorFixtures);
  return { program, source: sources[name].compilerNode };
};

const detect = (name: DetectorFixture) => {
  const { program, source } = compiledFixture(name);
  return detectOpaqueRoundtrips(program)([source]);
};

// Compiler programs are isolated in memory; no fixture is written into the repository.
describe("opaque-roundtrips", () => {
  it.effect(
    "reports raw generated Opaque samples compared with decoded values",
    Effect.fnUntraced(function* () {
      const findings = yield* Effect.sync(() => detect("rawSample"));
      expect(findings).toHaveLength(1);
      expect(findings[0]?.opaque).toEqual(["Value"]);
      expect(findings[0]?.text).toBe("expect(decoded).toStrictEqual(sample)");
    })
  );

  it.effect(
    "reports a hoisted Arbitrary passed by name",
    Effect.fnUntraced(function* () {
      const findings = yield* Effect.sync(() => detect("hoistedArbitrary"));
      expect(A.map(findings, (finding) => finding.opaque)).toEqual([["Value"]]);
    })
  );

  it.effect(
    "reports samples from a hoisted array of arbitraries",
    Effect.fnUntraced(function* () {
      const findings = yield* Effect.sync(() => detect("hoistedArbitraryArray"));
      expect(findings).toHaveLength(1);
    })
  );

  it.effect(
    "reports a sample rebound through a const alias",
    Effect.fnUntraced(function* () {
      const findings = yield* Effect.sync(() => detect("constAlias"));
      expect(findings).toHaveLength(1);
    })
  );

  it.effect(
    "reports a sample rebound through a destructuring alias",
    Effect.fnUntraced(function* () {
      const findings = yield* Effect.sync(() => detect("destructuringAlias"));
      expect(findings).toHaveLength(1);
    })
  );

  it.effect(
    "keeps the call boundary for aliases built through a call",
    Effect.fnUntraced(function* () {
      const findings = yield* Effect.sync(() => detect("aliasThroughCall"));
      expect(findings).toHaveLength(0);
    })
  );

  it.effect(
    "accepts samples normalised with make",
    Effect.fnUntraced(function* () {
      const findings = yield* Effect.sync(() => detect("normalisedWithMake"));
      expect(findings).toHaveLength(0);
    })
  );

  it.effect(
    "accepts comparisons against a literal empty array",
    Effect.fnUntraced(function* () {
      const findings = yield* Effect.sync(() => detect("literalEmptyArray"));
      expect(findings).toHaveLength(0);
    })
  );

  it.effect(
    "accepts non-Opaque struct roundtrips",
    Effect.fnUntraced(function* () {
      const findings = yield* Effect.sync(() => detect("nonOpaqueStruct"));
      expect(findings).toHaveLength(0);
    })
  );

  it.effect(
    "walks unions, intersections, arrays, tuples, and nested properties on either assertion side",
    Effect.fnUntraced(function* () {
      const findings = yield* Effect.sync(() => detect("compoundTypes"));
      expect(findings).toHaveLength(5);
      expect(A.map(findings, (finding) => finding.opaque)).toEqual([
        ["Other", "Value"],
        ["Value"],
        ["Value"],
        ["Other", "Value"],
        ["Value"],
      ]);
    })
  );

  it.effect(
    "collects destructured parameters and functions one call argument deep",
    Effect.fnUntraced(function* () {
      const findings = yield* Effect.sync(() => detect("destructuredParameters"));
      expect(findings).toHaveLength(3);
      expect(A.map(findings, (finding) => finding.opaque)).toEqual([["Value"], ["Value"], ["Value"]]);
    })
  );

  it.effect(
    "skips brand properties, cycles, and types beyond depth eight",
    Effect.fnUntraced(function* () {
      const findings = yield* Effect.sync(() => detect("brandCycleAndDepth"));
      // The brand-only and over-depth values contain raw samples but no traversable Opaque type.
      expect(findings).toHaveLength(2);
      expect(A.map(findings, (finding) => finding.opaque)).toEqual([["Value"], ["Value"]]);
    })
  );

  // LINT-04 P12/P11 parity gate (goals/heavy-pool-diet): the assertion-ancestor pre-pass must not
  // drop an assertion whose Arbitrary only an inferred type names, whose Opaque class is reached
  // through a const and a type alias, and which sits two callbacks below the property call. The
  // pre-#3019 scanner reports the same single row for this fixture.
  it.effect(
    "reports an aliased assertion whose Arbitrary and Opaque class are reached only through inference",
    Effect.fnUntraced(function* () {
      const findings = yield* Effect.sync(() => detect("inferredArbitrary"));
      expect(A.map(findings, (finding) => [finding.opaque, finding.text])).toEqual([
        [["Value"], "expect(value).toStrictEqual(sample)"],
      ]);
    })
  );

  it.effect(
    "type-queries only the calls that enclose a strict-equality assertion",
    Effect.fnUntraced(function* () {
      const { program, source } = compiledFixture("unassertedCall");
      const checker = program.getTypeChecker();
      const queried = A.empty<string>();
      const counting = Object.assign(Object.create(checker), {
        getTypeAtLocation: (node: Parameters<typeof checker.getTypeAtLocation>[0]) => {
          queried.push(node.getText());
          return checker.getTypeAtLocation(node);
        },
      });
      const findings = yield* Effect.sync(() =>
        detectOpaqueRoundtrips(Object.assign(Object.create(program), { getTypeChecker: () => counting }))([source])
      );
      expect(A.map(findings, (finding) => finding.opaque)).toEqual([["Value"]]);
      // Only the second property call's arguments and the assertion operands reach the checker.
      expect(queried).toHaveLength(4);
      expect(A.some(queried, Str.includes("unused"))).toBe(false);
    })
  );

  it.effect(
    "preserves strict assertion matching, sample scope, and call boundaries",
    Effect.fnUntraced(function* () {
      const findings = yield* Effect.sync(() => detect("assertionScope"));
      expect(findings).toHaveLength(2);
      expect(A.map(findings, (finding) => finding.opaque)).toEqual([["Value"], ["Value"]]);
    })
  );
});

// The scan lists tracked test files through the kit (W7b, SPEC D-19): git's exit code and a git that never ran each
// keep the command's own error.
const runCommand = Command.runWith(lintOpaqueRoundtripsCommand, { version: "0.0.0" });
const scanFailure = (error: GitCommandError) =>
  runCommand([]).pipe(
    Effect.provideService(Git, Git.makeTest({ lsFiles: () => Effect.fail(error) })),
    Effect.flip,
    Effect.map((failure) => (P.hasProperty(failure, "message") ? String(failure.message) : String(failure)))
  );

it.layer(NodeTestLayer, { timeout: "30 seconds" })("opaque-roundtrips git listing", (it) => {
  it.effect(
    "names git's exit code, or the listing a git that never ran",
    Effect.fnUntraced(function* () {
      const exited = yield* scanFailure(
        GitCommandError.make({ kind: "failed", args: ["ls-files"], cwd: ".", exitCode: 128, stderr: "fatal" })
      );
      expect(exited).toContain("exited 128");
      const unspawned = yield* scanFailure(
        GitCommandError.make({ kind: "failed", args: ["ls-files"], cwd: ".", stderr: "", detail: "spawn ENOENT" })
      );
      expect(unspawned).toContain("git ls-files");
    })
  );
});

// A self-contained fixture: the temporary root has no node_modules, so the Opaque base and the Arbitrary
// interface are declared locally. The comment keeps the file a candidate (effect/Arbitrary).
const scanFixture = (config: string) => `// effect/Arbitrary fixture
import { Value, make, property, arb } from "../shared/Value";
const expect = (actual: unknown) => ({ toStrictEqual: (expected: unknown) => undefined });
property(arb, (sample: Value) => {
  expect(make(sample)).toStrictEqual(sample);
});
export const config = "${config}";
`;

const sharedValue = `declare const S: { Opaque: <Self, Brand>() => (schema: unknown) => new () => { readonly value: string } };
export class Value extends S.Opaque<Value, { readonly brand: "Value" }>()({}) {}
export interface Arbitrary<T> { readonly sample: T }
export declare const arb: Arbitrary<Value>;
export declare const property: (arbitrary: Arbitrary<Value>, run: (sample: Value) => void) => void;
export declare const make: (value: Value) => Value;
`;

const scanEntries = ["a/one.test.ts", "b/two.test.ts"];

it.layer(NodeTestLayer, { timeout: "60 seconds" })("opaque-roundtrips scan", (it) => {
  it.effect(
    "reports findings from tsconfig groups that share source files",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      const write = (relative: string, content: string) =>
        fs
          .makeDirectory(path.dirname(path.join(root, relative)), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(path.join(root, relative), content)));
      yield* write("bun.lock", "");
      yield* write("shared/Value.ts", sharedValue);
      // Two groups with different source-file-affecting options exercise the registry's bucket keys.
      yield* write("a/tsconfig.json", `{ "compilerOptions": { "strict": true, "target": "ES2022" } }`);
      yield* write("b/tsconfig.json", `{ "compilerOptions": { "strict": true, "target": "ES2020" } }`);
      yield* write("a/one.test.ts", scanFixture("a"));
      yield* write("b/two.test.ts", scanFixture("b"));
      const previousCwd = process.cwd();
      yield* Effect.acquireRelease(
        Effect.sync(() => process.chdir(root)),
        () => Effect.sync(() => process.chdir(previousCwd))
      );
      const lines = yield* Effect.gen(function* () {
        yield* runCommand([]).pipe(Effect.flip);
        return yield* TestConsole.logLines;
      }).pipe(
        Effect.provideService(
          Git,
          Git.makeTest({
            lsFiles: () =>
              Effect.succeed(
                A.map(scanEntries, (entry) => LsFilesEntry.make({ mode: "100644", oid: "0", stage: 0, path: entry }))
              ),
          })
        ),
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      );
      // Groups follow HashMap order over absolute tsconfig paths, which varies with the temp root.
      expect(A.sort(A.filter(A.dropRight(lines, 1), P.isString), Order.String)).toEqual([
        "a/one.test.ts:5 [Value] expect(make(sample)).toStrictEqual(sample)",
        "b/two.test.ts:5 [Value] expect(make(sample)).toStrictEqual(sample)",
      ]);
      assertSome(
        A.last(lines),
        "Arbitrary-sample Opaque toStrictEqual asserts: 2 in 2 file(s); scanned 2 candidate file(s)"
      );
    })
  );
});
