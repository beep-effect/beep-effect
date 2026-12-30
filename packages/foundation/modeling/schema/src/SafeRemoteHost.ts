/**
 * Shared SSRF guard for outbound HTTP(S) requests.
 *
 * **Details**
 *
 * Classifies the *literal* hostname or IP of a target URL before any
 * `HttpClient` request is issued and rejects loopback, link-local, RFC1918/ULA
 * private, and cloud-metadata (`169.254.169.254`) targets. This bounds the SSRF
 * surface of drivers that accept attacker-influenced URLs (USPTO, Box, the NLP
 * MCP dataset loaders, and friends): a prompt-injected or malicious caller must
 * not be able to reach those ranges via a literal address.
 *
 * The module exposes a pure boolean predicate ({@link isBlockedRemoteHost}) and
 * two fail-closed Effect assertions ({@link assertAllowedRemoteHost} and
 * {@link assertAllowedRemoteUrl}) that reject with a typed
 * {@link BlockedHostError}. An optional allowlist permits explicitly trusted
 * hosts (matched case-insensitively against the normalized hostname).
 *
 * **Gotchas**
 *
 * By default the guard only inspects the literal hostname/IP and does **not**
 * perform DNS resolution: a public DNS name that resolves to `127.0.0.1` or
 * `169.254.169.254` is not caught unless a resolver is supplied. To close that
 * gap, callers may pass `options.resolve` to {@link assertAllowedRemoteHost} /
 * {@link assertAllowedRemoteUrl}; every resolved A/AAAA address is then run
 * through the same internal-range classifier and the request is rejected if any
 * resolved address is internal. An allowlisted hostname skips resolution.
 * Resolvers must fail with `BlockedHostError` if they cannot evaluate a name.
 *
 * Resolution is opt-in by injection so this foundation schema package stays free
 * of direct `node:dns` I/O (driver packages provide the resolver). Even with a
 * resolver, a DNS-rebinding attacker can return a public address to this guard
 * and an internal address to the subsequent connection (a TOCTOU window):
 * eliminating that residual risk requires pinning the resolved IP at the HTTP
 * client connection layer, which is out of scope for this schema-level guard.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import { dual, pipe } from "effect/Function"
import * as N from "effect/Number"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { alwaysEquivalent } from "./SchemaUtils/toEquivalence.ts"
import { $SchemaId } from "./internal/SchemaId.ts"

const $I = $SchemaId.create("SafeRemoteHost")

type RemoteHostResolver = (hostname: string) => Effect.Effect<ReadonlyArray<string>, BlockedHostError>

/**
 * Typed failure raised when a hostname or URL targets internal network space
 * or cannot be parsed into a hostname.
 *
 * **Details**
 *
 * Fails closed: an unparseable URL is treated as blocked rather than allowed.
 *
 * **Example** (Constructing a BlockedHostError)
 *
 * ```ts
 * import { BlockedHostError } from "@beep/schema/SafeRemoteHost"
 * import * as O from "effect/Option"
 *
 * const error = BlockedHostError.make({
 *   host: "169.254.169.254",
 *   url: O.some("http://169.254.169.254/latest/meta-data"),
 *   message: "Refusing to reach a cloud metadata endpoint: 169.254.169.254",
 *   cause: O.none()
 * })
 * console.log(error._tag)
 * ```
 *
 * @category errors
 */
export class BlockedHostError extends S.TaggedError<BlockedHostError, { readonly brand: unique symbol }>(
  $I`BlockedHostError`
)(
  "BlockedHostError",
  {
    host: S.String.annotateKey({
      description: "Normalized hostname that was rejected (lowercased, brackets stripped)."
    }),
    url: S.OptionFromOptionalKey(S.String).pipe(
      S.withConstructorDefault(Effect.succeedNone),
      S.annotateKey({
        description: "Originating URL when the guard was invoked on a full URL."
      })
    ),
    message: S.String.annotateKey({
      description: "Safe diagnostic message explaining why the host was blocked."
    }),
    cause: S.OptionFromOptionalKey(
      S.Defect({ includeStack: true }).pipe(S.overrideToEquivalence(alwaysEquivalent))
    ).pipe(
      S.withConstructorDefault(Effect.succeedNone),
      S.annotateKey({
        description: "Underlying parse failure when the URL could not be decoded."
      })
    )
  },
  $I.annoteError<BlockedHostError>("BlockedHostError", {
    description: "Raised when an outbound request targets internal network space or an unparseable URL."
  })
) {}

const normalizeHost = (hostname: string): string =>
  // hazard: DNS treats localhost and localhost. as the same host even when URL parsing retains the dot.
  pipe(Str.toLowerCase(hostname), Str.replace(/^\[|\]$/g, ""), Str.replace(/\.+$/, ""))

const isAllowlisted = (host: string, allowlist: ReadonlyArray<string> | undefined): boolean =>
  pipe(
    O.fromNullishOr(allowlist),
    O.map(A.map(normalizeHost)),
    O.map((entries) => A.contains(entries, host)),
    O.getOrElse(() => false)
  )

const isInternalIpv4 = (host: string): boolean =>
  Str.startsWith("127.")(host) ||
  Str.startsWith("169.254.")(host) ||
  Str.startsWith("10.")(host) ||
  Str.startsWith("192.168.")(host) ||
  isPrivate172(host)

const extractMappedIpv4 = (host: string): O.Option<string> =>
  // hazard: URL parsing converts mapped IPv4 addresses to hex while raw hosts may use dotted decimal.
  pipe(
    Str.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)(host),
    O.flatMap((groups) => O.all([A.get(groups, 1), A.get(groups, 2)])),
    O.map(([hi, lo]) => {
      const high = Number.parseInt(hi, 16)
      const low = Number.parseInt(lo, 16)
      return `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`
    }),
    O.orElse(() => pipe(Str.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/)(host), O.flatMap(A.get(1))))
  )

const isInternalIpv6 = (host: string): boolean =>
  host === "::" ||
  host === "::1" ||
  Str.startsWith("fe80:")(host) ||
  Str.startsWith("fc")(host) ||
  Str.startsWith("fd")(host) ||
  O.exists(extractMappedIpv4(host), isInternalIpv4)

const isInternalHost = (host: string): boolean =>
  host === "localhost" ||
  Str.endsWith(".localhost")(host) ||
  host === "0.0.0.0" ||
  isInternalIpv4(host) ||
  isInternalIpv6(host)

const parsePrivate172SecondOctet = (host: string): O.Option<number> =>
  pipe(
    Str.match(/^172\.(\d{1,3})\./)(host),
    O.flatMap(A.get(1)),
    O.map((octet) => Number.parseInt(octet, 10)),
    O.filter((octet) => !Number.isNaN(octet)),
    O.filter(N.between({ minimum: 16, maximum: 31 }))
  )

const isPrivate172 = (host: string): boolean => O.isSome(parsePrivate172SecondOctet(host))

const assertResolvedAddressesAllowed: (
  hostname: string,
  url: O.Option<string>,
  options: {
    readonly allowlist?: ReadonlyArray<string> | undefined
    readonly resolve?: RemoteHostResolver | undefined
  }
) => Effect.Effect<void, BlockedHostError> = Effect.fnUntraced(function* (hostname, url, options) {
  const host = normalizeHost(hostname)

  if (options.resolve === undefined || isAllowlisted(host, options.allowlist)) {
    return
  }
  const addresses = yield* options.resolve(hostname)
  const internal = pipe(
    addresses,
    A.map(normalizeHost),
    A.findFirst((address) => isInternalHost(address))
  )
  if (O.isSome(internal)) {
    return yield* BlockedHostError.make({
      host: internal.value,
      url,
      message: `Refusing to reach ${host}: it resolves to a loopback, link-local, private, or metadata address: ${internal.value}`
    })
  }
})

/**
 * Report whether a hostname should be blocked as loopback, link-local,
 * private (RFC1918/ULA), or a cloud metadata endpoint.
 *
 * **Details**
 *
 * Pure boolean predicate. Hostnames present in `options.allowlist` are never
 * blocked. The input is normalized (lowercased, IPv6 brackets stripped) before
 * matching, so `[::1]`, `::1`, and `LOCALHOST` all classify consistently.
 *
 * **Example** (Checking blocked hostnames)
 *
 * ```ts import.meta.vitest name="Checking blocked hostnames"
 * import { isBlockedRemoteHost } from "@beep/schema/SafeRemoteHost"
 *
 * isBlockedRemoteHost("169.254.169.254") // => true
 * isBlockedRemoteHost("example.com") // => false
 * isBlockedRemoteHost("10.0.0.5", { allowlist: ["10.0.0.5"] }) // => false
 * ```
 *
 * @category predicates
 */
export const isBlockedRemoteHost: {
  (options?: { readonly allowlist?: ReadonlyArray<string> | undefined }): (hostname: string) => boolean
  (hostname: string, options?: { readonly allowlist?: ReadonlyArray<string> | undefined }): boolean
} = dual(
  (args) => P.isString(args[0]),
  (hostname: string, options: { readonly allowlist?: ReadonlyArray<string> | undefined } = {}): boolean => {
    const host = normalizeHost(hostname)
    if (isAllowlisted(host, options.allowlist)) {
      return false
    }
    return isInternalHost(host)
  }
)

/**
 * Fail-closed assertion that a hostname does not target internal network space.
 *
 * **Details**
 *
 * Succeeds with `void` when the host is allowed; fails with a typed
 * {@link BlockedHostError} when the literal host classifies as loopback,
 * link-local, private, or cloud-metadata space and is not allowlisted.
 *
 * When `options.resolve` is supplied, the hostname is additionally resolved to
 * its A/AAAA addresses and the request is rejected if **any** resolved address
 * classifies as internal — catching public DNS names that point at internal IPs.
 * Resolution is skipped (literal-host classification only) when no resolver is
 * supplied or when the literal host is allowlisted. See the module
 * `@remarks` for the residual DNS-rebinding TOCTOU limitation.
 *
 * **Example** (Asserting an allowed hostname)
 *
 * ```ts
 * import { assertAllowedRemoteHost } from "@beep/schema/SafeRemoteHost"
 * import * as Effect from "effect/Effect"
 *
 * const program = assertAllowedRemoteHost("example.com")
 * console.log(Effect.isEffect(program))
 * ```
 *
 * Fails with `BlockedHostError` when the host is blocked. Otherwise
 * succeeds with `void`. Emits a `SafeRemoteHost.assertAllowedRemoteHost` span.
 *
 * @category assertions
 */
export const assertAllowedRemoteHost: {
  (options?: {
    readonly allowlist?: ReadonlyArray<string> | undefined
    readonly resolve?: RemoteHostResolver | undefined
  }): (hostname: string) => Effect.Effect<void, BlockedHostError>
  (
    hostname: string,
    options?: {
      readonly allowlist?: ReadonlyArray<string> | undefined
      readonly resolve?: RemoteHostResolver | undefined
    }
  ): Effect.Effect<void, BlockedHostError>
} = dual(
  (args) => P.isString(args[0]),
  Effect.fn("SafeRemoteHost.assertAllowedRemoteHost")(function* (
    hostname: string,
    options: {
      readonly allowlist?: ReadonlyArray<string> | undefined
      readonly resolve?: RemoteHostResolver | undefined
    } = {}
  ) {
    const host = normalizeHost(hostname)
    if (isBlockedRemoteHost(hostname, options)) {
      return yield* BlockedHostError.make({
        host,
        message: `Refusing to reach a loopback, link-local, private, or metadata host: ${host}`
      })
    }
    yield* assertResolvedAddressesAllowed(hostname, O.none(), options)
  })
)

/**
 * Fail-closed assertion that a full URL does not target internal network space.
 *
 * **Details**
 *
 * Parses the URL, extracts its hostname, and delegates to the same
 * classification used by {@link isBlockedRemoteHost}. An unparseable URL fails
 * with a typed {@link BlockedHostError} carrying the parse defect, so callers
 * never proceed on a URL the guard could not evaluate.
 *
 * When `options.resolve` is supplied, the parsed hostname is additionally
 * resolved to its A/AAAA addresses and the request is rejected if **any**
 * resolved address classifies as internal — catching public DNS names that point
 * at internal IPs. Resolution is opt-in (drivers inject a resolver) and skipped
 * when no resolver is supplied or the literal host is allowlisted; see the module
 * `@remarks` for the residual DNS-rebinding TOCTOU limitation.
 *
 * **Example** (Asserting an allowed remote URL)
 *
 * ```ts
 * import { assertAllowedRemoteUrl } from "@beep/schema/SafeRemoteHost"
 * import * as Effect from "effect/Effect"
 *
 * const program = assertAllowedRemoteUrl("https://api.uspto.gov/data")
 * console.log(Effect.isEffect(program))
 * ```
 *
 * Fails with `BlockedHostError` when the URL cannot be parsed or its
 * host is blocked. Otherwise succeeds with `void`. Emits a
 * `SafeRemoteHost.assertAllowedRemoteUrl` span.
 *
 * @category assertions
 */
export const assertAllowedRemoteUrl: {
  (options?: {
    readonly allowlist?: ReadonlyArray<string> | undefined
    readonly resolve?: RemoteHostResolver | undefined
  }): (url: string) => Effect.Effect<void, BlockedHostError>
  (
    url: string,
    options?: {
      readonly allowlist?: ReadonlyArray<string> | undefined
      readonly resolve?: RemoteHostResolver | undefined
    }
  ): Effect.Effect<void, BlockedHostError>
} = dual(
  (args) => P.isString(args[0]),
  Effect.fn("SafeRemoteHost.assertAllowedRemoteUrl")(function* (
    url: string,
    options: {
      readonly allowlist?: ReadonlyArray<string> | undefined
      readonly resolve?: RemoteHostResolver | undefined
    } = {}
  ) {
    const parsed = Result.try({
      try: () => new URL(url).hostname,
      catch: (cause) =>
        BlockedHostError.make({
          host: "",
          url: O.some(url),
          message: `Refusing to load from an unparseable URL: ${url}`,
          cause: O.some(cause)
        })
    })

    const hostname = yield* Effect.fromResult(parsed)

    const host = normalizeHost(hostname)
    if (isBlockedRemoteHost(hostname, options)) {
      return yield* BlockedHostError.make({
        host,
        url: O.some(url),
        message: `Refusing to load from a loopback, link-local, private, or metadata host: ${host}`
      })
    }
    yield* assertResolvedAddressesAllowed(hostname, O.some(url), options)
  })
)
