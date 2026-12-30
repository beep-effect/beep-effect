import * as NodeURL from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";
import shared from "../../../../../../../vitest.shared.ts";

export default defineConfig({
  ...mergeConfig(shared, {
    resolve: {
      alias: {
        "@beep/repo-cli/internal/RepoCliId": NodeURL.fileURLToPath(
          new URL("../../../src/internal/RepoCliId.ts", import.meta.url)
        ),
      },
    },
  }),
  test: {
    ...shared.test,
    root: import.meta.dirname,
    include: ["spawn-env.test.ts"],
    includeSource: [],
    maxWorkers: 1,
    fileParallelism: false,
  },
});
