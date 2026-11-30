import { FontFamilyAlias, PinnedFontconfigRequest, PinnedFonts, pinnedFontconfig } from "@beep/pdf-tools";
import { it } from "@beep/test-runner";
import { A, Html } from "@beep/utils";
import { describe, expect } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Xml from "effect/encoding/Xml";
import * as Stream from "effect/Stream";

const templateFontconfig = ({ fonts, cacheDirectory }: PinnedFontconfigRequest): string =>
  A.join(
    [
      `<?xml version="1.0"?>`,
      `<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">`,
      `<fontconfig>`,
      `  <dir>${Html.escapeHtml(fonts.directory)}</dir>`,
      `  <cachedir>${Html.escapeHtml(cacheDirectory)}</cachedir>`,
      ...A.map(
        fonts.families,
        (alias) =>
          `  <match target="pattern"><test name="family" qual="any"><string>${Html.escapeHtml(alias.requested)}</string></test><edit name="family" mode="assign" binding="strong"><string>${Html.escapeHtml(alias.family)}</string></edit></match>`
      ),
      `</fontconfig>`,
      ``,
    ],
    "\n"
  );

const request = (directory: string, cacheDirectory: string, families: ReadonlyArray<readonly [string, string]>) =>
  PinnedFontconfigRequest.make({
    fonts: PinnedFonts.make({
      directory,
      families: A.map(families, ([requested, family]) => FontFamilyAlias.make({ requested, family })),
    }),
    cacheDirectory,
  });

const documentElement = (document: string) =>
  Stream.make(document).pipe(
    Stream.pipeThroughChannel(Xml.decodeString()),
    Stream.pipeThroughChannel(Xml.elements(["fontconfig"])),
    Stream.runCollect
  );

const plainRequests = [
  request("/fonts", "/cache", []),
  request("/fonts", "/cache", [["Arial", "Arial"]]),
  request("/opt/fonts/pinned", "/tmp/fc-cache", [
    ["Arial", "Liberation Sans"],
    ["Times New Roman", "Liberation Serif"],
    ["Courier New", "Liberation Mono"],
  ]),
];

const escapedRequests = [
  request("/fonts/a&b", "/cache/<x>", [["Fish & Chips", "F&C"]]),
  request("/fonts/'quoted'", '/cache/"dq"', [["A<B>", "C>D"]]),
];

describe("pinnedFontconfig against the string template", () => {
  it.effect("writes the template's exact bytes for plain names", () =>
    Effect.forEach(
      plainRequests,
      (input) => Effect.map(pinnedFontconfig(input), (document) => expect(document).toBe(templateFontconfig(input))),
      { concurrency: 1 }
    )
  );

  it.effect("decodes to the template's elements when names need escaping", () =>
    Effect.forEach(
      escapedRequests,
      (input) =>
        Effect.gen(function* () {
          const document = yield* pinnedFontconfig(input);
          const actual = yield* documentElement(document);
          const expected = yield* documentElement(templateFontconfig(input));
          expect(actual).toEqual(expected);
        }),
      { concurrency: 1 }
    )
  );
});
