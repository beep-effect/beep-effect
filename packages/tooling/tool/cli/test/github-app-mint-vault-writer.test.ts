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

const listing = ["op", "vault", "list", "--permission", "create_items", "--format", "json"];

const preflightWith = (stdout: string, exit = 0) => {
  const spawner = ScriptedSpawner.make(() => ({ stdout, exit }));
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
    "checks leave to create items without writing or deleting one",
    Effect.fnUntraced(function* () {
      const { result, spawns } = yield* preflightWith('[{"id":"a","name":"BEEP_SECRETS"}]');
      expect(result._tag).toBe("Success");
      expect(spawns).toEqual([listing]);
    })
  );

  it.effect(
    "diagnoses an inaccessible vault once and refuses to start",
    Effect.fnUntraced(function* () {
      const { result, spawns } = yield* preflightWith("", 1);
      expect(spawns).toEqual([listing, ["op-doctor"]]);
      expect(result).toMatchObject({
        _tag: "Failure",
        failure: { _tag: "GithubCommandError", path: "op (op) -> BEEP_SECRETS" },
      });
    })
  );

  it.effect(
    "refuses a writer that can read the vault but not create items in it",
    Effect.fnUntraced(function* () {
      const { result, spawns } = yield* preflightWith('[{"id":"b","name":"BEEP_CI"}]');
      expect(spawns).toEqual([listing, ["op-doctor"]]);
      expect(result).toMatchObject({
        _tag: "Failure",
        failure: { _tag: "GithubCommandError", path: "op (op) -> BEEP_SECRETS" },
      });
    })
  );
});
