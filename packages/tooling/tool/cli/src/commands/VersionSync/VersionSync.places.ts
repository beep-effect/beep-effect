/**
 * Finds the places that name a version and compares each with its one source.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const $I = $RepoCliId.create("commands/VersionSync/VersionSync.places");

/**
 * One place whose version differs from its source.
 *
 * **Example** (Describe a stale Node version)
 *
 * ```ts
 * import { Drift } from "@beep/repo-cli/commands/VersionSync/VersionSync.places"
 *
 * const drift = Drift.make({
 *   file: ".nvmrc", line: 1, start: 0, what: "node", found: "1", expected: "2", writable: true
 * })
 * console.log(drift.expected) // "2"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class Drift extends S.Class<Drift, { readonly brand: unique symbol }>($I`Drift`)(
  {
    file: S.String,
    line: S.Finite,
    start: S.Finite,
    what: S.String,
    found: S.String,
    expected: S.String,
    writable: S.Boolean,
  },
  $I.annote("Drift", { description: "One place whose version differs from its source." })
) {}

/**
 * Which files name a version, how to find it there, and what it has to be.
 *
 * @category models
 * @since 0.0.0
 */
export interface PlaceRule {
  readonly expected: (found: string, match: RegExpMatchArray, before: string) => string;
  readonly files: RegExp;
  readonly pattern: RegExp;
  readonly required?: boolean;
  readonly what: string;
  readonly writable?: boolean;
}

/**
 * A repository file and its text.
 *
 * @category models
 * @since 0.0.0
 */
export interface SourceText {
  readonly file: string;
  readonly text: string;
}

const blank = Str.replace(/[^\n]/gu, " ");

const withoutComments = ({ file, text }: SourceText): string => {
  if (/\.jsonc?$/u.test(file)) {
    return text.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//gu, (part) =>
      Str.startsWith("/")(part) ? blank(part) : part
    );
  }
  return /\.ya?ml$/u.test(file) ? text.replace(/(?<=^|[ \t])#.*$/gmu, blank) : text;
};

const lineAt = (text: string, offset: number): number => A.length(Str.split("\n")(Str.slice(0, offset)(text)));

const placesIn = (source: SourceText, rule: PlaceRule): ReadonlyArray<Drift> => {
  const text = withoutComments(source);
  return A.map(A.fromIterable(Str.matchAll(rule.pattern)(text)), (match) => {
    const found = O.getOrElse(A.last(match), () => "");
    const start = match.index + match[0].lastIndexOf(found);
    return Drift.make({
      file: source.file,
      line: lineAt(text, start),
      start,
      what: rule.what,
      found,
      expected: rule.expected(found, match, Str.slice(0, start)(text)),
      writable: rule.writable ?? true,
    });
  });
};

const absent = (rule: PlaceRule): Drift =>
  Drift.make({
    file: rule.files.source.replace(/[\\^$]/gu, ""),
    line: 1,
    start: 0,
    what: rule.what,
    found: "nothing",
    expected: "a version",
    writable: false,
  });

/**
 * Compare every place the rules find with its source.
 *
 * **Example** (Find a stale package manager)
 *
 * ```ts
 * import { compareVersions } from "@beep/repo-cli/commands/VersionSync/VersionSync.places"
 *
 * const { drifts } = compareVersions(
 *   [{ file: "package.json", text: '{ "packageManager": "bun@1.0.0" }' }],
 *   [{ files: /^package\.json$/u, what: "bun", pattern: /"bun@([^"]+)/gu, expected: () => "1.0.1" }]
 * )
 *
 * console.log(drifts[0]?.found) // "1.0.0"
 * ```
 *
 * @param sources - The files that may name a version.
 * @param rules - The places to look for.
 * @returns How many places were read, and those that differ.
 * @category use-cases
 * @since 0.0.0
 */
export const compareVersions = (sources: ReadonlyArray<SourceText>, rules: ReadonlyArray<PlaceRule>) => {
  const perRule = A.map(rules, (rule) => {
    const places = A.flatMap(
      A.filter(sources, ({ file }) => rule.files.test(file)),
      (source) => placesIn(source, rule)
    );
    return rule.required === true && A.isReadonlyArrayEmpty(places) ? [absent(rule)] : places;
  });
  const places = A.flatten(perRule);
  return { checked: A.length(places), drifts: A.filter(places, ({ found, expected }) => found !== expected) };
};

const latestFirst = Order.mapInput(Order.flip(Order.Number), ({ start }: Drift) => start);

/**
 * Put the expected version in every drifted place of one file.
 *
 * **Example** (Rewrite one place)
 *
 * ```ts
 * import { Drift, rewrite } from "@beep/repo-cli/commands/VersionSync/VersionSync.places"
 *
 * const drift = Drift.make({
 *   file: ".nvmrc", line: 1, start: 0, what: "node", found: "1", expected: "2", writable: true
 * })
 * console.log(rewrite("1\n", [drift])) // "2\n"
 * ```
 *
 * @param text - The file's text the drifts were found in.
 * @param drifts - The places to rewrite.
 * @returns The text with every place rewritten.
 * @category use-cases
 * @since 0.0.0
 */
export const rewrite = (text: string, drifts: ReadonlyArray<Drift>): string =>
  A.reduce(
    A.sort(drifts, latestFirst),
    text,
    (current, { start, found, expected }) =>
      `${Str.slice(0, start)(current)}${expected}${Str.slice(start + found.length)(current)}`
  );
