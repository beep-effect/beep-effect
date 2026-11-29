import { withReleasedSourceFile } from "@beep/repo-cli/test/Laws";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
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

      const failure = yield* Effect.flip(withReleasedSourceFile(project, "/src/a.ts", () => Effect.fail("refused")));

      expect(failure).toBe("refused");
      expect(project.getSourceFiles()).toEqual([]);
    })
  );
});
