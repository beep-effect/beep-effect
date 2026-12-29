---
name: schema-first-development
description: >
  Focused schema-first guidance for this repo's effect/Schema and @beep/schema
  patterns. Use when adding or refactoring schemas, replacing exported
  interface/type data models, fixing schema-first violations, modeling
  literal domains or tagged unions, applying schema defaults or transformations,
  decoding external input, or reviewing schema code for repo-law compliance.
---

# Model one boundary at a time

Read the [schema standard](../../../docs/standards/schema-first.md) and the
[package rule](../../../docs/standards/new-packages.md). Start from examples
of accepted and rejected wire values and identify the caller that consumes
the decoded result.

## Define the value

1. Check the [wire index](references/schema-index/README.md) or run
   `bun run beep schema-idioms lookup <wire-type>`. Search public exports in
   `@beep/schema` and `@beep/identity`. Read the installed signatures.
2. Choose a named primitive, branded `S.Opaque` for plain records or a
   behavior-bearing class. Use `LiteralKit` for a named literal vocabulary.
   Give each tagged case its own payload and exhaust the cases at the consumer.
3. Make constraints part of the schema. Check individual fields before
   cross-field relationships. Prefer built-in checks. Give every reusable
   check metadata and a safe diagnostic.
4. Annotate with the package identity composer. Derive the type, guard,
   decoder, encoder and equivalence. Keep class equivalence derived from
   fields. Avoid extra wrappers around schema constructors.
5. Distinguish omitted, null, undefined and empty values. Document which
   inputs get a default. Express conversions in the codec and test both ways.

## Change an existing model

- Search consumers, stored fixtures and public exports before renaming.
  Keep brands, tags, stable identifiers, encoded fields and wire defaults.
- Move a one-subject pure operation to the schema when dependencies allow.
  Keep multi-owner behavior in the calling operation.
- Check a representative accepted value, every rejection boundary and
  round-trip. Compare old and new encoded output on the same fixtures.
- Update [public examples](../../../docs/standards/documentation.md) and
  run the package checks. State any untested compatibility assumption.

The wire index is generated. Use `bun run beep schema-idioms index --write`
after a dependency change and review the resulting entries.
