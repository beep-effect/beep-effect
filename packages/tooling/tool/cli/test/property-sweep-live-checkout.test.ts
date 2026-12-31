import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem"
import * as NodePath from "@effect/platform-node/NodePath"
import { describe, it } from "@effect/vitest"
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { flow, pipe } from "effect/Function"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Str from "effect/String"

import { workspaceManifests } from "@beep/repo-cli-kit/RepoWorkspaces"
import {
  PropertySweepSlice,
  PropertySweepSliceRequest,
  planPropertySweepSlice,
  propertyScriptPackages,
  propertySweepPackages
} from "@beep/repo-cli/commands/Ci"
import { findRepoRoot } from "@beep/repo-utils"
import { isPropertyTestSource } from "@beep/test-runner/PropertySelection"

import { parseWorkflowYaml, yamlAt } from "./support/WorkflowYaml.ts"

const CAPPED_RUNS = /\barbitrary: fcRunsCapped\((\d+)\)/gu
const CAPPED_SITES_WITH_MS_PER_RUN: ReadonlyArray<readonly [site: string, costAndReason: string]> = []
const FAST_CHECK_IMPORT = /^import [^;]*from "fast-check";$/mu

const testFilesInGit = (root: string): ReadonlyArray<string> => {
  const listed = Bun.spawnSync({ cmd: ["git", "-C", root, "ls-files", "*.test.ts", "*.test.tsx"], stdout: "pipe" })
  assertTrue(listed.success, "git lists the tree")
  return A.filter(Str.split(listed.stdout.toString(), "\n"), Str.isNonEmpty)
}

describe("property sweep over the live checkout", () => {
  it.layer(Layer.merge(NodeFileSystem.layer, NodePath.layer), { timeout: "120 seconds" })(
    "tracked test files",
    (it) => {
      it.effect("covers, with the first step, every package of the live workspace that has a property file", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          const root = yield* findRepoRoot()
          const workspaces = yield* Effect.map(workspaceManifests(root), flow(HashMap.entries, A.fromIterable))
          const listed = testFilesInGit(root)
          const packages = yield* propertySweepPackages(root)
          const second = A.map(packages, (entry) => entry.name)
          const first = pipe(
            workspaces,
            A.filter(([, workspace]) => HashMap.has(workspace.manifest.scripts, "test:property")),
            A.map(([name]) => name)
          )
          assertTrue(A.isReadonlyArrayNonEmpty(second), "the census is empty")
          deepStrictEqual(
            A.filter(second, (name) => A.contains(first, name)),
            []
          )
          const testsOutsideBothSteps = pipe(
            workspaces,
            A.filter(([name]) => !A.contains(first, name) && !A.contains(second, name)),
            A.map(([name, workspace]) => {
              const tests = `${path.relative(root, workspace.dir)}/test/`
              return [
                name,
                A.filter(listed, (file) => Str.startsWith(tests)(file) && !Str.includes("/fixtures/")(file))
              ] as const
            })
          )
          const holding = yield* Effect.filter(
            testsOutsideBothSteps,
            ([, files]) =>
              Effect.map(
                Effect.forEach(files, (file) => fs.readFileString(path.join(root, file)), { concurrency: 16 }),
                A.some(isPropertyTestSource)
              ),
            { concurrency: 1 }
          )
          deepStrictEqual(
            A.map(holding, ([name]) => name),
            [],
            "all packages with property files belong to a hosted step"
          )
        })
      )

      it.effect("finds no test file that draws from fast-check, which no shared seed reaches", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          const root = yield* findRepoRoot()
          const drawing = yield* Effect.filter(
            testFilesInGit(root),
            (file) => Effect.map(fs.readFileString(path.join(root, file)), (source) => FAST_CHECK_IMPORT.test(source)),
            { concurrency: 16 }
          )
          deepStrictEqual(drawing, [], "draw through effect/Arbitrary, so the nightly seed explores the file")
        })
      )

      it.effect("names every property the nightly floor does not raise, with its count and why", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          const root = yield* findRepoRoot()
          const tracked = testFilesInGit(root)
          const capped = yield* Effect.forEach(
            tracked,
            (file) =>
              Effect.map(fs.readFileString(path.join(root, file)), (source) =>
                A.map(A.fromIterable(Str.matchAll(CAPPED_RUNS)(source)), (match) => `${file} ${match[1] ?? ""}`)
              ),
            { concurrency: 16 }
          )
          deepStrictEqual(
            A.sort(A.flatten(capped), Order.String),
            A.map(CAPPED_SITES_WITH_MS_PER_RUN, ([site]) => site),
            "a new capped site fails until CAPPED_SITES_WITH_MS_PER_RUN lists it with its measured cost and reason"
          )
        })
      )

      it.effect("gives every nightly slice a package to run and every package a slice", () =>
        Effect.gen(function* () {
          const root = yield* findRepoRoot()
          const scripted = yield* propertyScriptPackages(root)
          const tested = yield* propertySweepPackages(root)
          const plans = yield* Effect.forEach(
            PropertySweepSlice.literals,
            (slice) =>
              planPropertySweepSlice(PropertySweepSliceRequest.make({ slice, scripted, tested, runs: 1000, seed: 7 })),
            { concurrency: 1 }
          )
          const planned = A.flatMap(plans, (plan) => [...plan.scripted, ...A.map(plan.tested, (entry) => entry.name)])
          const swept = A.map([...scripted, ...tested], (entry) => entry.name)
          deepStrictEqual(A.sort(A.dedupe(planned), Order.String), A.sort(swept, Order.String))
        })
      )

      it.effect("runs one nightly job per slice, and one verdict over all of them that alone files the issue", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          const root = yield* findRepoRoot()
          const text = yield* fs.readFileString(path.join(root, ".github/workflows/property-laws-nightly.yml"))
          const jobs = yamlAt(parseWorkflowYaml(text), ["jobs"])
          const models = yamlAt(jobs, ["nightly-models"])
          deepStrictEqual(yamlAt(models, ["permissions"]), { contents: "read" })
          deepStrictEqual(yamlAt(models, ["continue-on-error"]), undefined)
          const steps = yamlAt(models, ["steps"])
          const byName = (name: string) =>
            A.filter(A.isArray(steps) ? steps : [], (step) => yamlAt(step, ["name"]) === name)
          const searches = byName("Run deeper searches and verify every model report")
          deepStrictEqual(searches.length, 1)
          deepStrictEqual(yamlAt(searches, [0, "env"]), { BEEP_MODEL_NIGHTLY: "true" })
          const script = yamlAt(searches, [0, "run"])
          assertTrue(typeof script === "string" && Str.includes("bun run beep quality nightly-models")(script))
          assertTrue(
            typeof script === "string" &&
              Str.includes(
                'git rev-parse HEAD:package.json HEAD:patches HEAD:vitest.solver.setup.ts > "$evidence/verifier-inputs.txt"'
              )(script)
          )
          const confirmation = byName("Forward only a reproduced violation on main")
          deepStrictEqual(confirmation.length, 1)
          deepStrictEqual(yamlAt(confirmation, [0, "id"]), "confirmed")
          deepStrictEqual(yamlAt(confirmation, [0, "if"]), "failure() && github.ref == 'refs/heads/main'")
          const evidence = byName("Preserve model verification evidence")
          deepStrictEqual(evidence.length, 1)
          const upload = yamlAt(evidence, [0, "uses"])
          assertTrue(typeof upload === "string" && Str.startsWith(upload, "actions/upload-artifact@"))
          deepStrictEqual(yamlAt(evidence, [0, "if"]), "always()")
          deepStrictEqual(yamlAt(evidence, [0, "with", "retention-days"]), 30)
          deepStrictEqual(yamlAt(evidence, [0, "with", "if-no-files-found"]), "error")
          const slices = yamlAt(jobs, ["property-sweep"])
          const verdict = yamlAt(jobs, ["property-sweep-verdict"])
          deepStrictEqual(yamlAt(slices, ["strategy"]), {
            "fail-fast": false,
            matrix: { slice: [...PropertySweepSlice.literals] }
          })
          deepStrictEqual(yamlAt(slices, ["steps", 0, "with", "filter"]), "blob:none")
          deepStrictEqual(yamlAt(slices, ["permissions"]), { contents: "read" })
          deepStrictEqual(yamlAt(slices, ["continue-on-error"]), undefined)
          deepStrictEqual(yamlAt(verdict, ["needs"]), ["property-sweep"])
          deepStrictEqual(yamlAt(verdict, ["if"]), "${{ !cancelled() }}")
          deepStrictEqual(yamlAt(verdict, ["permissions"]), { contents: "read", issues: "write" })
          deepStrictEqual(yamlAt(verdict, ["steps", 0, "env"]), {
            BEEP_PROPERTY_SWEEP_RESULT: "${{ needs.property-sweep.result }}"
          })
          deepStrictEqual(yamlAt(verdict, ["steps", 1, "if"]), "failure()")
        })
      )

      it.effect("names every property file of the live workspace it leaves to the integration lane", () =>
        Effect.gen(function* () {
          const root = yield* findRepoRoot()
          const packages = yield* propertySweepPackages(root)
          const left = A.flatMap(packages, (entry) => A.map(entry.integration, (file) => `${entry.dir}/${file}`))
          deepStrictEqual(
            left,
            ["packages/tooling/infra/turbo-cache/test/integration/Runtime.test.ts"],
            "a new entry is a property file no nightly explores: name it only if the integration lane runs it"
          )
          assertTrue(A.some(packages, (entry) => entry.name === "@beep/repo-workspaces"))
          assertTrue(A.every(packages, (entry) => A.every(entry.files, Str.startsWith("test/"))))
        })
      )
    }
  )
})
