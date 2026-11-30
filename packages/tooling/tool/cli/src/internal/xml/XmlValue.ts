/**
 * Plain-object views of an `effect/encoding/Xml` element tree, in the shapes the
 * command readers decode with `effect/Schema` after leaving `fast-xml-parser`.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { A, P, pipe, R, Str } from "@beep/utils";
import { dual, identity } from "effect/Function";
import type * as Xml from "effect/encoding/Xml";

/**
 * Narrows an element child to a nested element, leaving text children out.
 *
 * **Example** (Keeping element children)
 *
 * ```ts
 * import { isXmlElement } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(isXmlElement("text")) // false
 * ```
 *
 * @internal
 * @category guards
 * @since 0.0.0
 */
export const isXmlElement = (child: Xml.Element | string): child is Xml.Element => !P.isString(child);

const elementValue = (
  readRaw: (raw: string) => string,
  attributeKey: (name: string) => string
): {
  (decode: (raw: string) => string): (element: Xml.Element) => unknown;
  (element: Xml.Element, decode: (raw: string) => string): unknown;
} => {
  const value = (element: Xml.Element, decode: (raw: string) => string): unknown => {
    const text = A.join(
      pipe(element.children, A.filter(P.isString), A.map(readRaw), A.filter(Str.isNonEmpty), A.map(decode)),
      ""
    );
    const children = pipe(
      element.children,
      A.filter(isXmlElement),
      A.groupBy((child) => child.name),
      R.map((group): unknown =>
        A.length(group) === 1 ? value(A.headNonEmpty(group), decode) : A.map(group, (child) => value(child, decode))
      )
    );
    const attributes = R.mapEntries(
      element.attributes,
      (raw, name) => [attributeKey(name), decode(readRaw(raw))] as const
    );
    const textField = Str.isNonEmpty(text) ? { "#text": text } : {};
    if (!R.isEmptyRecord(attributes)) return { ...children, ...textField, ...attributes };
    if (!R.isEmptyRecord(children)) return { ...children, ...textField };
    return text;
  };
  return dual(2, value);
};

/**
 * Projects an element the way `fast-xml-parser` did by default: trimmed text
 * under `#text`, trimmed attribute values under `@_`-prefixed keys, repeated
 * children as arrays and a text-only element as its string.
 *
 * **Example** (Reading a manifest element)
 *
 * ```ts
 * import { xmlParserValue } from "@beep/repo-cli/test/SharedInternals"
 *
 * const element = { name: "model", attributes: { id: " a " }, children: [] }
 * console.log(xmlParserValue(element, (raw) => raw)) // { "@_id": "a" }
 * ```
 *
 * @internal
 * @category projections
 * @since 0.0.0
 */
export const xmlParserValue = elementValue(Str.trim, (name) => `@_${name}`);

/**
 * Projects an element with its text and attribute values kept verbatim and its
 * attribute names unprefixed, for documents whose whitespace carries meaning.
 *
 * **Example** (Reading caption timing attributes)
 *
 * ```ts
 * import { xmlLiteralValue } from "@beep/repo-cli/test/SharedInternals"
 *
 * const element = { name: "p", attributes: { t: "10" }, children: [" hi "] }
 * console.log(xmlLiteralValue(element, (raw) => raw)) // { "#text": " hi ", t: "10" }
 * ```
 *
 * @internal
 * @category projections
 * @since 0.0.0
 */
export const xmlLiteralValue = elementValue(identity, identity);
