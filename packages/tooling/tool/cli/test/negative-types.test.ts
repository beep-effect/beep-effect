import { NodeServices } from "@effect/platform-node"
import { expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Str from "effect/String"

import { OutputBound, runCaptured } from "@beep/repo-cli-kit/process/StepExec"
import { findRepoRoot, jsonStringifyPretty } from "@beep/repo-utils"
import { it } from "@beep/test-runner"

const setup = `
import * as S from "effect/Schema"
import * as R from "effect/Record"
import { ROUTE_FOOTPRINTS, type CheckFootprint, type CiLaneId } from "@beep/repo-cli/commands/Ci"
import { Doc, Status, type NamedColor } from "@beep/cli-kit"
import { make } from "@beep/identity"
import { preserve } from "@beep/identity/internal/schemaStatics"
import { LiteralKit } from "@beep/schema/LiteralKit"
import { collectAnnotationsAt } from "@beep/schema/SchemaUtils/collectAnnotationsAt"
import type { Annotation } from "@beep/schema/Conformance"
declare const annotation: Annotation
declare const template: TemplateStringsArray
declare const broad: S.Top
declare const widened: ReadonlyArray<"free" | "pro" | "team">
declare const members: ReadonlyArray<"up" | "down">
declare const entry: "up" | "down"
declare const tuple: readonly ["up"] | readonly ["down"]
const tag = make("probe").$ProbeId.create("Widget")
const Tier = LiteralKit(["free","pro","team"])
const Direction = LiteralKit(["up","down","left","right"])
const Mixed = LiteralKit([1,20n,true,false,"hello"])
const vocab = Status.extend({timeout:{glyph:"T",ascii:"[time]",token:"info",rank:85}})
type Guard = (v: typeof Direction.Type) => v is "up" | "down"
declare const value: typeof Direction.Type
`

const pair = (accepted: string, rejected: string, code: number, reason: string) => ({
  accepted,
  rejected,
  code,
  reason
})

const cases = [
  pair(
    "ROUTE_FOOTPRINTS satisfies Record<CiLaneId,CheckFootprint>",
    'R.remove(ROUTE_FOOTPRINTS,"lint") satisfies Record<CiLaneId,CheckFootprint>',
    2741,
    "Property 'lint' is missing"
  ),
  pair('"cyanBright" satisfies NamedColor', '"brightCyan" satisfies NamedColor', 1360, "brightCyan"),
  pair('vocab.def("timeout")', 'vocab.def("unknown-status")', 2345, "unknown-status"),
  pair('Doc.status(Status.core,"success")', 'Doc.status(Status.core,"unknown-status")', 2345, "unknown-status"),
  pair(
    'Doc.counter(Status.core,"success",{key:"k",label:"l",n:1})',
    'Doc.counter(Status.core,"unknown-status",{key:"k",label:"l",n:1})',
    2345,
    "unknown-status"
  ),
  pair("tag(template)", 'tag(template,"x")', 2554, "Expected 1 arguments, but got 2"),
  pair(
    "preserve(S.String,S.String.annotate({}))",
    "preserve(S.String,S.Finite.annotate({}))",
    2345,
    "parameter of type 'never'"
  ),
  pair(
    "preserve(S.String.annotate({}))(S.String)",
    "preserve(S.Finite.annotate({}))(S.String)",
    2345,
    "parameter of type 'never'"
  ),
  pair("preserve(S.String,S.String)", "preserve(S.String,broad)", 2345, "parameter of type 'never'"),
  pair("preserve(S.String)(S.String)", "preserve(broad)(S.String)", 2345, "parameter of type 'never'"),
  pair(
    'collectAnnotationsAt(S.String,"traversalLabel")',
    'collectAnnotationsAt<string>(S.String,"traversalLabel")',
    2558,
    "Expected 0 type arguments"
  ),
  pair(
    "S.String.annotate({conformance:annotation})",
    'S.String.annotate({conformance:"not-a-registry"})',
    2322,
    "Conformance/Annotation"
  ),
  pair(
    "S.String.annotate({conformance:annotation})",
    'S.String.annotate({conformance:{sources:["not-a-source"],profiles:["not-a-profile"],invariants:["not-an-invariant"]}})',
    2353,
    "'sources' does not exist"
  ),
  pair(
    'if (!Direction.anyOf(["up","down"])(value)) { value satisfies "left" | "right" }',
    'if (!Direction.anyOf(members)(value)) { value satisfies "left" | "right" }',
    1360,
    '"down"'
  ),
  pair(
    'Direction.anyOf(["up","down"]) satisfies Guard',
    "Direction.anyOf([entry]) satisfies Guard",
    1360,
    "must be a type predicate"
  ),
  pair(
    'Direction.anyOf(["up","down"]) satisfies Guard',
    "Direction.anyOf(tuple) satisfies Guard",
    1360,
    "must be a type predicate"
  ),
  pair("Mixed.anyOf([1])", 'Mixed.anyOf(["number1"])', 2769, "number1"),
  pair('Direction.pick(["up","left"]).anyOf(["up"])', 'Direction.pick(["up","left"]).anyOf(["down"])', 2769, '"down"'),
  pair('Tier.pick(["free"])', "Tier.pick([])", 2345, "parameter of type 'never'"),
  pair('Tier.omit(["free","pro"])', 'Tier.omit(["free","pro","team"])', 2345, "parameter of type 'never'"),
  pair('Tier.omit(["free"])', "Tier.omit(widened)", 2345, "parameter of type 'never'"),
  pair(
    'Tier.matchOrElse("free",{free:()=>1},()=>0)',
    'Tier.matchOrElse("free",{enterprise:()=>1},()=>0)',
    2353,
    "'enterprise' does not exist"
  ),
  pair(
    'Tier.match("free",{free:()=>1,pro:()=>1,team:()=>1})',
    'Tier.match("free",{free:()=>1,pro:()=>1,team:()=>1,enterprise:()=>1})',
    2322,
    "type 'never'"
  )
]

const source =
  setup +
  A.join(
    A.flatMap(cases, ({ accepted, rejected }) => [accepted, rejected]),
    "\n"
  )
const firstRejected = Str.split(setup, "\n").length + 1

const verifyDiagnostics = (output: string) => {
  const diagnostics = Str.split(Str.trim(output), /\r?\n(?=\S)/)
  expect(diagnostics, output).toHaveLength(cases.length)
  A.forEach(cases, ({ code, reason, rejected }, index) => {
    const diagnostic = diagnostics[index] ?? ""
    expect(
      Str.startsWith(diagnostic, `proof.ts(${firstRejected + index * 2},`),
      `${rejected} received ${diagnostic}`
    ).toBe(true)
    expect(diagnostic, rejected).toContain(`: error TS${code}:`)
    expect(diagnostic, rejected).toContain(reason)
  })
}

it.layer(NodeServices.layer)("negative type contracts", (it) => {
  it.effect(
    "accepts every positive counterpart and rejects each invalid expression for the intended reason",
    () =>
      Effect.gen(function* () {
        const root = yield* findRepoRoot()
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const directory = path.join(root, "packages/tooling/tool/cli/.beep")
        yield* fs.makeDirectory(directory, { recursive: true })
        const cwd = yield* fs.makeTempDirectoryScoped({ directory, prefix: "negative-types-" })
        const config = yield* jsonStringifyPretty({
          extends: path.join(root, "packages/foundation/modeling/identity/tsconfig.test.json"),
          include: ["proof.ts"],
          compilerOptions: {
            noEmit: true,
            composite: false,
            incremental: false,
            rootDir: root,
            types: ["node", "bun"]
          }
        })
        yield* fs.writeFileString(path.join(cwd, "tsconfig.json"), config)
        yield* fs.writeFileString(path.join(cwd, "proof.ts"), source)
        const result = yield* runCaptured({
          cwd,
          command: path.join(root, "node_modules/.bin/tsrs"),
          args: ["-p", "tsconfig.json", "--pretty", "false"],
          bound: OutputBound.make({ maxChars: 200000, truncatedNotice: "[diagnostics truncated]" })
        })
        expect(result.exitCode, result.output).toBe(2)
        verifyDiagnostics(result.output)
      }).pipe(Effect.scoped),
    60000
  )
})
