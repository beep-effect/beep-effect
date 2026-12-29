import { describe, expect, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as R from "effect/Record"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { fcRuns } from "@beep/test-runner/FastCheckRuns"

import { LEAF_EXPORTS, LeafImportRefusal, rewriteLeafImports } from "./helpers/LeafImportRewrite.ts"

const NEUTRALIZER = "@beep/github-commands/CommandNeutralizer"
const WORKFLOW = "@beep/github-commands/WorkflowCommand"

const lines = (...rows: ReadonlyArray<string>) => A.join(rows, "\n")

const rewritten = (text: string) => Result.map(rewriteLeafImports(text), ({ text: output }) => output)

const refusals = (text: string) =>
  Result.match(rewriteLeafImports(text), {
    onFailure: A.map(({ reason, line, detail }) => ({ reason, line, detail })),
    onSuccess: () => []
  })

const Member = S.Struct({
  name: S.Literals(["AnnotationProperties", "CommandNeutralizer", "WorkflowCommand"]),
  typeOnly: S.Boolean,
  aliased: S.Boolean
})

const Declaration = S.Struct({
  members: S.NonEmptyArray(Member),
  typeOnly: S.Boolean,
  quote: S.Literals(['"', "'"]),
  semicolon: S.Boolean,
  multiline: S.Boolean
})

type Declaration = typeof Declaration.Type

const memberText = ({ name, typeOnly, aliased }: typeof Member.Type) =>
  `${typeOnly ? "type " : ""}${name}${aliased ? ` as Local${name}` : ""}`

const uniqueMembers = (declaration: Declaration) => A.dedupeWith(declaration.members, (a, b) => a.name === b.name)

const render = (declaration: Declaration) => {
  const members = A.map(uniqueMembers(declaration), memberText)
  const body = declaration.multiline ? `{\n  ${A.join(members, ",\n  ")},\n}` : `{ ${A.join(members, ", ")} }`
  return `import${declaration.typeOnly ? " type" : ""} ${body} from ${declaration.quote}@beep/github-commands${declaration.quote}${declaration.semicolon ? ";" : ""}`
}

const LEAF_IMPORT =
  /^import(?: type)? \{ (?<members>[^{}]*) \} from (?<quote>["'])(?<leaf>@beep\/github-commands\/\w+)\k<quote>;?$/

const importedMembers = (text: string) =>
  A.flatMap(Str.split(text, "\n"), (line) =>
    O.match(
      O.flatMapNullishOr(Str.match(LEAF_IMPORT)(line), (match) => match.groups),
      {
        onNone: () => [],
        onSome: ({ leaf = "", members = "" }) => A.map(Str.split(members, ", "), (member) => [leaf, member] as const)
      }
    )
  )

describe("rewriteLeafImports", () => {
  it("rewrites each root import shape the callers used", () => {
    expect(
      A.map(
        [
          'import { CommandNeutralizer } from "@beep/github-commands"',
          'import { CommandNeutralizer, WorkflowCommand } from "@beep/github-commands"',
          'import { AnnotationProperties, WorkflowCommand } from "@beep/github-commands"'
        ],
        rewritten
      )
    ).toStrictEqual([
      Result.succeed(`import { CommandNeutralizer } from "${NEUTRALIZER}"`),
      Result.succeed(
        `import { CommandNeutralizer } from "${NEUTRALIZER}"\nimport { WorkflowCommand } from "${WORKFLOW}"`
      ),
      Result.succeed(`import { AnnotationProperties, WorkflowCommand } from "${WORKFLOW}"`)
    ])
  })

  it("keeps type modifiers, aliases, quotes, semicolons and the text around the declaration", () => {
    expect(
      rewritten(
        lines(
          'import * as Effect from "effect/Effect"',
          "import type {",
          "  WorkflowCommand as Command,",
          "  CommandNeutralizer,",
          "  type AnnotationProperties,",
          "} from '@beep/github-commands';",
          "",
          "export const kept = 1"
        )
      )
    ).toStrictEqual(
      Result.succeed(
        lines(
          'import * as Effect from "effect/Effect"',
          `import type { CommandNeutralizer } from '${NEUTRALIZER}';`,
          `import type { WorkflowCommand as Command, type AnnotationProperties } from '${WORKFLOW}';`,
          "",
          "export const kept = 1"
        )
      )
    )
  })

  it("rewrites every root declaration in one text and counts them", () => {
    expect(
      rewriteLeafImports(
        lines(
          'import { WorkflowCommand } from "@beep/github-commands"',
          "const between = 1",
          'import { CommandNeutralizer } from "@beep/github-commands"'
        )
      )
    ).toStrictEqual(
      Result.succeed({
        text: lines(
          `import { WorkflowCommand } from "${WORKFLOW}"`,
          "const between = 1",
          `import { CommandNeutralizer } from "${NEUTRALIZER}"`
        ),
        declarations: 2
      })
    )
  })

  it("leaves text with no root specifier untouched, leaf imports included", () => {
    const text = `import { CommandNeutralizer } from "${NEUTRALIZER}"\nconst other = "@beep/github-commands-extra"`
    expect(rewriteLeafImports(text)).toStrictEqual(Result.succeed({ text, declarations: 0 }))
  })

  it("refuses every root reference it cannot rewrite, reporting each line", () => {
    expect(
      A.map(
        [
          'import * as GithubCommands from "@beep/github-commands"',
          'import GithubCommands from "@beep/github-commands"',
          'import "@beep/github-commands"',
          'export { CommandNeutralizer } from "@beep/github-commands"',
          'const lazy = await import("@beep/github-commands")',
          'const required = require("@beep/github-commands")',
          'const listed = ["@beep/github-commands"]'
        ],
        (text) => A.map(refusals(text), ({ reason, line }) => ({ reason, line }))
      )
    ).toStrictEqual(A.replicate([{ reason: "unsupported-form", line: 1 }], 7))
  })

  it("refuses unknown symbols, empty braces, members it cannot read and leaves already imported", () => {
    expect([
      refusals('import { Missing, CommandNeutralizer } from "@beep/github-commands"'),
      refusals('import {} from "@beep/github-commands"'),
      refusals('import { /* note */ CommandNeutralizer } from "@beep/github-commands"'),
      refusals(
        `import { WorkflowCommand } from "${WORKFLOW}"\nimport { AnnotationProperties } from "@beep/github-commands"`
      )
    ]).toStrictEqual([
      [{ reason: "unknown-symbol", line: 1, detail: "Missing" }],
      [{ reason: "empty-import", line: 1, detail: 'import {} from "@beep/github-commands"' }],
      [{ reason: "unsupported-member", line: 1, detail: "/* note */ CommandNeutralizer" }],
      [{ reason: "leaf-already-imported", line: 2, detail: WORKFLOW }]
    ])
  })

  it("reports every refusal in a text, never only the first, and returns no partial rewrite", () => {
    const result = rewriteLeafImports(
      lines(
        'import { CommandNeutralizer } from "@beep/github-commands"',
        'import * as All from "@beep/github-commands"',
        'import { Gone } from "@beep/github-commands"'
      )
    )
    expect(Result.isFailure(result)).toBe(true)
    expect(
      Result.match(result, {
        onFailure: A.map((refusal) => [S.is(LeafImportRefusal)(refusal), refusal.reason, refusal.line] as const),
        onSuccess: () => []
      })
    ).toStrictEqual([
      [true, "unsupported-form", 2],
      [true, "unknown-symbol", 3]
    ])
  })

  it.effect.prop(
    "moves every member to its leaf once, and a second run changes nothing",
    [Arbitrary.schema(Declaration)],
    ([declaration]) =>
      Effect.sync(() => {
        const first = rewriteLeafImports(render(declaration))
        const output = Result.getOrThrow(first).text
        const second = rewriteLeafImports(output)
        expect(Str.includes('@beep/github-commands"')(output) || Str.includes("@beep/github-commands'")(output)).toBe(
          false
        )
        expect(second).toStrictEqual(Result.succeed({ text: output, declarations: 0 }))
        expect(
          A.sort(
            A.map(importedMembers(output), ([leaf, member]) => `${leaf} ${member}`),
            Str.Order
          )
        ).toStrictEqual(
          A.sort(
            A.map(uniqueMembers(declaration), (member) => {
              const leaf = A.findFirst(R.toEntries(LEAF_EXPORTS), ([, names]) => A.contains(names, member.name))
              return `${O.match(leaf, { onNone: () => "", onSome: ([path]) => path })} ${memberText(member)}`
            }),
            Str.Order
          )
        )
      }),
    { arbitrary: fcRuns(200) }
  )
})
