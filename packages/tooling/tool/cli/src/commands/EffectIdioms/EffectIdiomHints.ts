/**
 * The effect idiom hint core: a pure scan of one parsed TypeScript file for
 * declarations whose name says they hand-roll what an installed Effect module
 * ships.
 *
 * **Details**
 *
 * A declaration is a function declaration, a `const` whose initializer is a
 * function or a call that takes one, a class, or a method. A tell is skipped
 * in a file that imports any of its `quietWhen` modules, and a file that does
 * not parse cleanly gets no hint.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import { dual } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as Str from "effect/String";
import { Visitor } from "oxc-parser";
import { idiomLineAt, idiomLineStarts, idiomWrittenCover, isIdiomHintPath } from "../IdiomHook/IdiomSource.ts";
import { EFFECT_IDIOM_TELLS, EffectIdiomHint } from "./EffectIdiomHints.model.ts";
import type { Argument, Expression, ParseResult } from "oxc-parser";
import type { IdiomScanSource } from "../IdiomHook/IdiomHook.model.ts";

const UNMEASURED_PATH =
  /(?:^|\/)(?:node_modules|dist|build|out|\.next|generated|__generated__|fixtures?|__fixtures__|spec|e2e|vendor|\.repos)\/|\.(?:bench|stories)\.tsx?$|\.generated\.|\.mts$|\.cts$/;

/**
 * The longest source text, in characters, the effect idiom scanner reads: the
 * cap the tell measurement sampled under.
 *
 * **Example** (Read the source cap)
 *
 * ```ts import.meta.vitest name="Read the effect idiom source cap"
 * import { EFFECT_IDIOM_SOURCE_LIMIT } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * EFFECT_IDIOM_SOURCE_LIMIT // => 400000
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const EFFECT_IDIOM_SOURCE_LIMIT = 400_000;

/**
 * Whether the effect idiom scanner reads a path: a `.ts` or `.tsx` source
 * that {@link isIdiomHintPath} accepts and that lies in the population the
 * tells were measured on, so not build output, generated code, fixtures,
 * stories, benchmarks, end-to-end specs or vendored and reference trees.
 *
 * **Example** (Skip a story)
 *
 * ```ts import.meta.vitest name="Skip a story"
 * import { isEffectIdiomHintPath } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * isEffectIdiomHintPath("src/Layout.ts") // => true
 * isEffectIdiomHintPath("src/Layout.stories.tsx") // => false
 * ```
 *
 * @param file - The edited file's path.
 * @returns `true` when the scanner reads the file.
 * @category predicates
 * @since 0.0.0
 */
export const isEffectIdiomHintPath = (file: string): boolean => isIdiomHintPath(file) && !UNMEASURED_PATH.test(file);

type Declared = {
  readonly name: string;
  readonly start: number;
  readonly end: number;
};

const byLine: Order.Order<EffectIdiomHint> = Order.mapInput(Order.Number, (hint: EffectIdiomHint) => hint.line);

const isFunctionLike = (expression: Expression | Argument | null): boolean =>
  P.isNotNull(expression) &&
  (expression.type === "ArrowFunctionExpression" ||
    expression.type === "FunctionExpression" ||
    (expression.type === "CallExpression" &&
      (isFunctionLike(expression.callee) || A.some(expression.arguments, isFunctionLike))));

const declarationsOf = (parsed: ParseResult): ReadonlyArray<Declared> => {
  const declared: Array<Declared> = [];
  const declare = (name: string, node: { readonly start: number; readonly end: number }) => {
    declared.push({ name, start: node.start, end: node.end });
  };
  new Visitor({
    FunctionDeclaration: (node) => {
      if (P.isNotNull(node.id)) {
        declare(node.id.name, node);
      }
    },
    VariableDeclarator: (node) => {
      if (node.id.type === "Identifier" && isFunctionLike(node.init)) {
        declare(node.id.name, node);
      }
    },
    ClassDeclaration: (node) => {
      if (P.isNotNull(node.id)) {
        declare(node.id.name, node);
      }
    },
    MethodDefinition: (node) => {
      if (node.kind === "method" && node.key.type === "Identifier") {
        declare(node.key.name, node);
      }
    },
  }).visit(parsed.program);
  return declared;
};

const importedModules = (parsed: ParseResult): HashSet.HashSet<string> =>
  HashSet.fromIterable(
    A.flatMap(parsed.program.body, (statement) =>
      statement.type === "ImportDeclaration" ? A.of(statement.source.value) : A.empty<string>()
    )
  );

/**
 * Compute the effect idiom hints of one parsed TypeScript file.
 *
 * **Details**
 *
 * Returns no hints for a path {@link isEffectIdiomHintPath} rejects, a text
 * longer than {@link EFFECT_IDIOM_SOURCE_LIMIT} or a file that does not parse
 * cleanly. For an `Edit`, a declaration is hinted only when it
 * lies inside the written fragment (see {@link idiomWrittenCover}). A declaration
 * takes the first tell its name matches. Hints are sorted by line.
 *
 * **Example** (Hint a hand-rolled clamp)
 *
 * ```ts import.meta.vitest name="Hint a hand-rolled clamp"
 * import { IdiomScanSource, parseIdiomSource } from "@beep/repo-cli/commands/IdiomHook"
 * import { effectIdiomHintsOfParse } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as A from "effect/Array"
 * import * as O from "effect/Option"
 *
 * const text = "export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))\n"
 * const source = IdiomScanSource.make({ file: "src/Layout.ts", text, written: O.none() })
 * const hints = effectIdiomHintsOfParse(source, parseIdiomSource(source.file, text))
 * A.map(hints, (hint) => hint.module) // => ["effect/Number"]
 * ```
 *
 * @param source - The edited file, its text and its written fragments.
 * @param parsed - The file's `oxc-parser` result.
 * @returns The hints, sorted by line.
 * @category use-cases
 * @since 0.0.0
 */
export const effectIdiomHintsOfParse: {
  (parsed: ParseResult): (source: IdiomScanSource) => ReadonlyArray<EffectIdiomHint>;
  (source: IdiomScanSource, parsed: ParseResult): ReadonlyArray<EffectIdiomHint>;
} = dual(2, (source: IdiomScanSource, parsed: ParseResult): ReadonlyArray<EffectIdiomHint> => {
  if (
    !isEffectIdiomHintPath(source.file) ||
    Str.length(source.text) > EFFECT_IDIOM_SOURCE_LIMIT ||
    A.isReadonlyArrayNonEmpty(parsed.errors)
  ) {
    return A.empty();
  }
  const imported = importedModules(parsed);
  const live = A.filter(
    EFFECT_IDIOM_TELLS,
    (tell) => !A.some(tell.quietWhen, (module) => HashSet.has(imported, module))
  );
  if (!A.isReadonlyArrayNonEmpty(live)) {
    return A.empty();
  }
  const starts = idiomLineStarts(source.text);
  const hints = A.getSomes(
    A.map(A.filter(declarationsOf(parsed), idiomWrittenCover(source)), (declaration) =>
      O.map(
        A.findFirst(live, (tell) => tell.namePattern.test(declaration.name)),
        (tell) =>
          EffectIdiomHint.make({
            line: idiomLineAt(starts, declaration.start),
            name: declaration.name,
            tell: tell.id,
            module: tell.module,
            exports: tell.exports,
          })
      )
    )
  );
  return A.sort(hints, byLine);
});
