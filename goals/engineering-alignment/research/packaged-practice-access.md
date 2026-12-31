# Access through the packaged practice extension

On 2026-12-31 at `2bfebff47f7`, Bun 1.5.0 on Linux x64 built the MCPB
from the existing installation. The only difference from `0a0907c738f`
was a Review journal test. The archive SHA-256 was
`e872affb51d74d03ac476dd9f88886a77a5d158758cfba5e222e83450199929c`.

## Reproduction

1. Disable networking in a fresh user and network namespace. In
   `apps/practice-kg-mcp` run `bun run package:mcpb:linux`. Unzip the
   archive into an empty directory and compare with `.mcpb/linux-x64`
   using `diff -qr`. The trees matched.
2. Build a one-document corpus with
   [makePracticeKgSmokeBundle](../../../apps/practice-kg-mcp/src/smoke.ts)
   in a fresh directory with version `smoke`. Launch the extracted
   manifest command from outside the repository. Substitute the extracted
   directory, bundle and corpus paths in the manifest environment.
3. Set `BEEP_LAW_PRACTICE_MATTER_AUTHORITY` to the JSON below. Start a
   fresh process with `BEEP_LAW_PRACTICE_PRINCIPAL` unset, then with
   values `8` and `7`. Pass no other inherited settings.

```json
{
  "scopes": [
    {"matter": 1, "scopeRefs": ["matter:offline"], "familyKeys": ["fixture-client.20001"], "mailFolders": []}
  ],
  "grants": [{"principal": 7, "matters": [1]}]
}
```

Use the smoke client's discovery metadata for protocol `2026-07-28`.
Send one JSON-RPC frame at a time over stdio, awaiting each reply.
Check discovery and compare the tool names from `tools/list` with the
manifest and the ten distinct names below. Call each via `tools/call`.
Use the fixture digest (`sha256:` followed by 64 lowercase a characters).

| Tool | Input | Granted rows | Unset or ungranted rows |
| --- | --- | ---: | ---: |
| kg_clients | empty object | 1 | 0 |
| kg_docket_family | family 20001 as a string | 1 | 0 |
| kg_application_lookup | docket 20001US01 | 0 | 0 |
| kg_find | query fixture | 3 | 0 |
| corpus_search_text | query smoke | 1 | 0 |
| corpus_get_document | organized_path dockets/20001/20001US01/fixture.txt | 1 | 0 |
| email_search | query fixture | 0 | 0 |
| kg_provenance | empty object | 1 | 1 |
| kg_matter_lookup | reference 20001US01 | 1 | 0 |
| kg_correspondent_lookup | address probe@example.invalid | 0 | 0 |
| kg_provenance | digest | 1 | 0 |

All 33 calls returned success. Each decoded text payload equaled its
structured result. The two denied sessions produced byte-identical stdout.
Unkeyed provenance exposed only bundle metadata, as specified by the
[handler](../../../packages/law-practice/server/src/PracticeKg.tool-handlers.ts).
Neither denied transcript contained the fixture client, docket, filename,
document text, digest or probe address.

Empty results for all three callers do not demonstrate positive access for
application, mail or correspondent lookups. This run excludes Windows,
desktop installation, live data and a clean dependency installation.

## Positive lookups and separate grants

Use main revision `0a0907c738f` to reproduce this Linux build and the
Windows build below. Both build commits match that revision outside
`goals/`. The second offline Linux build at `e5d6abefc00` had archive SHA-256
`d06180f593635bff24d2388a8b0927448105b1d49651f1f478df6f4805e42abc`.
The extracted tree matched staging. Use the synthetic helpers in
[the projection tests](../../../packages/law-practice/server/test/PracticeKg.projections.test.ts)
under their test layer. Call `makeFixtureCorpus()`, then `addMailRun(corpusRoot)`
for the contacts path. Use `runBuild` with the mail test's graph options,
contacts path, included mail run and practice domain. Set `skipEmails` to
`false` to index the three Inbox messages too. Keep the corpus and bundle
available for the extracted host after closing the builder.

Give separate matters the family keys `11111.20001` (A) and `22222.20001`
(B). Give a third matter only the mail folder with prefix `Inbox` in archive
`sha256:` followed by 64 lowercase c characters. Repeat the eleven calls
above per process, changing application lookup to patent_number `12345678`
as a string and correspondent lookup to address `pat@example.com`.

| Principal | Grants | Application graph rows | Email rows | Correspondent rows |
| --- | --- | ---: | ---: | ---: |
| Unset | None | 0 | 0 | 0 |
| 8 | None | 0 | 0 | 0 |
| 7 | A and Inbox | 5 | 3 | 1 |
| 9 | B | 0 | 0 | 1 |
| 10 | Inbox | 0 | 3 | 0 |
| 11 | A | 5 | 0 | 1 |
| 12 | A, B and Inbox | 5 | 3 | 2 |

All 77 replies succeeded and the text and structured payloads agreed.
The two callers without grants received identical tool results. A alone
exposed the attorney-decided contact without exposing Inbox messages.
B alone returned an ambiguous contact with no decision. With both grants,
A was unique and B remained a candidate. The separate family lookup with
principal 12 and reference `20001` returned both family keys as ambiguous.
The assertions checked client identifiers, message subjects, recipient
and application markers in the responses outside their grants.

## Windows archive under Wine

At main revision `0a0907c738f`, run `bun run package:mcpb --target windows-x64`
in `apps/practice-kg-mcp` with networking disabled. The original run
at `4699391c371` used the cached
Bun 1.5.0 runtime and DuckDB 2.0.1-r.2 bindings. The archive SHA-256 was
`d8e18ebfde33fd2a1d5eaae99e966f269eaf3c82a907c8d2184f525332376b21`.
The extracted tree matched the staged Windows tree by `diff -qr`.

Use a fresh Wine 11.23 prefix in an isolated network namespace. Mount
the extracted tree read-only at `/app` and the rebuilt synthetic corpus
and bundle under `/fixture`. Substitute the corresponding Wine paths
in the manifest, including `NODE_PATH`. Run the packaged `bun.exe` with
`--no-env-file` and the packaged `practice-kg-mcp.js` through Wine.
Repeat the seven cases and the separate family run from above.

All eight processes returned discovery, the tool list and eleven tool
replies each. Their stderr logs were empty. Of 104 parsed replies, 100
matched Linux directly. The four differences were granted provenance
lookups. After replacing only the expected absolute Windows path to
`alpha-response.txt` with its Linux counterpart in both representations,
all 104 matched. The grant checks above also passed before normalization.

The packager warned that `duckdb.node` is unsigned. Wine exercised the
Windows binaries and native binding. Native Windows security policy,
Claude Desktop installation and a clean dependency install remain unverified.

## Repeat from tracked inputs

At main revision `0a0907c738fc7889dec7760df92ae6db398d21f7`, populate
an empty directory outside the workspace with all tracked files using
a temporary Git index, `git read-tree` and `git checkout-index -a`.
Start without dependencies or build outputs. On Linux with Bun 1.5.0,
keep the existing download caches and disable networking for each step.

```sh
sha256sum bun.lock > ../lock
unshare -Urn bun install --frozen-lockfile --ignore-scripts --backend copyfile
unshare -Urn bun run prepare
sha256sum -c ../lock
```

Bun installed 768 packages. Preparation patched TypeScript and tsrs.
The lockfile stayed unchanged through both builds. Repeat the Linux and
Windows packaging commands and compare each extracted archive with staging.
Both comparisons passed.

| Target | Archive SHA-256 |
| --- | --- |
| Linux x64 | `93e9b9e3eac25bb46479d796c41359dc9d7e01cf2d2e4515a4526b2e1872460e` |
| Windows x64 | `e02d7810818e83d2e78379c1bb451a8fb8b28610c9c1cb4e1a77437ed10ad1f7` |

Rebuild the richer synthetic fixture in the clean installation. Run the
same seven grant cases and shared reference case against each extracted
host. The 104 replies matched between targets and with the earlier Linux
run after the same four path replacements. Linux stderr was empty. On
the first Windows invocation Wine created its prefix and emitted two
`XDG_RUNTIME_DIR` diagnostics. The unsigned binding warning remained.

This verifies response parity with fresh installed dependencies. Archive
hashes differed between builds. Cold caches, Git hooks, native Windows
and a full repository acceptance run remain outside this check.
