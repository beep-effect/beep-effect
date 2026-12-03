---
title: Storybook docgen reads component types through a side-by-side TypeScript 6 package
date: 2026-12-03
reversal: Remove typescript.docgenSpecifier and the @typescript/typescript6 dependency once the catalog typescript package is 7.1 or newer, which ships an API Storybook docgen can load.
governs:
  - .storybook/main.ts#config
enforcedBy: []
---

Storybook 11 reads component types for Controls and the Docs args table through the TypeScript compiler API. The catalog `typescript` package is TypeScript 7.0, which ships no such API, so Storybook 11 warned at build time that every args table would show no props. `typescript.docgenSpecifier` points docgen at `@typescript/typescript6`, a devDependency of this app only, while the repository's compilers stay on TypeScript 7.
Reason: Storybook names this exact remedy for TypeScript 7 projects, and scoping the TypeScript 6 copy to the Storybook app leaves the toolchain runbook's single TypeScript 7 install untouched.
Rejected: moving the root `typescript` package back to TypeScript 6, which would change every package's compiler; `reactDocgen: "react-docgen"`, the builder docgen Storybook 11 deprecates for removal in Storybook 12.
