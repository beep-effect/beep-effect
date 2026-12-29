import * as ImportGraph from "@beep/test-utils/ImportGraph";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HashMap from "effect/HashMap";
import * as Path from "effect/Path";
import * as Str from "effect/String";
import { NodeTestLayer } from "./support/CommandTest.ts";

const MOST_SOURCE_LINES = 8000;

const sourcesIn = Effect.fnUntraced(function* (folder: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.resolve(import.meta.dirname, "../src", folder);
  const names = yield* fs.readDirectory(root, { recursive: true });
  return yield* Effect.forEach(
    A.filter(names, Str.endsWith(".ts")),
    (name) => Effect.map(fs.readFileString(path.join(root, name)), (text) => [path.join(folder, name), text] as const),
    { concurrency: 1 }
  );
});

it.layer(NodeTestLayer, { timeout: "30 seconds" })("the commands/Pr folder", (it) => {
  it.effect(
    "reaches no module of the CLI outside itself and internal/github, so none of Ci, Quality, Worktree, Goals and Yeet",
    Effect.fnUntraced(function* () {
      const own = yield* sourcesIn("commands/Pr");
      const github = yield* sourcesIn("internal/github");
      const sources = HashMap.fromIterable([...own, ...github]);
      const closures = yield* Effect.forEach(own, ([entry]) => ImportGraph.closure({ sources, entry }), {
        concurrency: 1,
      });
      const packages = A.flatMap(closures, (closure) => closure.packages);
      expect(packages).toContain("@beep/git/Git");
      expect(A.filter(packages, (name) => /^@beep\/repo-cli(?:\/|$)/u.test(name))).toEqual([]);
    })
  );

  it.effect(
    "limits Yeet imports to command registration, test kits and the removal journal store",
    Effect.fnUntraced(function* () {
      const path = yield* Path.Path;
      const sources = yield* sourcesIn("");
      const edges = A.flatMap(sources, ([file, source]) => {
        if (
          /^(?:commands\/Yeet\/|test\/|commands\/Root\.ts$|internal\/dispatch\/Dispatch\.manifest\.ts$|index\.ts$)/u.test(
            file
          )
        )
          return [];
        const code = Str.replace(/\b(import|export)\s+type\b/gu, "$1")(ImportGraph.stripComments(source));
        return A.flatMap(ImportGraph.runtimeImportsOf(code), (specifier) => {
          const target = Str.startsWith(".")(specifier)
            ? path.join(path.dirname(file), specifier)
            : Str.replace(/^@beep\/repo-cli\//u, "")(specifier);
          return /^(?:commands|test)\/Yeet(?:\/|$)/u.test(target) ? [`${file} -> ${target}`] : [];
        });
      });
      expect(A.sort(edges, Str.Order)).toEqual([
        "commands/Worktree/Worktree.command.ts -> commands/Yeet/internal/AttemptJournalStore.ts",
        "commands/Worktree/Worktree.schemas.ts -> commands/Yeet/internal/AttemptJournalStore.schemas.ts",
        "commands/Worktree/Worktree.service.ts -> commands/Yeet/internal/AttemptJournalStore.schemas.ts",
        "commands/Worktree/Worktree.service.ts -> commands/Yeet/internal/AttemptJournalStore.ts",
      ]);
    })
  );

  it.effect(
    "stays within its size limit",
    Effect.fnUntraced(function* () {
      const sources = yield* sourcesIn("commands/Pr");
      const lines = A.flatMap(sources, ([, text]) => Str.split(text, "\n"));
      expect(lines.length).toBeLessThanOrEqual(MOST_SOURCE_LINES);
    })
  );
});
