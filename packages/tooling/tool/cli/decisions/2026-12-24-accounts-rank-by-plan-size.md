---
title: The accounts board weighs a week's remaining percent by the size of the plan
date: 2026-12-24
reversal: Drop sizeOf from mostUrgentFirst in src/commands/Accounts/Accounts.schemas.ts, so accounts rank on burnRate alone.
governs:
  - src/commands/Accounts/Accounts.schemas.ts#mostUrgentFirst
  - src/commands/Accounts/AccountsPlan.logic.ts#knownPlans
enforcedBy: []
---

Ready accounts rank by `burnRate` times the plan's weekly size. `burnRate` keeps its meaning in the JSON report.
Reason: a percent is not a quantity. A ChatGPT Plus week at 91% ranked above a Pro 500 week at 30% that reset four days sooner, and the board said to switch to the plan with a fraction of the work left.
Claude's sizes come from Anthropic's help pages: Max is five times Pro and Ultra ten times. OpenAI publishes only the order of its plans, so the Codex sizes are estimates from launch figures and later doublings. The ranking needs their order and rough ratio, not the exact figure. Update the table when a provider changes a plan.
A plan of unknown size counts as the largest one its provider has on the board, so a missing plan name never costs an account its place.
A plan name borrowed for a Claude account no longer expires with the other borrowed details, which changes `2026-12-21-accounts-claude-field-freshness.md` for the plan alone. The Claude poll never reports a plan, so an expired name made a small plan count as the largest one. The name is still refused from a reading whose week resets on another day, because that is another subscription on the same address.
The Palantiri summary names the account to use first per provider in the board's order. It named the highest percent of any provider, which sent agents to the account the board told them to leave.
An unused week ranks last only where its clock starts on first use. Anthropic resets a Claude week at a fixed time, so an unused Claude week with a known reset time expires like any other.
Rejected: ranking on absolute credits, because no provider reports them for the weekly window.
