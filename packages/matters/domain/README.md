# @beep/matters-domain

The Matters model answers whether a principal may access a matter by scope or family key.

## Use

Construct a `WallPolicy` from trusted bindings and staffing grants. Call
`openMatterWall` once in the host scope. Pass a principal and a tagged
`Target` to `authorize`. Use `staffedOn` for bulk selection against the same policy.

A missing binding yields `unbound-scope`. A bound key without a grant yields
`not-staffed`. Only a granted answer carries a matter ID.

Use `extractPracticeKgReferences` for free text and `extractPracticeKgPathEvidence`
for paths. A folder docket takes precedence over references in the file name.
These functions provide lookup candidates and never grant access.

## Boundaries

The host reads configuration, identifies the principal and formats family keys.
The model keeps scope and family keys separate, rejects conflicting bindings
within each namespace and combines grants for the same principal. Opening
another wall creates an independent snapshot.

## Verify

From the repository root, run `bun run beep quality package-verify @beep/matters-domain`.
The tests exercise authorization through the in-process Alchemy client.

## License

MIT
