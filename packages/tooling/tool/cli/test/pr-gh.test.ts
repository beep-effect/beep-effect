import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { gh } from "@beep/repo-cli/commands/Pr/Gh";
import { describe, expect, it } from "@effect/vitest";
import { assertDefined, assertTrue } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { provideSpawner } from "./support/ScriptedProcess.ts";

const CHECKOUT = "/work/repo";

describe("gh", () => {
  it.effect(
    "runs in the checkout, hands over standard input and answers with what gh printed",
    Effect.fnUntraced(function* () {
      const spawner = ScriptedSpawner.make(() => ({ stdout: '{"id":1}\n' }));
      const answer = yield* gh(CHECKOUT, ["api", "--input", "-", "graphql"], "the body").pipe(provideSpawner(spawner));
      expect(answer).toBe('{"id":1}');
      expect(spawner.spawns).toHaveLength(1);
      const spawn = spawner.spawns[0];
      assertDefined(spawn);
      expect(spawn.command).toBe("gh");
      expect(spawn.args).toEqual(["api", "--input", "-", "graphql"]);
      expect(spawn.cwd).toBe(CHECKOUT);
      const stdin = spawn.options.stdin;
      assertTrue(Stream.isStream(stdin));
      const written = yield* Stream.mkString(Stream.decodeText(stdin));
      expect(written).toBe("the body");
    })
  );

  it.effect(
    "fails with the command and what gh said when gh exits non-zero",
    Effect.fnUntraced(function* () {
      const spawner = ScriptedSpawner.make(() => ({ stderr: "no pull requests found\n", exit: 1 }));
      const failure = yield* gh(CHECKOUT, ["pr", "view", "7"], "").pipe(provideSpawner(spawner), Effect.flip);
      expect(failure._tag).toBe("CommandFailedError");
      expect(failure.message).toContain("gh pr view 7");
      expect(failure.message).toContain("no pull requests found");
    })
  );
});
