# @beep/jsonc

## Canonical JSON and content fingerprints

`JsoncFingerprint` produces RFC 8785 canonical JSON (the JSON Canonicalization Scheme) and SHA-256 fingerprints over it: compact output, object keys sorted by UTF-16 code units, ECMAScript number serialization. Two values that differ only in key order canonicalize (and fingerprint) identically. Canonicalization refuses to alter the document: an `undefined`, a function, a symbol, a `bigint`, a non-finite number, a string or member key containing an unpaired surrogate, or a non-plain object (a `Date`, a `Map`, a class instance) fails typed with a `JsoncCanonicalizeError` naming the JSON-pointer `path` to fix, rather than being silently dropped or nulled. `toJSON` methods are ignored on purpose: encode `Schema` classes and `Date`s to plain JSON first. The same error carries one code that is not about the document, `InvalidDigest`, for a synchronous caller's own digest function (see below):

```ts
import { JsoncFingerprint } from "@beep/jsonc";
import * as Result from "effect/Result";

const ok = JsoncFingerprint.canonicalizeResult({ b: 2, a: 1 });
console.log(Result.isSuccess(ok) ? ok.success : "");
// {"a":1,"b":2}

const bad = JsoncFingerprint.canonicalizeResult({ a: { b: undefined } });
console.log(Result.isFailure(bad) ? `${bad.failure.code} at "${bad.failure.path}"` : "");
// UnrepresentableValue at "/a/b"
```

One relaxation is opt-in. A wire-form object often carries an optional member that is present but unset, and `JSON.stringify` treats such a member as absent. `JsoncCanonicalizeOptions.make({ omitUndefinedMembers: true })` does the same: an object member whose value reads as `undefined` is left out, in the same walk and after one read of the member. Nothing else changes. An `undefined` array element, an array hole, an `undefined` root and every other non-JSON value still fail typed. `canonicalizeResult`, `canonicalize`, `hashResult` and `hash` all take the options as their last argument:

```ts
import { JsoncCanonicalizeOptions, JsoncFingerprint } from "@beep/jsonc";
import * as Result from "effect/Result";

const omitting = JsoncCanonicalizeOptions.make({ omitUndefinedMembers: true });

const sparse = JsoncFingerprint.canonicalizeResult({ id: "e1", note: undefined }, omitting);
console.log(Result.isSuccess(sparse) ? sparse.success : "");
// {"id":"e1"}

console.log(Result.isFailure(JsoncFingerprint.canonicalizeResult([undefined], omitting)));
// true
```

`hash` and `hashText` carry that canonicalization through to a content digest: the lowercase-hex SHA-256 of the UTF-8 bytes of the canonical text (`hash`) or of raw text as given (`hashText`). Both require core's `Crypto.Crypto` service in `R`. This module owns no backend, so provide `@effect/platform-node`'s `NodeCrypto.layer` (or any `Crypto` layer) at the application edge:

```ts
import { JsoncFingerprint } from "@beep/jsonc";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as Effect from "effect/Effect";
const program = Effect.gen(function* () {
  const a = yield* JsoncFingerprint.hash({ b: 2, a: 1 });
  const b = yield* JsoncFingerprint.hash({ a: 1, b: 2 });
  return a === b;
});

Effect.runPromise(program.pipe(Effect.provide(NodeCrypto.layer))).then(console.log);
// true
```

`hashResult` and `hashTextResult` are the synchronous twins of those two, for callers with no fiber to run an `Effect` in: a bundler plugin's synchronous hook, a cache `read`/`write` invoked from inside a host callback. They agree byte for byte with the `Effect` forms. Since a `Crypto` layer cannot be provided from inside a synchronous callback, the digest itself is the argument: pass a `JsoncDigest`, `(bytes: Uint8Array) => Uint8Array`. This module still imports nothing from `node:*` and assumes no runtime, so a Node consumer binds the platform in one line:

```ts
import { createHash } from "node:crypto";
import { JsoncFingerprint, type JsoncDigest } from "@beep/jsonc";
import * as Result from "effect/Result";

const digest: JsoncDigest = (bytes) => createHash("sha256").update(bytes).digest();

const fingerprint = JsoncFingerprint.hashResult({ b: 2, a: 1 }, digest);
console.log(Result.isSuccess(fingerprint) ? fingerprint.success : "");
// 64 lowercase hex characters, the same answer `hash` gives
```

A digest that throws, or that returns anything other than 32 bytes, fails typed with `JsoncCanonicalizeError`'s `InvalidDigest` code at path `""` rather than escaping into the host or emitting a plausible-looking digest of the wrong width (a SHA-1 binding would otherwise have produced 40 hex characters). No check can catch a *different* 32-byte algorithm; that much is the caller's to get right.

Digests are always exactly 64 lowercase hexadecimal characters, with no `sha256:` or other algorithm prefix. The `normalizeEol: true` option of `hashText` and `hashTextResult` (`JsoncTextHashOptions.make({ normalizeEol: true })`) normalizes `\r\n` and bare `\r` to `\n` before hashing. Reach for it when the same file content must fingerprint identically across checkouts with different line-ending settings; `JsoncFingerprint.normalizeEol` exposes the same normalization as a pure, total function.

## Domain-tagged content hashes

`Mint` is the one minting function of every content-addressed identifier the text and knowledge layers mint. `mintContentHash(domainTag, preimage)` hashes the RFC 8785 form of `[domainTag, ...preimage]` and returns a `ContentHash` (`sha256:` plus 64 lowercase hex, from `@beep/schema/ContentHash`); `mintContentHashResult(digest)` is its synchronous twin over a caller-supplied SHA-256. Canonical JSON sorts object keys but never arrays, so each identifier domain declares its preimage with `definePreimage({ domainTag, schema, golden })`. The schema encodes the record, set-valued fields through `@beep/schema/CanonicalHashSet`, which encodes them ascending. The required golden vector records one encoded preimage and the hash it mints, so a changed preimage fails its golden and needs a new domain tag in the same change. `PreimageRegistry.make` refuses a domain tag declared twice. It does not check the goldens: run `registry.verifyGoldens()` or `registry.verifyGoldensResult(digest)` after a successful `make`, which is where a wrong golden hash fails.

## Provenance

Ported from upstream `@effected/jsonc` (MIT, C. Spencer Beggs) through the effected kit port, which landed it as the scratchpad module `scratchpad/effected/jsonc` (last held at `3c931bbaefd4e860cbb7cbb5dae01064e0b3c8bb`), and promoted into this workspace package. The promotion moved the sources to `src/` and the tests to `test/`, renamed the schema identities from `@beep/scratchpad/effected/jsonc/<Name>` to `@beep/jsonc/<Name>`, and changed no behaviour.

## License

MIT. The package [LICENSE](LICENSE) carries both the beep-effect notice and the upstream notice.

## Contributor boundaries

- `Mint` is the one minting function for content-addressed ids. A new id domain
  declares its preimage with `definePreimage` and a committed golden vector; a
  changed preimage takes a new domain-tag version instead of re-hashing the old
  one (law `L0-2`, `test/ContentHash.laws.test.ts`).
