# docs

Tracked, authored documentation for the beep-effect monorepo.

## Layout

| Path | Tracked | Purpose |
| --- | --- | --- |
| `docs/*.md` | yes | Repo-level identity documents (mission, story). |
| `docs/ROADMAP.md` | yes | The only place that orders work across goals (now, paused, resume conditions); lifecycle status truth stays in tracked packet manifests. |
| `docs/product/` | yes | Per-product specs and PRDs (one named file per product — no generic `PRD.md`). |
| `docs/security/` | yes | Reviewed shared threat models and security context. |
| `docs/history/` | yes | Commit-history overlay data: the reviewed commit-message map that `beep history notes` projects into `refs/notes/history` (no SHA is ever rewritten). |
| `docs/runbooks/` | yes | Operational runbooks: step-by-step command sequences with gates (first: `lab-promotion.md`). |
| `docs/generated/` | **no** (gitignored) | Docgen aggregate output. Produced by `bun run docgen` / `bun run docs:aggregate`; safe to delete, regenerable. |
| `docs/_internal/` | **no** (gitignored) | Private working notes. This repository is public — never commit anything under `_internal/`. |

Operational guidance: timer units, their refresh, and the agent-run post-merge closeout: [systemd timers](runbooks/systemd-timers.md). Where the CLI looks for the fleet, the authored seat registry, and the `worktree fleet --join`, `describe` and `register` views: [fleet roots and registry](runbooks/fleet-roots-and-registry.md). The 1Password `BEEP_SECRETS` item's section rule and rename debt: [BEEP_SECRETS layout](runbooks/onepassword-beep-secrets-layout.md).
External research intake, source acquisition, provenance, and portable navigation:
[research reference library](runbooks/research-library.md).
Which TypeScript compiler runs where, how `typescript@7`, its native alias and ts-morph's bundled TypeScript 6
coexist, and
how to wire the Effect compiler into WebStorm: [TypeScript toolchain](runbooks/typescript-toolchain.md).
Measured check, CI and agent-overhead improvements, their validation, and rejected
shortcuts: [repository performance](runbooks/repository-performance.md).
Bootstrapping the repo inside Claude cloud sessions, Codex cloud, and Cursor Cloud Agents, with the
per-account paste text and allowlists: [cloud environments](runbooks/cloud-environments.md).
The strict `@shadcn/lint` policy for Tailwind classes and style props, its fix recipes, and how a
new UI workspace joins it: [design-system lint](runbooks/design-system-lint.md). Where Fallow's
reusable audit base snapshots live, who reclaims them, and how to inspect or purge them: [Fallow audit cache](runbooks/fallow-audit-cache.md). Statecharts with
XState v6 and `@xstate/effect`, their tests, inspector, CLI, and MCP: [statecharts](runbooks/xstate-effect-statecharts.md). The operator-attended Entra
registration for the docket intake service, scoped to one mailbox: [docket intake registration](runbooks/docket-intake-entra-registration.md). The
operator-attended first live run of the docket intake service, with its undo: [docket intake first run](runbooks/docket-intake-first-run.md). The operator-attended Entra
registration for the agent outbox (mail with attachments, drafts, calendar writes): [agent outbox registration](runbooks/m365-agent-outbox-registration.md). First run, counts, undo, and failure modes of the
mail-tagging job: [practice mail tagging](runbooks/practice-mail-tagging.md). Admitting, probing, renewing and retiring
dependency holds, and what `deps:update` does with them: [hold ledger](runbooks/hold-ledger.md).
Running the docket intake and mail-tagging jobs as always-on user services from
a pinned deploy checkout, with upgrades and removal:
[practice services](runbooks/practice-services.md).
Connecting to the `tbk-worker` guest, starting it, answering a protective stop, and its limits and credentials:
[tbk-worker operation](runbooks/tbk-worker.md).
The attorney's review hub on the tailnet, the questions docket intake stores for it, and its daily
notice: [practice review hub](runbooks/practice-review-hub.md).
Unit-test coverage artifacts, shard merging, regression comparison and the Heavy
workflow cutover: [CI coverage artifacts](runbooks/ci-coverage-artifacts.md).

## Rules

- Authored documents live here and are committed like code.
- Product vision prose graduates into `docs/product/` from the fuzzy front end
  in [`explorations/`](../explorations/README.md); raw brainstorm and research
  material lives in exploration packets, not under `docs/`.
- Machine-generated research intelligence (the nightly research routine's
  dated packets) lands under top-level `research/`, not here and not in
  `explorations/` — exploration packets are the human fuzzy front end;
  `research/` packets are automated intel that *proposes* exploration
  candidates via their `SUGGESTED_ACTIONS.md`. Conventions:
  `research/README.md`.
- Never hand-edit anything under `docs/generated/` — it is overwritten by `beep docgen aggregate` (the `--clean` flag removes only `docs/generated/`).
- A future docs site (e.g. a dedicated docs app, not yet created, in the style of <https://effect-ts.github.io/effect/>) should consume `docs/generated/` as its content source.
