# Generated Standards Artifacts — Refresh Policy

Decision (2026-07-25): whole-repo generated artifacts under `standards/` are
refreshed **only in dedicated chore PRs**, never on feature branches.

## Scope

No committed file is in scope today. The rule holds for the next one.

Hand-maintained files (e.g. `standards/fallow.health.regression-baseline.jsonc`) are out of
scope — they are edited, not regenerated.

## The rule

- A feature branch must carry **only its own delta**. If `bun run beep yeet
  verify` and CI pass without regenerating a snapshot artifact, do not
  regenerate it — the gates on these artifacts are delta/ratchet-based, and
  staleness at `HEAD` is not gating.
- If a gate genuinely fails without a regen, stop: that means the artifact has
  become gating for unrelated drift. Land a dedicated
  `chore: refresh generated standards artifacts` PR from a clean `main`
  checkout first. After that PR merges, merge `origin/main` into the feature
  branch, preserving any published branch history.

## Standing posture

There is no single `beep quality regen-generated` command. It stays deferred until
median PR CI round-trips exceed one.
