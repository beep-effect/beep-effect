/**
 * Finds the places that name a version and compares each with its one source.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { VersionSyncError } from "./VersionSync.errors.ts";

const $I = $RepoCliId.create("commands/VersionSync/VersionSync.places");

/**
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
 * **Details**
 *
 * `required` is a file that must exist and name the version. `writable` tells whether the found text can be replaced.
 *
 * @category models
 * @since 0.0.0
 */
export interface PlaceRule {
  readonly expected: (found: string, match: RegExpMatchArray, before: string) => string;
  readonly files: RegExp;
  readonly pattern: RegExp;
  readonly required?: string;
  readonly what: string;
  readonly writable: (found: string) => boolean;
}

/**
 * **Example** (Describe a file)
 *
 * ```ts
 * import { SourceText } from "@beep/repo-cli/commands/VersionSync/VersionSync.places"
 *
 * const source = SourceText.make({ file: ".nvmrc", text: "26.4.0" })
 * console.log(source.file) // ".nvmrc"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const SourceText = S.Struct({ file: S.String, text: S.String }).pipe(
  $I.annoteSchema("SourceText", { description: "A repository file and its text." })
);

/**
 * @category models
 * @since 0.0.0
 */
export type SourceText = typeof SourceText.Type;

const COMMENTS = [
  { files: /\.jsonc?$/u, pattern: /"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//gu, comment: Str.startsWith("/") },
  { files: /\.ya?ml$/u, pattern: /(?<=^|[ \t])#.*$/gmu, comment: Str.startsWith("#") },
];

const commentsIn = ({ file, text }: SourceText) => {
  const styles = A.filter(COMMENTS, ({ files }) => files.test(file));
  return A.flatMap(styles, ({ comment, pattern }) => {
    const parts = A.filter(A.fromIterable(Str.matchAll(pattern)(text)), ([part]) => comment(part));
    return A.getSomes(
      A.map(parts, ({ index, 0: part }) =>
        O.map(O.fromUndefinedOr(index), (start) => ({ start, end: start + part.length }))
      )
    );
  });
};

const lineAt = (text: string, offset: number): number => A.length(Str.split("\n")(Str.slice(0, offset)(text)));

const placesIn = (source: SourceText, rule: PlaceRule): ReadonlyArray<Drift> => {
  const { file, text } = source;
  const comments = commentsIn(source);
  const placeOf = (match: RegExpMatchArray) =>
    O.gen(function* () {
      const found = yield* A.last(match);
      const index = yield* O.fromUndefinedOr(match.index);
      const offset = yield* Str.lastIndexOf(found)(match[0]);
      const start = index + offset;
      return Drift.make({
        file,
        line: lineAt(text, start),
        start,
        what: rule.what,
        found,
        expected: rule.expected(found, match, Str.slice(0, start)(text)),
        writable: rule.writable(found),
      });
    });
  return A.filter(
    A.getSomes(A.map(A.fromIterable(Str.matchAll(rule.pattern)(text)), placeOf)),
    (place) => !A.some(comments, ({ start, end }) => start <= place.start && place.start < end)
  );
};

const absent = (what: string, file: string): Drift =>
  Drift.make({ file, line: 1, start: 0, what, found: "nothing", expected: "a version", writable: false });

/**
 * Compare every place the rules find with its source.
 *
 * **Example** (Find a stale package manager)
 *
 * ```ts
 * import { compareVersions } from "@beep/repo-cli/commands/VersionSync/VersionSync.places"
 *
 * const { drifts } = compareVersions({
 *   sources: [{ file: "package.json", text: '{ "packageManager": "bun@1.0.0" }' }],
 *   rules: [
 *     {
 *       files: /^package\.json$/u,
 *       what: "bun",
 *       pattern: /"bun@([^"]+)/gu,
 *       expected: () => "1.0.1",
 *       writable: () => true
 *     }
 *   ]
 * })
 *
 * console.log(drifts[0]?.found) // "1.0.0"
 * ```
 *
 * @param input - The files that may name a version, and the places to look for.
 * @returns How many places were read, and those that differ.
 * @category use-cases
 * @since 0.0.0
 */
export const compareVersions = ({
  sources,
  rules,
}: {
  readonly sources: ReadonlyArray<SourceText>;
  readonly rules: ReadonlyArray<PlaceRule>;
}) => {
  const places = A.flatMap(rules, (rule) => {
    const matching = A.filter(sources, ({ file }) => rule.files.test(file));
    const found = A.flatMap(matching, (source) => placesIn(source, rule));
    const { required, what } = rule;
    return required === undefined || A.some(found, ({ file }) => file === required)
      ? found
      : A.append(found, absent(what, required));
  });
  return { checked: A.length(places), drifts: A.filter(places, ({ found, expected }) => found !== expected) };
};

const latestFirst = Order.mapInput(Order.flip(Order.Number), ({ start }: Drift) => start);

/**
 * Put the expected version in every drifted place of one file.
 *
 * **Details**
 *
 * Fails when a place no longer holds what was found there, so a wrong offset never damages a file.
 *
 * **Example** (Rewrite one place)
 *
 * ```ts import.meta.vitest name="Rewrite one place"
 * import { Drift, rewrite } from "@beep/repo-cli/commands/VersionSync/VersionSync.places"
 * import * as Effect from "effect/Effect"
 *
 * const drift = Drift.make({
 *   file: ".nvmrc", line: 1, start: 0, what: "node", found: "1", expected: "2", writable: true
 * })
 * Effect.runSync(rewrite({ file: ".nvmrc", text: "1\n", drifts: [drift] })) // => "2\n"
 * ```
 *
 * @param input - The file, its text, and the places to rewrite.
 * @returns The text with every place rewritten.
 * @category use-cases
 * @since 0.0.0
 */
export const rewrite = Effect.fn("VersionSync.rewrite")(function* ({
  file,
  text,
  drifts,
}: SourceText & { readonly drifts: ReadonlyArray<Drift> }) {
  if (!A.every(drifts, ({ found, start }) => Str.slice(start, start + found.length)(text) === found)) {
    return yield* VersionSyncError.make({ file, message: `${file} changed while it was checked` });
  }
  return A.reduce(
    A.sort(drifts, latestFirst),
    text,
    (current, { start, found, expected }) =>
      `${Str.slice(0, start)(current)}${expected}${Str.slice(start + found.length)(current)}`
  );
});
