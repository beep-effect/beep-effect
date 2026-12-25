import * as ImportGraph from "@beep/test-utils/ImportGraph";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as HashMap from "effect/HashMap";
import * as Str from "effect/String";

const PR_SOURCES = ImportGraph.fromGlob(
  import.meta.glob<string>("../src/commands/Pr/**/*.ts", { query: "?raw", import: "default", eager: true }),
  { prefix: "../src/" }
);
const MOST_SOURCE_LINES = 1250;

describe("the commands/Pr folder", () => {
  it.effect(
    "reaches no module of the CLI outside itself, so none of Ci, Quality, Worktree, Goals and Yeet",
    Effect.fnUntraced(function* () {
      const closures = yield* Effect.forEach(
        HashMap.keys(PR_SOURCES),
        (entry) => ImportGraph.closure({ sources: PR_SOURCES, entry }),
        { concurrency: 1 }
      );
      const packages = A.flatMap(closures, (closure) => closure.packages);
      expect(packages).toContain("@beep/git/Git");
      expect(A.filter(packages, Str.startsWith("@beep/repo-cli"))).toEqual([]);
    })
  );

  it("stays within its size limit", () => {
    const lines = A.flatMap(A.fromIterable(HashMap.values(PR_SOURCES)), Str.split("\n"));
    expect(lines.length).toBeLessThanOrEqual(MOST_SOURCE_LINES);
  });
});
