import { Git } from "@beep/git/Git";
import { goalFilesLeft, goalStatusOf, goalsCommand } from "@beep/repo-cli/commands/Goals";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import { NodeTestLayer } from "./support/CommandTest.ts";
import { PULLS, pull, rateLimited, runOnScene } from "./support/PrGithub.ts";
import { provideBuilt } from "./support/YeetBaseMergeReplay.ts";
import type { PrAnswers } from "./support/PrGithub.ts";

const FILES = "GET {repo}/pulls/7/files";
const STATUS_RULE = "SPEC.md must start with a `---` block that holds `status: active`, `done` or `dropped`";

const spec = (status: string, acceptance = "## Acceptance criteria\n\n- [x] It works\n") =>
  `---\nstatus: ${status}\n---\n\n# Demo\n\n${acceptance}`;
const DONE_PLAN = "# Plan\n\n| Step | Status |\n| --- | --- |\n| Build | complete |\n| Trim | Dropped, not needed |\n";

const leftIn = (specText: string, plan: string = DONE_PLAN) => goalFilesLeft({ spec: specText, plan: O.some(plan) });

describe("goal files", () => {
  it.each(["# Demo\n", "---\nstatus: paused\n---\n", "---\nstatus: [\n---\n", "\n---\nstatus: done\n---\n"])(
    "refuses a SPEC.md without a readable status: %j",
    (text) => {
      expect(goalStatusOf(text)).toStrictEqual(Result.fail(STATUS_RULE));
    }
  );

  it("reads a status with Windows line endings", () => {
    expect(goalStatusOf("---\r\nstatus: done\r\n---\r\n# Demo\r\n")).toStrictEqual(Result.succeed("done"));
  });

  it("finds nothing left in a finished goal", () => {
    expect(leftIn(spec("done"))).toStrictEqual([]);
  });

  it("asks nothing more of a dropped goal", () => {
    expect(goalFilesLeft({ spec: spec("dropped", "## Acceptance\n\n- [ ] Never\n"), plan: O.none() })).toStrictEqual(
      []
    );
  });

  it("names the status, each open box under Acceptance and a missing plan", () => {
    const acceptance =
      "## Acceptance\n\n- [x] One\n- [ ] Two\n  - [ ] Three\n\n### More\n\n- [ ] Four\n\n## Later\n\n- [ ] Five\n";
    expect(goalFilesLeft({ spec: spec("active", acceptance), plan: O.none() })).toStrictEqual([
      "SPEC.md says `status: active`",
      "SPEC.md:10 an acceptance box is not ticked",
      "SPEC.md:11 an acceptance box is not ticked",
      "SPEC.md:15 an acceptance box is not ticked",
      "PLAN.md is missing",
    ]);
  });

  it("names what else is left when the status cannot be read or no Acceptance section exists", () => {
    expect(leftIn("# Demo\n\n- [ ] A box elsewhere\n")).toStrictEqual([
      STATUS_RULE,
      "SPEC.md has no Acceptance section",
    ]);
  });

  it("asks for a box under Acceptance and for a step with a status", () => {
    expect(leftIn(spec("done", "## Acceptance\n\n- It works\n"), "# Plan\n\n- Build, complete\n")).toStrictEqual([
      "SPEC.md has no checkbox under Acceptance",
      "PLAN.md has no step in a table with a Status column",
    ]);
  });

  it.each(["done-later", "complete/in-progress", "completed", "done soon"])(
    "does not take %s for settled",
    (status) => {
      expect(leftIn(spec("done"), `| Step | Status |\n| --- | --- |\n| Ship | ${status} |\n`)).toStrictEqual([
        `PLAN.md:3 step "Ship" is ${status}`,
      ]);
    }
  );

  it.each(["complete", "Done", "complete (#7)", "dropped: not needed", "done; #7."])(
    "takes %s for settled",
    (status) => {
      expect(leftIn(spec("done"), `| Step | Status |\n| --- | --- |\n| Ship | ${status} |\n`)).toStrictEqual([]);
    }
  );

  it("names each open step, with its line, and leaves tables without a Status column alone", () => {
    const plan =
      "| Step | Status |\n| --- | --- |\n| Build | done |\n| **Ship** it | in progress |\n| Close | |\n| Rest |\n\n| Risk | Answer |\n| --- | --- |\n| Fire | Water |\n";
    expect(leftIn(spec("done"), plan)).toStrictEqual([
      'PLAN.md:4 step "Ship it" is in progress',
      'PLAN.md:5 step "Close" is without a status',
      'PLAN.md:6 step "Rest" is without a status',
    ]);
  });
});

const runGoals = (
  args: ReadonlyArray<string>,
  scene: { readonly files?: Readonly<Record<string, string>>; readonly answers?: PrAnswers } = {}
) =>
  runOnScene(
    Command.runWith(goalsCommand, { version: "test" })(args).pipe(
      provideBuilt(
        Git.layerTest({
          fetch: () => Effect.void,
          show: (_cwd: string, _ref: string, path: string) => Effect.succeed(R.get(scene.files ?? {}, path)),
        })
      )
    ),
    { answers: { [FILES]: [{ body: [{ filename: "src/a.ts", status: "modified" }] }], ...scene.answers } }
  );

const FINISHED = { "goals/demo/SPEC.md": spec("done"), "goals/demo/PLAN.md": DONE_PLAN };

it.layer(NodeTestLayer, { timeout: "60 seconds" })("beep goals", (it) => {
  it.effect("prints how a goal is kept", () =>
    Effect.gen(function* () {
      const { stdout } = yield* runGoals([]);
      expect(stdout).toContain("bun run beep goals done <slug>");
    })
  );

  it.effect("passes a goal that main shows as finished while an unrelated pull request is open", () =>
    Effect.gen(function* () {
      const { refusal, stdout } = yield* runGoals(["done", "demo"], { files: FINISHED });
      expect(refusal).toBe("");
      expect(stdout).toBe("goals/demo is finished on main. Delete its folder and its row in docs/ROADMAP.md.");
    })
  );

  it.effect("refuses a held goal without reading anything", () =>
    Effect.gen(function* () {
      const { calls, stdout } = yield* runGoals(["done", "law-docketing-reliability"]);
      expect(stdout).toBe("goals/law-docketing-reliability: it is held until the merged deadlines goal replaces it");
      expect(calls).toStrictEqual([]);
    })
  );

  it.effect("refuses a goal that main does not hold", () =>
    Effect.gen(function* () {
      const { refusal, stdout } = yield* runGoals(["done", "demo"]);
      expect(stdout).toBe("goals/demo: main has no goals/demo/SPEC.md");
      expect(refusal).toBe("beep goals done: goals/demo is not finished.");
    })
  );

  it.effect.each<{ readonly how: string; readonly answers: PrAnswers }>([
    { how: "names the goal", answers: { [PULLS]: [{ body: [pull({ title: "feat: demo" })] }] } },
    {
      how: "touches its folder",
      answers: {
        [PULLS]: [{ body: [pull({ title: "feat: x" })] }],
        [FILES]: [{ body: [{ filename: "goals/demo/PLAN.md", status: "modified" }] }],
      },
    },
    {
      how: "moves a file out of its folder",
      answers: {
        [PULLS]: [{ body: [pull({ title: "feat: x" })] }],
        [FILES]: [
          { body: [{ filename: "docs/archive.md", previous_filename: "goals/demo/PLAN.md", status: "renamed" }] },
        ],
      },
    },
  ])("refuses a goal while an open pull request $how", ({ answers }) =>
    Effect.gen(function* () {
      const { refusal, stdout } = yield* runGoals(["done", "demo"], { files: FINISHED, answers });
      expect(stdout).toMatch(/^goals\/demo: #7 is still open: feat: (?:demo|x)$/u);
      expect(refusal).toBe("beep goals done: goals/demo is not finished.");
    })
  );

  it.effect.each([
    { line: PULLS, message: /^The open pull requests could not be read: / },
    { line: FILES, message: /^The files of #7 could not be read: / },
  ])("fails when GitHub does not answer $line", ({ line, message }) =>
    Effect.gen(function* () {
      const { refusal, stdout } = yield* runGoals(["done", "demo"], {
        files: FINISHED,
        answers: { [line]: [rateLimited] },
      });
      expect(refusal).toMatch(message);
      expect(stdout).toBe("");
    })
  );
});
