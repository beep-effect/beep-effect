import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { readPullRequest } from "@beep/repo-cli/commands/Pr/internal/PullRequest";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { encodeJson } from "./support/PrCommandTest.ts";
import { provideSpawner } from "./support/ScriptedProcess.ts";

const OPEN = { body: "Text\n", headRefOid: "abc", isDraft: true, labels: [{ name: "size/M" }], state: "OPEN" };

describe("readPullRequest", () => {
  it.effect(
    "asks gh in the checkout for the state, the head, the labels and the body",
    Effect.fnUntraced(function* () {
      const stdout = yield* encodeJson(OPEN);
      const spawner = ScriptedSpawner.make(() => ({ stdout }));
      const pullRequest = yield* readPullRequest("/work/repo", 7).pipe(provideSpawner(spawner));
      expect(pullRequest).toEqual(OPEN);
      expect(spawner.spawns).toHaveLength(1);
      expect(spawner.spawns[0]).toMatchObject({
        command: "gh",
        args: ["pr", "view", "7", "--json", "body,headRefOid,isDraft,labels,state"],
        cwd: "/work/repo",
      });
    })
  );

  it.effect(
    "fails on a state it does not know",
    Effect.fnUntraced(function* () {
      const stdout = yield* encodeJson({ ...OPEN, state: "LOCKED" });
      const spawner = ScriptedSpawner.make(() => ({ stdout }));
      const failure = yield* readPullRequest("/work/repo", 7).pipe(provideSpawner(spawner), Effect.flip);
      expect(failure._tag).toBe("SchemaError");
    })
  );
});
