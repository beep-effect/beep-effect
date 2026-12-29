import {
  createFileGenerationPlanService,
  FileGenerationPlanInput,
  PlannedFile,
} from "@beep/repo-cli/test/CreatePackage";
import { it } from "@beep/test-runner";
import { NodeServices } from "@effect/platform-node";
import { describe, expect } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type { FileGenerationPlan } from "@beep/repo-cli/test/CreatePackage";

const testLayer = NodeServices.layer;

describe("create-package security", () => {
  it.layer(testLayer, { concurrent: false, timeout: "30 seconds" })((it) => {
    it("rejects traversal paths at the schema boundary", () => {
      expect(() => PlannedFile.make({ relativePath: "../escape.txt", content: "owned\n" })).toThrow();
    });

    it.effect("executePlan rejects forged file writes that escape the output directory", () =>
      Effect.gen(function* () {
        const service = createFileGenerationPlanService();

        const fs = yield* FileSystem.FileSystem;
        const tmpDir = yield* fs.makeTempDirectoryScoped();
        const path = yield* Path.Path;
        const outputDir = path.join(tmpDir, "pkg");
        const externalPath = path.join(tmpDir, "external.txt");

        yield* fs.makeDirectory(outputDir, { recursive: true });
        yield* fs.writeFileString(externalPath, "safe\n");

        const forgedPlan = {
          outputDir,
          actions: [{ kind: "write-file", relativePath: "../external.txt", content: "owned\n" }],
        } as unknown as FileGenerationPlan;

        const succeeded = yield* service.executePlan(forgedPlan).pipe(Effect.isSuccess);
        expect(succeeded).toBe(false);
        const readFileString2 = yield* fs.readFileString(externalPath);
        expect(readFileString2).toBe("safe\n");
      })
    );

    it.effect("executePlan rejects a write through a link inside the output directory", () =>
      Effect.gen(function* () {
        const service = createFileGenerationPlanService();
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const tmpDir = yield* fs.makeTempDirectoryScoped();
        const outputDir = path.join(tmpDir, "pkg");
        const externalPath = path.join(tmpDir, "external.txt");

        yield* fs.makeDirectory(outputDir, { recursive: true });
        yield* fs.writeFileString(externalPath, "safe\n");
        yield* fs.symlink(externalPath, path.join(outputDir, "README.md"));

        const plan = service.createPlan(
          FileGenerationPlanInput.make({
            outputDir,
            directories: [],
            files: [PlannedFile.make({ relativePath: "README.md", content: "owned\n" })],
          })
        );
        const succeeded = yield* service.executePlan(plan).pipe(Effect.isSuccess);
        const external = yield* fs.readFileString(externalPath);
        expect(succeeded).toBe(false);
        expect(external).toBe("safe\n");
      })
    );

    it.effect("executePlan skips a file that already has the planned content", () =>
      Effect.gen(function* () {
        const service = createFileGenerationPlanService();
        const fs = yield* FileSystem.FileSystem;
        const outputDir = yield* fs.makeTempDirectoryScoped().pipe(Effect.flatMap(fs.realPath));
        const plan = service.createPlan(
          FileGenerationPlanInput.make({
            outputDir,
            directories: [],
            files: [PlannedFile.make({ relativePath: "README.md", content: "# Example\n" })],
          })
        );

        const first = yield* service.executePlan(plan);
        const second = yield* service.executePlan(plan);
        expect(first).toMatchObject({ writtenFiles: 1, skippedFileWrites: 0 });
        expect(second).toMatchObject({ writtenFiles: 0, skippedFileWrites: 1 });
      })
    );

    it.effect("executePlan rejects a symlinked output directory before writing outside the intended root", () =>
      Effect.gen(function* () {
        const service = createFileGenerationPlanService();

        const fs = yield* FileSystem.FileSystem;
        const tmpDir = yield* fs.makeTempDirectoryScoped();
        const path = yield* Path.Path;
        const outputDir = path.join(tmpDir, "pkg-link");
        const externalRoot = path.join(tmpDir, "external-root");
        const escapedPath = path.join(externalRoot, "README.md");

        yield* fs.makeDirectory(externalRoot, { recursive: true });
        yield* fs.symlink(externalRoot, outputDir);

        const forgedPlan = {
          outputDir,
          actions: [{ kind: "write-file", relativePath: "README.md", content: "owned\n" }],
        } as unknown as FileGenerationPlan;

        const succeeded = yield* service.executePlan(forgedPlan).pipe(Effect.isSuccess);
        expect(succeeded).toBe(false);
        const exists6 = yield* fs.exists(escapedPath);
        expect(exists6).toBe(false);
      })
    );
  });
});
