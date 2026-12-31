import { describe, expect } from "@effect/vitest"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Command from "effect/cli/Command"
import * as TestConsole from "effect/testing/TestConsole"

import { lawsCommand } from "@beep/repo-cli/test/Laws"
import { it } from "@beep/test-runner"

import { NodeTestLayer, gitFixture, temporaryWorkingDirectory, writeProjectFile } from "./support/CommandTest.ts"

const run = Command.runWith(lawsCommand, { version: "0.0.0" })
const check = run(["conflict-markers", "--check"])
const block = "<<<<<<< HEAD\r\nours\r\n||||||| base\r\n=======\r\ntheirs\r\n>>>>>>> main"
const example = `Title\n=======\n  ~~~~diff\n~~~\n\`\`\`\n${block}\n  ~~~~~  \n`

it.layer(NodeTestLayer, { timeout: "60 seconds" })((it) => {
  describe("tracked conflict markers", { concurrent: false }, () => {
    it.effect(
      "allows headings and quoted markers in Markdown and MDX",
      Effect.fnUntraced(function* () {
        const root = yield* temporaryWorkingDirectory
        yield* writeProjectFile("guide.md", example)
        yield* writeProjectFile("guide.mdx", `\`\`\`diff\n${block}\n\`\`\``)
        yield* writeProjectFile("jsx.mdx", `<Callout>\n~~~diff\n${block}\n~~~\n</Callout>`)
        yield* writeProjectFile("divider.txt", "========")
        yield* gitFixture(root)
        yield* check
      })
    )
    it.effect(
      "reports each tracked marker with its line and fails only in check mode",
      Effect.fnUntraced(
        function* () {
          const root = yield* temporaryWorkingDirectory
          yield* writeProjectFile("guide.md", `${example + block}\nTitle\n=======\n`)
          yield* writeProjectFile("unfinished.md", "<<<<<<< HEAD\nours\n=======\ntheirs")
          yield* writeProjectFile("unfinished.mdx", "<<<<<<< HEAD\r\nours\r\n=======")
          yield* writeProjectFile("list.md", `- Example\n  ~~~diff\n  quoted\n    ~~~\n\n${block}`)
          yield* writeProjectFile("source.ts", "/**\n=======\n>>>>>>> main\n*/")
          yield* writeProjectFile(
            "wide.mdx",
            "<Box>\n~~~\n=======\n~~~\n</Box>\n<<<<<<<< HEAD\n========\n>>>>>>>> main"
          )
          yield* writeProjectFile("wide.txt", "<<<<<<<< HEAD\n|||||||| base\n========\n>>>>>>>> main")
          yield* writeProjectFile("mixed.txt", "<<<<<<<< HEAD\n========\n>>>>>>>>> main")
          yield* gitFixture(root)
          yield* writeProjectFile("untracked.txt", block)
          yield* run(["conflict-markers"])
          const lines = yield* TestConsole.logLines
          expect(lines).toContain("[conflict-markers] findings=23")
          for (const location of [
            "unfinished.md:1",
            "unfinished.md:3",
            "unfinished.mdx:1",
            "unfinished.mdx:3",
            "wide.mdx:6",
            "wide.mdx:7",
            "wide.mdx:8",
            "wide.txt:1",
            "wide.txt:2",
            "wide.txt:3",
            "wide.txt:4",
            "mixed.txt:1",
            "mixed.txt:3",
            "guide.md:13",
            "guide.md:15",
            "guide.md:16",
            "guide.md:18",
            "list.md:6",
            "list.md:8",
            "list.md:9",
            "list.md:11",
            "source.ts:2",
            "source.ts:3"
          ]) {
            expect(lines).toContain(`${location}: resolve the merge conflict and remove its markers`)
          }
          const exit = yield* Effect.exit(check)
          expect(Exit.isFailure(exit)).toBe(true)
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    )
  })
})
