/**
 * XML parsing and schema transforms.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Xml from "effect/encoding/Xml";
import { flow } from "effect/Function";
import * as Match from "effect/Match";
import * as MutableHashMap from "effect/MutableHashMap";
import * as MutableHashSet from "effect/MutableHashSet";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as SchemaTransformation from "effect/SchemaTransformation";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { $SchemaId } from "./internal/SchemaId.ts";

const $I = $SchemaId.create("Xml");

const encodeUnsupported = (): Effect.Effect<string, SchemaIssue.Issue> =>
  Effect.fail(
    new SchemaIssue.InvalidValue({
      message: "Encoding unknown values to XML text is not supported by XmlTextToUnknown.",
    })
  );

const TEXT_KEY = "#text";

interface OpenNode {
  readonly attributes: ReadonlyArray<readonly [string, string]>;
  readonly children: Array<readonly [string, unknown]>;
  readonly name: string;
  pending: string;
  text: string;
}

const groupedChildren = (children: ReadonlyArray<readonly [string, unknown]>): Array<readonly [string, unknown]> => {
  const keys: Array<string> = [];
  const values = MutableHashMap.empty<string, Array<unknown>>();
  for (const [key, value] of children) {
    const existing = MutableHashMap.get(values, key);
    if (O.isSome(existing)) {
      existing.value.push(value);
    } else {
      keys.push(key);
      MutableHashMap.set(values, key, [value]);
    }
  }
  return A.map(keys, (key) => {
    const group = O.getOrElse(MutableHashMap.get(values, key), A.empty);
    return [key, group.length === 1 ? group[0] : group] as const;
  });
};

const nodeValue = (node: OpenNode): unknown =>
  A.isReadonlyArrayEmpty(node.attributes) && A.isReadonlyArrayEmpty(node.children)
    ? node.text
    : R.fromEntries([
        ...groupedChildren(node.children),
        ...(Str.isEmpty(node.text) ? [] : [[TEXT_KEY, node.text] as const]),
        ...node.attributes,
      ]);

const trimmedAttributes = (attributes: Readonly<Record<string, string>>): ReadonlyArray<readonly [string, string]> =>
  A.map(R.toEntries(attributes), ([key, value]) => [key, Str.trim(value)] as const);

const whitespaceCharacter = /^\s$/u;

const isNameCharacter = (character: string): boolean => character !== "=" && !whitespaceCharacter.test(character);

const isWhitespaceCharacter = (character: string): boolean => whitespaceCharacter.test(character);

const scanWhile = (characters: ReadonlyArray<string>, from: number, keep: (character: string) => boolean): number => {
  let index = from;
  while (index < A.length(characters) && keep(characters[index] ?? "")) index++;
  return index;
};

const closingQuoteIndex = (
  characters: ReadonlyArray<string>,
  quote: string,
  from: number,
  absentQuotes: MutableHashSet.MutableHashSet<string>
): number => {
  if (MutableHashSet.has(absentQuotes, quote)) return -1;
  const end = scanWhile(characters, from, (character) => character !== quote);
  if (end < A.length(characters)) return end;
  MutableHashSet.add(absentQuotes, quote);
  return -1;
};

type PseudoAttributeScan = {
  readonly attribute: O.Option<readonly [string, string]>;
  readonly next: number;
};

const pseudoAttributeAt = (
  data: string,
  characters: ReadonlyArray<string>,
  start: number,
  absentQuotes: MutableHashSet.MutableHashSet<string>
): PseudoAttributeScan => {
  const nameEnd = scanWhile(characters, start, isNameCharacter);
  const equals = scanWhile(characters, nameEnd, isWhitespaceCharacter);
  const valueStart = scanWhile(characters, equals + 1, isWhitespaceCharacter);
  const quote = characters[valueStart] ?? "";
  const quoted = characters[equals] === "=" && (quote === '"' || quote === "'");
  const valueEnd = quoted ? closingQuoteIndex(characters, quote, valueStart + 1, absentQuotes) : -1;
  return valueEnd === -1
    ? { attribute: O.none(), next: nameEnd }
    : {
        attribute: O.some([Str.slice(start, nameEnd)(data), Str.trim(Str.slice(valueStart + 1, valueEnd)(data))]),
        next: valueEnd + 1,
      };
};

const processingInstructionAttributes = (data: string): ReadonlyArray<readonly [string, string]> => {
  const characters = Str.split("")(data);
  const absentQuotes = MutableHashSet.empty<string>();
  const attributes: Array<readonly [string, string]> = [];
  let index = 0;
  while (index < A.length(characters)) {
    if (isNameCharacter(characters[index] ?? "")) {
      const scan = pseudoAttributeAt(data, characters, index, absentQuotes);
      if (O.isSome(scan.attribute)) attributes.push(scan.attribute.value);
      index = scan.next;
    } else {
      index++;
    }
  }
  return attributes;
};

const processingInstructionValue = (data: string): unknown => {
  const attributes = processingInstructionAttributes(data);
  return A.isReadonlyArrayEmpty(attributes) ? "" : R.fromEntries(attributes);
};

const declarationValue = (declaration: Xml.Declaration): unknown =>
  R.fromEntries([
    ["version", declaration.version] as const,
    ...(declaration.encoding === undefined ? [] : [["encoding", declaration.encoding] as const]),
    ...(declaration.standalone === undefined ? [] : [["standalone", declaration.standalone ? "yes" : "no"] as const]),
  ]);

const makeDocumentBuilder = () => {
  const document: OpenNode = { name: "", attributes: [], children: [], pending: "", text: "" };
  const open: Array<OpenNode> = [document];
  const current = (): OpenNode => open[open.length - 1] ?? document;
  const flushText = (node: OpenNode): OpenNode => {
    node.text += Str.trim(node.pending);
    node.pending = "";
    return node;
  };
  const ignore = (): void => undefined;
  const push = (event: Xml.Event): void =>
    Match.valueTags(event, {
      Declaration: (declaration) => {
        current().children.push(["?xml", declarationValue(declaration)]);
      },
      ProcessingInstruction: (instruction) => {
        flushText(current()).children.push([`?${instruction.target}`, processingInstructionValue(instruction.data)]);
      },
      StartElement: (start) => {
        flushText(current());
        open.push({
          name: start.name,
          attributes: trimmedAttributes(start.attributes),
          children: [],
          pending: "",
          text: "",
        });
      },
      Text: (text) => {
        current().pending += text.text;
      },
      EndElement: () => {
        const node = flushText(open.pop() ?? document);
        current().children.push([node.name, nodeValue(node)]);
      },
      Doctype: ignore,
      Comment: ignore,
    });
  return {
    push: (events: ReadonlyArray<Xml.Event>): void => {
      for (const event of events) push(event);
    },
    result: (): unknown => R.fromEntries(groupedChildren(document.children)),
  };
};

const invalidXml = (error: Xml.XmlError): SchemaIssue.InvalidValue =>
  new SchemaIssue.InvalidValue({ message: `Invalid XML input (${error.message}).` });

const decodeXmlUnknown = Effect.fn("Xml.decodeXmlUnknown")(function* (content: string) {
  const builder = makeDocumentBuilder();
  yield* Stream.make(content).pipe(
    Stream.pipeThroughChannel(Xml.decodeString()),
    Stream.runForEachArray((events) => Effect.sync(() => builder.push(events))),
    Effect.mapError(invalidXml)
  );
  return builder.result();
});

/**
 * Schema transformation that decodes XML text into an unknown parsed document
 * using `effect/encoding/Xml`.
 *
 * **Details**
 *
 * The document keeps the object shape `fast-xml-parser` produced with
 * attributes unprefixed and values trimmed: an element with neither
 * attributes nor child elements decodes to its text, repeated siblings decode
 * to an array, and the XML declaration and processing instructions appear
 * under `?`-prefixed keys. Text content on nodes with attributes or child
 * elements uses the reserved `#text` key, so an XML element named `text`
 * remains a separate property.
 *
 * **Gotchas**
 *
 * The reader checks well-formedness strictly: character references are
 * decoded, and an entity other than the five XML built-ins fails the decode,
 * as does an entity declared in a DOCTYPE.
 *
 * **Example** (Decode XML text document)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import * as S from "effect/Schema"
 * import { XmlTextToUnknown } from "@beep/schema/Xml"
 *
 * const program = S.decodeUnknownEffect(XmlTextToUnknown)("<root><name>Beep</name></root>")
 * const parsed = await Effect.runPromise(program)
 * console.log(parsed)
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export const XmlTextToUnknown = S.String.pipe(
  S.decodeTo(
    S.Unknown,
    SchemaTransformation.transformEffect({
      decode: decodeXmlUnknown,
      encode: encodeUnsupported,
    })
  ),
  $I.annoteSchema("XmlTextToUnknown", {
    description: "Schema transformation that parses XML text into unknown values.",
  })
);

/**
 * {@inheritDoc XmlTextToUnknown}
 * @category models
 * @since 0.0.0
 */
export type XmlTextToUnknown = typeof XmlTextToUnknown.Type;
const decodeUnknownXmlTextToUnknown = S.decodeUnknownEffect(XmlTextToUnknown);

/**
 * Builds a decoder that parses XML text and then decodes the result through a
 * target schema.
 *
 * **Example** (Decode XML into schema)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import * as S from "effect/Schema"
 * import { decodeXmlTextAs } from "@beep/schema/Xml"
 *
 * const Doc = S.Struct({ root: S.Struct({ name: S.String }) })
 * const decodeDoc = decodeXmlTextAs(Doc)
 *
 * const program = decodeDoc("<root><name>Beep</name></root>")
 * const doc = await Effect.runPromise(program)
 * console.log(doc.root.name)
 * ```
 *
 * @param schema - Target schema to decode parsed XML document into.
 * @returns Decoder function from XML text to the target schema type.
 * @category utilities
 * @since 0.0.0
 */
export const decodeXmlTextAs = <Schema extends S.Top>(schema: Schema) => {
  const decodeTargetSchema = S.decodeUnknownEffect(schema);
  return flow(decodeUnknownXmlTextToUnknown, Effect.flatMap(decodeTargetSchema));
};
