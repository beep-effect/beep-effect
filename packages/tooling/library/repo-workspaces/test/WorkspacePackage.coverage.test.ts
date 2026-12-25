import { WorkspacePackage } from "@beep/repo-workspaces/WorkspacePackage";
import { assert, describe, it } from "@effect/vitest";
import { assertSome } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";

const pkg = WorkspacePackage.make({
  name: "@scope/member",
  path: "/repo/member",
  packageJsonPath: "/repo/member/package.json",
  relativePath: "member",
  workspaceRoot: "/repo",
  dependencies: { shared: "prod", prod: "1" },
  devDependencies: { shared: "dev", dev: "2" },
  peerDependencies: { shared: "peer", peer: "3" },
  optionalDependencies: { shared: "optional", optional: "4" },
});

describe("WorkspacePackage observable methods", () => {
  it.effect("dependency lookup falls back through every dependency kind", () =>
    Effect.sync(() => {
      assert.isTrue(pkg.hasPeerDependency("peer"));
      assert.isTrue(pkg.hasOptionalDependency("optional"));
      assertSome(pkg.dependencyVersion("dev"), "2");
      assertSome(pkg.dependencyVersion("peer"), "3");
      assertSome(pkg.dependencyVersion("optional"), "4");
      assertSome(pkg.dependencyVersion("shared"), "prod");
    })
  );
});
