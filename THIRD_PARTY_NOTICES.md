# Third-Party Notices

This file is the canonical repository notice for third-party code, data,
regular expressions, and fixtures incorporated into this project. Generated
artifact sidecars record source identity and checksums but do not replace this
notice.

## Zep Software, Inc. (Graphiti) — Apache-2.0 material

Upstream repository:

- graphiti: <https://github.com/getzep/graphiti>
  - Pinned release: `v0.29.2`
  - Pinned commit: [`ff7e29ccd127d8d9721b5cbb2163a6407ef915fe`](https://github.com/getzep/graphiti/commit/ff7e29ccd127d8d9721b5cbb2163a6407ef915fe)
  - Provenance inventory revision: default branch `main` at
    `448e57c5841f418f2a90586e53b11f7280f367a8` (2026-07-25); the files below are
    byte-identical between that revision and the pinned release.
  - Affected material: bitemporal edge temporal-field semantics (valid-time
    `valid_at`/`invalid_at` and transaction-time `created_at`/`expired_at`
    axes), the invalidate-don't-delete supersession contract (valid-time closes
    at the invalidating fact's valid time while only the transaction axis is
    stamped at ingestion), and the episode lineage shape linking episodes to the
    entity edges they produced.
  - Upstream locations consulted: `graphiti_core/edges.py:263-285`,
    `graphiti_core/nodes.py:318-351`,
    `graphiti_core/utils/maintenance/edge_operations.py:538-847`.
  - Form of use: **behavioral reimplementation in Effect/TypeScript against
    Postgres.** No Python source is copied, vendored, or redistributed; the
    donor is not a build-time or runtime dependency of this project. Storage
    shape, transaction boundaries, identity model, and error handling are
    this project's own and diverge from the donor.
  - Upstream ships no root `NOTICE` file at the pinned revision, so no
    Apache-2.0 §4(d) attribution-notice reproduction applies.

Copyright 2024, 2025 Zep Software, Inc.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.

A full copy of the Apache License, Version 2.0 is included at
[`licenses/Apache-2.0.txt`](./licenses/Apache-2.0.txt).

## TNO (flint-ontology) — Apache-2.0 material

Upstream repository:

- flint-ontology:
  <https://gitlab.com/normativesystems/knowledge-modeling/flint-ontology>
  - **The repository is hosted on GitLab, not GitHub.**
  - Pinned release: `v1.0.0` (dated 2025-12-03)
  - Affected material: the act-frame shape — named actor/object/recipient
    slots, preconditions, and the `creates`/`terminates` pair — together with
    the source-reference-per-element discipline in which each frame element
    names the norm text it was read from.
  - Form of use: **structural reimplementation in Effect/TypeScript over
    Postgres.** No upstream source, ontology file, or vocabulary term is
    copied, vendored, or redistributed; the donor is not a build-time or
    runtime dependency of this project. The donor's execution semantics are
    deliberately **excluded**: nothing in this project evaluates a
    precondition, fires a transition, or derives a violation. The positions a
    frame names are this project's own Hohfeldian kind-and-content pairs, a
    frame's effect on positions is a non-empty set of derivation kinds rather
    than a single act type, and preconditions carry an explicit
    present/absent polarity.
  - Repository locations carrying the attribution notice:
    `packages/law-practice/domain/src/values/NormSourceReference/NormSourceReference.model.ts`,
    `packages/law-practice/domain/src/entities/ActFrame/ActFrame.model.ts`,
    `packages/law-practice/domain/src/entities/ActFrame/ActFrame.values.ts`.
  - The repository's `shacl/` subdirectory is **MPL-2.0**, not Apache-2.0, and
    nothing is ported from it. The two-severity hard/advisory split in
    `packages/law-practice/domain/src/entities/CorrectionDelta/CorrectionDelta.values.ts`
    is a clean-room re-expression of a concept only; no shape text, constraint
    body, or file structure from that subdirectory was consulted or copied.

Copyright 2022 TNO.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.

A full copy of the Apache License, Version 2.0 is included at
[`licenses/Apache-2.0.txt`](./licenses/Apache-2.0.txt).

## SPAR document vocabularies

Selected class/property names are projected into TypeScript inventories, with
no ontology axioms redistributed. All four pinned artifacts and repository
licenses declare Creative Commons Attribution 4.0 International (CC BY 4.0):
https://creativecommons.org/licenses/by/4.0/. Changes: curated term selection
and TypeScript representation. No upstream endorsement is implied.

- **Doco** — Doco by David Shotton and Silvio Peroni. Contributors: Sebastian Barzaghi. CC BY 4.0. Commit `4c4109a64148c207f80d48a611a79a2d996a44b4`; artifact `docs/2026-06-25/doco.ttl`; version `1.4.0`. [Pinned artifact](https://raw.githubusercontent.com/SPAROntologies/doco/4c4109a64148c207f80d48a611a79a2d996a44b4/docs/2026-06-25/doco.ttl); [repository license](https://raw.githubusercontent.com/SPAROntologies/doco/4c4109a64148c207f80d48a611a79a2d996a44b4/LICENSE.md).
- **Deo** — Deo by David Shotton and Silvio Peroni. Contributors: Sebastian Barzaghi. CC BY 4.0. Commit `dfaa0904b1b7905cd8293dc2f1b9992c2871d0d4`; artifact `docs/2026-08-14/deo.ttl`; version `1.2.0`. [Pinned artifact](https://raw.githubusercontent.com/SPAROntologies/deo/dfaa0904b1b7905cd8293dc2f1b9992c2871d0d4/docs/2026-08-14/deo.ttl); [repository license](https://raw.githubusercontent.com/SPAROntologies/deo/dfaa0904b1b7905cd8293dc2f1b9992c2871d0d4/LICENSE.md).
- **Fabio** — Fabio by David Shotton and Silvio Peroni. Contributors: Paolo Ciccarese, Sebastian Barzaghi and Tim Clark. CC BY 4.0. Commit `ea5b2cd49a7a8f4dc695d633c76bb05608c085db`; artifact `docs/2026-09-03/fabio.ttl`; version `2.3.1`. [Pinned artifact](https://raw.githubusercontent.com/SPAROntologies/fabio/ea5b2cd49a7a8f4dc695d633c76bb05608c085db/docs/2026-09-03/fabio.ttl); [repository license](https://raw.githubusercontent.com/SPAROntologies/fabio/ea5b2cd49a7a8f4dc695d633c76bb05608c085db/LICENSE.md).
- **Cito** — Cito by David Shotton and Silvio Peroni. Contributors: Paolo Ciccarese, Sebastian Barzaghi and Tim Clark. CC BY 4.0. Commit `d34b42e8d4d1c9d45bc530599328897805116994`; artifact `docs/2026-09-03/cito.ttl`; version `2.9.0`. [Pinned artifact](https://raw.githubusercontent.com/SPAROntologies/cito/d34b42e8d4d1c9d45bc530599328897805116994/docs/2026-09-03/cito.ttl); [repository license](https://raw.githubusercontent.com/SPAROntologies/cito/d34b42e8d4d1c9d45bc530599328897805116994/LICENSE.md).

## Pinned RDF vocabularies

The pinned vocabularies below supply curated term names for the identity registry
shards (`packages/foundation/modeling/identity/registry/namespaces/`) and the
`@beep/rdf` term modules. No ontology axioms, labels or definitions are
redistributed, except the nanopublication schema, which is vendored under its
license as listed below. Changes: curated term selection and TypeScript representation.
No upstream endorsement is implied. The SPAR vocabularies (CiTO, DEO, DoCO,
FaBiO) are listed in the section above.
`packages/foundation/modeling/rdf/src/Vocab/generated/NamespacePins.data.ts`
records each pin's digest.

- **gUFO** — gUFO: A Lightweight Implementation of the Unified Foundational Ontology (UFO), by J. P. A. Almeida, G. Guizzardi, T. P. Sales and R. A. Falbo. Creative Commons Attribution 4.0 International (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/. Commit `12b098158a9244179c5e0e2534cd85254a2d3b7e`; artifact `gufo.ttl`; version `1.0.0`. [Pinned artifact](https://raw.githubusercontent.com/nemo-ufes/gufo/12b098158a9244179c5e0e2534cd85254a2d3b7e/gufo.ttl).
- **NIF Core** — NIF 2.1 Core Ontology, NLP2RDF project. Dual-licensed under the Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0) and Creative Commons Attribution 3.0 (CC BY 3.0, https://creativecommons.org/licenses/by/3.0/); used under either. Commit `225301dd65a24578e8b26fa276690f5c0623dcce`; artifact `nif-core/nif-core.ttl`; version `2.1.0`. [Pinned artifact](https://raw.githubusercontent.com/NLP2RDF/ontologies/225301dd65a24578e8b26fa276690f5c0623dcce/nif-core/nif-core.ttl).
- **Nanopublication schema** — Nanopublication schema, Nanopublication Guidelines. Creative Commons Attribution-ShareAlike 3.0 (CC BY-SA 3.0), https://creativecommons.org/licenses/by-sa/3.0/: the notice in the companion `nschema.html` at the same commit, accepted for `nschema.ttl` by operator ruling of 2026-11-23. Commit `8388dd90795b264f4b01c64d0f7218babcae4871`; artifact `nschema.ttl`; version `2013-10-23`. [Pinned artifact](https://raw.githubusercontent.com/Nanopublication/Guidelines/8388dd90795b264f4b01c64d0f7218babcae4871/nschema.ttl). The file is vendored byte-for-byte at `packages/foundation/modeling/rdf/data/vocab/nanopub-nschema/nschema.ttl` with the CC BY-SA 3.0 legal code and an attribution file (`VENDORED.md`) naming its editors and authors; the vendored file and anything derived from it stay under CC BY-SA 3.0, apart from the MIT-licensed source.
- **Activity Streams 2.0** — Activity Streams 2.0 Vocabulary, W3C Social Web Working Group, W3C Recommendation 2017-05-23. W3C Software and Document License (`W3C-20150513`), https://www.w3.org/Consortium/Legal/2015/copyright-software-and-document. Commit `258bce0cd50ec9683b1417adfa1af926d447cda5`; artifact `vocabulary/activitystreams2.owl`. [Pinned artifact](https://raw.githubusercontent.com/w3c/activitystreams/258bce0cd50ec9683b1417adfa1af926d447cda5/vocabulary/activitystreams2.owl).
- **Web Annotation (OA)** — Web Annotation Vocabulary, W3C Recommendation 2017-02-23. Copyright World Wide Web Consortium. Snapshot of https://www.w3.org/ns/oa.ttl retrieved 2026-11-19; `owl:versionInfo` `2016-11-12T21:28:11Z`.
- **PROV-O** — PROV-O: The PROV Ontology, W3C Recommendation 2013-04-30. Copyright World Wide Web Consortium. Dated artifact https://www.w3.org/ns/prov-o-20130430.
- **SKOS** — SKOS Simple Knowledge Organization System Reference, W3C Recommendation 2009-08-18. Copyright World Wide Web Consortium. Dated artifact https://www.w3.org/2009/08/skos-reference/skos.rdf.
- **XSD datatypes** — RDF 1.1 Concepts and Abstract Syntax, W3C Recommendation 2014-02-25, section 5.1 (RDF-compatible XSD datatypes). Copyright World Wide Web Consortium. Dated artifact https://www.w3.org/TR/2014/REC-rdf11-concepts-20140225/.
- **DCAT 3** — Data Catalog Vocabulary (DCAT) - Version 3, World Wide Web Consortium. Creative Commons Attribution 4.0 International (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/, as the artifact's `dcterms:license` states. Snapshot of https://www.w3.org/ns/dcat3.ttl retrieved 2026-11-23; version `3`.
- **DCMI Metadata Terms** — DCMI Metadata Terms. Copyright 2012 Dublin Core Metadata Initiative, http://dublincore.org/about/copyright/. Creative Commons Attribution 4.0 International (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/. Snapshot of https://www.dublincore.org/specifications/dublin-core/dcmi-terms/dublin_core_terms.ttl retrieved 2026-11-23; `dcterms:modified` `2012-06-14`.
- **OWL 2** — The OWL 2 Schema vocabulary. Copyright World Wide Web Consortium. Snapshot of https://www.w3.org/2002/07/owl.ttl retrieved 2026-11-23; version `$Date: 2009/11/15 10:54:12 $`.
- **RDF** — The RDF Concepts Vocabulary. Copyright World Wide Web Consortium. Snapshot of https://www.w3.org/1999/02/22-rdf-syntax-ns.ttl retrieved 2026-11-23; version `2019-12-16`.
- **RDFS** — The RDF Schema vocabulary. Copyright World Wide Web Consortium. Snapshot of https://www.w3.org/2000/01/rdf-schema.ttl retrieved 2026-11-23; unversioned.
- **Schema.org** — Schema.org vocabulary, release 30.1. Creative Commons Attribution-ShareAlike 3.0 (CC BY-SA 3.0), https://creativecommons.org/licenses/by-sa/3.0/, under which Schema.org makes its schemas available (https://schema.org/docs/terms.html). Commit `5f2d8cdec99b7329459ef6584e94b6a840f88471`; artifact `data/releases/30.1/schemaorg-current-https.ttl`; version `30.1`. [Pinned artifact](https://raw.githubusercontent.com/schemaorg/schemaorg/5f2d8cdec99b7329459ef6584e94b6a840f88471/data/releases/30.1/schemaorg-current-https.ttl).
- **SEMAPV** — Semantic Mapping Vocabulary (SEMAPV), mapping-commons. Creative Commons Zero 1.0 Universal (CC0 1.0), https://creativecommons.org/publicdomain/zero/1.0/, as the artifact's `dcterms:license` states. Commit `0db5676d4ce4854543281a6c983a55fd9a6ef521`; artifact `semapv.owl`; version `2026-06-10`. [Pinned artifact](https://raw.githubusercontent.com/mapping-commons/semantic-mapping-vocabulary/0db5676d4ce4854543281a6c983a55fd9a6ef521/semapv.owl).
- **SHACL** — W3C Shapes Constraint Language (SHACL) Vocabulary. Copyright World Wide Web Consortium. Snapshot of https://www.w3.org/ns/shacl.ttl retrieved 2026-11-23; unversioned.
- **VoID** — Describing Linked Datasets with the VoID Vocabulary, W3C Interest Group Note 2011-03-03, section 8 (Index of VoID classes and properties). Copyright World Wide Web Consortium. Dated artifact https://www.w3.org/TR/2011/NOTE-void-20110303/; its RDFS file states no license, so the term index of the Note is pinned instead.

The W3C artifacts above other than Activity Streams 2.0 and DCAT 3 (Web
Annotation, PROV-O, SKOS, XSD datatypes, OWL 2, RDF, RDFS, SHACL and VoID) carry
no SPDX-identifiable notice of their own and are recorded as `LicenseRef-W3C-Document`: W3C liability, trademark and
document use rules apply (https://www.w3.org/Consortium/Legal/2015/doc-license).

## T3 Tools Inc. (t3code) — MIT material

Upstream repository: <https://github.com/pingdotgg/t3code>

- `packages/effect-acp`
  - Pinned commit: [`31dcc7c51309697af5fd5584d507a1359e0fb62f`](https://github.com/pingdotgg/t3code/commit/31dcc7c51309697af5fd5584d507a1359e0fb62f)
  - Affected material: the `@beep/acp` driver (`packages/drivers/acp`), including
    its JSON-RPC transport, protocol, client, agent, error model, ACP v1/v2
    compatibility layer, RPC groups, schema normalization in its code
    generator, and ported test cases and fixtures. The material is adapted to
    this repository's schema-first and Effect conventions.
  - Affected material: the ACP schema transforms of `@beep/codegen-kit`
    (`packages/tooling/library/codegen-kit/src/internal/transforms.ts`:
    `notDiscriminatorPattern`, `unevaluatedPropertiesOpen`,
    `uniqueDiscriminatorOneOfAsAnyOf` and `distributeAllOf`), which adapt the
    schema normalizations of `packages/effect-acp/scripts/generate.ts` into
    registered, opt-in generator transforms, and their test cases.
- `packages/provider-acp`
  - Pinned commit: [`e64766c56ac6fc1678e6107052feb0047a35337f`](https://github.com/pingdotgg/t3code/commit/e64766c56ac6fc1678e6107052feb0047a35337f)
  - Affected material: `@beep/acp/stderr` and `@beep/acp/terminals`
    (`packages/drivers/acp/src/AcpStderr.models.ts`,
    `packages/drivers/acp/src/AcpClientTerminals.service.ts`), adapted from
    `src/server/stderr.ts`, `src/server/clientTerminals.ts` and the stderr
    enrichment of `src/server/AcpSessionRuntime.ts`, with their ported test
    cases.

MIT License

Copyright (c) 2026 T3 Tools Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Vendored UI agent skills — MIT and Apache-2.0 material

These agent skills are copies of their upstream trees with local changes.
`skills-lock.json` pins each one's commit, file digests and license digest, and
`.agents/skill-patches/<skill>/` records every change to an upstream file.

MIT License:

- `.claude/skills/better-ui`: <https://github.com/jakubkrehel/skills>, tree `skills/better-ui`
  - Pinned commit: [`2c72762dbc0c87b787ee4ec3e8c9de2579e57c5a`](https://github.com/jakubkrehel/skills/commit/2c72762dbc0c87b787ee4ec3e8c9de2579e57c5a)
  - Copyright (c) 2026 Jakub Krehel
- `.claude/skills/extract-taste`: <https://github.com/ibelick/skills>, tree `skills/extract-taste`
  - Pinned commit: [`62ac2c76e189f040b8088e45be3ff4508b04f1b1`](https://github.com/ibelick/skills/commit/62ac2c76e189f040b8088e45be3ff4508b04f1b1)
  - Copyright (c) 2026 Julien Thibeaut
- `.claude/skills/improve`: <https://github.com/shadcn/improve>, tree `skills/improve`
  - Pinned commit: [`cac56e1ebd3c279aa9153616cfeac7b174ab90f9`](https://github.com/shadcn/improve/commit/cac56e1ebd3c279aa9153616cfeac7b174ab90f9)
  - Copyright (c) 2026 shadcn
- `.claude/skills/interface-design`: <https://github.com/Dammyjay93/interface-design>, tree `.claude/skills/interface-design`
  - Pinned commit: [`2f9be3206855bcb2d1d0af262c8bae25cba6658d`](https://github.com/Dammyjay93/interface-design/commit/2f9be3206855bcb2d1d0af262c8bae25cba6658d)
  - Copyright (c) 2026 Damola Akinleye

```text
Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Apache License 2.0 (<https://www.apache.org/licenses/LICENSE-2.0>):

- `.claude/skills/ui-sdk`: <https://github.com/vercel-labs/ui>, tree `packages/core/skills/ui-sdk`
  - Pinned commit: [`c6507be6c850ecf69147101ec01d8b8aeff181c6`](https://github.com/vercel-labs/ui/commit/c6507be6c850ecf69147101ec01d8b8aeff181c6)
  - Modified by beep-effect: `SKILL.md`, `references/agent-ready.md`,
    `references/create-component.md` and `references/testing.md` spell out documentation paths in full
