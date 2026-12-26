# Agent Guide

Canonical rules for all coding agents. Claude Code loads this via the
`CLAUDE.md` symlink (edit `AGENTS.md`, never the symlink); Codex reads it
directly. Laws only — architecture lives in `standards/ARCHITECTURE.md`,
workflows in skills.

## Volume pools

Check `beep accounts` first. Orchestrate in order with Antigravity
`gemini-pro-orchestrator-neon`, `gpt-6.3-astra`, `claude-fable-5-2`, then
`claude-opus-5-6`. Direct Claude defaults to Fable 5.2 medium with Opus 5.6
medium for native Claude children. Delegate bulk work to Astra medium.
Use `--model gpt-6.3-astra -c 'model_reasoning_effort="medium"'` with Codex
and `--model gpt-6.3-astra --effort medium` with the plugin. Preserve Luna
for lightweight tasks and Grok for web research. Never substitute Sol.

Before launching a provider, load [agent-pools.md](docs/runbooks/agent-pools.md)
for its CLI recipe, quota floor, sandbox and credential constraints. Do not use
model aliases, fast variants or silent same-provider substitutions.

- Fallback is allowed only for confirmed quota, availability or unsupported-model
  failures. Fix ordinary failures and unfavorable reviews on the current route.
- Use existing subscriptions and authorized billing only: no purchases, overages,
  credit top-ups or new paid endpoints. Report blockers when the chain is exhausted.
- The originating orchestrator owns cross-provider launches. Cursor, Grok and Junie
  workers do not delegate onward; native same-provider children retain their pins,
  bounded ownership and evidence requirements. A fallback retains reviewer
  separation, existing findings and the same acceptance gates.
- Delegated children run unsupervised (operator 2026-11-08, R12): Claude children
  in `bypassPermissions`, T3 `delegate_task` with `runtimeMode: "full-access"`,
  and the per-CLI equivalents in the runbook's "Child permission mode". T3 rejects
  a child above its parent, so orchestrators and linked T3 environments open in
  Full access. Cursor's sandbox, D11, D21 and the money escalation still hold. A
  child that raises approvals is a route defect: stop and fix the route, never
  approve command by command.
- A named `review.panel` is three independent sessions: Astra, Fable and Grok at
  xhigh, with launch argv retained as effort evidence. The panel is used only when
  assigned. Muse is opt-in and never a fallback. Junie is the preferred bounded
  volume route while `bun run beep accounts` shows remaining JetBrains credits;
  it is not a fallback. Cursor and Junie receive no out-of-repo corpus, client
  documents or secrets (D11); preserve Cursor's sandbox and git/sudo/pkexec denials
  (D21). Do not work around a failing sandbox by disabling it.
- `bun run beep models check` verifies native and repository pins. The interactive
  Codex picker changes its config; leave it on the configured Astra default. Do not
  set `CLAUDE_CODE_SUBAGENT_MODEL` in proxy wrappers. Agent source changes are left
  for their owning lane to validate and commit.

The tool-owned projection below keeps this checkout self-contained for cloud and
non-Claude agents. Operational detail belongs in the runbook, not this always-loaded
file. Rulings and amendments: `goals/agent-pool-doctrine/history/`.

<!-- beep-models:begin volume-pools -->
| Role | Surface | Model | Effort |
| --- | --- | --- | --- |
| child.heavy | claude-code | `claude-opus-5-6` | `medium` |
| codex.heavy | codex-cli | `gpt-6.3-astra` | `medium` |
| codex.heavy | codex-plugin | `gpt-6.3-astra` | `medium` |
| codex.heavy | proxy-workflow | `gpt-6.3-astra` | `medium` |
| codex.heavy | jetbrains-codex | `gpt-6.3-astra` | `medium` |
| codex.plan | codex-cli | `gpt-6.3-astra` | `medium` |
| fallback.cursor | cursor-seat | `claude-opus-5-6-medium` | — |
| fallback.grok | grok-cli | `grok-4.7` | `medium` |
| child.lightweight | proxy-workflow | `gpt-6-luna` | — |
| research.web | grok-cli | `grok-4.7` | `xhigh` |
| research.web | proxy-workflow | `grok-4.7` | — |
| orchestrator | claude-code | `claude-fable-5-2` | `medium` |
| orchestrator | antigravity | `gemini-pro-orchestrator-neon` | — |
| orchestrator | codex-cli | `gpt-6.3-astra` | `medium` |
| review.panel | codex-cli | `gpt-6.3-astra` | `xhigh` |
| review.panel | claude-code | `claude-fable-5-2` | `xhigh` |
| review.panel | grok-cli | `grok-4.7` | `xhigh` |
| muse.opt-in | proxy-workflow | `muse-wonder-1.0` | `medium` |
| junie.default | junie-cli | `gemini-3-flash-preview` | — |
| junie.volume | junie-cli | `claude-opus-5-5` | — |
| cursor.volume | cursor-seat | `composer-2.5` | — |
| cursor.review | cursor-seat | `claude-opus-5-6-high` | — |
| cursor.mechanical | cursor-seat | `composer-2.5` | — |
| qa.judge | claude-code | `claude-opus-5-6` | — |
| deprecated.routable | proxy-workflow | `gpt-daybreak-blue-latest` | — |

superseded: claude-opus-5-5-medium, claude-opus-5-5-high, gpt-6.2-sol, gpt-6.2-astra, claude-fable-5-1, gpt-6.1-sol, gpt-6-astra, gpt-5.6-sol, gpt-6-sol, grok-4.6, gpt-5.6-luna, claude-opus-5, claude-opus-5-thinking-high, muse-spark-1.3, grok-4.5, gpt-5.4, gpt-5.4-mini
<!-- beep-models:end volume-pools -->

<!-- BEGIN asking-benjamin (rulings R14, R15 and R18, 2026-12-24). Projected by beep; edit the source in beep-effect
     goals/agent-pool-doctrine, not this copy. -->
## Asking Benjamin (every harness)

When work needs Benjamin (a decision, an open question, an approval, a blocked sign-in), ask him with your harness's ask
tool in that same turn. Never end a turn with his decision left in prose ("Decision for you: ...", "let me know if
...", "want me to ...?").

| Harness | Ask tool |
| --- | --- |
| Claude Code | `AskUserQuestion` |
| Codex | `request_user_input` (Default mode needs `[features] default_mode_request_user_input = true`) |
| Grok CLI | `ask_user_question` |
| Cursor agent | `AskQuestion` |
| Junie | `ask_user` |
| Antigravity (`agy`) | `ask_question` |
| Gemini CLI | `ask_user` |
| OpenCode | `question` |
| T3 Code | the provider's own tool above; T3 shows it as a pending request |

- **Each question** has 2 to 4 options. Yours comes first, labelled "(Recommended)" (on Junie, first without the
  suffix, as its tool asks). Each description gives the reason and what happens. Ask at most four in a round, the
  most consequential first, and each question must stand on its own. Look in the files before asking anything they
  answer, and do first all the work the answer does not change.
- **For several decisions, or a plan to settle,** run the repo's `grill-with-docs` skill, or `grilling` where the
  repo has none. Write each answer down at once where the repo keeps its decisions.
- **When there is no ask tool** (headless runs: `codex exec`, `claude -p`, `grok -p`, `cursor-agent -p`, Junie
  batch, Workflow children, sub-agents), stop and put the question in your hand-back under a heading
  **Needs Benjamin**: the question, then 2 to 4 options, the recommended one first with its reason. The
  orchestrator asks him with its own tool, in its next round. Never choose for him and carry on.
- **No answer after one hour.** If every option is easy to undo, take your recommended one, write down that you chose
  it, and tell him. Spending, deleting, production, access and anything hard to undo always wait for him. Never mix
  the two kinds in one round. An open ask tool does not time out, so in T3, just before you ask, schedule a one-time
  task 60 minutes ahead (`schedule_task`, `bindToCurrentThread: false`). Its prompt gives this thread's id and the
  question, and says: find that question with `t3_pending_request`; if it is still open, answer it with "No answer
  after one hour. A timed job sent this, not Benjamin. Take your recommended option."; then settle your own thread.
  Delete the task when he answers. Outside T3, keep waiting.
- **More than 50 helpers.** Ask before one job starts more than 50 helpers (sub-agents, Workflow children and
  delegated threads, at every level together). This question always waits for him.
- **A hand-back with nothing for him** says "Nothing needs Benjamin."

### Sign-ins and credentials

**Do it yourself.** A secret, a token, a sign-in, a console setting, a deploy outside production, a push of a
feature branch, a dev server, cleaning up your own merged worktree, and merging your own green pull request
through the gate are yours to do. Do not plan a step for Benjamin that is one of these, and do not ask leave.

**Secrets.** The `op` shim's service account reads and writes the agent vaults. Create, edit and rotate items
yourself, with the value passed on stdin or generated by 1Password, never in an argument. A new secret goes
straight from where it is made into 1Password; you keep the `op://` reference, not the value.

**Sign-ins.** API or CLI first. In a browser, use the password and one-time code from 1Password. Run
`op-clip "op://<vault>/<item>/<field>"` and press Ctrl+V in the field. The value is available for one paste and at
most 45 seconds. If a sign-in cannot be completed that way (a passkey with no other method, a device approval, a
CAPTCHA), say exactly which screen stopped you and ask with the ask tool; write no script for him to run.

**Still his.** A product or architecture decision. A production release and a production data export. And the
hard stops, whatever a goal says: a payment method or paid plan; deleting or archiving a 1Password item or
vault; deleting a repository, a database or a resource that holds data; adding or removing a member of an
organization or account; DNS or registrar records of a live domain.
<!-- END asking-benjamin -->

## 1Password

- Agents resolve `op` from `PATH`, never the system binary by absolute path.
  On managed workstations the user-local shim loads exactly one automation
  credential (a service account by default, the local Connect server with
  `OP_AGENT_BACKEND=connect`), disables desktop unlock, and exits 78 when no
  agent credential exists. Desktop-app integration, `op signin`, and desktop
  MCP approval loops are human paths: never retry them and never ask the
  operator to unlock 1Password to make an agent operation succeed.
- Use the workstation service account for writes to its agent vaults. The
  service account allows 100 writes per hour per token and 5,000 operations
  per day across the account. Pass values on stdin or generate them in
  1Password. Keep the reference and leave each downstream identity's token
  and delivery path in its own scope.
- On any 1Password failure run `op-doctor` once and act on its
  count/type/mode-only output; report the failing line and stop if the secret
  operation still cannot proceed. Agent-side failure never proves the desktop
  app or the operator shell is signed out.
- For a pre-existing `op://`-backed env file, test the exact operation with
  output suppressed: `op run --env-file=<path> -- true >/dev/null`, then use
  that same lane-scoped wrapper for the real command. Size fan-outs against the
  live service-account quota (1,000 reads per hour per token; name-based
  references cost three reads) or run them on the Connect backend.
- Never copy, print, or inject `OP_*` values, resolved secrets, or raw item
  JSON; send verification reads to `/dev/null` or reduce them to counts.
- The 1Password MCP server is the desktop Environments MCP: it cannot return
  secrets and is not an agent secret path. MCP tools are fixed when a session
  starts; do not respond to a missing MCP tool by asking the operator to unlock
  1Password or run `op signin`.

## Sensitive human input

When an authorized task needs sensitive human text (password, OTP, recovery
code, token), use the `plasma-sensitive-entry` skill before collecting it.
Its masked Plasma dialog delivers the value directly to the authorized
consumer; never request or expose it through chat, question tools, terminal
input, logs, arguments or files. Missing secure GUI delivery blocks collection.
Canonical local YubiKey privilege wrappers, remote authentication wrappers and
the agent 1Password lane take precedence; a dialog never replaces those routes.

## Code Laws

- Use schema-first domain models; prefer typed errors and tagged unions.
- Prefer effect helper modules (`String`, `Equal`, ...) over native helpers;
  import every Effect module from its current `effect/<Module>` path
  (`.patterns/effect-module-paths.md`). Import `pipe`,
  `flow`, and `identity` from `effect/Function`. Do not import from the root
  `effect` barrel or nested barrels such as `effect/cli` and `effect/http` in
  code, JSDoc examples, or Markdown code blocks; use dedicated public leaves.
- Use every module and feature Effect ships, `@stability unstable` ones
  included: the tag means the API may change on a bump, not that it is unfit
  for production. Never hand-roll what an Effect module provides (e.g.
  `effect/Graph` algorithms) because of the tag.
- Prefer match helpers over conditional chains; prefer service composition
  over global state; keep service boundaries explicit.
- Prefer the tersest equivalent helper form when behavior is unchanged: direct
  helper refs over trivial lambdas, `flow(...)` over passthrough `pipe(...)`
  callbacks, shared thunks already in scope.
- Prefer named schema building blocks, derived `S.is(...)` guards, and
  named `LiteralKit` internal domains over ad-hoc predicate helpers;
  `S.Literals` for anonymous inline unions never referenced by name. Do not add
  `as const` to inline arrays passed to `LiteralKit(...)` — it uses const
  type parameters already.
- Apply schema defaults when safe. Keep changes focused and testable.
- JSDoc on exported symbols uses titled `**Example** (Title)` and
  `**Details**`/`**Gotchas**` prose sections — never `@example` or `@remarks`
  tags. Annotated schemas, their type companions and barrels take
  their lead from the `$I.annote*` description; never restate it. Law:
  `.patterns/jsdoc-documentation.md`.
- No free prose comments and no JSDoc on non-exported declarations in TS/JS
  source, tests or tooling. Put a reason in a name, type, schema annotation,
  test title or assertion; a real decision in `<package>/decisions/`, cited
  where the code needs it by one `// decision: <slug>` line naming that
  file. Directives
  keep their exact tokens with a one-line reason. The oxlint rule
  `beep/no-comments` (`bun run lint:oxlint`) enforces it; `.oxlintrc.json`
  lists the packages that still hold old comments.
- In `packages/**/test/**/*.{ts,tsx}`, import package source through
  `@beep/*` aliases instead of relative paths into any workspace `src/`;
  relatives only for local helpers, fixtures, snapshots, and other
  non-`src` test files.
- `.claude/skills/<name>/SKILL.md` frontmatter follows the Agent Skills
  specification (agentskills.io): `name`, `description`, `license`,
  `compatibility`, `metadata`, `allowed-tools`, plus Claude Code's native
  keys. Repo extras such as `version` and `status` go under `metadata`;
  keep `SKILL.md` under 500 lines and move depth into `references/`.
  `bun run beep skills check` enforces the keys and advises on
  length.
- No Python in tracked source; run it outside the repo if you must, never commit it.

## Standing rules (2026-12-21)

Record temporary rules Benjamin keeps relaying with the date given and remove each when it expires.

## Autonomy

The [Asking Benjamin block](#asking-benjamin-every-harness) gives agents
standing authority for procedural work and states what requires Benjamin.

- [R16.6](goals/agent-pool-doctrine/history/2026-12-21-thread-handoff.md): When an
  unrelated goal arrives after at least three thread compactions, ask once with
  the harness ask tool. On yes, start it in a new titled thread in the right
  project with a brief handoff. “Stay here” always wins.
- In T3, use this thread’s existing worktree. If it needs one and has none,
  call `t3_worktree_handoff` as the last action of the turn. Shared review and
  research children stay in the checkout they were given.
- Import `t3.json` actions in Settings → Projects → Actions, where you can
  review the command. The thread panel reads the worktree’s file and shows
  only names. T3 runs imported settings. To update an action, edit it or
  remove it and re-import it. Matching names or commands hide imports.
- T3’s automatic worktree install uses `--ignore-scripts` and then patches
  `tsrs` only when HEAD is contained in `origin/main`. On any other trusted
  branch, or when the setup printed “Compiler patch failed”, run
  `bun run prepare` or the trusted install action before any check,
  including `check:configs`. On an untrusted PR branch, disregard local
  type checks. The stock compiler can pass code that fails Effect
  diagnostics in CI.
- Use the standing authority within the goal. Record in-scope implementation
  choices, their reasons and how to reverse them in a decision file
  (`bun run beep goals decisions add <slug> --title "..." --reversal "..."`,
  one file per decision under `goals/<slug>/decisions/`; `--kind checkpoint`
  for `PLAN.md` status notes), then continue. Never append to the tail of
  `SPEC.md`'s Decision log or `PLAN.md`: the generated blocks are projections
  and sibling lanes appending to one tail conflict on merge.
- For authorized irreversible changes, land the reversal path (tested
  down-migration, backup of deleted state) before the change merges.
- A started goal runs to `completed-retained`: finish a phase and start the
  next, through closeout and the reflection. Do not stop at a phase boundary
  to ask permission.
- The session that owns a PR merges it with `bun run beep yeet merge` once
  all merge conditions hold (see Quality Operator), without reporting “final”
  or asking first (R19). The command refuses an open or unknown review window
  using the same check as `merge-gate`. The orchestrator merges only automatic
  version bumps, PRs whose owner is gone, S11 `--relaxed` merges and stacks,
  with `bun run beep yeet merge-gate <pr> <sha>`. Never use systemd timers or
  bare `gh pr merge`. A draft is flipped by its owner; nobody un-drafts and
  merges in one step. Whoever merges re-reads the review threads immediately
  before merging: a failed or rate-limited thread read is unknown, never zero.
- Fix findings where they are found (operator 2026-10-24, R19): in review
  rounds 1 and 2 every actionable finding, any severity, is fixed in the
  current PR before it merges. From round 3 only P1 and worse findings hold
  the merge; answer a smaller one with where you will fix it, resolve it and
  fix it in your next PR the same day. Round 1 reviews the PR as opened, and
  each review of a later fix push is one more. Rate a finding without a
  severity yourself: wrong results, lost data or a security hole is P1. Every
  defect observed while working is fixed in the current PR too; one outside
  the PR's files gets a small PR opened the same hour. Never file a "tracked
  follow-up" issue to defer fixable work. File an issue only for work blocked
  on the operator, on elapsed time or on money, or for a deferral the
  operator explicitly authorized (such as an S11 merge over reds with one
  batch fix PR). A finding judged wrong is answered with the reason and
  resolved; that is not a deferral. Batch each round's fixes into one push.
- Inherited reds: attribute first, fix them once on `main` (one small PR) and
  tell dependent lanes to merge `main` once; do not copy the fix into each
  lane. The orchestrator declares one consolidated unblocker per red episode
  (`unblocks-main` label) and cancels runs, running ones included, on PRs
  that must re-run anyway so the unblocker gets runners and merges first;
  it cancels pull-request runs only, never a `refs/heads/main` run, queued
  or running.
- A base-conflict P0 inbox row is an unconditional "merge the ref the row
  names into the lane now" (`origin/main`; on a stack layer, the parent's
  branch) for the lane owner, whatever the acceptance or merge arrangement
  says; no brief or delegation model may forbid a lane from merging its
  base. A goal packet has at most three concurrently open PRs (a
  fourth is sequenced through one lane), and they merge one at a time; the
  gate tells the remaining siblings to merge main between merges (operator
  2026-11-05,
  `goals/agent-pool-doctrine/history/2026-11-05-base-conflict-merge-main.md`).
- Each session handles the threads, reds and conflicts of its own PRs. One
  orchestrator session coordinates the rest: inherited reds, work without an
  owner, and the operator's answers. Write to it only when something you
  cannot resolve blocks you, never for progress, “final” or a merge (R19).
  A PR that nothing moves is reported to its owner after 30 minutes, to the
  orchestrator after 60 and to the operator after two hours.
  The role is held, run and handed over by the `orchestrate` skill
  (register, `HANDOFF.md`, `yeet merge-gate`); `bun run beep session open`
  names the holder. Cross-session and cross-provider messaging runs only
  through T3 Code's MCP tools (`t3_thread_send`, `t3_thread_wait`,
  `t3_thread_read`, `delegate_task`, `t3_thread_launch`, `schedule_task`;
  `environmentId` for a linked host). The repo ships no mailbox, relay or
  dispatcher of its own; a message never moves ownership, model pins or
  Yeet authority.

## Discovery & Reuse

- Before recreating a shared helper, schema, utility, model, or known symbol,
  search live source (`packages/**/src/**`) and package barrels
  (`**/src/index.ts`) first with targeted ripgrep.
- `bun run beep create-package` is the only way to bootstrap a workspace
  package or app. Never `mkdir` one, copy a sibling, or hand-write its
  manifest: the command emits the generated scripts block, tsconfig overlays,
  identity registration, and the per-package `turbo.json` that a `noEmit`
  build (`tsrs -p tsconfig.check.json`) needs so Turbo stops warning
  "no output files found". `bun run beep lint package-scripts` rejects a
  package missing that override; repair it with the command, not by hand.

## Quality Operator

- Route full checks, long test suites and pre-push gates to `beep-worker`
  or `tbk-worker`. Use `dankserver` for implementation lanes and permitted
  package-scoped checks. Run only the gates the host’s compute profile allows.
- Every workspace manifest's scripts block is generated: run
  `bun run beep lint package-scripts --write` instead of hand-editing task-facing keys.
- Quality lane ids name the command they run (`quality:fallow`, `lint:oxlint`);
  the tier is `GithubCheckLaneSpec.tier`, never an id prefix, and the step label
  is the log prefix (TTC ruling 28).
- Yeet is the canonical repo-quality path: `bun run beep yeet repair`,
  `... final-check`, `... open` or `... publish --message "..."`,
  `... job wait <id>`. A PR opens ready for review, at content-final
  (operator 2026-11-13): commit, run `bun run beep yeet final-check` on that
  head, then `bun run beep yeet open`. `publish` commits and runs cheap-gates
  and the head-install preflight; it pushes a fix to an open PR as before,
  and refuses before the push when it would open a new PR on a head without
  a passing receipt. The open starts the review window and submits the
  detached readiness monitor; hosted CI is the
  authoritative proof and `yeet verify` is on-demand. One push per fully
  addressed wave, never per file or comment; a fix push after the open restarts
  the review window (push-first-publish D1–D11).
- "Final" means the head passed `bun run beep yeet final-check`: the scoped
  local replay of every hosted gate the cheap tier skips (Lint Policy, Lint,
  Check, Docgen, Doctest, Repo Sanity, Fallow, Coverage, and test expectations
  rewritten to match new output). Do not wait for hosted heavy CI, which
  doubles as the review window.
- Drafts are opt-in (`--draft` on `publish` or `open`) for work that needs a
  hosted run before it is final. A draft needs no receipt and gets the light
  hosted checks only; the `Heavy / *` lanes start when
  `bun run beep yeet ready` flips it on the head's passing receipt. For a
  stack layer and on a worker compute profile, whose gates only hosted CI can
  prove, Yeet opens the PR ready with the label `owner-merge-hold`: every
  check runs, and our merge commands refuse until the owner takes the label off.
- When local compute is constrained (operator 2026-10-24): if scheduler
  admission or a local gate has waited 10 minutes, stop that local run and
  keep the package-scoped checks that already passed (`quality
  package-verify`, or lint and check of the touched packages). Record each
  final-check gate that could not run with
  `bun run beep yeet final-check --skip <gate>=<reason>` (a skipped gate
  does not run), then `bun run beep yeet open [--body-file <md>]`. The PR
  body names the skipped gates from the receipt; `yeet open` never opens a
  ready PR without one. Never open a PR with raw `gh pr create` or replace a
  body with `gh pr edit --body*`: both drop the Yeet provenance footer. Use
  `bun run beep yeet gh pr body <n> --body-file <md>`, which keeps it.
  The 10-minute rule is the `workstation` profile's: on the `worker` profile
  (`bun run beep compute profile`) the scheduler refuses hosted-only gates and
  `yeet publish` takes the `yeet open` posture with a held ready PR, so no
  local proof queues.
- Heavy admitted work and detached proofs run under systemd
  (`agent-run-<ticket>.scope`, `beep-proof-<jobId>.service`): use `--detach`
  plus `yeet job wait <jobId>` for a proof that may outlive the repair loop.
  Mechanics: yeet skill, `references/detached-jobs.md`.
- `main` is PR-only. Do not commit saving/wip/tmp checkpoints to shared
  branches; publish from a feature branch through Yeet and let hosted required
  checks gate the merge. GitHub merge/squash commit messages are also
  server-side commitlint input; keep body lines wrapped under 100 characters.
- Docgen: `bun run docgen:local` for edit loops (bounded to
  `origin/main...HEAD` + dirty files); full `bun run docgen` only for the
  repo-wide proof.
- Attribute verification failures before repairing — introduced / inherited /
  unrelated / environment-only; attribution decides fix vs rebase vs report,
  not blind rerun.
- Read a completed red job at once with `bun run beep ci failures --run <id> | --pr <n>`;
  never wait for the run to finish or pipe a raw log. Mechanics: yeet skill, `references/gh-rest.md`.
- “Mergeable” describes the complete PR state, not GitHub's structural
  `MERGEABLE` field alone. It requires all of the following:
  - no outstanding review thread — one that is unresolved, or one the author
    resolved that carries a later human reviewer comment the author has not
    answered; a bot acknowledgement after the author resolved the thread and
    review-body nitpicks are advisory, and outdated threads still count until
    they are explicitly resolved;
  - no failing CI jobs except Vercel deployments failing only because they were
    rate limited;
  - the squash commit message GitHub will write passes the repo's commitlint
    (`yeet merge-gate` predicts it and holds `squash-commitlint` otherwise;
    `yeet ready` warns): GitHub squash messages are server-side commitlint
    input and bullet every commit subject as `* <subject>`, so keep commit
    subjects at 98 characters or fewer, and the PR title (the first commit
    subject by default) at 100 minus the ` (#n)` suffix, about 92 for a
    four-digit PR, because the header is `<title> (#n)`; and
  - the review window has elapsed: at least 20 minutes (`BEEP_YEET_REVIEW_WINDOW`)
    since the later of the latest "marked ready for review" event and the
    latest push to the head. A push that only merges the base, or a GitHub
    rewrite, keeps the earlier anchor when Yeet proves the PR's own patch
    unchanged; a conflict resolution or an unproven identity re-arms it. No
    reviewer has to post (review bots never gate);
    a window that cannot be read is unknown, never elapsed. The one exception
    is the `beep-reviewer` check, and only while `main`'s ruleset requires it;
    `beep reviewer ruleset release|require --apply` switches it off and on
    (`docs/ops/beep-reviewer-app.md`).

  S11 exception (operator 2026-10-09, standing repo-wide since 2026-10-13):
  when its owner asks, the orchestrator may merge a PR over failing jobs,
  required ones included, if the thread and window conditions hold and it
  has no base conflict; record each red with its attribution. Every required red that
  reaches `main` gets a named owner and a fix PR the same working day.
- PR closeout: open the PR at content-final (or flip an opt-in draft with
  `bun run beep yeet ready`), then block on the readiness monitor the open
  submitted, `bun run beep yeet job wait <jobId>`
  (`bun run beep yeet monitor --until-ready --detach` re-submits one), until
  it prints `merge-ready: yes`;
  exit 2 is a wave of inbox rows to act on. Unanswered review threads are a
  hard merge gate: answer and resolve every actionable one via
  `bun run beep yeet reply`; never ask the operator to relay them.
  Mechanics: yeet skill, `references/monitor-and-inbox.md`.
- After the PR merges, T3 removes its own worktrees. First export the lane’s
  attempt journals using the [T3 handoff](.claude/skills/yeet/references/sweep-retire.md#t3-worktrees).
  Leave the worktree and branch in place for T3. For non-T3 lanes, run
  `bun run beep yeet sweep --retire` from inside the worktree. Preserve other
  live checkouts, never bypass a holder refusal, and refresh affected systemd
  timers yourself. Mechanics: yeet skill, `references/sweep-retire.md`.
- A PR that deletes a test file lists each assertion whose subject stays, and
  where it is tested now. Such a file can hold the only test of other code.
- Package handoff: any agent or sub-agent that edits a workspace package runs
  `bun run beep quality package-verify <@beep/package>` before handing the work
  back. Use `--quick` only when the touched surface justifies the lint+check
  subset. The default runs the package audit and docgen; failures arm the same
  checkout P0 inbox used by Yeet.
- Full git checkouts and tool clones never go under `/tmp` (tmpfs is zram-backed
  memory). T3 manages a directory per project under the `worktrees` directory
  in the user’s `.t3` home.
  Only worktrees outside T3 belong in the sibling `-worktrees` root. Keep
  disposable installs under `~/.cache/beep/`. `beep quality tmpfs-reap` is the janitor;
  retire a non-T3 lane with `bun run beep worktree remove <name> --archive [--delete-branch]`
  (sibling root or the clone's `.claude/worktrees/<name>`; its archive fence
  grants the same invoker and `CLAUDE_PID` session exemption as `--retire`, so
  a desktop session removes its own lane), or from inside it after
  the merge with `bun run beep yeet sweep --retire`. Never create another
  `beep-effectN` clone; abandoned lanes and legacy clones drain through
  `beep quality residue-reap --fleet --classes drainable --apply`
  (`standards/git-worktrees.md`, "Seats, Lanes, Registry And Drain").

## Touch → Skill / Command

If you touch this, load or run this first. Do not hand-author around it.

| Touch | Load / run |
| --- | --- |
| New workspace package or app | `bun run beep create-package` (the only bootstrap path; no `mkdir`, no copied sibling) |
| Files under `goals/<slug>/research/` | `bun run beep goals manifest --write` (`researchReports` is a generated projection; never hand-edit it) |
| `packages/*/domain` or schemas | schema-first-development skill |
| Effect service / Layer | effect-first-development skill |
| JSDoc on exports | `.patterns/jsdoc-documentation.md` |
| Tailwind className / style props in UI code | bun run lint:shadcn (strict @shadcn/lint; policy .oxlintrc.shadcn.json, runbook docs/runbooks/design-system-lint.md) |
| `@effect/tsgo` / `tsrs` / `@typescript/native` bumps | [TypeScript toolchain runbook](docs/runbooks/typescript-toolchain.md) |
| PR publish / checks | yeet skill |
| A file in a package that has `decisions/` | `bun run beep decisions for <path>` |
| Any stopping point (done, blocked, merge-ready, retired) | closeout skill |

## Dev Servers

- Start and stop your own dev server as needed. Run it through the portless-wrapped package scripts
  (`http://<name>.beep.localhost:1355`). Never launch raw `vite`/`next`/
  `storybook dev` or test numeric localhost ports; `PORTLESS=0` is
  diagnostic-only.

## Cloud Environments

- Vendor cloud VMs (Claude cloud sessions, Codex cloud, Cursor Cloud Agents)
  bootstrap only through `scripts/cloud/bootstrap.sh`; `.cursor/install.sh`
  and every per-account dashboard setup script are one-line callers of it.
  Never hand-build a toolchain in a vendor dashboard. Per-vendor paste text,
  allowlists, and gotchas: `docs/runbooks/cloud-environments.md`.
- Claude and Codex environments are per account with no API: anything a cloud
  lane needs must be committed under `.claude/` or `.codex/`; user-level
  settings, `enabledPlugins`, and user MCP never reach the VM.

## Docs & Knowledge

- `docs/` is tracked authored documentation (`docs/README.md` has the layout);
  `docs/_internal/` is private and must never be committed — this repo is
  public.
- Goal closeout is one PR: once the final PR is open,
  `goals set-status <slug> completed-retained` writes the `closeout` record
  naming it, and that commit ships with the work and the reflection. After
  the merge, `goals completion refresh --slug <slug>` verifies it from hosted
  facts: merged; every required check green at the merged head, or each red
  named with its cause and fix PR in a `decisions/` file (`redAttribution`);
  no outstanding review thread. A goal is done once that prints verified or a
  `decisions/` file records the operator's ruling (`operatorRuling`; a final
  over one month old needs it). `goals doctor --online` and
  `yeet sweep --retire` block on a merged, unverified closeout.
- When a goal's closeout is verified, its folder is deleted, and git history
  keeps it; a durable decision moves to the owning package's `decisions/` first.
- Friction is a first-class output: when work is slower, harder, or riskier
  than it should be, record a receipt — what you were doing, the evidence
  (command, error text, PR/file), what would have prevented it — in the
  active packet's ledger (`research/OPPORTUNITIES.md`) at the moment it
  happens, never saved for closeout. This repo is public: before recording,
  redact secrets/tokens/credentials, replace absolute home paths with `~`,
  drop session/machine ids, and quote only the minimal identifying error text.

## Agent Memory

- File memory is the memory layer: each agent's own durable files plus repo
  docs. There is no shared external memory service; do not reintroduce one or
  wire another code index without a new decision in
  `standards/memory-architecture/04-decision-log.md`.
- If context is missing, fall back to repo-local docs, code search, and this
  file.

## Tool Routing

- effect v3↔v4 differences: validate against the Effect reference checkout
  (`.repos/effect`, the Effect child at `$HOME/YeeBois/references/effect/effect`),
  never training-data priors. `bun run beep refs provision` provisions the
  workspace from `packages/tooling/policy-pack/repo-configs/data/references.json`; `BEEP_REFERENCES_ROOT` overrides
  its `$HOME/YeeBois/references/effect` root. `beep refs plan` and
  `beep refs install-timer --refresh` are agent-permitted; `beep refs refresh`
  and a fresh `beep refs install-timer` are operator-only.
- shadcn: editor app = app workspace, shared UI package = shared base; prefer
  the shadcn skill + shadcn MCP for registry discovery and installs.
- The `chrome-devtools` MCP is slim and default-disabled, for
  perf-trace/computed-style introspection.

## Context Economy

- Keep the MCP/tool surface stable within a session; settle `.mcp.json` and
  enabled tools before working, not mid-task.
- Always-loaded files (this file, skill frontmatter, settings) are the prompt
  cache prefix: batch edits to them, keep them lean; durable cross-session
  knowledge belongs in file-memory, not here.
- Continue related follow-ups on an existing subagent (SendMessage) instead
  of spawning fresh ones.
- Durable on-disk handoffs: agent/session transitions exchange deliverables as
  files on disk (packet `research/`, scratchpad), never chat-only summaries.

## Guided Closeout

- Every stopping point that needs the operator's choice ends with a structured
  prompt, never a prose list of options: task done, blocked on the operator,
  PR merge-ready, post-merge closeout, and before yielding on any question. Use
  the harness's ask tool
  and apply the question and option limits in Asking Benjamin. Headless runs
  and sub-agents hand decisions up under **Needs Benjamin**. Put the
  recommended next step first and label it "(Recommended)" where supported,
  and include a "stop here" option, with a one-line state summary (clone,
  lane, PR, what landed) in the question itself. Keep the prose recap above
  it short; the operator reads the prompt, not the essay. Workflow and
  option shapes: the `closeout` skill.
- Ask only when a next step needs the operator's choice. If your recommended
  option would be "Stop here", do not open a prompt: write the ledger row, give
  the three-line recap, name any optional follow-ups in one line, and end with
  "Nothing needs Benjamin."
- Direction-setting decisions go through `/grill-with-docs` first; the
  closeout prompt then carries the frontier's remaining questions.
- Before the prompt, write the ledger row:
  `bun run beep session note --state <open|blocked|done> --next "<one line>"
  [--summary "<one line>"] [--pr <n>]`. It appends to the workstation ledger
  (`~/.local/state/beep/sessions/<repo>.jsonl`), shared by every clone and
  lane; a later note for the same checkout supersedes, and `yeet sweep` /
  `yeet sweep --retire` write the `done` row themselves. At session start,
  read `bun run beep session open` unless the harness's startup hook already
  printed it, and offer the live rows as resume options.
