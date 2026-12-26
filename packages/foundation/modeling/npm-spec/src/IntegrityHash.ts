/**
 * The `IntegrityHash` brand: one concept covering the three textual integrity
 * forms the kit meets.
 *
 * **Details**
 *
 * - SRI form `<algo>-<base64>`: lockfiles' `ResolvedPackage.integrity` and
 *   npm `package-lock` entries.
 * - Corepack `<algo>.<hex>`: package-json's `packageManager` pin, the
 *   `name@version+sha512.<hex>` tail.
 * - Yarn `<cachekey>/<hex>`: yarn Berry `yarn.lock` `checksum` values (e.g.
 *   `10c0/<hex>`); a cache-versioned SHA-512 that does not name its algorithm.
 *
 * A branded string plus its taxonomy statics (`algorithmOf`, `isSri`,
 * `isCorepack`, `isYarnChecksum`) and a typed `decode`, mirroring
 * `DependencySpecifier`'s shape.
 *
 * `CorepackIntegrityHash` is the one narrowing the kit needs: the pin tail
 * `<name>@<version>+<integrity>` only ever carries the corepack form, and
 * `@beep/package-json`'s `PackageManager` consumes that export rather than
 * restricting the brand itself.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $NpmSpecId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import type * as Brand from "effect/Brand";

const $I = $NpmSpecId.create("IntegrityHash");

/**
 * **Details**
 * `sha224` appears only in the corepack form — corepack's own transparent
 * default pins emit it (e.g. `yarn@4.x+sha224.<hex>`) — and never in SRI,
 * whose specification names only `sha256`/`sha384`/`sha512` (plus legacy
 * `sha1`).
 *
 * **Example** (Recognizing a supported integrity algorithm)
 * ```ts
 * import { IntegrityAlgorithm } from "@beep/npm-spec/IntegrityHash";
 * import * as S from "effect/Schema";
 *
 * console.log(S.is(IntegrityAlgorithm)("sha224")); // true
 * console.log(IntegrityAlgorithm.Enum.sha512); // sha512
 * ```
 *
 * @public
 * @category schemas
 * @since 0.0.0
 */
export const IntegrityAlgorithm = LiteralKit(["sha1", "sha224", "sha256", "sha384", "sha512"]).pipe(
  $I.annoteSchema("IntegrityAlgorithm", {
    description: "The supported SRI and corepack integrity algorithm vocabulary.",
  })
);

/**
 * @category type-level
 * @since 0.0.0
 */
export type IntegrityAlgorithm = typeof IntegrityAlgorithm.Type;

const isIntegrityAlgorithm = S.is(IntegrityAlgorithm);

const SRI_RE = /^(sha1|sha256|sha384|sha512)-[A-Za-z0-9+/]+={0,2}$/;
const COREPACK_RE = /^(sha1|sha224|sha256|sha384|sha512)\.[0-9a-f]+$/;
const YARN_RE = /^[0-9]+(c[0-9]+)?\/[0-9a-f]+$/;

const SriString = S.String.pipe(
  $I.annoteSchema("SriString", { description: "The SRI integrity string grammar, without decoding its digest." })
).check(
  S.isPattern(
    SRI_RE,
    $I.annote("SriStringCheck", {
      description: "An SRI algorithm followed by a base64-shaped digest.",
      message: "Expected an SRI (<algo>-<base64>) integrity hash",
    })
  )
);
const CorepackString = S.String.pipe(
  $I.annoteSchema("CorepackString", { description: "The corepack integrity string grammar." })
).check(
  S.isPattern(
    COREPACK_RE,
    $I.annote("CorepackStringCheck", {
      description: "A supported algorithm followed by a lowercase hexadecimal digest.",
      message: "Expected a corepack (<algo>.<hex>) integrity hash",
    })
  )
);
const YarnChecksumString = S.String.pipe(
  $I.annoteSchema("YarnChecksumString", { description: "The Yarn Berry versioned checksum string grammar." })
).check(
  S.isPattern(
    YARN_RE,
    $I.annote("YarnChecksumStringCheck", {
      message: "Yarn checksum shape",
      description:
        "A numeric cache key (a cache-version marker `<digits>c<digits>` such as `10c0`, not an algorithm token) followed by a lowercase hexadecimal digest.",
    })
  )
);
const IntegrityString = S.Union([SriString, CorepackString, YarnChecksumString]).pipe(
  $I.annoteSchema("IntegrityString", { description: "An integrity string in SRI, corepack or Yarn checksum form." })
);

const isSri: (value: string) => boolean = S.is(SriString);
const isCorepack: (value: string) => boolean = S.is(CorepackString);
const isYarnChecksum: (value: string) => boolean = S.is(YarnChecksumString);

/**
 * Whether a string is a valid integrity hash in the SRI (`<algo>-<base64>`),
 * corepack (`<algo>.<hex>`) or yarn (`<cachekey>/<hex>`) form.
 *
 * **Example** (Recognize the three integrity forms)
 *
 * ```ts
 * import { isValidIntegrityHash } from "@beep/npm-spec/IntegrityHash";
 *
 * console.log(isValidIntegrityHash("sha512.deadbeef")); // true
 * ```
 *
 * @public
 * @category predicates
 * @since 0.0.0
 */
export const isValidIntegrityHash = S.is(IntegrityString);

const algorithmOf = (value: string): O.Option<IntegrityAlgorithm> => {
  const separatorIndex = isSri(value)
    ? Str.indexOf("-")(value)
    : isCorepack(value)
      ? Str.indexOf(".")(value)
      : O.none();
  return separatorIndex.pipe(
    O.map((index) => Str.slice(0, index)(value)),
    O.flatMap(O.liftPredicate(isIntegrityAlgorithm))
  );
};

/**
 * **Details**
 *
 * Raised by {@link IntegrityHash.decode}. The offending string is preserved on
 * `input`.
 *
 * **Example** (Preserve an invalid hash input)
 *
 * ```ts
 * import { InvalidIntegrityHashError } from "@beep/npm-spec/IntegrityHash";
 *
 * const error = InvalidIntegrityHashError.make({ input: "invalid" });
 * console.log(error.input); // invalid
 * ```
 *
 * @public
 * @category errors
 * @since 0.0.0
 */
export class InvalidIntegrityHashError extends S.TaggedError<
  InvalidIntegrityHashError,
  { readonly brand: unique symbol }
>($I`InvalidIntegrityHashError`)(
  "InvalidIntegrityHashError",
  {
    /** The raw input string that failed validation. */
    input: S.String.pipe(
      $I.annoteKey("InvalidIntegrityHashError.input", { description: "The raw input string that failed validation." })
    ),
  },
  $I.annoteError<InvalidIntegrityHashError>("InvalidIntegrityHashError", {
    description: "Indicates that a string could not be parsed as a valid integrity hash.",
  })
) {
  /**
   * Explains the rejected integrity input and the expected format.
   *
   * **Example** (Read the validation message)
   *
   * ```ts
   * import { InvalidIntegrityHashError } from "@beep/npm-spec/IntegrityHash";
   *
   * const error = InvalidIntegrityHashError.make({ input: "invalid" });
   * console.log(error.message); // Invalid integrity hash "invalid": expected an SRI (<algo>-<base64>), corepack (<algo>.<hex>) or yarn (<cachekey>/<hex>) form
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  override get message(): string {
    return `Invalid integrity hash "${this.input}": expected an SRI (<algo>-<base64>), corepack (<algo>.<hex>) or yarn (<cachekey>/<hex>) form`;
  }
}

/**
 * The branded integrity-hash type: a string {@link (IntegrityHash:variable)}
 * validates.
 *
 * @public
 * @category type-level
 * @since 0.0.0
 */
export type IntegrityHashBrand = string & Brand.Brand<"IntegrityHash">;

const IntegrityHashCheck = S.makeFilter<string>(
  (value) => (isValidIntegrityHash(value) ? undefined : "Expected an SRI, corepack or yarn integrity hash"),
  $I.annote("IntegrityHashCheck", {
    message: "Integrity hash",
    description: "An SRI, corepack or Yarn checksum integrity string.",
  })
);
const brandedIntegrity = S.String.pipe(
  $I.annoteSchema("IntegrityHash", {
    description: "A branded integrity string in SRI, corepack or Yarn checksum form.",
  }),
  S.check(IntegrityHashCheck),
  S.brand("IntegrityHash")
);

const decode = Effect.fn("IntegrityHash.decode")(
  (input: string): Effect.Effect<IntegrityHashBrand, InvalidIntegrityHashError> =>
    S.decodeEffect(IntegrityHash)(input).pipe(Effect.mapError(() => InvalidIntegrityHashError.make({ input })))
);

type OpaqueWithCtorWidenedSoAClassCanExtendABrandedString<Schema extends S.Top> = Omit<
  S.Opaque<IntegrityHashBrand, Schema, {}>,
  never
> &
  (new (
    _: never
  ) => Pick<IntegrityHashBrand, keyof IntegrityHashBrand>);

const IntegrityHashBase: OpaqueWithCtorWidenedSoAClassCanExtendABrandedString<typeof brandedIntegrity> =
  S.Opaque<IntegrityHashBrand>()(brandedIntegrity);

/**
 * A subresource-integrity hash, covering the SRI (`sha512-<base64>`), corepack
 * (`sha512.<hex>`) and yarn (`10c0/<hex>`) textual forms, carrying taxonomy
 * statics (`IntegrityHash.algorithmOf` and friends). Use it as a schema for an
 * integrity field and reach for the statics to inspect a raw string.
 *
 * **Example** (Decode a corepack integrity string)
 *
 * ```ts
 * import { IntegrityHash } from "@beep/npm-spec/IntegrityHash";
 * import * as Effect from "effect/Effect";
 *
 * console.log(Effect.runSync(IntegrityHash.decode("sha512.deadbeef"))); // sha512.deadbeef
 * ```
 *
 * @public
 * @category schemas
 * @since 0.0.0
 */
export class IntegrityHash extends IntegrityHashBase {
  /**
   * Whether the hash is in SRI (`<algo>-<base64>`) form.
   *
   * **Example** (Check isSri)
   *
   * ```ts
   * import { IntegrityHash } from "@beep/npm-spec/IntegrityHash";
   *
   * console.log(IntegrityHash.isSri("sha512-3q2+7w==")); // true
   * ```
   *
   * @category predicates
   * @since 0.0.0
   */
  static readonly isSri = isSri;
  /**
   * Whether the hash is in corepack (`<algo>.<hex>`) form.
   *
   * **Example** (Check isCorepack)
   *
   * ```ts
   * import { IntegrityHash } from "@beep/npm-spec/IntegrityHash";
   *
   * console.log(IntegrityHash.isCorepack("sha512.deadbeef")); // true
   * ```
   *
   * @category predicates
   * @since 0.0.0
   */
  static readonly isCorepack = isCorepack;
  /**
   * Whether the hash is in yarn (`<cachekey>/<hex>`) form.
   *
   * **Example** (Check isYarnChecksum)
   *
   * ```ts
   * import { IntegrityHash } from "@beep/npm-spec/IntegrityHash";
   *
   * console.log(IntegrityHash.isYarnChecksum("10c0/deadbeef")); // true
   * ```
   *
   * @category predicates
   * @since 0.0.0
   */
  static readonly isYarnChecksum = isYarnChecksum;
  /**
   * Whether the string is a valid integrity hash in any of the three forms.
   *
   * **Example** (Check isValid)
   *
   * ```ts
   * import { IntegrityHash } from "@beep/npm-spec/IntegrityHash";
   *
   * console.log(IntegrityHash.isValid("sha512.deadbeef")); // true
   * ```
   *
   * @category predicates
   * @since 0.0.0
   */
  static readonly isValid = isValidIntegrityHash;
  /**
   * The algorithm prefix. `None` when the string is not a valid integrity
   * hash, and also `None` for the yarn form, which does not name its algorithm.
   *
   * **Example** (Inspect an algorithm prefix)
   *
   * ```ts
   * import { IntegrityHash } from "@beep/npm-spec/IntegrityHash";
   * import * as O from "effect/Option";
   *
   * console.log(O.getOrElse(IntegrityHash.algorithmOf("sha512.deadbeef"), () => "unknown")); // sha512
   * console.log(O.isNone(IntegrityHash.algorithmOf("10c0/deadbeef"))); // true
   * ```
   *
   * @category getters
   * @since 0.0.0
   */
  static readonly algorithmOf = algorithmOf;
  /**
   * Validate a string, failing with a typed {@link InvalidIntegrityHashError}.
   *
   * **Example** (Validate a branded hash)
   *
   * ```ts
   * import { IntegrityHash } from "@beep/npm-spec/IntegrityHash";
   * import * as Effect from "effect/Effect";
   *
   * console.log(Effect.runSync(IntegrityHash.decode("sha512.deadbeef"))); // sha512.deadbeef
   * ```
   *
   * @category decoding
   * @since 0.0.0
   */
  static readonly decode = decode;
}

const corepackRestricted = S.String.pipe(
  $I.annoteSchema("CorepackIntegrityHash", {
    description: "An IntegrityHash restricted to the corepack algorithm and hexadecimal digest form.",
  }),
  S.check(
    IntegrityHashCheck,
    S.isPattern(
      COREPACK_RE,
      $I.annote("CorepackIntegrityHashCheck", {
        description: "An IntegrityHash restricted to the corepack algorithm and hexadecimal digest form.",
        message: "Expected a corepack (<algo>.<hex>) integrity hash",
      })
    )
  ),
  S.brand("IntegrityHash")
);
const CorepackIntegrityHashBase: OpaqueWithCtorWidenedSoAClassCanExtendABrandedString<typeof corepackRestricted> =
  S.Opaque<IntegrityHashBrand>()(corepackRestricted);

/**
 * A subresource-integrity hash in the corepack `<algo>.<hex>` form only —
 * `sha512.deadbeef`, and corepack's own sha224 default pins
 * (`sha224.877304e3…`). An SRI (`sha512-<base64>`) or yarn (`10c0/<hex>`) hash,
 * both valid {@link (IntegrityHash:variable)} values, fails this schema.
 *
 * **Details**
 *
 * The corepack pin tail (`<name>@<version>+<integrity>`) is the one place the
 * kit meets this form, and `@beep/package-json`'s `PackageManager.integrity`
 * consumes **this** schema for it.
 *
 * It decodes to the same {@link IntegrityHashBrand} the unrestricted schema
 * does, so a corepack-validated value assigns anywhere an `IntegrityHash` is
 * expected; there is no second brand. A `Schema.check` is erased from the built
 * type, so this schema and the unrestricted one are the same declared type.
 * Reach for `IntegrityHash.isCorepack(value)` to ask the same question about a
 * raw string without decoding.
 *
 * **Gotchas**
 *
 * Sharing is not type-enforced: a consumer that quietly reverts to a private
 * copy of the restriction compiles clean and, if the copy is faithful, passes
 * every rejection test. What sees a re-fork is **object identity**, so the
 * `@beep/package-json` suite asserts its field schema IS this export
 * (`PackageManager.fields.integrity.value === CorepackIntegrityHash`), with a
 * control against the unrestricted brand. Do not replace that with a
 * behavioural test, which cannot fail.
 *
 * **Example** (Accept corepack hashes and reject SRI hashes)
 *
 * ```ts
 * import { CorepackIntegrityHash } from "@beep/npm-spec/IntegrityHash";
 * import * as S from "effect/Schema";
 * import * as Exit from "effect/Exit";
 *
 * const decode = S.decodeUnknownExit(CorepackIntegrityHash);
 *
 * console.log(Exit.isSuccess(decode("sha512.deadbeef"))); // true
 * console.log(Exit.isFailure(decode("sha512-3q2+7w=="))); // true
 * ```
 *
 * @public
 * @category schemas
 * @since 0.0.0
 */
export class CorepackIntegrityHash extends CorepackIntegrityHashBase {}
