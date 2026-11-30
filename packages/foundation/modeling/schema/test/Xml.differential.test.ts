import { XmlTextToUnknown } from "@beep/schema/Xml";
import { it } from "@beep/test-runner";
import { describe } from "@effect/vitest";
import { assertExitSuccess, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { XMLParser } from "fast-xml-parser";
import { SyntaxValidator } from "fast-xml-validator";

const decodeWithEffectXml = S.decodeUnknownEffect(XmlTextToUnknown);

const decodeWithFastXmlParser = (content: string): Exit.Exit<unknown, string> => {
  try {
    const validation = SyntaxValidator.validate(content);
    if (validation !== true) return Exit.fail(validation.err.msg);
    return Exit.succeed(
      new XMLParser({
        ignoreAttributes: false,
        attributeNamePrefix: "",
        parseAttributeValue: false,
        parseTagValue: false,
        textNodeName: "#text",
        trimValues: true,
      }).parse(content)
    );
  } catch (cause) {
    return Exit.fail(String(cause));
  }
};

const sameAsFastXmlParser = [
  `<IPCScheme edition="20260101"><ipcEntry kind="s" symbol="A"><textBody><title><titlePart><text>Synthetic IPC section</text></titlePart></title></textBody><ipcEntry kind="c" symbol="A01"><textBody><title><titlePart><text>Synthetic IPC class</text></titlePart></title></textBody></ipcEntry></ipcEntry></IPCScheme>`,
  `<class-scheme publication-date="2026-08-01" scheme-type="cpc"><classification-item><classification-symbol>A21</classification-symbol><classification-item><classification-symbol>A21</classification-symbol></classification-item><classification-item><classification-symbol>A22</classification-symbol><class-title><title-part><text>Synthetic grouped subclass</text><reference><text>Forbidden reference</text></reference></title-part></class-title><notes-and-warnings><note>Forbidden note</note></notes-and-warnings></classification-item></classification-item></class-scheme>`,
  `<ClassificationTopStructure edition="13" version="2026"><Class id="class1" classNumber="1" isGoodOrService="good"><GoodOrService id="good1" basicNumber="0001"/></Class><Class id="class35" classNumber="35" isGoodOrService="service"><GoodOrService id="service1" basicNumber="0001"/></Class></ClassificationTopStructure>`,
  `<ClassificationTexts edition="13" version="2026" language="en"><ClassesTexts><ClassTexts idRef="class1"><Heading><HeadingItem id="h1">Synthetic goods class</HeadingItem></Heading></ClassTexts></ClassesTexts><GoodsAndServicesTexts><GoodOrServiceTexts idRef="good1"><Indication><Label id="l1">Synthetic goods term</Label></Indication></GoodOrServiceTexts></GoodsAndServicesTexts></ClassificationTexts>`,
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<ISO_4217 Pblshd="2026-01-01">
  <CcyTbl>
    <CcyNtry>
      <CtryNm>AMERICAN SAMOA</CtryNm>
      <CcyNm>US Dollar</CcyNm>
      <Ccy>USD</Ccy>
      <CcyNbr>840</CcyNbr>
    </CcyNtry>
    <CcyNtry>
      <CtryNm>BOND MARKETS UNIT EUROPEAN COMPOSITE UNIT (EURCO)</CtryNm>
      <CcyNm IsFund="true">Bond Markets Unit European Composite Unit (EURCO)</CcyNm>
      <CcyMnrUnts>N.A.</CcyMnrUnts>
    </CcyNtry>
    <CcyNtry>
      <CtryNm>ANTARCTICA</CtryNm>
      <CcyNm>No universal currency</CcyNm>
    </CcyNtry>
  </CcyTbl>
</ISO_4217>`,
  `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="#Concept">
    <rdf:type rdf:resource="http://www.w3.org/2002/07/owl#Class"/>
  </rdf:Description>
  <rdf:Description rdf:about="#untyped">
    <rdfs:label>untyped</rdfs:label>
  </rdf:Description>
  <owl:Class rdf:about="https://example.test/sk#Scheme"/>
</rdf:RDF>
`,
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
<row r="1"><c r="A1" t="inlineStr"><is><t>Line</t></is></c><c r="B1" t="inlineStr"><is><t>Product</t></is></c></row>
<row r="2"><c r="A2" t="inlineStr"><is><t>A-1</t></is></c><c r="B2" t="inlineStr"><is><t>TC assembly</t></is></c></row>
</sheetData></worksheet>`,
  `<claim-text>1. A bolt &amp; nut assembly comprising   a washer &lt;one&gt; and &quot;two&quot; &apos;three&apos;</claim-text>`,
  `<root a="1"><b>x</b><b>y</b><c/><d></d><e>  </e></root>`,
  `<r>a<b>1</b>c<b>2</b>  d </r>`,
  `<r x=" sp ace ">t</r>`,
  `<r><!-- c -->t<?pi data?></r>`,
  `<r>before <!-- c --> after</r>`,
  `<!DOCTYPE r SYSTEM "x.dtd"><r>a</r>`,
  `<!DOCTYPE us-patent-grant SYSTEM "us-patent-grant-v45-2014-04-03.dtd" [ ]><us-patent-grant><claims><claim num="00001"><claim-text>A bolt.</claim-text></claim></claims></us-patent-grant>`,
  `<a:r xmlns:a="u" a:k="v"><a:c>z</a:c></a:r>`,
  `<r><b x="1"/><b>t</b></r>`,
  `<r><text>t</text>u</r>`,
  `<r b="1"><b>t</b></r>`,
  `<r>\n line1\n line2 \n</r>`,
  `<r empty="">t</r>`,
  `<?xml version="1.0"?><?xml-stylesheet href="a" type='text/xsl'?><r/>`,
  `<r/>`,
  `<root><text lang="en">Outer &amp; content<text kind="nested">Inner &amp; content</text></text></root>`,
  `<people><name>Ada</name><age>36</age></people>`,
  `<table><tbody><tr><td colspan="2"><strong>Correctness</strong> <em>Wrong code.</em></td></tr><tr><td><a href="https://example.test/rule.md"><code>anyUnknownInErrorContext</code></a></td><td>Detects it</td></tr></tbody></table>`,
];

const rejectedByBoth = [
  ``,
  `   `,
  `<a/><b/>`,
  `<r>& x</r>`,
  `<r a="1" a="2"/>`,
  `<r a=1/>`,
  `<r><b></r>`,
  `text`,
  `<r>a</r>tail`,
  `<1r/>`,
  `<people><name>Ada</people>`,
];

const effectXmlDivergence: ReadonlyArray<readonly [string, unknown, unknown]> = [
  [`<r>&#233;&#x2014;</r>`, { r: "&#233;&#x2014;" }, { r: "é—" }],
  [`<r a="x\ny\tz">t</r>`, { r: { "#text": "t", a: "x\ny\tz" } }, { r: { "#text": "t", a: "x y z" } }],
  [`<r><![CDATA[ <hi> ]]> tail</r>`, { r: " <hi> tail" }, { r: "<hi>  tail" }],
];

const legacyProcessingInstructionPattern = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu;

const processingInstructionWithRegex = (data: string): unknown => {
  const entries = A.map(
    A.fromIterable(Str.matchAll(legacyProcessingInstructionPattern)(data)),
    (match) => [match[1] ?? "", Str.trim(match[2] ?? match[3] ?? "")] as const
  );
  return A.isReadonlyArrayEmpty(entries) ? "" : R.fromEntries(entries);
};

const processingInstructionData = [
  `href="a" type='text/xsl'`,
  `a="1"b="2"`,
  `a = " spaced "  b\t=\t'tab'`,
  `x y="1"`,
  `a="unterminated b='ok'`,
  `a='q"q' b="s's"`,
  `"quoted"="v" =lead="w"`,
  `a=b c="d"`,
  `a="1" a="2"`,
  `é="ü" 名="値"`,
  `a=`,
  `plain data`,
];

describe("Xml differential against fast-xml-parser", () => {
  it.effect.each(sameAsFastXmlParser)(
    "decodes %# to the fast-xml-parser document",
    Effect.fnUntraced(function* (content) {
      const expected = decodeWithFastXmlParser(content);
      assertTrue(Exit.isSuccess(expected));
      const actual = yield* decodeWithEffectXml(content);
      deepStrictEqual(actual, expected.value);
    })
  );

  it.effect.each(rejectedByBoth)(
    "rejects %j like fast-xml-validator",
    Effect.fnUntraced(function* (content) {
      const legacy = decodeWithFastXmlParser(content);
      assertTrue(Exit.isFailure(legacy));
      const actual = yield* Effect.exit(decodeWithEffectXml(content));
      assertTrue(Exit.isFailure(actual));
    })
  );

  it.effect.each(effectXmlDivergence)(
    "decodes %j as XML 1.0 requires where fast-xml-parser kept the raw text",
    Effect.fnUntraced(function* ([content, legacy, decoded]) {
      assertExitSuccess(decodeWithFastXmlParser(content), legacy);
      const actual = yield* decodeWithEffectXml(content);
      deepStrictEqual(actual, decoded);
    })
  );

  it.effect.each([`<r>&nbsp;</r>`, `<!DOCTYPE r [ <!ENTITY foo "bar"> ]><r>&foo;</r>`])(
    "rejects the entity in %j that fast-xml-parser passed through or expanded",
    Effect.fnUntraced(function* (content) {
      const legacy = decodeWithFastXmlParser(content);
      assertTrue(Exit.isSuccess(legacy));
      const exit = yield* Effect.exit(decodeWithEffectXml(content));
      assertTrue(Exit.isFailure(exit));
    })
  );

  it.effect.each(processingInstructionData)(
    "reads the pseudo-attributes of processing instruction data %j as the legacy pattern did",
    Effect.fnUntraced(function* (data) {
      const actual = yield* decodeWithEffectXml(`<?pi ${data}?><r/>`);
      deepStrictEqual(actual, { "?pi": processingInstructionWithRegex(data), r: "" });
    })
  );

  it.effect(
    "reads long processing instruction data with no pseudo-attribute in linear time",
    Effect.fnUntraced(function* () {
      const started = performance.now();
      const actual = yield* decodeWithEffectXml(`<?pi ${Str.repeat(200_000)("a")} ${Str.repeat(50_000)("b=")}?><r/>`);
      const elapsed = performance.now() - started;
      deepStrictEqual(actual, { "?pi": "", r: "" });
      assertTrue(elapsed < 2_000);
    })
  );
});
