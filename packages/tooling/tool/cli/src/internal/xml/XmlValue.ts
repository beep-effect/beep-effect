/**
 * Plain-object view of an `effect/encoding/Xml` element tree, in the shape the
 * command readers decode with `effect/Schema` after leaving `fast-xml-parser`.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { A, P, pipe, R, Str } from "@beep/utils";
import { dual } from "effect/Function";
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
export const xmlParserValue: {
  (decode: (raw: string) => string): (element: Xml.Element) => unknown;
  (element: Xml.Element, decode: (raw: string) => string): unknown;
} = dual(2, (element: Xml.Element, decode: (raw: string) => string): unknown => {
  const text = A.join(
    pipe(element.children, A.filter(P.isString), A.map(Str.trim), A.filter(Str.isNonEmpty), A.map(decode)),
    ""
  );
  const children = pipe(
    element.children,
    A.filter(isXmlElement),
    A.groupBy((child) => child.name),
    R.map((group): unknown =>
      A.length(group) === 1
        ? xmlParserValue(A.headNonEmpty(group), decode)
        : A.map(group, (child) => xmlParserValue(child, decode))
    )
  );
  const attributes = R.mapEntries(element.attributes, (raw, name) => [`@_${name}`, decode(Str.trim(raw))] as const);
  const textField = Str.isNonEmpty(text) ? { "#text": text } : {};
  if (!R.isEmptyRecord(attributes)) return { ...children, ...textField, ...attributes };
  if (!R.isEmptyRecord(children)) return { ...children, ...textField };
  return text;
});
