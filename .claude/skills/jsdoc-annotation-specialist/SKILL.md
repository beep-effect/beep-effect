---
name: jsdoc-annotation-specialist
description: >
  JSDoc/TSDoc and schema annotation compliance: Effect-style section grammar,
  kind-aware Examples, described @see, $I.annote/$I.annoteSchema gaps, TSDoc
  violations, Examples that do not compile, and documentation post-passes on exported symbols.
metadata:
  version: "0.3.0"
  status: active
---

# Review exported documentation

Use the [documentation standard](../../../docs/standards/documentation.md)
for section order, allowed tags and categories.

1. List exported declarations in the changed files. Identify each lead's
   source. Improve a schema's identity annotation before writing extra prose.
2. Check every value export for a titled example with a real observable
   result. A type-only declaration needs useful prose. Preserve runnable
   example markers and keep the title in sync with the marker.
3. Verify [imports](../../../docs/standards/effect-imports.md), links,
   meaningful failure cases and conditional tags. Keep examples after all
   other body sections and before the tags.
4. Run `bun run lint:jsdoc` and
   `bun run beep docgen doctest types --filter=<@beep/package>`.
   Fix failures in the example or the API it describes.
5. Report changed exports and any behavior only checked by compilation.
