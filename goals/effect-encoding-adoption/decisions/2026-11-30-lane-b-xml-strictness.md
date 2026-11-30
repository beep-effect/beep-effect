---
title: "@beep/schema/Xml keeps the fast-xml-parser shape on effect/encoding/Xml and takes its XML 1.0 strictness"
date: 2026-11-30
lane: "feat/encoding-lane-b-archives-xml"
reversal: "Restore the fast-xml-parser and fast-xml-validator decoder in packages/foundation/modeling/schema/src/Xml.ts and move both back to dependencies."
---

XmlTextToUnknown and decodeXmlTextAs now build the fast-xml-parser object model (declaration and processing-instruction keys, text-only elements as strings, repeated siblings as arrays, trimmed #text, attributes without a prefix) from effect/encoding/Xml events, so every schema built on them decodes the same values. test/Xml.differential.test.ts runs both decoders over IPC, CPC, Nice, ISO 4217, RDF, OOXML and claim-text samples and edge shapes, and pins four deliberate differences. Character references are decoded (&#233; becomes é) where fast-xml-parser kept them literal; attribute values are whitespace-normalized; adjacent text and CDATA merge into one text run; and an undeclared named entity such as &nbsp;, or an entity a DOCTYPE declares, is rejected instead of passed through or expanded. The one consumer fixture that held an undecoded reference (ClaimSelfCheck.public, &#xb0;) now expects the decoded degree sign. The output shape is unchanged, so no major changeset; the package is private. Rejected: keeping fast-xml-parser for the shape, which the deny table's own allowlist named as the reason; reproducing fast-xml-parser's lenient entity handling, which XML 1.0 forbids.
