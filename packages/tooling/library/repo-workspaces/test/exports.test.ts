import { assert, it } from "@effect/vitest"

import manifest from "../package.json" with { type: "json" }

it("exposes only the public workspace modules in source and distribution", () => {
  for (const [exportsMap, folder, extension] of [
    [manifest.exports, "src", "ts"],
    [manifest.publishConfig.exports, "dist", "js"]
  ]) {
    assert.deepStrictEqual(exportsMap, {
      ".": `./${folder}/index.${extension}`,
      "./DependencyGraph": `./${folder}/DependencyGraph.${extension}`,
      "./WorkspaceDiscovery": `./${folder}/WorkspaceDiscovery.${extension}`,
      "./WorkspacePackage": `./${folder}/WorkspacePackage.${extension}`,
      "./WorkspacePatterns": `./${folder}/WorkspacePatterns.${extension}`,
      "./WorkspaceRoot": `./${folder}/WorkspaceRoot.${extension}`,
      "./index": `./${folder}/index.${extension}`,
      "./internal/*": null,
      "./package.json": "./package.json"
    })
  }
})
