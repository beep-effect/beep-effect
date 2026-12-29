# Schema-first data

Start with a real input and a rejected example. Define the value once and
derive its types, checks and codecs. The same invariant must hold for a
request, a stored record and a value constructed by a test.

## Choose a representation

| Data | Use |
| --- | --- |
| Plain named record | Branded `S.Opaque` over a struct |
| Value with instance behavior | `S.Class` or `S.TaggedClass` |
| Expected failure | `S.TaggedError` with a stable tag |
| Named finite vocabulary | `LiteralKit` |
| Anonymous choices used once | `S.Literals` |
| Distinct payloads by case | Tagged union with exhaustive handling |
| Identifier | A brand over a validated scalar |

Use branded `S.Opaque` for plain data. `S.Class` checks `instanceof` on the
type side, so a plain object can fail `S.is`, encoding and HTTP payload
validation even when its fields match. Put the brand on the type parameter.
Keep methods and derived helpers static. `beep/no-opaque-instance-fields`
protects the plain representation. `beep/no-exported-data-type-in-domain`
catches exported data declarations that bypass a schema in domain packages.

For an example of a request and its possible matches see
[the lookup contract](../../packages/law-practice/use-cases/src/PracticeKg.matter-lookup.ts).
Give each answer its own required fields. Avoid a single object that can
express a match with no evidence or a miss with a matched value.

## Build from the wire inward

1. Look up the wire type with `bun run beep schema-idioms lookup <wire-type>`.
   Search the public exports of `@beep/schema` and `@beep/identity`.
   Apply the [upstream-first rule](new-packages.md) before adding a primitive.
2. Name the schema after the concept. Do not suffix schema values with `Schema`. Derive its decoded type with
   `typeof Name.Type` and its wire type with `typeof Name.Encoded`.
   Keep recursive type companions needed by `S.suspend`.
3. Prefer built-in checks. Put each field's checks on that field.
   Check the record only for invariants involving more than one field.
   Give reusable checks, filters and filter groups an identifier, title and
   description. Write a safe message that tells the caller what to correct.
4. Build metadata with the package identity composer and `$I.annote*`.
   Keep the identifier stable when moving a file. State the invariant in
   the description. Use key annotations for field-specific information.
5. Decode unknown input at the boundary. Compile decoders and guards once
   beside the schema. `beep/no-inline-schema-compile` checks repeated setup.
   Use the schema's own constructors and `makeOption` where provided.
6. Keep a pure operation with one schema subject on that schema when it
   needs only local dependencies. Leave operations involving several owners
   in the use case. Derive guards with `S.is`.

The identity annotation rule (EF-12) uses `$I.annoteSchema` in a pipe to
preserve schema statics, `$I.annoteKey` for fields and `$I.annote` for a
check. Avoid hand-built identity objects. Prefer schema constructors
(EF-35b) and exact optional keys (EF-40). The corresponding Grit rules
check the construction, key and annotation forms.

## Absence and transformations

Use `S.optionalKey`, `S.withDecodingDefaultKey` and `S.OptionFromOptionalKey`.
Never use `S.optional`, `S.withDecodingDefault` or `S.OptionFromOptional`.
Only when a producer supplies an explicit undefined value, write
`S.optionalKey(S.UndefinedOr(X))` and identify that producer.

An absent key, explicit undefined, null and an empty string can mean different things. Decide which the wire
accepts. Translate nullable inputs to `Option` at the boundary. Apply
constructor and decoding defaults separately when the two paths differ.
Default only when omission has a defined meaning.

Use `S.fromJsonString` for JSON instead of native parsing or stringification and `S.decodeTo` with a schema transformation
for a deterministic conversion. Define the inverse encoding. Test the
decoded value, the encoded representation and the result of decoding again.
Keep a changed encoding out of an existing identity domain.

Use `LiteralKit` directly on an inline array without `as const`. Derive the
enum, membership guard and match functions from the kit. Keep the encoded
literal distinct from a normalized lookup key.

## Equivalence

Schema classes derive equivalence from declared fields. Use `S.toEquivalence`
on the class, including tagged errors. Runtime stack metadata is outside that
comparison. Never install a class-level comparator. If an opaque diagnostic
field must be ignored, put `S.overrideToEquivalence` on that field alone.
Test two equivalent instances and a change to a meaningful field.

## A reusable check

A topic needs a nonempty name on both sides of each separator. The check
below rejects leading, doubled and trailing separators.

```ts
import * as S from "effect/Schema"

export const TopicName = S.NonEmptyString.check(
  S.isPattern(/^[^:]+(?::[^:]+)*$/, {
    identifier: "TopicSegments",
    title: "Topic segments",
    description: "One or more nonempty segments separated by colons.",
    message: "Give each segment a name."
  })
)
```
