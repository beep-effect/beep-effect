/**
 * File and test selection for the deep property sweep (`BEEP_FC_NUM_RUNS`).
 *
 * **Details**
 *
 * The run-count floor reaches a test only through `fcRuns` / `fcRunsCapped` options or an inline
 * property call (`Arbitrary.checkEffect`, `Arbitrary.sampleEffect`, `fc.assert`, the shared
 * `assertSchemaArbitraryDecodesToSelf` helper). A test registered as a plain `it(...)` or
 * `it.effect(...)` in a module graph that never makes such a call behaves identically at any
 * floor, so replaying it in the property lane cannot change its outcome. These pure functions
 * decide which files hold a property and which registrations are provably plain. They read a
 * module's code only: a property API named in a comment, a string or a template runs nothing.
 * They err in one direction only: anything they cannot positively recognise as plain stays in
 * the sweep.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import { pipe } from "effect/Function";
import * as MutableHashSet from "effect/MutableHashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as Rx from "effect/RegExp";
import * as Str from "effect/String";
import { parseSync, Visitor } from "oxc-parser";
import type { ParseResult } from "oxc-parser";

type Span = { readonly start: number; readonly end: number };

const byStart: Order.Order<Span> = Order.mapInput(Order.Number, (span: Span) => span.start);

const parsesClean = (parsed: ParseResult): boolean => A.isReadonlyArrayEmpty(parsed.errors);

const parseModule = (source: string): O.Option<ParseResult> =>
  A.findFirst(["ts", "tsx"] as const, (lang) =>
    O.liftPredicate(parseSync(`module.${lang}`, source, { sourceType: "module", lang }), parsesClean)
  );

const importedModules = (parsed: ParseResult): ReadonlyArray<Span> => [
  ...A.map(parsed.module.staticImports, (statement) => statement.moduleRequest),
  ...A.flatMap(parsed.module.staticExports, (statement) =>
    A.flatMap(statement.entries, (entry) => O.toArray(O.fromNullishOr(entry.moduleRequest)))
  ),
  ...A.map(parsed.module.dynamicImports, (expression) => expression.moduleRequest),
];

const literalSpans = (parsed: ParseResult): ReadonlyArray<Span> => {
  const spans: Array<Span> = [];
  const keep = (node: Span) => {
    spans.push({ start: node.start, end: node.end });
  };
  new Visitor({ Literal: keep, TemplateElement: keep, JSXText: keep }).visit(parsed.program);
  return spans;
};

const withoutSpans = (source: string, spans: ReadonlyArray<Span>): string => {
  const cut = A.reduce(A.sort(spans, byStart), { code: "", end: 0 }, ({ code, end }, span) => ({
    code: `${code}${Str.slice(end, span.start)(source)} `,
    end: span.end,
  }));
  return `${cut.code}${Str.slice(cut.end)(source)}`;
};

const propertyWord =
  /\bfc\b|\bfcRuns|\bprop\b|\bArbitrary\b|\bFastCheck\b|\bfast-check\b|\bassertSchemaArbitraryDecodesToSelf\b/;

// decision: property-selection-reads-code
const moduleCode = (source: string): string =>
  O.match(parseModule(source), {
    onNone: () => source,
    onSome: (parsed) => {
      const imported = A.map(importedModules(parsed), (request) => request.start);
      const quoted = A.filter(
        [...parsed.comments, ...literalSpans(parsed)],
        (span) => propertyWord.test(Str.slice(span.start, span.end)(source)) && !A.contains(imported, span.start)
      );
      return withoutSpans(source, quoted);
    },
  });

const arbitraryNamespace = /\bimport\s+\*\s+as\s+([\w$]+)\s+from\s+["']effect\/Arbitrary["']/g;

const underOneArbitraryName = (code: string): string =>
  pipe(
    A.fromIterable(Str.matchAll(arbitraryNamespace)(code)),
    A.flatMap((match) => O.toArray(O.fromNullishOr(match[1]))),
    A.reduce(code, (text, alias) =>
      Str.replaceAll(new RegExp(`(?<![\\w$])${Rx.escape(alias)}\\s*\\.`, "g"), "Arbitrary.")(text)
    )
  );

const inlineExecution =
  /\bFastCheck\b|\bfast-check\b|\bassertSchemaArbitraryDecodesToSelf\b|\bArbitrary\s*\.\s*(?:checkEffect|sampleEffect)\b|\bunstable\/arbitrary\/Arbitrary\b|\bfc\s*\.\s*(?:property|asyncProperty|assert|sample|check)\b/;
const importedExecution =
  /\bimport\s*\{[^}]*\b(?:checkEffect|sampleEffect)\b[^}]*\}\s*from\s*["']effect\/Arbitrary["']|\bexport\s*(?:\*(?:\s*as\s+[\w$]+)?|\{[^}]*\})\s*from\s*["']effect\/Arbitrary["']/;
const arbitraryDerivation =
  /\bArbitrary\s*\.\s*schema\b|\bimport\s*\{[^}]*\bschema\b[^}]*\}\s*from\s*["']effect\/Arbitrary["']/;
const propertyRegistration = /\.\s*prop\b|\bprop\s*\(|\bprop\s+as\b/;

const fcRunsCall = /\bfcRuns(?:Capped)?\s*\(/g;
const fcRunsPropOption = /\barbitrary\s*:\s*fcRuns(?:Capped)?\s*\(/g;
const fcRunsHandedOn = /\bfcRuns(?:Capped)?\b(?!\s*[(,}])/;

const countMatches = (source: string, pattern: RegExp): number =>
  A.length(A.fromIterable(Str.matchAll(pattern)(source)));

const readsInline = (code: string): boolean =>
  inlineExecution.test(code) ||
  importedExecution.test(code) ||
  fcRunsHandedOn.test(code) ||
  countMatches(code, fcRunsCall) > countMatches(code, fcRunsPropOption);

const readsRegistration = (code: string): boolean => propertyRegistration.test(code);

const readsDerivation = (code: string): boolean => arbitraryDerivation.test(code);

const codeReads =
  (reads: (code: string) => boolean) =>
  (source: string): boolean =>
    propertyWord.test(source) &&
    reads(underOneArbitraryName(source)) &&
    reads(underOneArbitraryName(moduleCode(source)));

/**
 * Report whether a module's code can run a property outside a `.prop` registration.
 *
 * **Details**
 *
 * True when the code makes an inline execution call (`Arbitrary.checkEffect`,
 * `Arbitrary.sampleEffect`, `fc.assert` and friends, `assertSchemaArbitraryDecodesToSelf`),
 * imports `fast-check`, Effect's FastCheck module or the retired unstable Arbitrary module, or
 * hands `fcRuns` / `fcRunsCapped` anywhere other than to the `arbitrary:` option of a `.prop`
 * registration. An inline call runs wherever it appears, even inside the body of a plain
 * `it.effect(...)`; `assertSchemaArbitraryDecodesToSelf` is the shared `@beep/test-runner` helper
 * that runs `Arbitrary.checkEffect` with `fcRuns`. Any other `fcRuns` use hands a raised run
 * count to something else, such as a local or package helper. In such a module every test is kept
 * by the sweep. The same words in a comment, a string or a template do not count, except in a
 * source that does not parse, which is read as written.
 *
 * **Example** (Classify module sources)
 *
 * ```ts import.meta.vitest name="Classify module sources"
 * import { runsPropertiesInline } from "@beep/test-runner/PropertySelection"
 *
 * runsPropertiesInline('it.effect.prop("law", [arb], f, { arbitrary: fcRuns(20) })') // => false
 * runsPropertiesInline("const law = Arbitrary.checkEffect(arb, f, fcRuns(20))") // => true
 * runsPropertiesInline("const options = fcRuns(10)") // => true
 * runsPropertiesInline('it("bans fast-check", check)') // => false
 * ```
 *
 * @param source - Module source text.
 * @returns Whether the module can execute a property outside a `.prop` registration.
 * @category testing
 * @since 0.0.0
 */
export const runsPropertiesInline = codeReads(readsInline);

/**
 * Report whether a module's own code holds a property: it runs one inline, registers one with
 * `.prop`, or derives an arbitrary from a schema.
 *
 * **Details**
 *
 * `.prop` counts on any receiver, so `it.prop`, `it.effect.prop`, `it.live.prop` and a renamed or
 * layered `it` all match, and so does the `prop` function of `@effect/vitest`. `effect/Arbitrary`
 * counts under any import name. The legacy FastCheck and `fc` shapes stay matched so an
 * unmigrated straggler is swept rather than silently dropped.
 *
 * **Example** (Recognise property code)
 *
 * ```ts import.meta.vitest name="Recognise property code"
 * import { isPropertyTestSource } from "@beep/test-runner/PropertySelection"
 *
 * isPropertyTestSource('it.effect.prop("law", [arb], f)') // => true
 * isPropertyTestSource('it("adds", f)') // => false
 * isPropertyTestSource('it("names it.effect.prop in a title", f)') // => false
 * ```
 *
 * @param source - Module source text.
 * @returns Whether the module's own code holds a property.
 * @category testing
 * @since 0.0.0
 */
export const isPropertyTestSource = codeReads(P.some([readsInline, readsRegistration, readsDerivation]));

const quotedRelativePath = /["'`]\.{1,2}\//;
const relativePath = /^\.{1,2}\//;
const relativeImport = /(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g;

const writtenRelativeImports = (source: string): ReadonlyArray<string> =>
  pipe(
    A.fromIterable(Str.matchAll(relativeImport)(source)),
    A.flatMap((match) => O.toArray(O.fromNullishOr(match[1])))
  );

const requestedRelativeImports = (source: string, parsed: ParseResult): ReadonlyArray<string> =>
  pipe(
    A.sort(importedModules(parsed), byStart),
    A.map((request) => Str.slice(request.start + 1, request.end - 1)(source)),
    A.filter((specifier) => relativePath.test(specifier))
  );

/**
 * List the relative module specifiers (`./` or `../`) a source imports or re-exports.
 *
 * **Details**
 *
 * An import that a string, a template or a comment only quotes is not listed, except in a source
 * that does not parse, which is read as written.
 *
 * **Example** (Read relative specifiers)
 *
 * ```ts
 * import { relativeImportSpecifiers } from "@beep/test-runner/PropertySelection"
 *
 * const source = 'import { a } from "./support/A.ts"\nimport * as S from "effect/Schema"\nexport * from "../b"'
 * console.log(relativeImportSpecifiers(source)) // ["./support/A.ts", "../b"]
 * ```
 *
 * @param source - Module source text.
 * @returns Relative specifiers in source order, duplicates removed.
 * @category testing
 * @since 0.0.0
 */
export const relativeImportSpecifiers = (source: string): ReadonlyArray<string> =>
  quotedRelativePath.test(source)
    ? A.dedupe(
        O.match(parseModule(source), {
          onNone: () => writtenRelativeImports(source),
          onSome: (parsed) => requestedRelativeImports(source, parsed),
        })
      )
    : [];

/**
 * Candidate file paths a relative specifier may name, relative to the importer's directory.
 *
 * **Details**
 *
 * The repository writes `.ts` specifiers for both `.ts` and `.tsx` sources, so a `.ts`
 * specifier also tries its `.tsx` twin; an extensionless specifier tries `.ts`, `.tsx`, and
 * an `index.ts` inside a directory.
 *
 * **Example** (Expand specifiers)
 *
 * ```ts
 * import { relativeImportCandidates } from "@beep/test-runner/PropertySelection"
 *
 * console.log(relativeImportCandidates("./A.ts")) // ["./A.ts", "./A.tsx"]
 * console.log(relativeImportCandidates("./A")) // ["./A", "./A.ts", "./A.tsx", "./A/index.ts"]
 * ```
 *
 * @param specifier - A relative module specifier.
 * @returns Candidate paths in resolution order.
 * @category testing
 * @since 0.0.0
 */
export const relativeImportCandidates = (specifier: string): ReadonlyArray<string> =>
  Str.endsWith(".ts")(specifier)
    ? [specifier, Str.replace(/\.ts$/, ".tsx")(specifier)]
    : /\.[cm]?[jt]sx?$/.test(specifier)
      ? [specifier]
      : [specifier, `${specifier}.ts`, `${specifier}.tsx`, `${specifier}/index.ts`];

type PropertyModuleGraph = {
  readonly entry: string;
  readonly readSource: (path: string) => O.Option<string>;
  readonly resolveCandidates: (importer: string, specifier: string) => ReadonlyArray<string>;
};

const reaches = (
  { readSource, resolveCandidates }: PropertyModuleGraph,
  entry: readonly [path: string, source: string],
  holds: (source: string) => boolean
): boolean => {
  const visited = MutableHashSet.empty<string>();
  const visit = ([path, source]: readonly [path: string, source: string]): boolean => {
    MutableHashSet.add(visited, path);
    return (
      holds(source) ||
      A.some(relativeImportSpecifiers(source), (specifier) =>
        pipe(
          A.findFirst(resolveCandidates(path, specifier), (candidate) =>
            pipe(
              readSource(candidate),
              O.map((text) => [candidate, text] as const)
            )
          ),
          O.filter(([candidate]) => !MutableHashSet.has(visited, candidate)),
          O.exists(visit)
        )
      )
    );
  };
  return visit(entry);
};

const drawsOrRegisters = codeReads(P.some([readsInline, readsRegistration]));

/**
 * Report whether a test file holds a property, itself or through its local support modules.
 *
 * **Details**
 *
 * The entry counts when {@link isPropertyTestSource} accepts its own code. It also counts when a
 * module it reaches through relative imports runs a property inline or registers one with
 * `.prop`: a file that only calls `describePropertyFloor(...)` from `./propertyFloor.ts` is a
 * property file, whatever name the helper has. A support module that only derives an arbitrary
 * does not make its importer one. An entry that cannot be read is no test file.
 *
 * **Example** (A law registered by a support module)
 *
 * ```ts
 * import { isPropertyTestFile } from "@beep/test-runner/PropertySelection"
 * import * as O from "effect/Option"
 *
 * const files: Record<string, string> = {
 *   "/t/a.test.ts": 'import { floor } from "./floor.ts"\nfloor("a")',
 *   "/t/floor.ts": 'export const floor = (name: string) => it.effect.prop(name, [arb], f)',
 * }
 * const read = (path: string) => O.fromNullishOr(files[path])
 * const resolve = (_importer: string, specifier: string) => [`/t/${specifier.slice(2)}`]
 * console.log(isPropertyTestFile({ entry: "/t/a.test.ts", readSource: read, resolveCandidates: resolve })) // true
 * ```
 *
 * @param graph - The entry test file path, a read that returns a module's source (none when it
 *   cannot be read), and a resolver from an importer path and relative specifier to candidate paths.
 * @returns Whether the deep sweep runs the file.
 * @category testing
 * @since 0.0.0
 */
export const isPropertyTestFile = (graph: PropertyModuleGraph): boolean =>
  O.exists(
    graph.readSource(graph.entry),
    (source) => isPropertyTestSource(source) || reaches(graph, [graph.entry, source], drawsOrRegisters)
  );

/**
 * Report whether a module graph can run a property outside a `.prop` registration.
 *
 * **Details**
 *
 * Walks the entry and every module it reaches through relative imports (transitively, each
 * module once) and applies {@link runsPropertiesInline} to each. An unreadable entry counts as
 * inline, so a file the selector cannot read keeps every test. A relative import none of whose
 * candidates can be read is ignored: the test file could not load it either. Package imports
 * (`@beep/*`, `effect/*`) are not followed; the only shared package helper that runs a
 * property inside a plain test, `assertSchemaArbitraryDecodesToSelf`, is matched by name.
 *
 * **Example** (Detect an inline helper one import away)
 *
 * ```ts
 * import { moduleGraphRunsPropertiesInline } from "@beep/test-runner/PropertySelection"
 * import * as O from "effect/Option"
 *
 * const files: Record<string, string> = {
 *   "/t/a.test.ts": 'import { law } from "./law.ts"\nit.effect("a", () => law)',
 *   "/t/law.ts": "export const law = Arbitrary.checkEffect(arb, f, fcRuns(5))",
 * }
 * const read = (path: string) => O.fromNullishOr(files[path])
 * const resolve = (_importer: string, specifier: string) => [`/t/${specifier.slice(2)}`]
 * console.log(moduleGraphRunsPropertiesInline({ entry: "/t/a.test.ts", readSource: read, resolveCandidates: resolve })) // true
 * ```
 *
 * @param graph - The entry test file path, a read that returns a module's source (none when it
 *   cannot be read), and a resolver from an importer path and relative specifier to candidate paths.
 * @returns Whether any module in the relative import graph runs a property inline.
 * @category testing
 * @since 0.0.0
 */
export const moduleGraphRunsPropertiesInline = (graph: PropertyModuleGraph): boolean =>
  O.match(graph.readSource(graph.entry), {
    onNone: () => true,
    onSome: (source) => reaches(graph, [graph.entry, source], runsPropertiesInline),
  });

const plainRegistration =
  /^\s*(?:it|test)(?:\.(?:effect|live|scoped|scopedLive|concurrent|sequential|fails|skip|only|todo)|\.(?:skipIf|runIf|each|for)\([^()]*\))*\(/;

/**
 * Report whether a source line is positively a plain (non-property) test registration.
 *
 * **Details**
 *
 * Plain means `it` or `test`, followed only by the modifiers `effect`, `live`, `scoped`,
 * `scopedLive`, `concurrent`, `sequential`, `fails`, `skip`, `only`, `todo`, or a
 * parenthesis-free `skipIf(...)`, `runIf(...)`, `each(...)`, `for(...)`, and then `(`. A line
 * that mentions `.prop` anywhere is never plain, and so is every other shape: a custom wrapper,
 * a renamed `it` (`layerIt.effect(`), or a continuation line.
 *
 * **Example** (Classify registration lines)
 *
 * ```ts
 * import { isPlainRegistrationLine } from "@beep/test-runner/PropertySelection"
 *
 * console.log(isPlainRegistrationLine('  it.effect("decodes", () =>')) // true
 * console.log(isPlainRegistrationLine('  it.effect.skipIf(isWindows)("spawns", () =>')) // true
 * console.log(isPlainRegistrationLine('  it.effect.prop("law", [arb], (input) =>')) // false
 * console.log(isPlainRegistrationLine('  layerIt.effect("x", () =>')) // false
 * ```
 *
 * @param line - One source line.
 * @returns Whether the line is a recognised plain registration.
 * @category testing
 * @since 0.0.0
 */
export const isPlainRegistrationLine = (line: string): boolean =>
  plainRegistration.test(line) && !propertyRegistration.test(line);

/**
 * List the 1-based line numbers of a source that are plain test registrations.
 *
 * **Example** (Find plain registration lines)
 *
 * ```ts
 * import { plainRegistrationLines } from "@beep/test-runner/PropertySelection"
 *
 * const source = 'it("a", () => {})\nit.prop("b", [arb], f)\ntest.each([1, 2])("c %d", f)'
 * console.log(plainRegistrationLines(source)) // [1, 3]
 * ```
 *
 * @param source - Test file source text.
 * @returns Ascending 1-based line numbers whose line is a plain registration.
 * @category testing
 * @since 0.0.0
 */
export const plainRegistrationLines = (source: string): ReadonlyArray<number> =>
  pipe(
    source,
    Str.split(/\r?\n/),
    A.flatMap((line, index) => (isPlainRegistrationLine(line) ? [index + 1] : []))
  );
