import { fcRuns } from "@beep/fc-runs";
import { IdentityEntry, IdentityRegistry } from "@beep/identity";
import { $SemanticWebId } from "@beep/identity/packages";
import { iri } from "@beep/identity/Registry";
import { makeNamedNode } from "@beep/rdf/Rdf";
import {
  DefaultIdentityRdfBinding,
  datasetToEntries,
  entriesToDataset,
  IdentityEntryIriError,
  IdentityFiberPathError,
  IdentityRdfBinding,
  layerDataset,
} from "@beep/semantic-web";
import { it } from "@beep/test-runner";
import { assert, describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as SchemaAST from "effect/SchemaAST";
import * as SchemaIssue from "effect/SchemaIssue";

const decodeIdentityRdfBindingResult = S.decodeResult(IdentityRdfBinding);
const isIdentityEntryIriError2 = S.is(IdentityEntryIriError);
const isIdentityFiberPathError = S.is(IdentityFiberPathError);

const propertyEntryComposer = $SemanticWebId.create("identity/property-test-entry");
const labelPath = makeNamedNode($SemanticWebId.create("identity/fibers/label").iri);
const routePath = makeNamedNode($SemanticWebId.create("identity/fibers/route").iri);
const binding = IdentityRdfBinding.make({
  identifierPath: DefaultIdentityRdfBinding.identifierPath,
  curiePath: DefaultIdentityRdfBinding.curiePath,
  fiberPaths: { label: labelPath, route: routePath },
});
const entry = IdentityEntry.fromBinding(
  "@beep/test-runner/Vitest/TestHang",
  { curie: "vitest:TestHang", iri: iri("vitest:TestHang") },
  {
    label: "Registry test entry",
    route: "/identity/registry-test-entry",
  }
);
const RegistryTestLayer = Layer.unwrap(
  entriesToDataset(binding)([entry]).pipe(Effect.map((dataset) => layerDataset(binding, dataset)))
);
const EntrySeed = S.Struct({
  identity: S.String,
  curie: S.String,
  label: S.String,
  route: S.String,
});
const collidingBindingInput = {
  identifierPath: DefaultIdentityRdfBinding.identifierPath,
  curiePath: DefaultIdentityRdfBinding.identifierPath,
  fiberPaths: { label: labelPath },
};

const bindingPredicateValues = (value: IdentityRdfBinding): ReadonlyArray<string> =>
  pipe(
    R.values(value.fiberPaths),
    A.map((path) => path.value),
    A.prepend(value.curiePath.value),
    A.prepend(value.identifierPath.value)
  );

const expectSchemaMakeToFail = (run: () => unknown, messagePart: string): void => {
  const formatIssue = SchemaIssue.makeFormatterDefault();
  try {
    run();
  } catch (error) {
    if (P.hasProperty(error, "cause") && SchemaIssue.isIssue(error.cause)) {
      expect(formatIssue(error.cause)).toContain(messagePart);
      return;
    }
    throw error;
  }
  expect.unreachable("expected binding construction to throw");
};

const expectIdentityEntryIriError = (error: unknown, identity: string, iri: string): void => {
  pipe(isIdentityEntryIriError2(error), assertTrue);
  if (isIdentityEntryIriError2(error)) {
    assert.strictEqual(error.identity, identity);
    assert.strictEqual(error.iri, iri);
  }
};
describe("identity RDF binding", () => {
  it("rejects predicate collisions during construction and decoding", () => {
    expectSchemaMakeToFail(
      () => IdentityRdfBinding.make(collidingBindingInput),
      "Identity RDF predicate paths must be pairwise distinct."
    );

    const decoded = decodeIdentityRdfBindingResult(collidingBindingInput);
    pipe(Result.isFailure(decoded), assertTrue);
    if (Result.isFailure(decoded)) {
      assert.include(
        SchemaIssue.makeFormatterDefault()(decoded.failure.issue),
        "Identity RDF predicate paths must be pairwise distinct."
      );
    }
  });

  it.prop(
    "derives only pairwise-distinct predicate bindings",
    [Arbitrary.schema(IdentityRdfBinding)],
    ([generated]) => {
      const predicates = bindingPredicateValues(generated);

      assert.strictEqual(HashSet.size(HashSet.fromIterable(predicates)), A.length(predicates));

      return true;
    },
    { arbitrary: fcRuns(40) }
  );

  it.effect(
    "round-trips exact identity entries through an RDF dataset",
    Effect.fnUntraced(function* () {
      const dataset = yield* entriesToDataset(binding)([entry]);
      const decoded = yield* datasetToEntries(binding)(dataset);

      assert.deepStrictEqual(decoded, [entry]);
    })
  );

  it.effect.prop(
    "property-checks the codec with schema-generated entry fields",
    [EntrySeed],
    Effect.fnUntraced(function* ([seed]) {
      const generated = IdentityEntry.make({
        identity: seed.identity,
        iri: propertyEntryComposer.iri,
        curie: seed.curie,
        fibers: { label: seed.label, route: seed.route },
      });
      const dataset = yield* entriesToDataset(binding)([generated]);
      const decoded = yield* datasetToEntries(binding)(dataset);

      assert.deepStrictEqual(decoded, [generated]);
    }),
    { arbitrary: fcRuns(40) }
  );

  it.effect(
    "fails encoding when a fiber predicate is unmapped",
    Effect.fnUntraced(function* () {
      const encodingError = yield* entriesToDataset(DefaultIdentityRdfBinding)([entry]).pipe(Effect.flip);
      pipe(isIdentityFiberPathError(encodingError), assertTrue);
      if (isIdentityFiberPathError(encodingError)) {
        assert.strictEqual(encodingError.fiber, "label");
      }
    })
  );

  it.effect(
    "fails encoding with a typed error for an invalid entry IRI",
    Effect.fnUntraced(function* () {
      const invalidIri = "not an iri";
      const invalidEntry = IdentityEntry.make({
        identity: "@beep/semantic-web/InvalidIriEntry",
        iri: invalidIri,
        curie: "beep:semantic-web/InvalidIriEntry",
        fibers: {},
      });
      const encodingError = yield* entriesToDataset(binding)([invalidEntry]).pipe(Effect.flip);

      expectIdentityEntryIriError(encodingError, invalidEntry.identity, invalidIri);
    })
  );

  it.layer(RegistryTestLayer, { timeout: "30 seconds" })("dataset registry fixture", (it) => {
    it.effect(
      "builds a dataset registry with exact three-address lookup and typed misses",
      Effect.fnUntraced(function* () {
        const result = yield* IdentityRegistry.use(
          Effect.fnUntraced(function* (registry) {
            const byIdentity = yield* registry.resolve({ _tag: "identity", value: entry.identity });
            const byIri = yield* registry.resolve({ _tag: "iri", value: entry.iri });
            const byCurie = yield* registry.resolve({ _tag: "curie", value: entry.curie });
            const missing = yield* registry
              .resolve({ _tag: "identity", value: "@beep/semantic-web/Missing" })
              .pipe(Effect.flip);

            return { byIdentity, byIri, byCurie, missing };
          })
        );

        assert.strictEqual(result.byIdentity, result.byIri);
        assert.strictEqual(result.byIdentity, result.byCurie);
        assert.deepStrictEqual(result.byIdentity, entry);
        assert.strictEqual(result.missing._tag, "IdentityNotFoundError");
      })
    );
  });
});

it.effect.prop(
  "encodes IdentityRdfBinding through its generation link",
  [Arbitrary.schema(IdentityRdfBinding)],
  ([value]) =>
    Effect.gen(function* () {
      const annotations: S.Annotations.Declaration<unknown, []> | undefined = SchemaAST.toType(
        IdentityRdfBinding.ast
      ).annotations;
      const link = annotations?.toCodecArbitrary?.({ typeParameters: [], constraint: undefined });
      if (link === undefined || link.transformation._tag !== "Transformation")
        throw new Error("Missing generation transformation");
      const codec = S.make<S.Codec<IdentityRdfBinding, unknown>>(
        SchemaAST.decodeTo(link.to, SchemaAST.toType(IdentityRdfBinding.ast), link.transformation)
      );
      const encoded = yield* S.encodeEffect(codec)(value);
      expect(
        encoded,
        "the arbitrary compiler consumes decode only, so the advertised encoding is checked here"
      ).toEqual(R.keys(value.fiberPaths));
      return true;
    }),
  { arbitrary: fcRuns(50) }
);
