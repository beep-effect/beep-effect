import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";
import { NodeTestLayer } from "./support/CommandTest.ts";
import { COMMITS, PULL, PULLS, pull, rateLimited, runPr } from "./support/PrGithub.ts";
import type { PrAnswers } from "./support/PrGithub.ts";

const FACTS = "#7\tfeat: a change\toctocat\tfeat/a-change\t2d 2h 40m";

const ANSWERS: ReadonlyArray<{ readonly answer: string; readonly when: string; readonly answers: PrAnswers }> = [
  { answer: "ready", when: "nothing holds it", answers: {} },
  {
    answer: "draft: still draft; the owner flips ready at content-final",
    when: "it is a draft with a conflict",
    answers: { [PULL]: [{ body: pull({ draft: true, mergeable_state: "dirty" }) }] },
  },
  { answer: "unknown: #7:", when: "one of its reads fails", answers: { [COMMITS]: [rateLimited] } },
];

it.layer(NodeTestLayer, { timeout: "60 seconds" })("beep pr list", (it) => {
  it.effect.each(ANSWERS)("prints a pull request and $answer when $when", ({ answer, answers }) =>
    Effect.gen(function* () {
      const run = yield* runPr(["list"], { answers });
      expect(run.refusal).toBe("");
      expect(run.stdout).toContain(`${FACTS}\t${answer}`);
      expect(run.merges).toEqual([]);
    })
  );

  it.effect("prints one line for each, in the order of GitHub", () =>
    Effect.gen(function* () {
      const run = yield* runPr(["list"], {
        answers: { [PULLS]: [{ body: [pull({ number: 8, title: "fix: gone" }), pull()] }] },
      });
      const [first, second, ...more] = Str.split(run.stdout, "\n");
      expect(first).toContain("#8\tfix: gone\toctocat\tfeat/a-change\t2d 2h 40m\tunknown: #8:");
      expect(second).toBe(`${FACTS}\tready`);
      expect(more).toEqual([]);
    })
  );

  it.effect("prints nothing when no pull request is open", () =>
    Effect.gen(function* () {
      const run = yield* runPr(["list"], { answers: { [PULLS]: [{ body: [] }] } });
      expect(run.refusal).toBe("");
      expect(run.stdout).toBe("");
    })
  );

  it.effect("fails when the open pull requests cannot be read", () =>
    Effect.gen(function* () {
      const run = yield* runPr(["list"], { answers: { [PULLS]: [rateLimited] } });
      expect(run.refusal).toMatch(/^The open pull requests could not be read: .* Ask again in 2m\.$/u);
      expect(run.stdout).toBe("");
    })
  );
});
