import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { PageTextRequest, PdfTools, PdfToolsConfig } from "@beep/pdf-tools";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Str from "effect/String";

const PAGE = /<page\b[^>]*>([\s\S]*?)<\/page>/;
const BLOCK = /<block\b([^>]*)>([\s\S]*?)<\/block>/g;
const LINE = /<line\b[^>]*>([\s\S]*?)<\/line>/g;
const WORD = /<word\b[^>]*>([\s\S]*?)<\/word>/g;
const ATTRIBUTE = /([A-Za-z]+)="([^"]*)"/g;
const ENTITY = /&(#x[0-9A-Fa-f]+|#[0-9]+|amp|lt|gt|quot|apos);/g;
const XML_INVALID_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
const NAMED: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const decodeEntity = (body: string): string =>
  Str.startsWith("#x")(body)
    ? String.fromCodePoint(Number.parseInt(Str.slice(2)(body), 16))
    : Str.startsWith("#")(body)
      ? String.fromCodePoint(Number.parseInt(Str.slice(1)(body), 10))
      : (NAMED[body] ?? `&${body};`);

const decodeText = (text: string): string => {
  let decoded = "";
  let offset = 0;
  for (const match of Str.matchAll(ENTITY)(text)) {
    const start = match.index ?? offset;
    decoded += Str.slice(offset, start)(text) + decodeEntity(match[1] ?? "");
    offset = start + match[0].length;
  }
  return decoded + Str.slice(offset)(text);
};

const blocksWithRegex = (xhtml: string) => {
  const page = PAGE.exec(xhtml);
  if (page === null) return "pdftotext -bbox-layout output has no page.";
  try {
    return A.filter(
      A.map(Array.from(Str.matchAll(BLOCK)(page[1] ?? "")), (block) => {
        const attrs = R.fromEntries(
          Array.from(Str.matchAll(ATTRIBUTE)(block[1] ?? ""), (m) => [m[1] ?? "", m[2] ?? ""] as const)
        );
        const coordinate = (name: string) => {
          const value = Number(attrs[name]);
          if (attrs[name] === undefined || !Number.isFinite(value))
            throw new Error(`A pdftotext block has no numeric ${name}.`);
          return value;
        };
        const text = A.join(
          A.filter(
            A.map(Array.from(Str.matchAll(LINE)(block[2] ?? "")), (line) =>
              A.join(
                A.map(Array.from(Str.matchAll(WORD)(line[1] ?? "")), (word) => decodeText(word[1] ?? "")),
                " "
              )
            ),
            Str.isNonEmpty
          ),
          "\n"
        );
        return {
          text,
          rect: [coordinate("xMin"), coordinate("yMin"), coordinate("xMax"), coordinate("yMax")],
        };
      }),
      (block) => Str.isNonEmpty(block.text)
    );
  } catch (cause) {
    return (cause as Error).message;
  }
};

const word = (x: number, text: string) => `<word xMin="${x}" yMin="10.5" xMax="${x + 20}" yMax="20.25">${text}</word>`;
const page = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
<title></title>
<meta name="Producer" content="Skia/PDF m128"/>
<meta name="CreationDate" content=""/>
</head>
<body>
<doc>
  <page width="1224.000000" height="792.000000">
${body}
  </page>
  <page width="1224.000000" height="792.000000"><flow><block xMin="1" yMin="1" xMax="2" yMax="2"><line xMin="1" yMin="1" xMax="2" yMax="2">${word(1, "second")}</line></block></flow></page>
</doc>
</body>
</html>
`;

const fixtures: ReadonlyArray<readonly [string, string]> = [
  [
    "two flows of title-block text",
    page(`    <flow>
      <block xMin="72.000000" yMin="84.500000" xMax="238.250000" yMax="108.000000">
        <line xMin="72.000000" yMin="84.500000" xMax="238.250000" yMax="94.000000">
          ${word(72, "SHEET")}
          ${word(104, "A&amp;B")}
        </line>
        <line xMin="72" yMin="98" xMax="200" yMax="108">${word(72, "&lt;rev&gt;")}${word(122, "&#233;&#x2014;&quot;&apos;")}</line>
      </block>
    </flow>
    <flow>
      <block xMin="900" yMin="700" xMax="1100" yMax="740"><line xMin="900" yMin="700" xMax="1100" yMax="740">${word(900, "DRAWN")}${word(940, "BY")}</line></block>
    </flow>`),
  ],
  [
    "an empty block and an empty line",
    page(`    <flow>
      <block xMin="10" yMin="10" xMax="20" yMax="20"><line xMin="10" yMin="10" xMax="20" yMax="20"></line></block>
      <block xMin="30" yMin="30" xMax="40" yMax="40"><line xMin="30" yMin="30" xMax="40" yMax="40"></line><line xMin="30" yMin="30" xMax="40" yMax="40">${word(30, "kept")}</line></block>
    </flow>`),
  ],
  [
    "control characters in the title and in a word",
    Str.replace(
      "<title></title>",
      "<title>Plan\u0001Set</title>"
    )(
      page(`<flow><block xMin="1" yMin="2" xMax="3" yMax="4"><line>${word(1, "A\u0002B\u000BC")}</line></block></flow>`)
    ),
  ],
  ["a page with no flow", page("")],
  ["a document with no page", `<html xmlns="http://www.w3.org/1999/xhtml"><body><doc></doc></body></html>`],
  [
    "a nonnumeric coordinate",
    page(
      `<flow><block xMin="x" yMin="1" xMax="2" yMax="3"><line xMin="1" yMin="1" xMax="2" yMax="2">${word(1, "w")}</line></block></flow>`
    ),
  ],
  [
    "a missing coordinate",
    page(
      `<flow><block xMin="1" yMin="1" xMax="2"><line xMin="1" yMin="1" xMax="2" yMax="2">${word(1, "w")}</line></block></flow>`
    ),
  ],
];

const malformed = ["an unclosed flow", `<html><body><doc><page><flow></page></doc></body></html>`] as const;

const largeWordCount = 500_000;
const large = [
  "a page larger than the default collected-element limit",
  page(
    `<flow><block xMin="1" yMin="2" xMax="3" yMax="4"><line>${Str.repeat(largeWordCount)(word(1, "wordtext"))}</line></block></flow>`
  ),
] as const;

const fixtureOf = (args: ReadonlyArray<string>) =>
  A.findFirst([...fixtures, malformed, large], ([name]) => Str.endsWith(`${name}.pdf`)(args[A.length(args) - 2] ?? ""));

const tools = PdfTools.makeLayer(PdfToolsConfig.make({})).pipe(
  Layer.provide(
    ScriptedSpawner.make((_command, args) => ({
      stdout: fixtureOf(args).pipe((found) => (found._tag === "Some" ? found.value[1] : "")),
    })).layer
  ),
  Layer.provide(Layer.merge(FileSystem.layerNoop({}), Path.layer))
);

describe("pageWords differential against the regex bbox parser", () => {
  it.layer(tools, { timeout: "30 seconds" })((it) => {
    it.effect.each(fixtures)(
      "reads %s as the regex parser did",
      Effect.fnUntraced(function* ([name, xhtml]) {
        const pdfTools = yield* PdfTools;
        const result = yield* pdfTools.pageWords(PageTextRequest.make({ pdfPath: `${name}.pdf`, page: 1 })).pipe(
          Effect.map(
            A.map((block) => ({
              text: block.text,
              rect: [block.rect.xMin, block.rect.yMin, block.rect.xMax, block.rect.yMax],
            }))
          ),
          Effect.catch((error) => Effect.succeed(error.message))
        );
        expect(result).toStrictEqual(blocksWithRegex(Str.replace(XML_INVALID_CHARACTERS, "�")(xhtml)));
      })
    );

    it.effect(
      "fails with a parse error on output that is not well-formed XML",
      Effect.fnUntraced(function* () {
        const pdfTools = yield* PdfTools;
        const error = yield* Effect.flip(
          pdfTools.pageWords(PageTextRequest.make({ pdfPath: `${malformed[0]}.pdf`, page: 1 }))
        );
        expect([error.reason, error.message]).toStrictEqual([
          "parse",
          "Could not parse the pdftotext -bbox-layout output.",
        ]);
      })
    );

    it.effect(
      "reads a page larger than Effect Xml's default 16 MiB collected-element limit",
      Effect.fnUntraced(function* () {
        const pdfTools = yield* PdfTools;
        const blocks = yield* pdfTools.pageWords(PageTextRequest.make({ pdfPath: `${large[0]}.pdf`, page: 1 }));
        expect(Str.length(large[1])).toBeGreaterThan(16 * 1024 * 1024);
        expect(A.map(blocks, (block) => Str.length(block.text))).toStrictEqual([largeWordCount * 9 - 1]);
      })
    );
  });
});
