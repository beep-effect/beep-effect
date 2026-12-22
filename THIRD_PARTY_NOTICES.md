# Third-Party Notices

This file is the canonical repository notice for third-party code, data,
regular expressions, and fixtures incorporated into this project. Generated
artifact sidecars record source identity and checksums but do not replace this
notice.

## Free Law Project — BSD 2-Clause material

Upstream repositories:

- courts-db: <https://github.com/freelawproject/courts-db>
  - Pinned release: `v0.10.27`
  - Pinned commit: [`f353e51400a55cc8942b230b3e12540ad364fd23`](https://github.com/freelawproject/courts-db/commit/f353e51400a55cc8942b230b3e12540ad364fd23)
  - Affected material: generated court records, templating inputs, variable and
    place/state data, authored regular expressions, deterministic rendering
    fixtures, and any ported/reimplemented resolver-expression material.
- reporters-db: <https://github.com/freelawproject/reporters-db>
  - Pinned release: `v3.2.66`
  - Pinned commit: [`fad63b383b92f9446c223ddc12bf0b6fd1a6b44c`](https://github.com/freelawproject/reporters-db/commit/fad63b383b92f9446c223ddc12bf0b6fd1a6b44c)
  - Affected material: generated reporter records, editions, variations,
    case-name and state abbreviations, journals, laws, citation types, regular
    expression fragments, and parity fixtures.
- eyecite: <https://github.com/freelawproject/eyecite>
  - Pinned commit: [`04d82c032ad5fd0f9ab72a61c87110c46ee8f52e`](https://github.com/freelawproject/eyecite/commit/04d82c032ad5fd0f9ab72a61c87110c46ee8f52e)
  - Affected material: extraction-pipeline behavior, ported/reimplemented
    expressions and regular expressions, and attribution-safe parity fixtures.

The private citation `AnnotationAssembly.ts` adapts unchecked default annotation
assembly from pinned eyecite `annotate.py`, preserving Python slicing and overlap
behavior with native Unicode ranges. `AnnotationPreparation.ts` adapts primitive
tuple ordering and left/right source-map application using Effect Array/Order
and the existing offset/diff owners. `AnnotationStyle.ts` adapts the original
literal style-tag proximity helper from `utils.py`, using the shared native
Unicode search/slicing primitives. Source-generated primitive fixtures retain
that attribution; broader annotation integration remains unfinished.

The private citation `ExtractorSelection.ts` adapts required-string selection
from the pinned eyecite `tokenizers.py`, using Effect Trie and HashSet.
`ExtractorOrdering.ts` connects source match introductions to the existing
PSF-attributed CPython set adapter using frozen source hash/equality facts.
`TokenText.ts` adapts literal-space append_text as native source-point spans,
retaining literal surrogate words separately from Unicode scalars. Prepared
native-source owners now plan absolute gap spans with a shared text-token
budget, without repeatedly copying or projecting individual gaps.
`TokenAssembly.ts` adapts stable match sorting, merge/overlap dispatch and
special-token indexing. `TokenObjects.ts` adapts the nine built-in token classes'
normalized first-capture fields, group equality, merge identity/truth and
edition-list mutation, using Effect Bytes and schema-derived record equivalence.
`TokenEditions.ts` provides source set deduplication and nominative selection
through the existing set adapter and captured edition hash/equality facts.
Independent source observations and their proof limits are recorded in the
citation-engine packet. `TokenCapture.ts` binds native source captures and named
ordinals to these built-in constructors, preserving source failure order and
frozen array/bool extras. `ExtractorRecipes.ts` preserves the actual bound built-in
constructor class and ordered edition references of the canonical extractors.
`Tokenizer.ts` composes these source stages with owned native matching, raw
capture construction, mixed assembly and invocation-wide output accounting.
`TokenizerCatalog.ts` authenticates the default extractor artifact and binds its
native pattern fingerprints to the independently observed constructor, compiler,
ordering and parameterized edition metadata. `TokenDispatch.ts` adapts the
built-in extraction branch loop and full-citation class priority from `find.py`,
using the existing authenticated frozen edition owner for source labels.
`TokenContext.ts` adapts built-in word scanning, paragraph/string stops,
Python-point truncation and directional anchoring from `helpers.match_on_tokens`.
`ContextMatcher.ts` composes its exact forward/backward search wrappers with
the existing worker. The context-matches corpus retains actual helper results
and the source law/year pattern text under the same eyecite attribution.
`MetadataYear.ts` adapts helpers.get_year and its import-time calendar ceiling,
reusing the frozen Python text data and shared decimal lookup. The metadata-year
corpus retains actual helper executions with explicit year-bound profiles.
`MetadataStrings.ts` adapts clean_pin_cite and process_parenthetical, preserving
native source-point scanning and delegating YEAR_REGEX to the existing worker.
Its metadata-strings corpus retains actual source outputs and routing evidence.
`LawMetadata.ts` composes the original add_law_metadata field updates, with
source-native captures and source calendar behavior. Its law-metadata corpus
retains actual FullLawCitation helper mutations and regex search routes.
`EditionInference.ts` adapts models.Edition.includes_year and
ResourceCitation.guess_edition, retaining ordered occurrences and live calendar
behavior. Its corpus records original selection and canonical date outcomes.
The nullable regex control corpus contains independently executed observations
from CPython 3.11.15 re and regex 2023.12.25; it copies no regex implementation.
`RegexV0Data.ts` additionally freezes observed regex 2023.12.25 V0 categories,
lexer whitespace and ASCII literal folding; no third-party implementation
source is copied. Source-engine identity is explicit in the private worker.
Fresh-process hash production, general custom protocols
and complete public tokenizer integration remain open.

The citation oracle fixture baseline also incorporates normalized output and
regex/extractor data from the official eyecite lock's `reporters-db 3.2.53` and
`courts-db 0.10.22`. These are retained behavioral-oracle inputs, separate from
the newer public vocabulary artifact pins above. The committed operation corpus
records their versions and the SHA-256 of the exact upstream `uv.lock`; it does
not silently replace the public vocabulary or add a runtime Python dependency.

Private citation resolver compatibility data also records observable character
classification facts from the frozen Python 3.11.15 runtime's Unicode 14.0.0
properties. The maintainer producer and fact provenance are recorded in the
citation-engine packet. Those character facts include no Python or Unicode
implementation source and introduce no Python runtime dependency. The separate
general-key table adaptation is attributed below.

Copyright (c) 2014, Free Law Project (reporters-db)

Copyright (c) 2020, Free Law Project (courts-db and eyecite)

All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice,
   this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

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

The `pinned-vocabularies` target of `bun run beep sync-data-to-ts` projects
curated term names from the vocabularies below into the identity registry
shards (`packages/foundation/modeling/identity/registry/namespaces/`) and the
`@beep/rdf` term modules. No ontology axioms, labels or definitions are
redistributed, except the nanopublication schema, which is vendored under its
license as listed below. Changes: curated term selection and TypeScript representation.
No upstream endorsement is implied. The SPAR vocabularies (CiTO, DEO, DoCO,
FaBiO) are pinned by the same target and listed in the section above; the
sidecar `packages/foundation/modeling/rdf/src/Vocab/generated/namespace-pins.data.json`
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

## eyecite-ts — MIT recognizer and reference material

Upstream: <https://github.com/medelman17/eyecite-ts>

Pinned commit: `34133d03143ea65861f48a5ed0eb32c931581666`.
Affected material: citation-engine donor baseline logs and the U.S. Reports Bluebook layout reference fixture and schema transformation in `packages/law-practice/domain/src/values/Citation/Citation.bluebook.ts`. The three constructed layout observations come from `src/utils/bluebook.ts` at the pinned commit. The bounded recognizer driver at `packages/drivers/eyecite` also uses the exact npm runtime dependency `eyecite-ts@0.34.2`. Its registry SHA-512 integrity is pinned in `bun.lock` and recorded with the distributed-artifact selection receipt. The npm artifact has no gitHead metadata; this does not assert a reproducible build from the reference source commit. Domain citation identities, verified source anchors and local linking remain repository-owned.

MIT License

Copyright (c) 2026 medelman17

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

## eyecite-js — BSD 2-Clause reference material

Upstream: <https://github.com/beshkenadze/eyecite-js>

Pinned commit: `53a49f2412da668aaf262e5f92584c2c3781043b`.
Affected material: citation-engine donor baseline logs.

BSD 2-Clause License

Copyright (c) 2020, Free Law Project (original Python eyecite library)
Copyright (c) 2025, Aleksandr Beshkenadze <beshkenadze@gmail.com> (TypeScript/JavaScript port)
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

## CPython 3.11.15 dictionary, candidate-set and builtin diff behavior

The citation builtin diff also adapts `Lib/difflib.py` SequenceMatcher with
`isjunk=None` and `autojunk=False`, plus eyecite's opcode projection, in
`packages/law-practice/server/src/internal/Citation/BuiltinDiff.ts`. The pinned
stdlib source SHA-256 is
`0c6afc23568d55b3e9ac914f9c5361e3033e778aa5b58d3cc82835fc5c638679`.
The PSF license below covers this adaptation; no Python runtime dependency is
introduced.


The private citation runtime table in
`packages/law-practice/server/src/internal/Citation/RuntimeDictionary.ts`
adapts the combined/general-key lookup, perturbation, deletion and stored-hash
resize behavior of CPython 3.11.15 `Objects/dictobject.c`, including combined
Unicode lookup, conversion before non-exact insertion and comparison-mutation
restart behavior:
<https://github.com/python/cpython/blob/v3.11.15/Objects/dictobject.c>.
Source SHA-256:
`474b899187e73c5ec416b82e17346d2c17616b1b662e1c2fd1c7e53bb2bf19d8`.

The add-only candidate set in
`packages/law-practice/server/src/internal/Citation/RuntimeSet.ts` also adapts
CPython 3.11.15 `Objects/setobject.c` insertion, linear/perturbation probing,
stored-hash growth and bucket iteration:
<https://github.com/python/cpython/blob/v3.11.15/Objects/setobject.c>.
Source SHA-256:
`01462829ff1e731582656adf49ef1d662a5f48002ac49114acdae1ea3674ce57`.
The helper exposes bounded add, bucket iteration and add-only copying;
set deletion and reentrant mutation are not implemented by this helper.

`RuntimeSet.ts` also adapts add-only `set.copy` / fresh-set `set_merge` sizing,
source-bucket traversal and cached-hash clean insertion from the same pinned
`Objects/setobject.c`. Effect persistent bucket storage is shared safely when
layouts match; mutation roots and work guards remain independent. Deletion,
dummy-slot compaction and arbitrary set merges are not part of this profile.

The cleaner text allocation helpers in `CleanerTextIdentity.ts`,
`CleanerValues.ts` and `LiteralCleaners.ts` also adapt CPython 3.11.15
`Modules/_sre/sre.c` substitution and `Objects/unicodeobject.c` substring/join
identity behavior. Source SHA-256 values are respectively
`db0b655aad48299782cfa460d6bac5d0093015b675ab193c0526fbc8ef5d2b78` and
`5dde8eb1b99878b4ea113cd6b5f88bca3667b0e23dc8c5262a07f5ea14d0d82e`.
The adaptation emits explicit allocation metadata and scoped TypeScript handles
rather than Python objects. Empty and replacement-space caches are bounded;
text subclasses flatten without invoking host coercion. Complete source and
identity observations are recorded in the citation engine packet.

`PythonUnicode.ts` also adapts the same pinned canonical compact-string layout
into explicit little-endian storage and a separate JavaScript text projection.
It preserves surrogate source code points, validates native widths and lengths,
and uses bounded, interruptible scans. Projection does not normalize the native
source representation or issue a runtime ownership capability. Native slicing
also measures selected Python words and allocates their minimal canonical width
only after the captured allocation-approval port accepts the layout.
The literal cleaner adapter retains source code points selected by its existing
substring/replacement scans and rebuilds canonical native storage without a
round trip through JavaScript text.

`PythonCase.ts` also adapts the same pinned `Objects/unicodeobject.c`
`lower_ucs4` / contextual capital-sigma behavior. `PythonCaseData.ts` contains
observed lowercase mappings and cased/case-ignorable predicate ranges from the
pinned interpreter, not interpreter implementation source. Native surrogate
words remain distinct, output size is measured before allocation, and Effect
owns interruption and captured deadlines. The host Unicode version is not used
as a substitute for the pinned Python behavior.

Changes: the adaptation uses schema-owned TypeScript data, captured Effect
comparison/work services, bounded probes and allocations, typed redacted
failures, serialized operations and operation-local insertion identities.
It does not embed or depend on the Python runtime. It does not claim complete
CPython mapping compatibility, split tables or forked comparison mutation.
Source comparisons and remaining obligations are recorded in the citation
engine packet. The complete upstream license is reproduced below.

<!-- markdownlint-disable MD013 MD046 -->
<!-- cpython-3.11.15-license:begin -->

```text
A. HISTORY OF THE SOFTWARE
==========================

Python was created in the early 1990s by Guido van Rossum at Stichting
Mathematisch Centrum (CWI, see https://www.cwi.nl) in the Netherlands
as a successor of a language called ABC.  Guido remains Python's
principal author, although it includes many contributions from others.

In 1995, Guido continued his work on Python at the Corporation for
National Research Initiatives (CNRI, see https://www.cnri.reston.va.us)
in Reston, Virginia where he released several versions of the
software.

In May 2000, Guido and the Python core development team moved to
BeOpen.com to form the BeOpen PythonLabs team.  In October of the same
year, the PythonLabs team moved to Digital Creations, which became
Zope Corporation.  In 2001, the Python Software Foundation (PSF, see
https://www.python.org/psf/) was formed, a non-profit organization
created specifically to own Python-related Intellectual Property.
Zope Corporation was a sponsoring member of the PSF.

All Python releases are Open Source (see https://opensource.org for
the Open Source Definition).  Historically, most, but not all, Python
releases have also been GPL-compatible; the table below summarizes
the various releases.

    Release         Derived     Year        Owner       GPL-
                    from                                compatible? (1)

    0.9.0 thru 1.2              1991-1995   CWI         yes
    1.3 thru 1.5.2  1.2         1995-1999   CNRI        yes
    1.6             1.5.2       2000        CNRI        no
    2.0             1.6         2000        BeOpen.com  no
    1.6.1           1.6         2001        CNRI        yes (2)
    2.1             2.0+1.6.1   2001        PSF         no
    2.0.1           2.0+1.6.1   2001        PSF         yes
    2.1.1           2.1+2.0.1   2001        PSF         yes
    2.1.2           2.1.1       2002        PSF         yes
    2.1.3           2.1.2       2002        PSF         yes
    2.2 and above   2.1.1       2001-now    PSF         yes

Footnotes:

(1) GPL-compatible doesn't mean that we're distributing Python under
    the GPL.  All Python licenses, unlike the GPL, let you distribute
    a modified version without making your changes open source.  The
    GPL-compatible licenses make it possible to combine Python with
    other software that is released under the GPL; the others don't.

(2) According to Richard Stallman, 1.6.1 is not GPL-compatible,
    because its license has a choice of law clause.  According to
    CNRI, however, Stallman's lawyer has told CNRI's lawyer that 1.6.1
    is "not incompatible" with the GPL.

Thanks to the many outside volunteers who have worked under Guido's
direction to make these releases possible.


B. TERMS AND CONDITIONS FOR ACCESSING OR OTHERWISE USING PYTHON
===============================================================

Python software and documentation are licensed under the
Python Software Foundation License Version 2.

Starting with Python 3.8.6, examples, recipes, and other code in
the documentation are dual licensed under the PSF License Version 2
and the Zero-Clause BSD license.

Some software incorporated into Python is under different licenses.
The licenses are listed with code falling under that license.


PYTHON SOFTWARE FOUNDATION LICENSE VERSION 2
--------------------------------------------

1. This LICENSE AGREEMENT is between the Python Software Foundation
("PSF"), and the Individual or Organization ("Licensee") accessing and
otherwise using this software ("Python") in source or binary form and
its associated documentation.

2. Subject to the terms and conditions of this License Agreement, PSF hereby
grants Licensee a nonexclusive, royalty-free, world-wide license to reproduce,
analyze, test, perform and/or display publicly, prepare derivative works,
distribute, and otherwise use Python alone or in any derivative version,
provided, however, that PSF's License Agreement and PSF's notice of copyright,
i.e., "Copyright (c) 2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010,
2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023 Python Software Foundation;
All Rights Reserved" are retained in Python alone or in any derivative version
prepared by Licensee.

3. In the event Licensee prepares a derivative work that is based on
or incorporates Python or any part thereof, and wants to make
the derivative work available to others as provided herein, then
Licensee hereby agrees to include in any such work a brief summary of
the changes made to Python.

4. PSF is making Python available to Licensee on an "AS IS"
basis.  PSF MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR
IMPLIED.  BY WAY OF EXAMPLE, BUT NOT LIMITATION, PSF MAKES NO AND
DISCLAIMS ANY REPRESENTATION OR WARRANTY OF MERCHANTABILITY OR FITNESS
FOR ANY PARTICULAR PURPOSE OR THAT THE USE OF PYTHON WILL NOT
INFRINGE ANY THIRD PARTY RIGHTS.

5. PSF SHALL NOT BE LIABLE TO LICENSEE OR ANY OTHER USERS OF PYTHON
FOR ANY INCIDENTAL, SPECIAL, OR CONSEQUENTIAL DAMAGES OR LOSS AS
A RESULT OF MODIFYING, DISTRIBUTING, OR OTHERWISE USING PYTHON,
OR ANY DERIVATIVE THEREOF, EVEN IF ADVISED OF THE POSSIBILITY THEREOF.

6. This License Agreement will automatically terminate upon a material
breach of its terms and conditions.

7. Nothing in this License Agreement shall be deemed to create any
relationship of agency, partnership, or joint venture between PSF and
Licensee.  This License Agreement does not grant permission to use PSF
trademarks or trade name in a trademark sense to endorse or promote
products or services of Licensee, or any third party.

8. By copying, installing or otherwise using Python, Licensee
agrees to be bound by the terms and conditions of this License
Agreement.


BEOPEN.COM LICENSE AGREEMENT FOR PYTHON 2.0
-------------------------------------------

BEOPEN PYTHON OPEN SOURCE LICENSE AGREEMENT VERSION 1

1. This LICENSE AGREEMENT is between BeOpen.com ("BeOpen"), having an
office at 160 Saratoga Avenue, Santa Clara, CA 95051, and the
Individual or Organization ("Licensee") accessing and otherwise using
this software in source or binary form and its associated
documentation ("the Software").

2. Subject to the terms and conditions of this BeOpen Python License
Agreement, BeOpen hereby grants Licensee a non-exclusive,
royalty-free, world-wide license to reproduce, analyze, test, perform
and/or display publicly, prepare derivative works, distribute, and
otherwise use the Software alone or in any derivative version,
provided, however, that the BeOpen Python License is retained in the
Software, alone or in any derivative version prepared by Licensee.

3. BeOpen is making the Software available to Licensee on an "AS IS"
basis.  BEOPEN MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR
IMPLIED.  BY WAY OF EXAMPLE, BUT NOT LIMITATION, BEOPEN MAKES NO AND
DISCLAIMS ANY REPRESENTATION OR WARRANTY OF MERCHANTABILITY OR FITNESS
FOR ANY PARTICULAR PURPOSE OR THAT THE USE OF THE SOFTWARE WILL NOT
INFRINGE ANY THIRD PARTY RIGHTS.

4. BEOPEN SHALL NOT BE LIABLE TO LICENSEE OR ANY OTHER USERS OF THE
SOFTWARE FOR ANY INCIDENTAL, SPECIAL, OR CONSEQUENTIAL DAMAGES OR LOSS
AS A RESULT OF USING, MODIFYING OR DISTRIBUTING THE SOFTWARE, OR ANY
DERIVATIVE THEREOF, EVEN IF ADVISED OF THE POSSIBILITY THEREOF.

5. This License Agreement will automatically terminate upon a material
breach of its terms and conditions.

6. This License Agreement shall be governed by and interpreted in all
respects by the law of the State of California, excluding conflict of
law provisions.  Nothing in this License Agreement shall be deemed to
create any relationship of agency, partnership, or joint venture
between BeOpen and Licensee.  This License Agreement does not grant
permission to use BeOpen trademarks or trade names in a trademark
sense to endorse or promote products or services of Licensee, or any
third party.  As an exception, the "BeOpen Python" logos available at
http://www.pythonlabs.com/logos.html may be used according to the
permissions granted on that web page.

7. By copying, installing or otherwise using the software, Licensee
agrees to be bound by the terms and conditions of this License
Agreement.


CNRI LICENSE AGREEMENT FOR PYTHON 1.6.1
---------------------------------------

1. This LICENSE AGREEMENT is between the Corporation for National
Research Initiatives, having an office at 1895 Preston White Drive,
Reston, VA 20191 ("CNRI"), and the Individual or Organization
("Licensee") accessing and otherwise using Python 1.6.1 software in
source or binary form and its associated documentation.

2. Subject to the terms and conditions of this License Agreement, CNRI
hereby grants Licensee a nonexclusive, royalty-free, world-wide
license to reproduce, analyze, test, perform and/or display publicly,
prepare derivative works, distribute, and otherwise use Python 1.6.1
alone or in any derivative version, provided, however, that CNRI's
License Agreement and CNRI's notice of copyright, i.e., "Copyright (c)
1995-2001 Corporation for National Research Initiatives; All Rights
Reserved" are retained in Python 1.6.1 alone or in any derivative
version prepared by Licensee.  Alternately, in lieu of CNRI's License
Agreement, Licensee may substitute the following text (omitting the
quotes): "Python 1.6.1 is made available subject to the terms and
conditions in CNRI's License Agreement.  This Agreement together with
Python 1.6.1 may be located on the internet using the following
unique, persistent identifier (known as a handle): 1895.22/1013.  This
Agreement may also be obtained from a proxy server on the internet
using the following URL: http://hdl.handle.net/1895.22/1013".

3. In the event Licensee prepares a derivative work that is based on
or incorporates Python 1.6.1 or any part thereof, and wants to make
the derivative work available to others as provided herein, then
Licensee hereby agrees to include in any such work a brief summary of
the changes made to Python 1.6.1.

4. CNRI is making Python 1.6.1 available to Licensee on an "AS IS"
basis.  CNRI MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR
IMPLIED.  BY WAY OF EXAMPLE, BUT NOT LIMITATION, CNRI MAKES NO AND
DISCLAIMS ANY REPRESENTATION OR WARRANTY OF MERCHANTABILITY OR FITNESS
FOR ANY PARTICULAR PURPOSE OR THAT THE USE OF PYTHON 1.6.1 WILL NOT
INFRINGE ANY THIRD PARTY RIGHTS.

5. CNRI SHALL NOT BE LIABLE TO LICENSEE OR ANY OTHER USERS OF PYTHON
1.6.1 FOR ANY INCIDENTAL, SPECIAL, OR CONSEQUENTIAL DAMAGES OR LOSS AS
A RESULT OF MODIFYING, DISTRIBUTING, OR OTHERWISE USING PYTHON 1.6.1,
OR ANY DERIVATIVE THEREOF, EVEN IF ADVISED OF THE POSSIBILITY THEREOF.

6. This License Agreement will automatically terminate upon a material
breach of its terms and conditions.

7. This License Agreement shall be governed by the federal
intellectual property law of the United States, including without
limitation the federal copyright law, and, to the extent such
U.S. federal law does not apply, by the law of the Commonwealth of
Virginia, excluding Virginia's conflict of law provisions.
Notwithstanding the foregoing, with regard to derivative works based
on Python 1.6.1 that incorporate non-separable material that was
previously distributed under the GNU General Public License (GPL), the
law of the Commonwealth of Virginia shall govern this License
Agreement only as to issues arising under or with respect to
Paragraphs 4, 5, and 7 of this License Agreement.  Nothing in this
License Agreement shall be deemed to create any relationship of
agency, partnership, or joint venture between CNRI and Licensee.  This
License Agreement does not grant permission to use CNRI trademarks or
trade name in a trademark sense to endorse or promote products or
services of Licensee, or any third party.

8. By clicking on the "ACCEPT" button where indicated, or by copying,
installing or otherwise using Python 1.6.1, Licensee agrees to be
bound by the terms and conditions of this License Agreement.

        ACCEPT


CWI LICENSE AGREEMENT FOR PYTHON 0.9.0 THROUGH 1.2
--------------------------------------------------

Copyright (c) 1991 - 1995, Stichting Mathematisch Centrum Amsterdam,
The Netherlands.  All rights reserved.

Permission to use, copy, modify, and distribute this software and its
documentation for any purpose and without fee is hereby granted,
provided that the above copyright notice appear in all copies and that
both that copyright notice and this permission notice appear in
supporting documentation, and that the name of Stichting Mathematisch
Centrum or CWI not be used in advertising or publicity pertaining to
distribution of the software without specific, written prior
permission.

STICHTING MATHEMATISCH CENTRUM DISCLAIMS ALL WARRANTIES WITH REGARD TO
THIS SOFTWARE, INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS, IN NO EVENT SHALL STICHTING MATHEMATISCH CENTRUM BE LIABLE
FOR ANY SPECIAL, INDIRECT OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT
OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

ZERO-CLAUSE BSD LICENSE FOR CODE IN THE PYTHON DOCUMENTATION
----------------------------------------------------------------------

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR
OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
PERFORMANCE OF THIS SOFTWARE.
```

<!-- cpython-3.11.15-license:end -->
<!-- markdownlint-enable MD013 MD046 -->

## lxml 5.1.0 — BSD 3-Clause material

The private citation HTML input preparation adapts Unicode encoding selection
from `parser.pxi`, the encoding-declaration detector from `apihelpers.pxi`, and
full-document recognition from `html/__init__.py` in lxml 5.1.0. Its frozen
source hashes and BSD notice hashes are recorded by the HTML input fixture
producer. lxml.html is copyright Ian Bicking; the remaining adapted lxml
material is copyright Infrae. The local implementation replaces the detector's
regex execution with bounded cooperative scans. No lxml binary, Python runtime,
libxml2 runtime asset or ElementTree implementation is incorporated by this
adaptation.

Upstream: <https://github.com/lxml/lxml/tree/lxml-5.1.0>

Copyright Ian Bicking (lxml.html).

Copyright (c) 2004 Infrae. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

  1. Redistributions of source code must retain the above copyright
     notice, this list of conditions and the following disclaimer.

  2. Redistributions in binary form must reproduce the above copyright
     notice, this list of conditions and the following disclaimer in
     the documentation and/or other materials provided with the
     distribution.

  3. Neither the name of Infrae nor the names of its contributors may
     be used to endorse or promote products derived from this software
     without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL INFRAE OR
CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

## Citation diff WebAssembly core

The private `packages/law-practice/server/assets/citation-diff/kernel.wasm`
compiles the unchanged `diff-match-patch-cpp-stl/diff_match_patch.h` distributed
inside fast-diff-match-patch 2.0.1. Google Inc. (2008), Neil Fraser, Mike Slemmer,
Sergey Nozhenko and Christian Leutloff are credited in the original header.
The complete source archive and Apache-2.0 license ship beside the authored
`kernel.cpp` adapter. The adapter selects the original eyecite configuration:
four-byte Unicode points, no diff timeout, no line checking and no cleanup.

The core links WASI SDK 34 libc, libc++, libc++abi, libunwind and compiler-rt.
Complete runtime license texts, including LLVM Exceptions and legacy notices,
are retained under `assets/citation-diff/licenses/`; `notices.json` binds the
source archive and additional C++ runtime notices to their upstream revisions.
The shared libc/compiler notice inventory is the adjacent citation-html
inventory. The checksum-verified build recipe and receipt record the exact
source, SDK, options and resulting binary. This core is not a worker transport
or a public engine service.

## Citation HTML WebAssembly runtime

The private `packages/law-practice/server/assets/citation-html/kernel.wasm`
links unchanged libxml2 2.12.3, GNU libiconv 1.17 and the WASI SDK 34 runtime.
The authored C adapter implements eyecite text selection and adapts lxml wrapper
merging and byte encoding detection;
the Free Law Project and lxml notices above apply to those adaptations.

The packaged [notice inventory](packages/law-practice/server/assets/citation-html/notices.json)
records exact source revisions, source and notice digests, and linked object
names. Complete runtime license texts and retained source notices ship in
[licenses](packages/law-practice/server/assets/citation-html/licenses/):

- libxml2: Daniel Veillard, with the distinct Gary Pennington, Bjorn Reese and
  Daniel Stenberg notices for dictionary, list and trio material. The main
  permission notice is retained in libxml2-Copyright and the additional notices
  in their individually named files.
- wasi-libc: the upstream aggregate license and Apache 2.0, Apache 2.0 with LLVM
  Exceptions, and MIT alternatives; the musl COPYRIGHT and cloudlibc BSD notice
  are retained separately. The linked dlmalloc public-domain notice names Doug
  Lea and CC0. emmalloc and fts are not linked into the runtime kernel. The
  complete libc archive in the relinking bundle additionally carries the fts
  object, whose BSD-3-Clause COPYING notice is included separately.
- GNU libiconv 1.17: LGPL-2.1-or-later, with its complete COPYING.LIB text in
  gnu-libiconv-COPYING.LIB. The unmodified complete source archive is shipped in
  assets/citation-html/sources/libiconv-1.17.tar.gz. The converter's fixed UTF-8
  locale adapter is authored in kernel.c and records the pinned Python locale.
  kernel-relink.tar.xz supplies the complete original object archives, kernel
  object, retained licenses and replacement-library linking script. The build
  recipe verifies that this material reproduces the exact original WASM. Users
  may rebuild or replace the library and update the engine's source hash guard;
  no secret key is required. Original author notices remain in the source.
- LLVM compiler runtime: the complete compiler-rt LICENSE.TXT, including LLVM
  Exceptions and legacy license terms, is retained.

This asset is built from checksum-verified official source and SDK archives.
Its build receipt records feature switches, canonical build paths, exports,
compiler version and memory maximum. Rebuilding is maintainer tooling; the
engine does not require the SDK, C compiler or Python at runtime. Worker and
engine lifecycle qualification is tracked separately in the citation goal.

## CPython SipHash13 adaptation

The private citation `PythonHash.ts` adapts CPython 3.11.15 `Python/pyhash.c`
(SHA-256 `7f18429290df0726669cbd6d8b5a8b48b843efff648fe8863d48da5db4745628`)
and canonical Unicode storage hashing from `Objects/unicodeobject.c`.
It streams bounded immutable bytes, uses cooperative Effect interruption and
captured deadlines, fixes the oracle's zero seed and signed result rules, and
retains explicit Unicode storage where JavaScript text is insufficient.
Python modifications remain covered by the complete PSF license above.
The embedded SipHash implementation also carries the following MIT notice.

<!-- citation-siphash-mit:begin -->

     Copyright (c) 2013  Marek Majkowski <marek@popcount.org>

     Permission is hereby granted, free of charge, to any person obtaining a copy
     of this software and associated documentation files (the "Software"), to deal
     in the Software without restriction, including without limitation the rights
     to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
     copies of the Software, and to permit persons to whom the Software is
     furnished to do so, subject to the following conditions:

     The above copyright notice and this permission notice shall be included in
     all copies or substantial portions of the Software.

     THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
     IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
     FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
     AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
     LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
     OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
     THE SOFTWARE.

<!-- citation-siphash-mit:end -->


## regex 2023.12.25 verbose parsing

The private citation compiler adapts verbose lexical behavior from CPython
3.11.15 re and the pinned regex 2023.12.25 V0 Python front end
(`regex/_regex_core.py`). CPython attribution and the complete PSF license
appear above. The regex package identifies its additions and alterations as
Apache-2.0, retaining the Secret Labs AB 1998–2001 CNRI Python 1.6 legacy notice.
Its provided [complete license](goals/citation-extraction-engine/history/evidence/regex-2023.12.25-LICENSE.txt)
is retained byte-for-byte, SHA-256
`bff55ef4cdcc8c14ce259f8e8ab60e264418440d6335f4dc138273fbd506144d`.
The affected parser is `RegexProgram.ts`; source-engine flags and framing use
`RegexEngine.ts` and the existing typed worker. The source observation corpus
copies no regex implementation. No regex runtime binary is distributed here.

The private full-law metadata composition and full-law-metadata fixture derive
from eyecite 2.7.6 FullLawCitation.add_metadata and ResourceCitation.add_metadata
at the pinned revision above (Free Law Project, BSD-2-Clause).

ResourceCorrection.ts and resource-correction.json derive from eyecite 2.7.6
ResourceCitation.corrected_reporter/corrected_page and utils.py's exact
REPORTERS_THAT_NEED_PAGE_CORRECTION set at the pinned revision above
(Free Law Project, BSD-2-Clause).

Positive-lookahead structure and regex-lookahead observations adapt pinned
CPython re parsing (PSF-2.0), regex 2023.12.25 V0 parsing (Apache-2.0 and retained
CNRI notices), and eyecite 2.7.6's journal/pin patterns (Free Law Project,
BSD-2-Clause). See the existing full source/license attributions above.

JournalMetadata.ts, shared publication metadata processing and the journal
metadata corpus derive from eyecite 2.7.6 FullJournalCitation.add_metadata,
add_journal_metadata and the shared source helper behavior at the pinned
revision above (Free Law Project, BSD-2-Clause).

PreCaseMetadata.ts, shared backward metadata composition and
pre-case-metadata.json derive from eyecite 2.7.6 helpers.add_pre_citation and
PRE_FULL_CITATION_REGEX at the pinned revision above (Free Law Project,
BSD-2-Clause). Existing CPython/regex profile attribution applies to the source
pattern observations; no additional regex runtime is distributed.

Complete resource citation substitution in ResourceCorrection.ts and
resource-citation-correction.json derives from eyecite 2.7.6
ResourceCitation.corrected_citation at the pinned revision above (Free Law
Project, BSD-2-Clause). Native Python replacement behavior is observed from
CPython 3.11.15; the existing full PSF notice applies. Canonical edition strings
retain the existing reporters-db attribution. No Python runtime is distributed.

Rendering.ts, probe-citation-rendering.py and rendering.json derive from
eyecite 2.7.6 models.py's built-in corrected_citation_full overrides, inherited
base implementation and IdCitation/SupraCitation.formatted methods at the pinned
revision above (Free Law Project, BSD-2-Clause). Canonical edition labels retain
the existing reporters-db attribution. The native Unicode implementation and
its existing full PSF notice remain unchanged by this assembly adapter.

PinExtraction.ts, shared pin-detail processing and pin-extraction.json derive
from eyecite 2.7.6 helpers.extract_pin_cite, clean_pin_cite and
POST_SHORT_CITATION_REGEX at the pinned revision above (Free Law Project,
BSD-2-Clause). Existing CPython/regex parsing and native Unicode attributions
apply to the profile observations and string operations.

Logical capture reuse in RegexProgram.ts/RegexWorkerEvaluation.ts and
regex-capture-reuse.json adapts regex 2023.12.25 V0's named-group identity and
Info.private_groups behavior from regex/_regex_core.py. Its existing complete
Apache-2.0/CNRI notices apply. CPython parser control observations retain the
existing PSF attribution. Full-case/supra pattern observations derive from
eyecite 2.7.6 regexes.py at the pinned revision (Free Law Project, BSD-2-Clause).

## Annotation XML query — existing libxml2/runtime distribution

`packages/law-practice/server/assets/citation-xml/kernel.c` adapts eyecite 2.7.6
`utils.is_balanced_html` and lxml 5.1.0 parser defaults/Unicode input handling.
The Free Law Project BSD-2-Clause and lxml BSD-3-Clause notices above apply.
The public diagnostic ABI prefix follows unchanged libxml2 2.12.3. This query
links the same unchanged complete parser, converter and runtime archives as the
HTML kernel. Their complete licenses, converter source and relink archives ship
in the adjacent citation-html directory. The XML wrapper source, receipt and
rebuild/replacement-library recipe accompany the new binary. No upstream library
source changes are incorporated. See citation-xml/README.md and the existing
libxml2/libiconv/runtime license texts above.

## Citation annotation replacement templates

The private `AnnotationTemplate.ts` adapts the fixed one-capture replacement
behavior of CPython 3.11.15 `Lib/re/_parser.py` (`parse_template`). Python
Software Foundation attribution and the complete PSF license retained above
apply. Source SHA-256:
`4748e39c77d6dc14f81af80e68a62ad99031a8182d5e0b219a6666d0cfb1626f`.
The adaptation uses Effect services, cooperative native Unicode ranges and
captured allocation limits. It supports the two equal whole/tag references of
original eyecite's `wrap_html_tags`; it is not a general Python regex runtime.
Original wrapping observations derive from eyecite 2.7.6 `utils.py` under its
existing BSD-2-Clause notice. Source exception diagnostics are retained only in
public synthetic fixtures; target failures and warnings contain no source text.

## CPython builtin string representation

The private citation `PythonRepr.ts` adapts `unicode_repr` from CPython
3.11.15 `Objects/unicodeobject.c` (SHA-256
`5dde8eb1b99878b4ea113cd6b5f88bca3667b0e23dc8c5262a07f5ea14d0d82e`).
It uses the existing Effect-native Unicode, resource-budget and captured-clock
services. The complete PSF license is retained above. The maintainer producer
`goals/citation-extraction-engine/ops/probe-python-repr.py` records immutable
Unicode 14.0.0 printability facts and independent native string observations
from pinned CPython 3.11.15. The packed printability asset includes source,
producer, version and license provenance. Neither the engine nor its portable
tests require a runtime Python installation.

## eyecite builtin citation debug output

The private citation Dump.ts and BuiltinDump.ts adapt dump_citations from
Free Law Project eyecite 2.7.6 utils.py and the builtin model dump methods in
models.py at 04d82c032ad5fd0f9ab72a61c87110c46ee8f52e. The existing complete
BSD-2-Clause notice applies. The maintainer producer
`goals/citation-extraction-engine/ops/probe-dump.py` captures original dataclass
field ordering and independent output observations, preserving native Unicode
words, source digests and license provenance. Runtime composition reuses existing
Effect Unicode, allocation, captured-clock and string-representation services.
Neither portable tests nor production require Python.

## eyecite builtin token equality

The native token owner's builtin value equality follows the dataclass comparison
fields declared by Free Law Project eyecite 2.7.6 models.py at
04d82c032ad5fd0f9ab72a61c87110c46ee8f52e, under the existing BSD-2-Clause notice.
The independent producer `goals/citation-extraction-engine/ops/probe-token-equality.py`
records actual source comparisons and merge histories with source, license and
producer digests. Ordered edition comparisons reuse the previously captured frozen
edition value classes and existing Effect collection operations. Dynamic subclass,
external mutation, general UserString and process-hash protocols remain separate.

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
