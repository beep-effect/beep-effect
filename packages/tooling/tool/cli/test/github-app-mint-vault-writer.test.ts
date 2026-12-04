import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import {
  GitHubAppVaultWriter,
  preflightGitHubAppVaultWriter,
  resolveGitHubAppVaultWriter,
} from "@beep/repo-cli/commands/Github";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import { provideSpawner } from "./support/ScriptedProcess.ts";

const defaultWriter = GitHubAppVaultWriter.make({ command: "op", source: "op" });

const preflightWith = (exit: number) => {
  const spawner = ScriptedSpawner.make(() => ({ exit }));
  return Effect.map(
    Effect.result(preflightGitHubAppVaultWriter(defaultWriter).pipe(provideSpawner(spawner))),
    (result) => ({ result, spawns: A.map(spawner.spawns, (spawn) => [spawn.command, ...spawn.args]) })
  );
};

describe("github app mint vault writer", () => {
  it.effect(
    "uses an explicit override when given",
    Effect.fnUntraced(function* () {
      const writer = yield* resolveGitHubAppVaultWriter(O.some("/opt/custom-op"));
      expect(writer).toEqual(GitHubAppVaultWriter.make({ command: "/opt/custom-op", source: "override" }));
    })
  );

  it.effect(
    "uses PATH op when the override is missing or empty",
    Effect.fnUntraced(function* () {
      const absent = yield* resolveGitHubAppVaultWriter(O.none());
      const empty = yield* resolveGitHubAppVaultWriter(O.some(""));
      expect(absent).toEqual(defaultWriter);
      expect(empty).toEqual(defaultWriter);
    })
  );

  it.effect(
    "checks vault access without writing or deleting an item",
    Effect.fnUntraced(function* () {
      const { result, spawns } = yield* preflightWith(0);
      expect(result._tag).toBe("Success");
      expect(spawns).toEqual([["op", "vault", "get", "BEEP_SECRETS"]]);
    })
  );

  it.effect(
    "diagnoses an inaccessible vault once and refuses to start",
    Effect.fnUntraced(function* () {
      const { result, spawns } = yield* preflightWith(1);
      expect(spawns).toEqual([["op", "vault", "get", "BEEP_SECRETS"], ["op-doctor"]]);
      expect(result).toMatchObject({
        _tag: "Failure",
        failure: { _tag: "GithubCommandError", path: "op (op) -> BEEP_SECRETS" },
      });
    })
  );
});
