# One-hour default and the 50-helper question, 2026-12-24

An audit of 30 days of work found that 136 questions waited longer than an hour, and that Benjamin answered 120 of
them with the recommended option. It also found that helpers used about 61% of the Claude tokens. Benjamin was asked
about both on 2026-12-24.

| Ruling | Decision | Rationale |
| --- | --- | --- |
| R18.1 | When a question gets no answer for one hour and every option is easy to undo, the agent takes its recommended option, records the choice and tells him. | He chose "After 1 hour, if undoable (Recommended)": "Only for choices that are easy to undo. Agents record what they chose and tell you. Spending, deleting, production and access always wait for you." |
| R18.2 | An agent asks before one job starts more than 50 helpers. This question always waits for him. | He chose "Medium, plus a limit (Recommended)": "I set Opus 5.6 to medium and add a rule that an agent asks you before one job starts more than 50 helpers. Any thread can still be raised by hand." |

He turned down a phone alert, keeping every question waiting, changing the effort alone and leaving both as they were.

R18.1 amends [R14](2026-11-29-asking-benjamin.md). Runs without an ask tool still stop and hand the question back.

## How the hour is measured

An agent inside its ask tool cannot act until the tool returns, so something outside the thread has to answer. In T3 a
one-time scheduled task does it. The answer names the timed job, so a transcript never shows it as Benjamin's.

Tested on 2026-12-24 with Claude Code in T3 and a short delay. A child thread asked a dummy question, the scheduled
task found it with `t3_pending_request` and answered it, and the child went on with that answer. The other harnesses
use the same T3 request list, but no test covered them.

## Reversal

Restore the R14 text in `asking-benjamin.block.md`, then run
`bun run beep models apply --target asking-benjamin --write`.
