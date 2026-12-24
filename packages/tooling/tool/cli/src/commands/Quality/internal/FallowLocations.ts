/**
 * Where the findings of a raw Fallow report are: the lines a failed Fallow
 * lane prints, since its envelope only counts findings by rule.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import { dual, flow, pipe } from "effect/Function";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { FallowFeatureFamily } from "./FallowEnvelope.schema.ts";
import type { FallowFeature } from "./FallowEnvelope.schema.ts";

const $I = $RepoCliId.create("commands/Quality/internal/FallowLocations");

/**
 * The most finding locations one failed Fallow lane prints.
 *
 * **Example** (Read the cap)
 *
 * ```ts import.meta.vitest name="Read the cap"
 * import { FALLOW_LOCATIONS_MAX } from "@beep/repo-cli/test/Quality"
 *
 * FALLOW_LOCATIONS_MAX // => 20
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const FALLOW_LOCATIONS_MAX = 20;

const FallowPlace = S.Struct({
  path: S.optionalKey(S.String),
  file: S.optionalKey(S.String),
  line: S.optionalKey(S.Finite),
  start_line: S.optionalKey(S.Finite),
}).pipe($I.annoteSchema("FallowPlace", { description: "One source position of a raw Fallow finding." }));

type FallowPlace = typeof FallowPlace.Type;

const FallowPlaces = FallowPlace.pipe(S.Array, S.optionalKey);

const FallowLocatedFinding = S.Struct({
  ...FallowPlace.fields,
  name: S.optionalKey(S.String),
  export_name: S.optionalKey(S.String),
  member_name: S.optionalKey(S.String),
  package_name: S.optionalKey(S.String),
  specifier: S.optionalKey(S.String),
  cognitive: S.optionalKey(S.Finite),
  cyclomatic: S.optionalKey(S.Finite),
  introduced: S.optionalKey(S.Boolean),
  locations: FallowPlaces,
  imported_from: FallowPlaces,
  edges: FallowPlaces,
  instances: FallowPlaces,
}).pipe(
  $I.annoteSchema("FallowLocatedFinding", {
    description: "The position, subject and score fields raw Fallow findings of every rule share.",
  })
);

type FallowLocatedFinding = typeof FallowLocatedFinding.Type;

const decodeRecord = S.decodeUnknownOption(S.Record(S.String, S.Unknown));
const decodeItems = S.decodeUnknownOption(S.Array(S.Unknown));
const decodeFinding = S.decodeUnknownOption(FallowLocatedFinding);

type RuleFinding = { readonly rule: string; readonly finding: FallowLocatedFinding };

const NOT_FINDINGS: ReadonlyArray<string> = ["workspace_diagnostics", "next_steps"];

const ruleName: (key: string) => string = Str.replaceAll("_", "-");

const findingsAt = (rule: string, items: unknown): ReadonlyArray<RuleFinding> =>
  pipe(
    decodeItems(items),
    O.map(
      flow(
        A.map((item) => decodeFinding(item)),
        A.getSomes
      )
    ),
    O.getOrElse(A.empty<FallowLocatedFinding>),
    A.map((finding) => ({ rule, finding }))
  );

const propertyOf = (document: unknown, key: string): unknown =>
  pipe(decodeRecord(document), O.flatMap(R.get(key)), O.getOrUndefined);

const everyRule = (document: unknown): ReadonlyArray<RuleFinding> =>
  pipe(
    decodeRecord(document),
    O.map(R.toEntries),
    O.getOrElse(A.empty<[string, unknown]>),
    A.filter(([key]) => !A.contains(NOT_FINDINGS, key)),
    A.flatMap(([key, items]) => findingsAt(ruleName(key), items))
  );

/**
 * Whether any file is under a `src` directory, so that a clone between the
 * files blocks an audit.
 *
 * **Example** (A clone between two tests)
 *
 * ```ts import.meta.vitest name="A clone between two tests"
 * import { filesTouchSource } from "@beep/repo-cli/test/Quality"
 *
 * filesTouchSource(["packages/a/test/a.test.ts", "packages/a/test/b.test.ts"]) // => false
 * ```
 *
 * @param files - Paths with either separator.
 * @returns Whether any of them is a source file.
 * @category predicates
 * @since 0.0.0
 */
export const filesTouchSource: (files: ReadonlyArray<string>) => boolean = A.some(
  flow(Str.replaceAll("\\", "/"), Str.includes("/src/"))
);

const blockingClone = ({ finding }: RuleFinding): boolean =>
  filesTouchSource(A.map(finding.instances ?? A.empty<FallowPlace>(), ({ file = "" }) => file));

const blockingClones = (document: unknown, inheritedClones: ReadonlyArray<number>): ReadonlyArray<RuleFinding> =>
  pipe(
    decodeItems(propertyOf(propertyOf(document, "duplication"), "clone_groups")),
    O.getOrElse(A.empty<unknown>),
    A.filter((_, position) => !A.contains(inheritedClones, position)),
    (groups) => A.filter(findingsAt("duplication", groups), blockingClone)
  );

const auditFindings = (document: unknown, inheritedClones: ReadonlyArray<number>): ReadonlyArray<RuleFinding> =>
  A.filter(
    [
      ...findingsAt("complexity", propertyOf(propertyOf(document, "complexity"), "findings")),
      ...everyRule(propertyOf(document, "dead_code")),
      ...blockingClones(document, inheritedClones),
    ],
    ({ finding }) => finding.introduced !== false
  );

const findingsOf = (
  feature: FallowFeature,
  document: unknown,
  inheritedClones: ReadonlyArray<number>
): ReadonlyArray<RuleFinding> =>
  FallowFeatureFamily.match(feature, {
    audit: () => auditFindings(document, inheritedClones),
    "dead-code": () => everyRule(document),
    health: () => findingsAt("complexity", propertyOf(document, "findings")),
    boundaries: A.empty<RuleFinding>,
    flags: A.empty<RuleFinding>,
    security: A.empty<RuleFinding>,
    "fix-preview": A.empty<RuleFinding>,
  });

const placeText = (place: FallowPlace): O.Option<string> =>
  O.map(O.fromUndefinedOr(place.path ?? place.file), (file) =>
    O.match(O.fromUndefinedOr(place.line ?? place.start_line), {
      onNone: () => file,
      onSome: (line) => `${file}:${line}`,
    })
  );

const placesOf = (finding: FallowLocatedFinding): ReadonlyArray<string> =>
  A.getSomes(
    A.map(
      [
        finding,
        ...(finding.locations ?? []),
        ...(finding.imported_from ?? []),
        ...(finding.edges ?? []),
        ...(finding.instances ?? []),
      ],
      placeText
    )
  );

const subjectOf = (finding: FallowLocatedFinding): O.Option<string> =>
  O.fromUndefinedOr(
    finding.name ?? finding.export_name ?? finding.member_name ?? finding.package_name ?? finding.specifier
  );

const scoreOf = ({ cognitive, cyclomatic }: FallowLocatedFinding): O.Option<string> =>
  O.map(
    O.all([O.fromUndefinedOr(cognitive), O.fromUndefinedOr(cyclomatic)]),
    ([cognitiveScore, cyclomaticScore]) => `(cognitive ${cognitiveScore}, cyclomatic ${cyclomaticScore})`
  );

const withoutControls: (text: string) => string = Str.replaceAll(/[\p{Cc}\p{Zl}\p{Zp}]/gu, "[control]");

const locationLine = ({ rule, finding }: RuleFinding): O.Option<string> =>
  pipe(
    placesOf(finding),
    O.liftPredicate(A.isReadonlyArrayNonEmpty),
    O.map((places) =>
      withoutControls(
        A.join(
          [`  - ${A.join(places, ", ")} ${rule}`, ...O.toArray(subjectOf(finding)), ...O.toArray(scoreOf(finding))],
          " "
        )
      )
    )
  );

/**
 * One line for each finding of a raw Fallow report that can block its lane:
 * where it is, its rule, and the function, export or package it is about.
 *
 * **Details**
 *
 * An audit's inherited findings, its clones between tests and the clones it
 * accepts as codemod renames are left out, because they do not block. Past
 * {@link FALLOW_LOCATIONS_MAX} lines, a last line counts the rest. A feature
 * that never blocks has no line.
 *
 * **Example** (Locate a complexity finding)
 *
 * ```ts import.meta.vitest name="Locate a complexity finding"
 * import { fallowFindingLocations } from "@beep/repo-cli/test/Quality"
 *
 * const document = { findings: [{ path: "src/a.ts", line: 3, name: "run", cognitive: 14, cyclomatic: 9 }] }
 * const lines = fallowFindingLocations(document, "health", [])
 * lines // => ["  - src/a.ts:3 complexity run (cognitive 14, cyclomatic 9)"]
 * ```
 *
 * @param document - The raw report, decoded from JSON.
 * @param feature - The Fallow feature that printed the report.
 * @param inheritedClones - Positions in the report's clone groups the audit accepts as codemod renames.
 * @returns The located findings, in report order.
 * @category utilities
 * @since 0.0.0
 */
export const fallowFindingLocations: {
  (feature: FallowFeature, inheritedClones: ReadonlyArray<number>): (document: unknown) => ReadonlyArray<string>;
  (document: unknown, feature: FallowFeature, inheritedClones: ReadonlyArray<number>): ReadonlyArray<string>;
} = dual(3, (document: unknown, feature: FallowFeature, inheritedClones: ReadonlyArray<number>) => {
  const lines = A.getSomes(A.map(findingsOf(feature, document, inheritedClones), locationLine));
  const more = lines.length - FALLOW_LOCATIONS_MAX;
  return more > 0 ? A.append(A.take(lines, FALLOW_LOCATIONS_MAX), `  - and ${more} more`) : lines;
});
