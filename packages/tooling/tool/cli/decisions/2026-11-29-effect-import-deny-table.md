---
title: Biome noRestrictedImports bans the third-party packages an installed Effect module replaces, and allowlists only by dropping whole rows
date: 2026-11-29
reversal: Delete a row from the `noRestrictedImports` paths (and patterns) in biome.jsonc and from every allowlist override, or delete the overrides to ban a package in the oracle tests too.
governs:
  - test/effect-import-deny-table.test.ts#EXPECTED_ALLOWLISTS
enforcedBy:
  - test/effect-import-deny-table.test.ts#names an installed Effect module, and only real @beep homes, in every message
  - test/effect-import-deny-table.test.ts#allowlists exactly the declared packages per scope by dropping whole rows from the root table
---

The root `biome.jsonc` `noRestrictedImports` rule bans 43 third-party packages that an installed `effect` module replaces, each with a message naming that module in backticks and, where the repo chose a `@beep/*` home for it, that package: `js-yaml` → `effect/encoding/Yaml`; `smol-toml`, `toml`, `@iarna/toml` → `effect/encoding/Toml`; `fast-xml-parser` → `effect/encoding/Xml`; `tar` → `effect/encoding/Tar`; the glob matchers → `effect/Glob` for matching and the `glob` method of `effect/FileSystem` for discovery; the schema libraries (`zod`, `valibot`, `yup`, `joi`, `superstruct`, `io-ts`) → `effect/Schema` (`@beep/schema`); `immer` and `immutable` → the Effect data and collection modules; the date, retry, concurrency, stream, HTTP, id and socket libraries → their Effect modules. Subpath imports of the packages most often imported by subpath (`lodash/*`, `date-fns/*`, `rxjs/*`, `fp-ts/*`, `io-ts/*`, `zod/*`, `uuid/*`) are banned through patterns. A test reads the root and nested configs and checks that every named Effect module is in the curated module table (`EFFECT_MODULE_NEEDS`, itself checked against the installed packages) and every named `@beep/*` package is an overlay home.

An allowlist is an override whose rule options are the root table minus whole rows, because Biome replaces, not merges, a rule's options in an override; the test declares each override's scope and allowed packages and fails when an override changes a message, its level, its scope or the rows it drops, or when the root table loses the `uuid` ban. Each oracle and interop suite gets its own override allowing only the reference packages it compares against: `@beep/toml` keeps `smol-toml`, `@beep/glob` `minimatch`, the `@beep/config-file` conformance tests `smol-toml`, and `@beep/managed-section` `immer`; the toml package carries the override in its own nested `biome.jsonc`, because a root override's paths do not resolve inside a nested config. Every other existing import, the repo-cli uses of `fast-xml-parser` and `tar`, moved to the Effect module in the same change.

Amended 2026-12-25: `yaml` and `jsonc-parser` are not banned, because Effect cannot edit a file in place, and Effect's JSONC, TOML and YAML modules may be imported directly.

Reason: a package ban is exact where a name or syntax hint guesses, so this tell class needs no precision sample: an import of `smol-toml` is a TOML parser every time. Before the change, eight banned packages were imported: four as test oracles, one as an interop test, `@beep/schema/Xml`'s parser, and `fast-xml-parser` and `tar` in repo-cli source and tests.

Rejected: per-line `biome-ignore` directives at each oracle import, which spread the allowlist over dozens of files instead of one checked list; one override shared by every oracle suite, which let each suite import the others' oracles; turning the rule off in the oracle test directories, which would also drop the `uuid` ban there; and a ban without messages, which tells an agent what not to use but not what to use instead.
