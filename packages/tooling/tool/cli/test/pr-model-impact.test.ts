import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"

import { modelImpact } from "@beep/repo-cli/commands/Pr/internal/ModelImpact"
import { DependencyGraph, WorkspacePackage } from "@beep/repo-workspaces"

const pkg = (name: string, dependencies: Record<string, string> = {}, relativePath = name) =>
  WorkspacePackage.make({
    name,
    dependencies,
    relativePath,
    path: `/repo/${relativePath}`,
    packageJsonPath: `/repo/${relativePath}/package.json`,
    workspaceRoot: "/repo"
  })

const graph = DependencyGraph.make({
  packages: [
    pkg("review", { shared: "workspace:*" }),
    pkg("host", { review: "workspace:*", storage: "workspace:*" }),
    pkg("practice", { host: "workspace:*" }),
    pkg("shared"),
    pkg("storage"),
    pkg("oip", { shared: "workspace:*" }),
    pkg("root", {}, ".")
  ]
})
const impact = (...files: Array<string>) => modelImpact(graph, ["review", "host"], files)

it.effect("explains model edits and direct and transitive consumers", () =>
  Effect.gen(function* () {
    expect(yield* impact("review/model.ts")).toEqual(O.some("review/model.ts: review"))
    expect(yield* impact("host/write.ts")).toEqual(O.some("host/write.ts: host -> review"))
    expect(yield* impact("oip/font.css", "practice/app.ts")).toEqual(
      O.some("practice/app.ts: practice -> host -> review")
    )
  })
)

it.effect("blocks shared and host inputs while allowing an independent site to use a common library", () =>
  Effect.gen(function* () {
    expect(yield* impact("shared/id.ts")).toEqual(O.some("shared/id.ts: review -> shared"))
    expect(yield* impact("storage/db.ts")).toEqual(O.some("storage/db.ts: host -> storage"))
    expect(yield* impact("oip/font.css")).toEqual(O.none())
  })
)

it.effect("refuses ambiguous workspace names and overlapping owners", () =>
  Effect.gen(function* () {
    const duplicate = DependencyGraph.make({ packages: [...graph.packages, pkg("host", {}, "another")] })
    const nested = DependencyGraph.make({ packages: [...graph.packages, pkg("inner", {}, "oip/inner")] })
    expect(yield* modelImpact(duplicate, ["review"], ["oip/font.css"])).toEqual(O.some("Duplicate workspace names"))
    expect(yield* modelImpact(nested, ["review"], ["oip/inner/font.css"])).toEqual(
      O.some("Uncertain model impact: oip/inner/font.css")
    )
  })
)

it.effect("widens uncertain scope and fails for a missing model", () =>
  Effect.gen(function* () {
    expect(yield* impact()).toEqual(O.some("No changed paths supplied"))
    for (const file of ["bun.lock", "oip/package.json", "oip/../host/write.ts", "oip-extra/font.css"]) {
      expect(yield* impact(file)).toEqual(O.some(`Uncertain model impact: ${file}`))
    }
    const missing = yield* Effect.flip(modelImpact(graph, ["gone"], ["oip/font.css"]))
    expect(missing.packageName).toBe("gone")
    const incomplete = DependencyGraph.make({ packages: [...graph.packages, pkg("other", { gone: "workspace:*" })] })
    expect(yield* modelImpact(incomplete, ["review"], ["oip/font.css"])).toEqual(
      O.some("Incomplete workspace dependencies in other")
    )
  })
)
