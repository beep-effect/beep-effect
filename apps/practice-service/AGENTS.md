# @beep/practice-service

Always-on practice service: the docket intake loop, the review hub's MCP
endpoint and the daily notice. The app owns no docketing or review logic: it
reads the environment, composes layers and runs the commands.

## Surface

- This app publishes no `@beep/practice-service` source exports — do not add package root exports or docgen unless it is intentionally converted to a runtime proof package.
- One folder per concern, in `src/` and in `test/`: `docket/`, `hub/` and
  `notice/`. The process entry sits on top of them:
  - `src/bin.ts` only runs `main`. Keep it to its one statement: the tests cannot
    reach it.
  - `src/Main.ts` binds the commands to the live wiring.
  - `src/Commands.ts` builds the seven commands over injected wiring;
    `src/Wiring.ts` is that contract and its live value.
  - `src/Serve.ts` runs the loops that are switched on and keeps one from ending
    another; `src/Settings.ts` reads the switches and the shared data directory.
  - `src/Errors.ts` maps failures to exit codes.
- `src/docket/`: `Config.ts` reads the environment, `Layer.ts` holds the live
  layers, `Cycle.ts` is the poll cycle and its failure policy, `Loop.ts` is the
  loop inside `serve`, `Status.ts` writes `status.json` and the six-hour log line.
- `src/hub/Layer.ts` serves the MCP endpoint. `src/notice/Notice.ts` sends the
  daily notice and `src/notice/Schedule.ts` decides when.
- Tests run the docket commands over the real pipeline with in-memory ports
  (`test/docket/support/`).
- The docket pipeline is `@beep/law-practice-use-cases/DocketIntake`; its
  adapters are `@beep/law-practice-server/DocketIntake`. Change behavior there.

## Laws

- Root `AGENTS.md` and `standards/ARCHITECTURE.md` govern this app; record only genuinely app-specific deltas here.
- `serve` and `poll` read no message before the model check passed. A rejected key
  stops docket intake; it never becomes a calendar entry. An outage never stops
  the loop: it tries again at the next interval.
- A failing loop never ends another loop, and a stopped loop is logged.
- The names, keys and formats of the files on disk do not change: `state.json`,
  `journal.jsonl`, `state.lock`, `items.jsonl`, `verdicts.jsonl`, `answers.jsonl`
  and `notice-sent/`. An older checkout must be able to carry on from them.
- No docketing dates here. The app derives today's practice day and the 08:30
  time of the daily notice, nothing else.
- Logs and spans carry ids, counts and stage names only. Fixtures are
  synthetic (`*.invalid` hosts, `FIX-0001` style references).
- Never run `serve`, `poll`, `smoke --write`, `undo --yes` or `notice` against a
  live mailbox from an agent session unless the operator asked for that run.
