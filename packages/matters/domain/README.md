# @beep/matters-domain

The Matters model answers whether a principal may access a matter by scope or family key.

## Use

Construct a `WallPolicy` from trusted bindings and staffing grants. Call
`openMatterWall` once in the host scope. Pass a principal and a tagged
`Target` to `authorize`. For bulk reads, pass the original scope bindings
and `wall.staffedOn(principal)` to `selectGrantedScopes`. Filter the query
by the returned scope references, family keys or mail folders. An empty
set grants no access.

A missing binding yields `unbound-scope`. A bound key without a grant yields
`not-staffed`. Only a granted answer carries a matter ID.

Use `extractPracticeKgReferences` for free text and `extractPracticeKgPathEvidence`
for paths. A folder docket takes precedence over references in the file name.
These functions provide lookup candidates and never grant access.
Use `normalizeMatterReference` for both database and mail lookups. Reserve
`storedPatentDigits` for columns already known to contain filing numbers.
Apply `classifyMatterMatches` after restricting results to visible matters.
Build `matchPracticeKgMatterReferences` once per bundle. A bare docket can
name several clients. Repeated evidence for one family and match reason
appears once, and separate reasons remain visible.

## Boundaries

The host reads configuration, identifies the principal and formats family keys.
The model keeps scope and family keys separate, rejects conflicting bindings
within each namespace and combines grants for the same principal. Opening
another wall creates an independent snapshot.

## Verify

From the repository root, run `bun run beep quality package-verify @beep/matters-domain`.
The tests exercise authorization through the in-process Alchemy client.
The bounded search checks 576 reads across two principals, all 16 pairs of
staffing subsets, and nine combinations of missing or bound scope and family
keys. It compares each answer and bulk selection with the original staffing
rows. The policy is immutable, so there are no command transitions to explore.

Merge and nightly checks also require a separate proof over 64 policies. Each
policy interleaves two grants for Alice with one for Bob. Each grant ranges
over all four subsets of two matters. The test compares both principals’ bulk
access and 256 authorization decisions with the union of their own grants.
This proof covers only that finite table.

## License

MIT
