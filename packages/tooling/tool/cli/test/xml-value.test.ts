import { isXmlElement, xmlLiteralValue, xmlParserValue } from "@beep/repo-cli/test/SharedInternals";
import { describe, expect, it } from "@effect/vitest";
import * as Str from "effect/String";
import type * as Xml from "effect/encoding/Xml";

const element = (
  name: string,
  attributes: Readonly<Record<string, string>>,
  children: ReadonlyArray<Xml.Element | string>
): Xml.Element => ({ name, attributes, children });

const MANIFEST = element("models", { version: " 2 " }, [
  "\n  ",
  element("model", { id: " a " }, [" first "]),
  element("model", {}, [element("name", {}, [" b "])]),
  element("note", {}, ["  kept &amp; trimmed  "]),
  element("empty", {}, []),
]);

describe("XmlValue", () => {
  it("keeps only element children", () => {
    expect([isXmlElement("text"), isXmlElement(element("x", {}, []))]).toEqual([false, true]);
  });

  it("projects the fast-xml-parser shape: trimmed text, @_ attributes, repeated children as arrays", () => {
    expect(xmlParserValue(MANIFEST, Str.replace("&amp;", "&"))).toEqual({
      "@_version": "2",
      model: [{ "#text": "first", "@_id": "a" }, { name: "b" }],
      note: "kept & trimmed",
      empty: "",
    });
  });

  it("projects verbatim text and unprefixed attributes, data-last as well", () => {
    const caption = element("p", { t: " 10 " }, [" hi ", element("br", {}, [])]);
    expect(xmlLiteralValue((raw: string) => raw)(caption)).toEqual({ "#text": " hi ", t: " 10 ", br: "" });
  });
});
