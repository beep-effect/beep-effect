---
title: Generate the service identity with its API
date: 2026-12-30
reversal: Restore the registry import in the API template and remove the service identity template, its output path and the corresponding fixture assertions.
---

New service apps still register their slug in the workspace registry. Their
health API imports a private identity module under `src/internal` instead of
loading every package identity. The registry accessor determines the file
name, and the package slug, API segment and Health name stay unchanged.

Generate the dry-run and creation summaries from the same template output
paths as the writer, including the manifest and any runtime-proof placeholder.
A separate file list would need to reproduce the slug-dependent path.

The service fixture checks that the preview reports `src/internal/FreshSvcId.ts`
without creating the app, inspects both files after creation, and runs the
identity registry lint command on the generated workspace.
