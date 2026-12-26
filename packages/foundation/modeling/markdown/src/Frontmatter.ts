/**
 * The frontmatter codec contract and the typed errors a codec fails with.
 *
 * **Details**
 *
 * The codec itself is deliberately not defined or re-exported here: a
 * consumer that only needs the contract does not load the yaml engine that
 * `YamlFrontmatter` brings.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $MarkdownId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import { FrontmatterFormat } from "./MarkdownNode.ts";
import type { Frontmatter as FrontmatterNode } from "./MarkdownNode.ts";

const $I = $MarkdownId.create("Frontmatter");

/**
 * **Details**
 *
 * The mismatch is detected before any parsing happens, so `cause`-free: the
 * node's `format` marker and the codec's declared `format` simply disagree.
 * Route on the `"FrontmatterFormatMismatchError"` tag with `Effect.catchTag`.
 *
 * **Example** (Inspect FrontmatterFormatMismatchError diagnostics)
 *
 * ```ts
 * import { FrontmatterFormatMismatchError } from "@beep/markdown/Frontmatter";
 *
 * const error = FrontmatterFormatMismatchError.make({ expected: "yaml", actual: "toml" });
 * console.log(error.message) // frontmatter format mismatch: the yaml codec cannot decode a toml capture
 * ```
 *
 * @public
 * @category errors
 * @since 0.0.0
 */
export class FrontmatterFormatMismatchError extends S.TaggedError<
  FrontmatterFormatMismatchError,
  { readonly brand: unique symbol }
>($I`FrontmatterFormatMismatchError`)(
  "FrontmatterFormatMismatchError",
  {
    /** The format the codec decodes. */
    expected: FrontmatterFormat.pipe(
      $I.annoteKey("FrontmatterFormatMismatchError.expected", { description: "The format the codec decodes." })
    ),
    /** The format the capture node actually carries. */
    actual: FrontmatterFormat.pipe(
      $I.annoteKey("FrontmatterFormatMismatchError.actual", {
        description: "The format the capture node actually carries.",
      })
    ),
  },
  $I.annoteError<FrontmatterFormatMismatchError>("FrontmatterFormatMismatchError", {
    description:
      "Indicates that a frontmatter codec was handed a capture of a different format — a yaml codec applied to a `+++` toml capture, for example.",
  })
) {
  /**
   * Describes the incompatible codec and capture formats.
   *
   * **Example** (Read the FrontmatterFormatMismatchError message)
   *
   * ```ts
   * import { FrontmatterFormatMismatchError } from "@beep/markdown/Frontmatter";
   *
   * const error = FrontmatterFormatMismatchError.make({ expected: "yaml", actual: "toml" });
   * console.log(error.message) // frontmatter format mismatch: the yaml codec cannot decode a toml capture
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  override get message(): string {
    return `frontmatter format mismatch: the ${this.expected} codec cannot decode a ${this.actual} capture`;
  }
}

/**
 * **Details**
 *
 * The underlying format package's failure is preserved structurally in
 * `cause` — never stringified — so a consumer can reach the positioned
 * diagnostics the format engines carry. Route on the
 * `"FrontmatterDecodeError"` tag with `Effect.catchTag`.
 *
 * **Example** (Inspect FrontmatterDecodeError diagnostics)
 *
 * ```ts
 * import { FrontmatterDecodeError } from "@beep/markdown/Frontmatter";
 *
 * const error = FrontmatterDecodeError.make({ format: "yaml", cause: new Error("invalid YAML") });
 * console.log(error.message) // frontmatter yaml content failed to parse
 * ```
 *
 * @public
 * @category errors
 * @since 0.0.0
 */
export class FrontmatterDecodeError extends S.TaggedError<FrontmatterDecodeError, { readonly brand: unique symbol }>(
  $I`FrontmatterDecodeError`
)(
  "FrontmatterDecodeError",
  {
    /** The format that failed to parse. */
    format: FrontmatterFormat.pipe(
      $I.annoteKey("FrontmatterDecodeError.format", { description: "The format that failed to parse." })
    ),
    /** The underlying format-package failure, preserved structurally. */
    cause: S.Defect().pipe(
      $I.annoteKey("FrontmatterDecodeError.cause", {
        description: "The underlying format-package failure, preserved structurally.",
      })
    ),
  },
  $I.annoteError<FrontmatterDecodeError>("FrontmatterDecodeError", {
    description: "Indicates that a frontmatter capture's content failed to parse in its declared format.",
  })
) {
  /**
   * Describes which frontmatter format failed to parse.
   *
   * **Example** (Read the FrontmatterDecodeError message)
   *
   * ```ts
   * import { FrontmatterDecodeError } from "@beep/markdown/Frontmatter";
   *
   * const error = FrontmatterDecodeError.make({ format: "yaml", cause: new Error("invalid YAML") });
   * console.log(error.message) // frontmatter yaml content failed to parse
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  override get message(): string {
    return `frontmatter ${this.format} content failed to parse`;
  }
}

/**
 * **Details**
 *
 * The exact mirror of {@link FrontmatterDecodeError} on the write side: the
 * underlying format package's failure is preserved structurally in `cause` —
 * never stringified — so a consumer can reach the typed stringify error the
 * format engine carries (a `YamlStringifyError`, for example). Route on the
 * `"FrontmatterEncodeError"` tag with `Effect.catchTag`.
 *
 * **Example** (Inspect FrontmatterEncodeError diagnostics)
 *
 * ```ts
 * import { FrontmatterEncodeError } from "@beep/markdown/Frontmatter";
 *
 * const error = FrontmatterEncodeError.make({ format: "json", cause: new Error("circular reference") });
 * console.log(error.message) // frontmatter json content failed to serialize
 * ```
 *
 * @public
 * @category errors
 * @since 0.0.0
 */
export class FrontmatterEncodeError extends S.TaggedError<FrontmatterEncodeError, { readonly brand: unique symbol }>(
  $I`FrontmatterEncodeError`
)(
  "FrontmatterEncodeError",
  {
    /** The format that failed to serialize. */
    format: FrontmatterFormat.pipe(
      $I.annoteKey("FrontmatterEncodeError.format", { description: "The format that failed to serialize." })
    ),
    /** The underlying format-package failure, preserved structurally. */
    cause: S.Defect().pipe(
      $I.annoteKey("FrontmatterEncodeError.cause", {
        description: "The underlying format-package failure, preserved structurally.",
      })
    ),
  },
  $I.annoteError<FrontmatterEncodeError>("FrontmatterEncodeError", {
    description: "Indicates that frontmatter data failed to serialize in a codec's format.",
  })
) {
  /**
   * Describes which frontmatter format failed to serialize.
   *
   * **Example** (Read the FrontmatterEncodeError message)
   *
   * ```ts
   * import { FrontmatterEncodeError } from "@beep/markdown/Frontmatter";
   *
   * const error = FrontmatterEncodeError.make({ format: "json", cause: new Error("circular reference") });
   * console.log(error.message) // frontmatter json content failed to serialize
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  override get message(): string {
    return `frontmatter ${this.format} content failed to serialize`;
  }
}

/**
 * **Details**
 *
 * `"DuplicateKey"` — distinct yaml keys collide after projection to JSON
 * strings: `1` and `"1"`, `true` and `"true"`, a null key and `""`, or an
 * alias key and its anchor's key. The yaml engine rejects source-level
 * duplicates itself.
 * `"ComplexKey"` — a yaml mapping key is a collection, or an alias to one;
 * a JSON object key is a string.
 * `"SetCollection"` — a yaml `!!set`, which has no JSON counterpart.
 *
 * **Example** (Recognize a duplicate-key reason)
 *
 * ```ts
 * import { FrontmatterKeyIssue } from "@beep/markdown/Frontmatter";
 *
 * console.log(FrontmatterKeyIssue.is.DuplicateKey("DuplicateKey")) // true
 * ```
 *
 * @public
 * @category schemas
 * @since 0.0.0
 */
export const FrontmatterKeyIssue = LiteralKit(["DuplicateKey", "ComplexKey", "SetCollection"]).pipe(
  $I.annoteSchema("FrontmatterKeyIssue", {
    description: "Why a parsed frontmatter capture has no faithful JSON-object reading.",
  })
);

/**
 * @public
 * @category type-level
 * @since 0.0.0
 */
export type FrontmatterKeyIssue = typeof FrontmatterKeyIssue.Type;

/**
 * **Details**
 *
 * Carried as the `cause` of a {@link FrontmatterDecodeError}, the same place
 * the engine's own parse failure sits, so every rejected capture has one
 * outer shape. `offset` and `length` locate the offending key or collection
 * within the capture's raw value. The engine itself is unchanged:
 * `Yaml.parse` keeps its general-purpose projection, and only the
 * frontmatter codec applies this stricter check.
 *
 * **Example** (Read a FrontmatterKeyError from colliding yaml keys)
 *
 * ```ts
 * import { FrontmatterDecodeError, FrontmatterKeyError } from "@beep/markdown/Frontmatter";
 * import { Frontmatter } from "@beep/markdown/MarkdownNode";
 * import { YamlFrontmatter } from "@beep/markdown/YamlFrontmatter";
 * import * as Result from "effect/Result";
 * import * as S from "effect/Schema";
 *
 * const result = YamlFrontmatter.decodeResult(Frontmatter.make({ format: "yaml", value: '1: a\n"1": b\n' }));
 * if (Result.isFailure(result) && S.is(FrontmatterDecodeError)(result.failure)) {
 *   const cause = result.failure.cause;
 *   console.log(S.is(FrontmatterKeyError)(cause) && cause.reason) // DuplicateKey
 * }
 * ```
 *
 * @public
 * @category errors
 * @since 0.0.0
 */
export class FrontmatterKeyError extends S.TaggedError<FrontmatterKeyError, { readonly brand: unique symbol }>(
  $I`FrontmatterKeyError`
)(
  "FrontmatterKeyError",
  {
    /** Why the capture has no faithful JSON-object reading. */
    reason: FrontmatterKeyIssue.pipe(
      $I.annoteKey("FrontmatterKeyError.reason", {
        description: "Why the capture has no faithful JSON-object reading.",
      })
    ),
    /** Offset of the offending key or collection within the capture's raw value. */
    offset: S.Finite.pipe(
      $I.annoteKey("FrontmatterKeyError.offset", {
        description: "Offset of the offending key or collection within the capture's raw value.",
      })
    ),
    /** Length of the offending key or collection. */
    length: S.Finite.pipe(
      $I.annoteKey("FrontmatterKeyError.length", { description: "Length of the offending key or collection." })
    ),
  },
  $I.annoteError<FrontmatterKeyError>("FrontmatterKeyError", {
    description: "Indicates that a frontmatter capture parsed, but its keys have no faithful JSON-object reading.",
  })
) {
  /**
   * Describes the rejected key and where it sits.
   *
   * **Example** (Read the FrontmatterKeyError message)
   *
   * ```ts
   * import { FrontmatterKeyError } from "@beep/markdown/Frontmatter";
   *
   * const error = FrontmatterKeyError.make({ reason: "ComplexKey", offset: 2, length: 6 });
   * console.log(error.message) // frontmatter key rejected: ComplexKey at offset 2
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  override get message(): string {
    return `frontmatter key rejected: ${this.reason} at offset ${this.offset}`;
  }
}

/**
 * A frontmatter codec: how to turn a raw `Frontmatter` capture into decoded
 * data, and data back into a serialized frontmatter body.
 *
 * **Details**
 *
 * The built-in codec is `YamlFrontmatter`, a module of its own over
 * `@beep/yaml`, so this contract loads no engine.
 *
 * A codec checks the capture's `format` marker before parsing and fails with
 * {@link FrontmatterFormatMismatchError} when handed the wrong format;
 * unparseable content fails with {@link FrontmatterDecodeError} carrying the
 * format package's failure structurally.
 *
 * `encode` is the mirror: it serializes data to the body text that belongs
 * between the fences — never the fences themselves, which are
 * format-determined and rendered by `FrontmatterSource.join`. The engine's
 * native output is returned as-is; `join` adds a missing final line
 * terminator when fencing. Serialization failures — a circular reference, a value the format cannot
 * represent — fail with {@link FrontmatterEncodeError} carrying the format
 * package's failure structurally.
 *
 * Every direction has a synchronous `Result` twin (`decodeResult`,
 * `encodeResult`) for sync string builders; the `Effect` forms are defined
 * in terms of them, so the two can never disagree.
 *
 * **Example** (Build a codec over a format engine)
 *
 * ```ts
 * import { FrontmatterCodec } from "@beep/markdown/Frontmatter";
 * import { Frontmatter } from "@beep/markdown/MarkdownNode";
 * import * as Result from "effect/Result";
 *
 * const codec = FrontmatterCodec.make(
 *   "json",
 *   (text) => Result.try({ try: (): unknown => JSON.parse(text), catch: (cause) => cause }),
 *   (data) => Result.succeed(JSON.stringify(data))
 * );
 * const decoded = codec.decodeResult(Frontmatter.make({ format: "json", value: "{\"a\":1}" }));
 * console.log(Result.isSuccess(decoded)); // true
 * ```
 *
 * @public
 * @category models
 * @since 0.0.0
 */
export class FrontmatterCodec {
  /**
   * Build a codec from a format and its engine's synchronous parse and
   * stringify functions.
   *
   * **Details**
   *
   * The engine failures are kept structurally as the `cause` of
   * {@link FrontmatterDecodeError} and {@link FrontmatterEncodeError}; the
   * format-marker check runs before `parse` is ever called.
   *
   * **Example** (Build a JSON codec)
   *
   * ```ts
   * import { FrontmatterCodec } from "@beep/markdown/Frontmatter";
   * import * as Result from "effect/Result";
   *
   * const codec = FrontmatterCodec.make(
   *   "json",
   *   (text) => Result.try({ try: (): unknown => JSON.parse(text), catch: (cause) => cause }),
   *   (data) => Result.succeed(JSON.stringify(data))
   * );
   * console.log(codec.format); // json
   * ```
   *
   * @param format - The format this codec decodes and encodes.
   * @param parse - The engine's synchronous parse of a capture's raw value.
   * @param stringify - The engine's synchronous serialization of data.
   * @returns The codec.
   * @category constructors
   * @since 0.0.0
   */
  static make(
    format: FrontmatterFormat,
    parse: (text: string) => Result.Result<unknown, unknown>,
    stringify: (data: unknown) => Result.Result<string, unknown>
  ): FrontmatterCodec {
    return new FrontmatterCodec(format, parse, stringify);
  }

  /**
   * The format this codec decodes and encodes.
   *
   * @since 0.0.0
   */
  readonly format: FrontmatterFormat;

  /**
   * Decode a capture node's raw value into data, synchronously.
   *
   * @since 0.0.0
   */
  readonly decodeResult: (
    node: FrontmatterNode
  ) => Result.Result<unknown, FrontmatterDecodeError | FrontmatterFormatMismatchError>;

  /**
   * Serialize data into a frontmatter body, without fences, synchronously.
   *
   * @since 0.0.0
   */
  readonly encodeResult: (data: unknown) => Result.Result<string, FrontmatterEncodeError>;

  /**
   * Decode a capture node's raw value into data.
   *
   * **Gotchas**
   *
   * An engine defect thrown while parsing surfaces as a defect of the
   * returned effect, never at call time.
   *
   * @since 0.0.0
   */
  readonly decode: (
    node: FrontmatterNode
  ) => Effect.Effect<unknown, FrontmatterDecodeError | FrontmatterFormatMismatchError>;

  /**
   * Serialize data into a frontmatter body, without fences.
   *
   * **Gotchas**
   *
   * An engine defect thrown while serializing surfaces as a defect of the
   * returned effect, never at call time.
   *
   * @since 0.0.0
   */
  readonly encode: (data: unknown) => Effect.Effect<string, FrontmatterEncodeError>;

  private constructor(
    format: FrontmatterFormat,
    parse: (text: string) => Result.Result<unknown, unknown>,
    stringify: (data: unknown) => Result.Result<string, unknown>
  ) {
    this.format = format;
    this.decodeResult = (node) =>
      node.format === format
        ? Result.mapError(parse(node.value), (cause) => FrontmatterDecodeError.make({ format, cause }))
        : Result.fail(FrontmatterFormatMismatchError.make({ expected: format, actual: node.format }));
    this.encodeResult = (data) =>
      Result.mapError(stringify(data), (cause) => FrontmatterEncodeError.make({ format, cause }));
    this.decode = Effect.fn("FrontmatterCodec.decode")((node: FrontmatterNode) =>
      Effect.suspend(() => Effect.fromResult(this.decodeResult(node)))
    );
    this.encode = Effect.fn("FrontmatterCodec.encode")((data: unknown) =>
      Effect.suspend(() => Effect.fromResult(this.encodeResult(data)))
    );
  }
}
