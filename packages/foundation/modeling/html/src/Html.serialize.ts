/**
 * Canonical serialization for the schema-first HTML AST.
 *
 * **Details**
 *
 * The serializer escapes text and attributes, expands the modeled `dataset`
 * bag, emits HTML void elements without XML syntax, and rejects local
 * serialization hazards. It does not enforce the general HTML content model
 * or promise that every raw AST reparses identically; use {@link conform} and
 * {@link serializeConformant} when structural conformance is required. Safe
 * output is issued only from a {@link SafeHtmlAst} proof.
 *
 * @packageDocumentation \@beep/html/Html.serialize
 * @since 0.0.0
 */
import { $HtmlId } from "@beep/identity";
import { LiteralKit } from "@beep/schema";
import { A, Struct } from "@beep/utils";
import * as Effect from "effect/Effect";
import { flow, identity, pipe } from "effect/Function";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as P from "effect/Predicate";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { ForeignAttributeName } from "./Html.attributes.ts";
import { conform, conformantRoot } from "./Html.conformance.ts";
import {
  isForeignAttributeNameFixedPoint,
  isForeignChildAtForeignBoundary,
  isForeignElementNameFixedPoint,
  isHtmlChildAtForeignBoundary,
} from "./Html.foreign.ts";
import { ELEMENT_META, HtmlBooleanAttributeName, HtmlTag } from "./Html.meta.ts";
import { ForeignNamespace, HtmlRoot } from "./Html.model.ts";
import { enforceSafeHtml, SafeHtmlAst, safeHtmlAstRoot } from "./Html.policy.ts";
import type { ForeignElementName } from "./Html.attributes.ts";
import type { ConformantHtml } from "./Html.conformance.ts";

const encodeHtmlRootResult = S.encodeResult(HtmlRoot);

const $I = $HtmlId.create("Html.serialize");
const isHtmlTag = S.is(HtmlTag);
const isBooleanAttributeName = S.is(HtmlBooleanAttributeName);
const isForeignAttributeName = S.is(ForeignAttributeName);
const isSafeHtmlAst = S.is(SafeHtmlAst);
const invalidScalarPattern = /\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u;
const byEntryName = Order.mapInput(Str.Order, ([name]: readonly [string, unknown]) => name);

/**
 * Serialized HTML that has not passed the safe-output policy.
 *
 * **Details**
 *
 * The brand distinguishes well-formed serialization from a browser-safe value;
 * it is not a trust marker.
 *
 * **Example** (Making untrusted HTML)
 *
 * ```ts
 * import { UntrustedHtml } from "@beep/html/Html.serialize"
 *
 * console.log(UntrustedHtml.make("<p>hello</p>"))
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const UntrustedHtml = S.String.pipe(
  S.brand("UntrustedHtml"),
  $I.annoteSchema("UntrustedHtml", {
    description: "Canonical HTML serialization without a safe-output proof.",
  })
);

/**
 * **Example** (Decoding untrusted HTML)
 *
 * ```ts
 * import { UntrustedHtml } from "@beep/html/Html.serialize"
 * import * as Result from "effect/Result";
 * import * as S from "effect/Schema"
 *
 * const decoded = S.decodeUnknownResult(UntrustedHtml)("<p>hello</p>")
 * if (Result.isSuccess(decoded)) {
 *   const html: UntrustedHtml = decoded.success
 *   console.log(html)
 * }
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type UntrustedHtml = typeof UntrustedHtml.Type;

// oxlint-disable-next-line no-restricted-globals -- weak keys, so that a dropped object is not retained
const safeHtmlStrings = new WeakMap<object, string>();

declare const safeHtmlProof: unique symbol;

class SafeHtmlValue {
  private declare readonly [safeHtmlProof]: true;

  static readonly is = (value: unknown): value is SafeHtmlValue => P.isObject(value) && safeHtmlStrings.has(value);

  constructor() {
    Reflect.setPrototypeOf(this, null);
  }
}

const issueSafeHtml = (html: string): SafeHtmlValue => {
  const value = new SafeHtmlValue();
  safeHtmlStrings.set(value, html);
  // oxlint-disable-next-line no-restricted-properties -- an issued proof must stay immutable for JavaScript callers
  Object.freeze(value);
  return value;
};

/**
 * Opaque, runtime-issued HTML string accepted by the safe-output policy.
 *
 * **Details**
 *
 * Unlike a structural brand, callers cannot manufacture this value from an
 * arbitrary string through a public constructor or schema decode.
 *
 * **Example** (Check SafeHtml provenance)
 *
 * ```ts import.meta.vitest name="Check SafeHtml provenance"
 * import { conform } from "@beep/html/Html.conformance"
 * import { enforceSafeHtml } from "@beep/html/Html.policy"
 * import { Fragment } from "@beep/html/Html.model"
 * import { SafeHtml, serializeSafe } from "@beep/html/Html.serialize"
 * import * as Effect from "effect/Effect";
 * import * as S from "effect/Schema"
 *
 * const html = Effect.runSync(
 *   conform(Fragment.make({ children: [] })).pipe(
 *     Effect.flatMap(enforceSafeHtml),
 *     Effect.flatMap(serializeSafe)
 *   )
 * )
 * S.is(SafeHtml)(html) // => true
 * S.is(SafeHtml)({ ...html }) // => false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const SafeHtml = S.declare(SafeHtmlValue.is).pipe(
  $I.annoteSchema("SafeHtml", {
    description: "Opaque HTML string issued only after conformance and safe-policy validation.",
  })
);

/**
 * **Example** (Producing SafeHtml value)
 *
 * ```ts import.meta.vitest name="Producing SafeHtml value"
 * import { conform } from "@beep/html/Html.conformance"
 * import { enforceSafeHtml } from "@beep/html/Html.policy"
 * import { Fragment } from "@beep/html/Html.model"
 * import { safeHtmlValue, serializeSafe } from "@beep/html/Html.serialize"
 * import type { SafeHtml } from "@beep/html/Html.serialize"
 * import * as Effect from "effect/Effect";
 * const html: SafeHtml = Effect.runSync(
 *   conform(Fragment.make({ children: [] })).pipe(
 *     Effect.flatMap(enforceSafeHtml),
 *     Effect.flatMap(serializeSafe)
 *   )
 * )
 * safeHtmlValue(html) // => ""
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type SafeHtml = typeof SafeHtml.Type;

/**
 * Rules reported when canonical serialization cannot preserve an AST.
 *
 * **Example** (Checking serialize rule)
 *
 * ```ts import.meta.vitest name="Checking serialize rule"
 * import { HtmlSerializeRule } from "@beep/html/Html.serialize"
 *
 * HtmlSerializeRule.is.rawTextEndTag("rawTextEndTag") // => true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const HtmlSerializeRule = LiteralKit([
  "encodingFailure",
  "invalidProof",
  "invalidNode",
  "invalidAttribute",
  "nonCanonicalDoctype",
  "rawTextEndTag",
  "plaintextElement",
]).pipe(
  $I.annoteSchema("HtmlSerializeRule", {
    description: "Rule identifier emitted by canonical HTML serialization.",
  })
);

/**
 * **Example** (Decoding serialize rule)
 *
 * ```ts import.meta.vitest name="Decoding serialize rule"
 * import { HtmlSerializeRule } from "@beep/html/Html.serialize"
 * import * as Result from "effect/Result";
 * import * as S from "effect/Schema"
 *
 * const decoded = S.decodeUnknownResult(HtmlSerializeRule)("rawTextEndTag")
 * if (Result.isSuccess(decoded)) {
 *   const rule: HtmlSerializeRule = decoded.success
 *   rule // => "rawTextEndTag"
 * }
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type HtmlSerializeRule = typeof HtmlSerializeRule.Type;

/**
 * Typed canonical-serialization failure.
 *
 * **Example** (Constructing serialize error)
 *
 * ```ts import.meta.vitest name="Constructing serialize error"
 * import { HtmlSerializeError } from "@beep/html/Html.serialize"
 *
 * const error = HtmlSerializeError.make({
 *   path: [],
 *   rule: "invalidNode",
 *   message: "Invalid node"
 * })
 * error._tag // => "HtmlSerializeError"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class HtmlSerializeError extends S.TaggedError<HtmlSerializeError, { readonly brand: unique symbol }>(
  $I`HtmlSerializeError`
)(
  "HtmlSerializeError",
  {
    path: S.Array(S.String),
    rule: HtmlSerializeRule,
    message: S.String,
  },
  $I.annoteError<HtmlSerializeError>("HtmlSerializeError", {
    description: "Canonical HTML serialization could not preserve the modeled AST.",
  })
) {}

type RuntimeNode = {
  readonly [key: PropertyKey]: unknown;
  readonly _tag: string;
};

type RuntimeForeignNode = RuntimeNode & {
  readonly name: ForeignElementName;
  readonly namespace: ForeignNamespace;
};

type RuntimeStringNode = RuntimeNode & {
  readonly value: string;
};

const isRuntimeNode = (value: unknown): value is RuntimeNode => P.isObject(value) && P.isString(value._tag);
const isForeignNamespace = S.is(ForeignNamespace);
const isRuntimeTextOrCommentNode = P.or(P.isTagged("#text"), P.isTagged("#comment"));

const isRuntimeStringNode = (node: RuntimeNode, tag: "#comment" | "#text"): node is RuntimeStringNode => {
  const value = node.value;
  return P.isTagged(tag)(node) && P.isString(value);
};

const isRuntimeForeignNode = (node: RuntimeNode): node is RuntimeForeignNode => {
  const name = node.name;
  const namespace = node.namespace;
  return (
    P.isTagged("#foreign")(node) &&
    P.isString(name) &&
    isForeignNamespace(namespace) &&
    isForeignElementNameFixedPoint(namespace, name)
  );
};

const runtimeChildren = (node: RuntimeNode): ReadonlyArray<RuntimeNode> => {
  /* istanbul ignore else -- every encoded container node has a generated array-valued children field. Owner: @beep/html. Exit: the encoded node type carries array-valued children for container nodes. */
  if (A.isArray(node.children)) return A.filter(node.children, isRuntimeNode);
  /* istanbul ignore next -- the HtmlRoot encoder guarantees array-valued children for container nodes. Owner: @beep/html. Exit: the encoded node type carries array-valued children for container nodes. */
  return A.emptyReadonly();
};

const runtimeForeignAttributeEntries = (node: RuntimeNode): ReadonlyArray<readonly [string, unknown]> =>
  P.isObject(node.attributes) ? Struct.entries(node.attributes) : A.emptyReadonly();

const isStructuralElementField = (tag: HtmlTag, name: string): boolean =>
  name === "_tag" || name === "children" || (name === "content" && ELEMENT_META[tag].textMode !== "normal");

const escapeText: (value: string) => string = flow(
  Str.replaceAll("&", "&amp;"),
  Str.replaceAll("<", "&lt;"),
  Str.replaceAll(">", "&gt;")
);

const escapeAttribute: (value: string) => string = flow(
  Str.replaceAll("&", "&amp;"),
  Str.replaceAll('"', "&quot;"),
  Str.replaceAll("<", "&lt;"),
  Str.replaceAll(">", "&gt;")
);

const makeError = (path: ReadonlyArray<string>, rule: HtmlSerializeRule, message: string): HtmlSerializeError =>
  HtmlSerializeError.make({ path, rule, message });

const validateScalarString = (
  value: string,
  path: ReadonlyArray<string>,
  description: string
): Effect.Effect<string, HtmlSerializeError> =>
  invalidScalarPattern.test(value)
    ? Effect.fail(makeError(path, "invalidNode", `${description} contains a NUL code point or lone UTF-16 surrogate`))
    : Effect.succeed(value);

const serializeAttribute = (
  name: string,
  value: unknown,
  path: ReadonlyArray<string>
): Effect.Effect<string, HtmlSerializeError> => {
  if (value === true || (value === "" && isBooleanAttributeName(name))) {
    return Effect.succeed(` ${name}`);
  }
  if (P.isString(value)) {
    return validateScalarString(value, A.append(path, name), `Attribute ${name}`).pipe(
      Effect.map((scalar) => ` ${name}="${escapeAttribute(scalar)}"`)
    );
  }
  /* istanbul ignore else -- encoded scalar attributes are presence booleans, strings, or numbers. Owner: @beep/html. Exit: serializeAttribute takes the encoded scalar attribute type. */
  if (P.isNumber(value)) {
    return Effect.succeed(` ${name}="${value}"`);
  }
  return Effect.fail(
    makeError(A.append(path, name), "invalidAttribute", `Attribute ${name} has no serializable scalar value`)
  );
};

const serializeDataset = (
  value: unknown,
  path: ReadonlyArray<string>
): Effect.Effect<ReadonlyArray<string>, HtmlSerializeError> => {
  /* istanbul ignore else -- HtmlRoot encoding emits dataset only from its generated record schema. Owner: @beep/html. Exit: serializeDataset takes the encoded dataset record type. */
  if (P.isObject(value)) {
    return Effect.forEach(
      pipe(Struct.entries(value), A.sort(byEntryName)),
      ([key, entry]) => serializeAttribute(`data-${key}`, entry, path),
      { concurrency: 1 }
    );
  }
  return Effect.fail(
    makeError(A.append(path, "dataset"), "invalidAttribute", "The dataset attribute must be an object")
  );
};

const serializeAttributes = Effect.fn("Html.serializeAttributes")(function* (
  node: RuntimeNode,
  tag: HtmlTag,
  path: ReadonlyArray<string>
) {
  const chunks = yield* Effect.forEach(
    pipe(
      Struct.entries(node),
      A.filter(([name]) => !isStructuralElementField(tag, name)),
      A.sort(byEntryName)
    ),
    ([name, value]) =>
      name === "dataset" ? serializeDataset(value, path) : serializeAttribute(name, value, path).pipe(Effect.map(A.of)),
    { concurrency: 1 }
  );
  return pipe(chunks, A.flatten, A.join(""));
});

const serializeForeignAttributes = (
  value: unknown,
  namespace: "svg" | "mathml",
  path: ReadonlyArray<string>
): Effect.Effect<string, HtmlSerializeError> => {
  /* istanbul ignore else -- HtmlRoot encoding emits foreign attributes only from its generated record schema. Owner: @beep/html. Exit: serializeForeignAttributes takes the encoded foreign attribute record type. */
  if (P.isObject(value)) {
    return Effect.forEach(
      pipe(Struct.entries(value), A.sort(byEntryName)),
      ([name, entry]) =>
        !isForeignAttributeName(name) || !isForeignAttributeNameFixedPoint(namespace, name)
          ? Effect.fail(
              makeError(
                A.append(path, name),
                "invalidAttribute",
                `Foreign attribute ${name} is not a browser-fixed XML-style attribute name`
              )
            )
          : serializeAttribute(name, entry, path),
      { concurrency: 1, discard: false }
    ).pipe(Effect.map(A.join("")));
  }
  return Effect.fail(
    makeError(A.append(path, "attributes"), "invalidAttribute", "Foreign attributes must be an object")
  );
};

const serializeChildren = Effect.fn("Html.serializeChildren")(function* (
  children: ReadonlyArray<RuntimeNode>,
  path: ReadonlyArray<string>
) {
  const output = yield* Effect.forEach(
    children,
    (child, index) => serializeRuntimeNode(child, A.append(path, `children.${index}`)),
    { concurrency: 1 }
  );
  return pipe(output, A.join(""));
});

const serializeForeignChildren = Effect.fn("Html.serializeForeignChildren")(function* (
  parent: RuntimeForeignNode,
  path: ReadonlyArray<string>
) {
  const parentAttributes = runtimeForeignAttributeEntries(parent);
  const output = yield* Effect.forEach(
    runtimeChildren(parent),
    (child, index) => {
      const childPath = A.append(path, `children.${index}`);

      if (isRuntimeTextOrCommentNode(child)) {
        return serializeRuntimeNode(child, childPath);
      }
      if (isRuntimeForeignNode(child)) {
        return isForeignChildAtForeignBoundary(
          { attributes: parentAttributes, name: parent.name, namespace: parent.namespace },
          { attributes: runtimeForeignAttributeEntries(child), name: child.name, namespace: child.namespace }
        )
          ? serializeRuntimeNode(child, childPath)
          : Effect.fail(
              makeError(
                childPath,
                "invalidNode",
                "The foreign child would change namespace or escape its opaque parent during HTML parsing"
              )
            );
      }
      return isHtmlTag(child._tag) &&
        isHtmlChildAtForeignBoundary({ attributes: parentAttributes, name: parent.name, namespace: parent.namespace })
        ? serializeRuntimeNode(child, childPath)
        : Effect.fail(
            makeError(
              childPath,
              "invalidNode",
              "HTML elements can occur inside opaque foreign content only at a modeled integration point"
            )
          );
    },
    { concurrency: 1 }
  );
  return pipe(output, A.join(""));
});

const serializeCanonicalDoctype = (
  value: unknown,
  path: ReadonlyArray<string>
): Effect.Effect<string, HtmlSerializeError> =>
  isRuntimeNode(value) &&
  value._tag === "#doctype" &&
  value.name === "html" &&
  value.publicId === undefined &&
  value.systemId === undefined
    ? Effect.succeed("<!doctype html>")
    : Effect.fail(
        makeError(
          A.append(path, "doctype"),
          "nonCanonicalDoctype",
          "Only the canonical <!doctype html> declaration is serializable"
        )
      );

const serializeTextContent = (
  tag: HtmlTag,
  content: string,
  path: ReadonlyArray<string>
): Effect.Effect<string, HtmlSerializeError> =>
  validateScalarString(content, A.append(path, "content"), `Text content for <${tag}>`).pipe(
    Effect.flatMap((scalar) =>
      Match.value(ELEMENT_META[tag].textMode).pipe(
        Match.when("normal", () => Effect.succeed(escapeText(scalar))),
        Match.when("rcdata", () => Effect.succeed(escapeText(scalar))),
        Match.when("raw-text", () =>
          Str.includes(`</${Str.toLowerCase(tag)}`)(Str.toLowerCase(scalar))
            ? Effect.fail(
                makeError(
                  A.append(path, "content"),
                  "rawTextEndTag",
                  `Raw text for <${tag}> contains its own end-tag opener`
                )
              )
            : Effect.succeed(scalar)
        ),
        Match.when("plaintext", () =>
          Effect.fail(
            makeError(
              path,
              "plaintextElement",
              "The <plaintext> element cannot be serialized without consuming the remainder of the document"
            )
          )
        ),
        Match.exhaustive
      )
    )
  );

const serializeElement = Effect.fn("Html.serializeElement")(function* (
  node: RuntimeNode,
  tag: HtmlTag,
  path: ReadonlyArray<string>
) {
  const attributes = yield* serializeAttributes(node, tag, A.append(path, "attributes"));
  const opening = `<${tag}${attributes}>`;
  if (ELEMENT_META[tag].void) return opening;

  const content = P.isString(node.content)
    ? yield* serializeTextContent(tag, node.content, path)
    : yield* serializeChildren(runtimeChildren(node), path);

  return `${opening}${content}</${tag}>`;
});

const serializeForeignNode = (
  node: RuntimeForeignNode,
  path: ReadonlyArray<string>
): Effect.Effect<string, HtmlSerializeError> => {
  const attributes = P.isUndefined(node.attributes)
    ? Effect.succeed("")
    : serializeForeignAttributes(node.attributes, node.namespace, A.append(path, "attributes"));
  return Effect.all(
    [
      Effect.succeed(`<${node.name}`),
      attributes,
      Effect.succeed(">"),
      serializeForeignChildren(node, path),
      Effect.succeed(`</${node.name}>`),
    ],
    { concurrency: 1 }
  ).pipe(Effect.map(A.join("")));
};

const serializeRuntimeNode = (
  node: RuntimeNode,
  path: ReadonlyArray<string>
): Effect.Effect<string, HtmlSerializeError> => {
  if (isRuntimeStringNode(node, "#text")) {
    return validateScalarString(node.value, A.append(path, "value"), "Text node").pipe(Effect.map(escapeText));
  }
  if (isRuntimeStringNode(node, "#comment")) {
    return validateScalarString(node.value, A.append(path, "value"), "Comment node").pipe(
      Effect.map((value) => `<!--${value}-->`)
    );
  }
  if (node._tag === "#fragment") {
    return serializeChildren(runtimeChildren(node), path);
  }
  if (node._tag === "#document") {
    const doctype = node.doctype === undefined ? Effect.succeed("") : serializeCanonicalDoctype(node.doctype, path);
    return Effect.all([doctype, serializeChildren(runtimeChildren(node), path)], { concurrency: 1 }).pipe(
      Effect.map(A.join(""))
    );
  }
  if (isRuntimeForeignNode(node)) return serializeForeignNode(node, path);
  return isHtmlTag(node._tag)
    ? serializeElement(node, node._tag, path)
    : Effect.fail(makeError(path, "invalidNode", `Unknown HTML AST node ${node._tag}`));
};

const serializeRoot = Effect.fn("Html.serializeRoot")(function* (root: HtmlRoot.Type) {
  const encoded = yield* Result.match(encodeHtmlRootResult(root), {
    onFailure: () =>
      Effect.fail(makeError([], "encodingFailure", "The HTML root did not satisfy its generated schema")),
    onSuccess: Effect.succeed,
  });
  /* istanbul ignore next -- a successful HtmlRoot encoding always yields an object with a string discriminator. Owner: @beep/html. Exit: encodeHtmlRootResult returns a typed runtime node. */
  if (!isRuntimeNode(encoded)) {
    return yield* makeError([], "encodingFailure", "The encoded HTML root was not an object node");
  }
  return yield* serializeRuntimeNode(encoded, []);
});

/**
 * Canonically serializes an arbitrary modeled HTML root.
 *
 * **Details**
 *
 * The result is deliberately marked untrusted. Use {@link serializeSafe} when
 * the output is intended for an HTML injection sink.
 *
 * **Example** (Serializing empty fragment)
 *
 * ```ts import.meta.vitest name="Serializing empty fragment"
 * import { Fragment } from "@beep/html/Html.model"
 * import { serialize, untrustedHtmlValue } from "@beep/html/Html.serialize"
 * import * as Effect from "effect/Effect";
 * const html = Effect.runSync(serialize(Fragment.make({ children: [] })))
 * untrustedHtmlValue(html) // => ""
 * ```
 *
 * @effects Fails with {@link HtmlSerializeError} when the modeled root
 * contains a value that cannot be emitted safely in its HTML serialization
 * context.
 * @category serialization
 * @since 0.0.0
 */
export const serialize: (root: HtmlRoot.Type) => Effect.Effect<UntrustedHtml, HtmlSerializeError> = flow(
  serializeRoot,
  Effect.map(UntrustedHtml.make)
);

/**
 * Canonically serializes a conformance proof as untrusted HTML.
 *
 * **Example** (Serializing conformance proof)
 *
 * ```ts import.meta.vitest name="Serializing conformance proof"
 * import { conform } from "@beep/html/Html.conformance"
 * import { Fragment } from "@beep/html/Html.model"
 * import { serializeConformant, untrustedHtmlValue } from "@beep/html/Html.serialize"
 * import * as Effect from "effect/Effect";
 * const html = Effect.runSync(
 *   conform(Fragment.make({ children: [] })).pipe(Effect.flatMap(serializeConformant))
 * )
 * untrustedHtmlValue(html) // => ""
 * ```
 *
 * @effects Reads the module-issued conformance proof and fails with
 * {@link HtmlSerializeError} when contextual serialization rejects a modeled
 * value.
 * @category serialization
 * @since 0.0.0
 */
export const serializeConformant: (value: ConformantHtml) => Effect.Effect<UntrustedHtml, HtmlSerializeError> = flow(
  conformantRoot,
  serialize
);

const revalidateSafeHtmlAst = (value: SafeHtmlAst): Effect.Effect<HtmlRoot.Type, HtmlSerializeError> =>
  isSafeHtmlAst(value)
    ? conform(safeHtmlAstRoot(value)).pipe(
        Effect.flatMap(enforceSafeHtml),
        Effect.mapBoth({
          onFailure: () =>
            makeError(
              [],
              "invalidProof",
              "The safe-HTML proof failed defense-in-depth conformance or policy revalidation"
            ),
          onSuccess: safeHtmlAstRoot,
        })
      )
    : Effect.fail(makeError([], "invalidProof", "The safe-HTML value was not issued by this module"));

/**
 * Canonically serializes a safe-AST proof and issues opaque {@link SafeHtml}.
 *
 * **Example** (Issuing opaque SafeHtml)
 *
 * ```ts import.meta.vitest name="Issuing opaque SafeHtml"
 * import { conform } from "@beep/html/Html.conformance"
 * import { enforceSafeHtml } from "@beep/html/Html.policy"
 * import { Fragment } from "@beep/html/Html.model"
 * import { safeHtmlValue, serializeSafe } from "@beep/html/Html.serialize"
 * import * as Effect from "effect/Effect";
 * const html = Effect.runSync(
 *   conform(Fragment.make({ children: [] })).pipe(
 *     Effect.flatMap(enforceSafeHtml),
 *     Effect.flatMap(serializeSafe)
 *   )
 * )
 * safeHtmlValue(html) // => ""
 * ```
 *
 * @effects Revalidates conformance and safe-output policy before
 * serialization, failing with {@link HtmlSerializeError} for an invalid proof
 * or rejected modeled value.
 * @category serialization
 * @since 0.0.0
 */
export const serializeSafe: (value: SafeHtmlAst) => Effect.Effect<SafeHtml, HtmlSerializeError> = flow(
  revalidateSafeHtmlAst,
  Effect.flatMap(serializeRoot),
  Effect.map(issueSafeHtml)
);

/**
 * Extracts the string from an untrusted canonical serialization.
 *
 * **Example** (Extracting untrusted string)
 *
 * ```ts import.meta.vitest name="Extracting untrusted string"
 * import { Fragment } from "@beep/html/Html.model"
 * import { serialize, untrustedHtmlValue } from "@beep/html/Html.serialize"
 * import * as Effect from "effect/Effect";
 * const html = Effect.runSync(serialize(Fragment.make({ children: [] })))
 * untrustedHtmlValue(html) // => ""
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const untrustedHtmlValue: (value: UntrustedHtml) => string = identity;

/**
 * Extracts the string from opaque, policy-proven HTML.
 *
 * **Details**
 *
 * Keep the {@link SafeHtml} wrapper until the final browser or framework sink
 * so trust provenance remains visible in intermediate APIs.
 *
 * **Example** (Extracting safe HTML string)
 *
 * ```ts import.meta.vitest name="Extracting safe HTML string"
 * import { conform } from "@beep/html/Html.conformance"
 * import { enforceSafeHtml } from "@beep/html/Html.policy"
 * import { Fragment } from "@beep/html/Html.model"
 * import { safeHtmlValue, serializeSafe } from "@beep/html/Html.serialize"
 * import * as Effect from "effect/Effect";
 * const html = Effect.runSync(
 *   conform(Fragment.make({ children: [] })).pipe(
 *     Effect.flatMap(enforceSafeHtml),
 *     Effect.flatMap(serializeSafe)
 *   )
 * )
 * safeHtmlValue(html) // => ""
 * ```
 *
 * @category getters
 * @since 0.0.0
 */
export const safeHtmlValue = (value: SafeHtml): string =>
  pipe(
    safeHtmlStrings.get(value),
    O.fromUndefinedOr,
    O.getOrThrowWith(() => makeError([], "invalidProof", "Invalid SafeHtml issuer proof"))
  );
