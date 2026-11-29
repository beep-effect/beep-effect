import { withReleasedSourceFile } from "@beep/repo-cli/test/Laws";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { Project } from "ts-morph";

const projectWithFile = () => {
  const project = new Project({ useInMemoryFileSystem: true });
  project.createSourceFile("/src/a.ts", "export const a = 1;\nexport const b = 2;\n").saveSync();
  project.removeSourceFile(project.getSourceFileOrThrow("/src/a.ts"));
  return project;
};

describe("withReleasedSourceFile", () => {
  it.effect("returns the visitor result and leaves the project empty", () =>
    Effect.gen(function* () {
      const project = projectWithFile();

      const statements = yield* withReleasedSourceFile(project, "/src/a.ts", (sourceFile) =>
        Effect.sync(() => sourceFile.getStatements().length)
      );

      expect(statements).toBe(2);
      expect(project.getSourceFiles()).toEqual([]);
    })
  );

  it.effect("releases the file when the visitor fails", () =>
    Effect.gen(function* () {
      const project = projectWithFile();

      const exit = yield* Effect.exit(withReleasedSourceFile(project, "/src/a.ts", () => Effect.fail("refused")));

      expect(exit).toStrictEqual(Exit.fail("refused"));
      expect(project.getSourceFiles()).toEqual([]);
    })
  );
});
