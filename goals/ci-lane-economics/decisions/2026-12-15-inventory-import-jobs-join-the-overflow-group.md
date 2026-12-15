---
title: "Inventory Import's jobs join the overflow group, with Chromium's libraries installed at boot"
date: 2026-12-15
kind: decision
reversal: "Remove inventory-import's workflows and repository from the beep-shard-overflow group, restore the preflight's one-workflow, one-repository rule, drop the Chromium libraries from the post-install and apply the checked plan."
---

Benjamin chose both, in dialog on 2026-12-15, with the agent's recommendation each time. This follows
`2026-12-15-inventory-import-joins-the-production-fleet.md`, which admitted the repository to the fleet.

**The runner group admits a named list.** The `beep-shard-overflow` organization runner group was built to admit exactly
one workflow, beep-effect's `shard-overflow.yml` at `refs/heads/main`, and exactly one repository, and
`bun run beep ci shard-overflow-preflight` refused anything else, so that a fork's own workflow cannot reach the fleet.
inventory-import's move to the fleet (inventory-import #1961) needs seven of its own `main`-branch workflows admitted
too: `fleet-auth-integration.yml`, `fleet-ci.yml`, `fleet-deploy.yml`, `fleet-fallow.yml`, `fleet-hold.yml`,
`fleet-proofs-nightly.yml` and `fleet-reference.yml`. He chose to add them to the existing group and to change the
preflight so it requires exactly that named set of workflows and of repositories, no more and no less. The group stays
restricted to named `main`-branch workflows, so the protection against forks holds. He chose this over a third fleet
pool with its own group, or holding the move.

The group is changed with the two-key body (`selected_workflows`, `restricted_to_workflows`) and read back, group and
repositories both, after the write, as the 2026-11-22 incident in `goals/infra-alchemy-rebuild/research/OPPORTUNITIES.md`
requires.

**Chromium's libraries are installed at runner boot.** Four inventory-import jobs run Playwright Chromium, which needs
about twenty system libraries that the fleet's Amazon Linux 2023 image lacks, and the job user cannot `sudo` to
install them. He chose to install them with the post-install's root `dnf`, beside git, unzip, zip and jq, over baking
a custom image or keeping those jobs on GitHub-hosted runners. Every new runner pays some boot seconds for them. The
production image is itself baked (`beep runners bake`), and a baked image skips the toolbelt install, so the libraries
are installed on every boot, after that guard, not inside it.

This changes both pools' launch templates. He approved that one extra change in the production apply: the checked plan
that follows this pull request may change the launch templates' user data and which repositories may use the runners,
and nothing else. A plan that changes anything else stops and goes back to him.
