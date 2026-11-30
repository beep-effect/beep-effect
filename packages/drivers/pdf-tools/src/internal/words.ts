/**
 * Private parser for `pdftotext -bbox-layout` XHTML: page → flow → block →
 * line → word, each with `xMin`/`yMin`/`xMax`/`yMax` in points from the
 * page's top-left corner.
 *
 * @internal
 */

import { A, O, Str } from "@beep/utils";
import * as Effect from "effect/Effect";
import * as Xml from "effect/encoding/Xml";
import { pipe } from "effect/Function";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Stream from "effect/Stream";
import { PdfToolsError } from "../PdfTools.errors.ts";
import { PdfRect, TextBlock } from "../PdfTools.models.ts";

const parseError = (message: string): PdfToolsError => PdfToolsError.make({ reason: "parse", message });

const XML_INVALID_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

const withValidXmlCharacters = Str.replace(XML_INVALID_CHARACTERS, "\uFFFD");

const childElements = (element: Xml.Element): ReadonlyArray<Xml.Element> =>
  A.flatMap(element.children, (child) => (P.isString(child) ? [] : [child]));

const descendantsNamed = (element: Xml.Element, name: string): ReadonlyArray<Xml.Element> =>
  A.flatMap(childElements(element), (child) => (child.name === name ? [child] : descendantsNamed(child, name)));

const textOf = (element: Xml.Element): string =>
  A.join(
    A.map(element.children, (child) => (P.isString(child) ? child : textOf(child))),
    ""
  );

const coordinate = (block: Xml.Element, name: string): Effect.Effect<number, PdfToolsError> =>
  pipe(
    R.get(block.attributes, name),
    O.map(Number),
    O.filter(Number.isFinite),
    Effect.fromOption(() => parseError(`A pdftotext block has no numeric ${name}.`))
  );

const lineText = (line: Xml.Element): string => A.join(A.map(descendantsNamed(line, "word"), textOf), " ");

const blockOf = Effect.fnUntraced(function* (block: Xml.Element) {
  const text = pipe(descendantsNamed(block, "line"), A.map(lineText), A.filter(Str.isNonEmpty), A.join("\n"));
  return TextBlock.make({
    text,
    rect: PdfRect.make({
      xMin: yield* coordinate(block, "xMin"),
      yMin: yield* coordinate(block, "yMin"),
      xMax: yield* coordinate(block, "xMax"),
      yMax: yield* coordinate(block, "yMax"),
    }),
  });
});

/**
 * Parse the first page of `pdftotext -bbox-layout` output into text blocks,
 * in document order; blocks without words are dropped.
 *
 * @internal
 */
export const parseBboxLayout = Effect.fnUntraced(function* (xhtml: string) {
  const page = yield* Stream.make(withValidXmlCharacters(xhtml)).pipe(
    Stream.pipeThroughChannel(Xml.decodeString()),
    Stream.pipeThroughChannel(
      Xml.elements(["html", "body", "doc", "page"], { maxElementSize: Math.max(1, Str.length(xhtml)) })
    ),
    Stream.runHead,
    Effect.mapError((cause) =>
      PdfToolsError.fromUnknown("parse", "Could not parse the pdftotext -bbox-layout output.", cause)
    ),
    Effect.flatMap(Effect.fromOption(() => parseError("pdftotext -bbox-layout output has no page.")))
  );
  const blocks = yield* Effect.forEach(descendantsNamed(page, "block"), blockOf, { concurrency: 1 });
  return A.filter(blocks, (block) => Str.isNonEmpty(block.text));
});
