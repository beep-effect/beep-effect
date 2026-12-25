import { IdentityAuthority } from "@beep/identity/Authority";
import { namespaceOf, RegistryVocab } from "@beep/identity/Registry";
import { NamespacePinRows } from "@beep/rdf/Vocab/generated/NamespacePins.data";
import { SpecificationRevision } from "@beep/schema/Conformance";
import { SpdxExpression } from "@beep/spdx/SpdxExpression";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const decodeLicense = S.decodeUnknownResult(SpdxExpression.FromString);
const decodeRevision = S.decodeUnknownResult(SpecificationRevision);

const termsDigest = Effect.fn("termsDigest")(function* (terms: ReadonlyArray<string>) {
  const crypto = yield* Digest.Digest;
  const bytes = new TextEncoder().encode(A.join(A.sort(terms, Str.Order), "\n"));
  const digest = yield* crypto.digest(Digest.sha256, bytes);
  return `sha256:${Hex.encode(digest)}`;
});

it.layer(Digest.layerWebCrypto)("namespace pin digests", (it) => {
  it.effect("matches each pin's terms digest to the registry terms of its namespace", () =>
    Effect.gen(function* () {
      for (const pin of NamespacePinRows) {
        const [, entry] = O.getOrThrow(A.findFirst(R.toEntries(RegistryVocab), ([prefix]) => prefix === pin.prefix));
        const digest = yield* termsDigest(entry.terms);
        expect(digest, pin.prefix).toBe(pin.termsDigest);
      }
    })
  );
});

describe("namespace pins", () => {
  it("pins every external registry namespace under its registry IRI with a license, a revision and a byte digest", () => {
    const external = A.filter(
      R.keys(RegistryVocab),
      (prefix) => !Str.startsWith(IdentityAuthority)(RegistryVocab[prefix].iri)
    );
    expect(A.map(NamespacePinRows, (pin) => pin.prefix)).toStrictEqual(A.sort(external, Str.Order));
    expect(A.map(NamespacePinRows, (pin) => pin.prefix)).toContain("semapv");
    for (const pin of NamespacePinRows) {
      const namespace = O.getOrThrow(namespaceOf(pin.prefix));
      expect(namespace.iri, pin.prefix).toBe(pin.namespace);
      assertTrue(pipe(pin.license, decodeLicense, Result.isSuccess));
      assertTrue(pipe(pin.source.revision, decodeRevision, Result.isSuccess));
      expect(pin.digest, pin.prefix).toMatch(/^sha256:[a-f0-9]{64}$/u);
    }
  });
});
