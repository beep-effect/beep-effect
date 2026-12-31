---
title: Generate the service identity with its API
date: 2026-12-30
reversal: Restore the slug-derived service filename, template imports and fixture expectations together with the earlier app identity rule.
---

New service apps register their slug in the workspace registry. Their health
API imports `src/internal/identity.ts`, the single location recognized by the
app identity rule. This supersedes the original slug-derived filename. The
exported accessor still derives from the slug, preserving the API and Health
identifiers.

Generate the dry-run and creation summaries from the same template output
paths as the writer, including the manifest and any runtime-proof placeholder.
The fixed location lets all service apps share one template list.

The service fixture checks the preview without creating the app, checks the
identity example and API imports after creation, and runs identity registry
lint on the generated workspace.
