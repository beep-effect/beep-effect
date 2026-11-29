---
name: grilling
description: Grill the user relentlessly about a plan, decision, or idea, a round of questions at a time through the harness's own ask tool. Use when the user wants to stress-test their thinking, uses any 'grill' trigger phrase, or when work needs several of the user's decisions before it can go on.
---

<!-- Adapted from mattpocock/skills (MIT) @ 84fdeff; beep bindings: native ask-tool delivery in every harness
     (ruling R14, 2026-11-29) + packet DECISIONS/manifest sync. -->

Interview the user relentlessly until you reach a shared understanding. Map this as a **design tree**: every decision branches into the decisions that hang off it.

Work the tree in **rounds**. The **frontier** is every decision whose prerequisites are already settled — the questions you can ask _now_ without guessing at answers you haven't heard yet. Ask the whole frontier in one round, each question with your recommended answer. Then wait for the user's answers before the next round.

## Delivering a round

Deliver every round through your harness's ask tool, never as prose at the end of a turn:

| Harness | Ask tool | Per call |
| --- | --- | --- |
| Claude Code | `AskUserQuestion` | up to 4 questions, 2–4 options each, `multiSelect` |
| Codex | `request_user_input` (Default mode needs `[features] default_mode_request_user_input = true`; Plan mode always has it) | up to 3 questions, 2–3 options each, single choice; "Other" is added for you |
| Grok CLI | `ask_user_question` | `questions[]` with options, `multiSelect` |
| Cursor agent | `AskQuestion` | `questions[]` with options, `allowMultiple` |
| Junie | `ask_user` | `questions[]` with options, `allowMultiple`; recommended first, without a "(Recommended)" suffix |
| Antigravity (`agy`) | `ask_question` | `questions[]`, 2 or more choices, `is_multi_select` |
| Gemini CLI | `ask_user` | up to 4 questions: `choice`, `text` or `yesno` |
| OpenCode | `question` | `questions[]` with options, `multiple` |
| T3 Code | the provider's own tool above; T3 shows it as a pending request | as the provider |

- Put your recommended option first and label it "(Recommended)" (except on Junie). Each option's description gives the reason and what happens if it is chosen. Most consequential question first.
- Each question stands on its own: the user may see only the dialog, so name the things it is about and say any fact it rests on.
- Page a frontier larger than one call across consecutive calls within the round.

**With no ask tool** (headless runs such as `codex exec`, `claude -p`, `grok -p`, `cursor-agent -p`, Junie batch, Workflow children and sub-agents), do not decide for the user and carry on. Stop, and put the round in your hand-back under the heading **Needs Benjamin**, one block per question:

```
❓ **Q1** - **<question title>**: <question body, naming what it is about and the facts it rests on>
   1. <recommended option> (Recommended) — <reason, and what happens>
   2. <option> — <what happens>

➡️ <your recommended answer, in one line>
```

The orchestrator that launched you asks the user with its own tool, adding your questions to its round.

## Working the tree

Each round the user answers reshapes the tree — settled decisions push the frontier outward and unblock questions that depended on them. Recompute the frontier and ask the next round. A question whose answer depends on another question still open in this round belongs to a _later_ round, not this one.

Finding _facts_ is your job, never the user's. When a frontier question needs a fact from the environment (filesystem, repo, tools, etc.), dispatch a sub-agent to find it — don't ask the user for anything you could look up yourself. Don't block on it: a running exploration is an unsettled prerequisite, so only the questions downstream of it wait for the sub-agent to report — ask the rest of the frontier now. The _decisions_ are the user's — put each to them and wait.

Write each answer down as soon as it is given, where the repo keeps its decisions. When grilling inside an exploration or goal packet (e.g. the `/explore` align stage), close the loop after every settled round, not at the end: append a dated Question / Answer / Rationale entry (rejected options included) to the packet's `DECISIONS.md` for each resolution, and sync the manifest's `openQuestions` to the remaining frontier.

The session is done when the frontier is empty: every branch of the design tree visited, nothing left silently assumed. Do not act on it until the user confirms you have reached a shared understanding.
