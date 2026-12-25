/**
 * gUFO typing for registry terms and the specialization hierarchy between
 * them.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $OntologyId } from "@beep/identity/packages";
import { TermIri } from "@beep/identity/Term";
import { CanonicalHashSet } from "@beep/schema/CanonicalHashSet";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as A from "effect/Array";
import * as Graph from "effect/Graph";
import * as HashMap from "effect/HashMap";
import * as MutableHashMap from "effect/MutableHashMap";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as S from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

const $I = $OntologyId.create("Gufo");

const byEntryKey = <Value>() => Order.mapInput(Order.String, (entry: readonly [string, Value]) => entry[0]);

const sortedEntries = <Type, Encoded>(
  entry: S.Codec<readonly [string, Encoded]>,
  map: S.Codec<HashMap.HashMap<TermIri, Type>, HashMap.HashMap<string, Encoded>>
) =>
  S.Array(entry).pipe(
    S.decodeTo(
      map,
      SchemaTransformation.transform({
        decode: (entries: ReadonlyArray<readonly [string, Encoded]>) => HashMap.fromIterable(entries),
        encode: (encoded: HashMap.HashMap<string, Encoded>): ReadonlyArray<readonly [string, Encoded]> =>
          A.sort(HashMap.toEntries(encoded), byEntryKey<Encoded>()),
      })
    )
  );

const termKeyed = <Type, Encoded>(value: S.Codec<Type, Encoded>) =>
  sortedEntries(S.Tuple([S.toEncoded(TermIri), S.toEncoded(value)]), S.HashMap(TermIri, value));

/**
 * A gUFO class type: the meta-class a term instantiates.
 *
 * **Example** (Check a class type)
 *
 * ```ts import.meta.vitest name="Check a class type"
 * import { GufoClassType } from "@beep/ontology/Gufo"
 * import * as S from "effect/Schema"
 *
 * S.is(GufoClassType)("RoleMixin") // => true
 * S.is(GufoClassType)("Mode") // => false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const GufoClassType = LiteralKit([
  "Kind",
  "SubKind",
  "Category",
  "Role",
  "Phase",
  "RoleMixin",
  "PhaseMixin",
  "Mixin",
]).pipe(
  $I.annoteSchema("GufoClassType", {
    description: "A gUFO class type, each literal naming a declared gufo: term.",
  })
);

/**
 * **Example** (Type a class type)
 *
 * ```ts
 * import type { GufoClassType } from "@beep/ontology/Gufo"
 *
 * const classType: GufoClassType = "Kind"
 * console.log(classType)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type GufoClassType = typeof GufoClassType.Type;

/**
 * A gUFO instance category: what the instances of a typed term are.
 *
 * **Details**
 *
 * gUFO 1.0.0 declares no `Mode` class, so the category has no `Mode` literal.
 *
 * **Example** (Check an instance category)
 *
 * ```ts import.meta.vitest name="Check an instance category"
 * import { GufoInstanceCategory } from "@beep/ontology/Gufo"
 * import * as S from "effect/Schema"
 *
 * S.is(GufoInstanceCategory)("Relator") // => true
 * S.is(GufoInstanceCategory)("Mode") // => false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const GufoInstanceCategory = LiteralKit(["Object", "Relator", "Event", "Quality"]).pipe(
  $I.annoteSchema("GufoInstanceCategory", {
    description: "A gUFO instance category, each literal naming a declared gufo: term.",
  })
);

/**
 * **Example** (Type an instance category)
 *
 * ```ts
 * import type { GufoInstanceCategory } from "@beep/ontology/Gufo"
 *
 * const category: GufoInstanceCategory = "Relator"
 * console.log(category)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type GufoInstanceCategory = typeof GufoInstanceCategory.Type;

/**
 * **Example** (Check a cardinality)
 *
 * ```ts import.meta.vitest name="Check a cardinality"
 * import { MediationCardinality } from "@beep/ontology/Gufo"
 * import * as S from "effect/Schema"
 *
 * S.is(MediationCardinality)(2) // => true
 * S.is(MediationCardinality)(0) // => false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const MediationCardinality = S.Int.check(S.isGreaterThan(0)).pipe(
  $I.annoteSchema("MediationCardinality", {
    description: "The minimum number of individuals of one mediated type a relator connects, a positive integer.",
  })
);

/**
 * **Example** (Type a cardinality)
 *
 * ```ts
 * import type { MediationCardinality } from "@beep/ontology/Gufo"
 *
 * const cardinality: MediationCardinality = 1
 * console.log(cardinality)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type MediationCardinality = typeof MediationCardinality.Type;

const hasMediationExactlyForRelators = (typing: {
  readonly instanceCategory: GufoInstanceCategory;
  readonly mediates: HashMap.HashMap<TermIri, MediationCardinality>;
}) => (typing.instanceCategory === "Relator") === !HashMap.isEmpty(typing.mediates);

/**
 * The gUFO typing of one term: its class type, its instance category and,
 * for a relator, the types it mediates.
 *
 * **Details**
 *
 * `mediates` is non-empty exactly when the instance category is `Relator`. A
 * relator whose two parties play one role type, such as a marriage between
 * two spouses, records that type with cardinality 2.
 *
 * **Example** (Type a marriage relator)
 *
 * ```ts
 * import { TermIri } from "@beep/identity/Term"
 * import { GufoTyping } from "@beep/ontology/Gufo"
 * import * as HashMap from "effect/HashMap"
 * import * as S from "effect/Schema"
 *
 * const spouse = S.decodeUnknownSync(TermIri)("https://example.test/Spouse")
 * const marriage = GufoTyping.make({
 *   classType: "Kind",
 *   instanceCategory: "Relator",
 *   mediates: HashMap.make([spouse, 2])
 * })
 * console.log(marriage.instanceCategory)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GufoTyping extends S.Opaque<GufoTyping, { readonly brand: unique symbol }>()(
  S.Struct({
    classType: GufoClassType,
    instanceCategory: GufoInstanceCategory,
    mediates: termKeyed(MediationCardinality),
  }).pipe(
    S.check(
      S.makeFilter(
        hasMediationExactlyForRelators,
        $I.annote("GufoTypingMediation", {
          title: "Relator Mediation",
          description: "A typing mediates at least one type exactly when its instance category is Relator.",
          message: "Expected mediated types exactly for a Relator.",
        })
      )
    ),
    $I.annoteSchema("GufoTyping", {
      description: "The gUFO class type, instance category and mediated types of one term.",
    })
  )
) {}

/**
 * **Example** (Encode typings in IRI order)
 *
 * ```ts import.meta.vitest name="Encode typings in IRI order"
 * import { GufoTypings } from "@beep/ontology/Gufo"
 * import * as S from "effect/Schema"
 *
 * const typing = { classType: "Category", instanceCategory: "Object", mediates: [] }
 * const typings = S.decodeUnknownSync(GufoTypings)([
 *   ["https://example.test/b", typing],
 *   ["https://example.test/a", typing]
 * ])
 * S.encodeSync(GufoTypings)(typings).map(([iri]) => iri) // => ["https://example.test/a", "https://example.test/b"]
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const GufoTypings = S.Tuple([S.toEncoded(TermIri), S.toEncoded(GufoTyping)]).pipe(
  S.Array,
  S.decodeTo(
    S.HashMap(TermIri, GufoTyping),
    SchemaTransformation.transform({
      decode: HashMap.fromIterable,
      encode: (
        typings: HashMap.HashMap<string, typeof GufoTyping.Encoded>
      ): ReadonlyArray<readonly [string, typeof GufoTyping.Encoded]> =>
        A.sort(HashMap.toEntries(typings), byEntryKey<typeof GufoTyping.Encoded>()),
    })
  ),
  $I.annoteSchema("GufoTypings", {
    description: "gUFO typings keyed by term IRI, encoded as entries sorted by IRI.",
  })
);

/**
 * **Example** (Type typings)
 *
 * ```ts
 * import type { GufoTypings } from "@beep/ontology/Gufo"
 * import * as HashMap from "effect/HashMap"
 *
 * const typings: GufoTypings = HashMap.empty()
 * console.log(HashMap.size(typings))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type GufoTypings = typeof GufoTypings.Type;

/**
 * **Details**
 *
 * `specializes` maps each term to its direct supertypes. A term absent from
 * `typing` is untyped.
 *
 * **Example** (Build a hierarchy)
 *
 * ```ts
 * import { TermIri } from "@beep/identity/Term"
 * import { GufoTyping, TypedHierarchy } from "@beep/ontology/Gufo"
 * import * as HashMap from "effect/HashMap"
 * import * as HashSet from "effect/HashSet"
 * import * as S from "effect/Schema"
 *
 * const person = S.decodeUnknownSync(TermIri)("https://example.test/Person")
 * const student = S.decodeUnknownSync(TermIri)("https://example.test/Student")
 * const hierarchy = TypedHierarchy.make({
 *   typing: HashMap.make(
 *     [person, GufoTyping.make({ classType: "Kind", instanceCategory: "Object", mediates: HashMap.empty() })],
 *     [student, GufoTyping.make({ classType: "Role", instanceCategory: "Object", mediates: HashMap.empty() })]
 *   ),
 *   specializes: HashMap.make([student, HashSet.make(person)])
 * })
 * console.log(HashMap.size(hierarchy.typing))
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class TypedHierarchy extends S.Opaque<TypedHierarchy, { readonly brand: unique symbol }>()(
  S.Struct({
    typing: GufoTypings,
    specializes: termKeyed(TermIri.pipe(CanonicalHashSet)),
  }).pipe(
    $I.annoteSchema("TypedHierarchy", {
      description: "Direct specializations between term IRIs and a partial gUFO typing of those terms.",
    })
  )
) {}

const specializationGraph = (hierarchy: TypedHierarchy) => {
  const indices = MutableHashMap.empty<TermIri, Graph.NodeIndex>();
  const nodeFor = (mutable: Graph.MutableDirectedGraph<TermIri, undefined>, term: TermIri) =>
    O.getOrElse(MutableHashMap.get(indices, term), () => {
      const index = Graph.addNode(mutable, term);
      MutableHashMap.set(indices, term, index);
      return index;
    });
  const graph = Graph.directed<TermIri, undefined>((mutable) => {
    for (const [term, supertypes] of HashMap.toEntries(hierarchy.specializes)) {
      const source = nodeFor(mutable, term);
      for (const supertype of supertypes) {
        Graph.addEdge(mutable, source, nodeFor(mutable, supertype), undefined);
      }
    }
  });
  return { graph, indices };
};

/**
 * The reflexive-transitive supertypes of a term, sorted by IRI.
 *
 * **Example** (Read the supertypes of a role)
 *
 * ```ts import.meta.vitest name="Read the supertypes of a role"
 * import { TermIri } from "@beep/identity/Term"
 * import { supertypes, TypedHierarchy } from "@beep/ontology/Gufo"
 * import * as S from "effect/Schema"
 *
 * const hierarchy = S.decodeUnknownSync(TypedHierarchy)({
 *   typing: [],
 *   specializes: [
 *     ["https://example.test/Student", ["https://example.test/Person"]],
 *     ["https://example.test/Person", ["https://example.test/Agent"]]
 *   ]
 * })
 * supertypes(hierarchy)(TermIri.make("https://example.test/Student")).length // => 3
 * ```
 *
 * @param hierarchy - The specialization hierarchy.
 * @returns A function from a term IRI to the term and every term it specializes.
 * @category getters
 * @since 0.0.0
 */
export const supertypes =
  (hierarchy: TypedHierarchy) =>
  (term: TermIri): ReadonlyArray<TermIri> => {
    const { graph, indices } = specializationGraph(hierarchy);
    return O.match(MutableHashMap.get(indices, term), {
      onNone: () => [term],
      onSome: (start) =>
        graph.pipe(
          Graph.dfs({ start: [start], direction: "outgoing" }),
          Graph.values,
          A.fromIterable,
          A.sort(Order.String)
        ),
    });
  };
