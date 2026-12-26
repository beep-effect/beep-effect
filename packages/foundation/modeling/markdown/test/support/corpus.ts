/**
 * Test data loaders for the vendored CommonMark and GFM conformance corpora.
 *
 * The corpora live under `data/conformance/` (see the VENDORED.md beside each
 * one). Vite's glob import inlines their raw text at transform time, so
 * loading them needs no filesystem.
 *
 * - `commonmark/spec.json`: one entry per embedded CommonMark 0.31.2 spec
 *   example.
 * - `gfm/spec-extensions.json` and `gfm/extensions.json`: the
 *   extension-section examples from cmark-gfm's `spec.txt` and the full
 *   `extensions.txt` corpus (including the only official footnote examples).
 */

import * as O from "effect/Option";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";

const CONFORMANCE_ROOT = "../../data/conformance/";

const specCorpora = import.meta.glob<string>("../../data/conformance/{commonmark,gfm}/*.json", {
  query: "?raw",
  import: "default",
  eager: true,
});

const conformanceText = (files: Record<string, string>, relative: string): string =>
  O.getOrThrowWith(R.get(files, `${CONFORMANCE_ROOT}${relative}`), () => new Error(`no conformance file ${relative}`));

/**
 * A single spec conformance example. Upstream's `start_line`/`end_line` are
 * dropped at decode time because nothing under `test/` consumes them.
 */
export class SpecExample extends S.Opaque<SpecExample, { readonly brand: unique symbol }>()(
  S.Struct({
    example: S.Finite,
    html: S.String,
    markdown: S.String,
    section: S.String,
  })
) {}

const decodeExamples = SpecExample.pipe(S.Array, S.fromJsonString, S.decodeResult);

const loadExamples = (relative: string): ReadonlyArray<SpecExample> =>
  Result.getOrThrow(decodeExamples(conformanceText(specCorpora, relative)));

/**
 * Load the 652-example CommonMark 0.31.2 conformance corpus from the
 * vendored `spec.json` fixture.
 */
export const loadSpecExamples = (): ReadonlyArray<SpecExample> => loadExamples("commonmark/spec.json");

/**
 * Load the 22-example GFM extension-section conformance corpus (Tables,
 * Strikethrough, Autolinks, Disallowed Raw HTML) from the vendored
 * `spec-extensions.json` fixture. See `gfm/VENDORED.md` for the extraction
 * method and the discrepancy against the P2 plan's 24-example estimate (the
 * "Task list items (extension)" section's two examples are marked disabled
 * upstream and excluded).
 */
export const loadGfmSpecExtensionExamples = (): ReadonlyArray<SpecExample> => loadExamples("gfm/spec-extensions.json");

/**
 * Load the 30-example `extensions.txt` conformance corpus (Tables,
 * Strikethroughs, Autolinks, HTML tag filter, Footnotes, Interop, Task
 * lists; the only official footnote corpus) from the vendored
 * `extensions.json` fixture.
 */
export const loadGfmExtensionsExamples = (): ReadonlyArray<SpecExample> => loadExamples("gfm/extensions.json");
