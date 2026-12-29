import { NodeServices } from "@effect/platform-node"
import { describe, expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as HashSet from "effect/HashSet"
import * as Layer from "effect/Layer"
import * as Str from "effect/String"

import { parseSync } from "oxc-parser"

import type { CommentKind } from "@beep/lint-rules/comment-grammar"
import {
  CommentAttachment,
  CommentGrammarInput,
  SourceComment,
  attachmentOf,
  classifyComments,
  isBannedCommentKind,
  makeAttachmentIndex
} from "@beep/lint-rules/comment-grammar"
import { it } from "@beep/test-runner"

import { lintOxlintFixtures, lintWithRootConfig } from "./oxlint-harness.ts"

type HazardCase = {
  readonly title: string
  readonly source: ReadonlyArray<string>
  readonly kinds: ReadonlyArray<CommentKind>
  readonly filename?: string
  readonly lineEnd?: string
}

const ACCEPTED: ReadonlyArray<HazardCase> = [
  {
    title: "a block body of a function declaration",
    source: [
      "export function append(rows: Array<number>, row: number) {",
      "  // hazard: sorting by judgment time loses append order",
      "  rows.push(row)",
      "  return rows",
      "}"
    ],
    kinds: ["hazard"]
  },
  {
    title: "a function nested in another function",
    source: [
      "export const outer = () => {",
      "  const inner = () => {",
      "    // hazard: a nested body holds a warning too",
      "    return 1",
      "  }",
      "  return inner()",
      "}"
    ],
    kinds: ["hazard"]
  },
  {
    title: "a constructor, a getter and a static method",
    source: [
      "export class Ledger {",
      "  constructor() {",
      "    // hazard: the constructor runs before the fields settle",
      "  }",
      "  get size() {",
      "    // hazard: the getter is read in a hot loop",
      "    return 0",
      "  }",
      "  static make() {",
      "    // hazard: callers rely on a fresh instance",
      "    return new Ledger()",
      "  }",
      "}"
    ],
    kinds: ["hazard", "hazard", "hazard"]
  },
  {
    title: "an object method at the top level",
    source: [
      "export const handlers = {",
      "  run() {",
      "    // hazard: run is called twice on retry",
      "    return 1",
      "  }",
      "}"
    ],
    kinds: ["hazard"]
  },
  {
    title: "the inside of an expression body",
    source: [
      'import { pipe } from "effect/Function"',
      "export const order = (rows: ReadonlyArray<number>) =>",
      "  pipe(",
      "    rows,",
      "    // hazard: sorting by judgment time loses append order",
      "    (all) => all.slice()",
      "  )"
    ],
    kinds: ["hazard"]
  },
  {
    title: "the lines between an arrow and its expression body",
    source: [
      "export const order = (rows: ReadonlyArray<number>) =>",
      "  // hazard: sorting by judgment time loses append order",
      "  rows.slice()"
    ],
    kinds: ["hazard"]
  },
  {
    title: "the lines between an arrow and a parenthesized expression body",
    source: [
      "export const order = (rows: ReadonlyArray<number>) =>",
      "  // hazard: the copy keeps the caller's array intact",
      "  ((rows.slice()))"
    ],
    kinds: ["hazard"]
  },
  {
    title: "the inside of a parenthesized expression body",
    source: [
      "export const order = (rows: ReadonlyArray<number>) => (",
      "  // hazard: the copy keeps the caller's array intact",
      "  rows.slice()",
      ")"
    ],
    kinds: ["hazard"]
  },
  {
    title: "an arrow whose expression body is another arrow",
    source: [
      "export const add = (a: number) =>",
      "  // hazard: the inner closure captures a",
      "  (b: number) => a + b"
    ],
    kinds: ["hazard"]
  },
  {
    title: "a body whose strings and regular expressions hold braces and slashes",
    source: [
      "export function scan(text: string) {",
      '  const close = "}"',
      "  const pattern = /\\/\\/ }/",
      "  // hazard: the pattern must stay anchored to the closing brace",
      "  return pattern.test(text) || close === text",
      "}"
    ],
    kinds: ["hazard"]
  },
  {
    title: "a function in a default parameter",
    source: [
      "export function retry(",
      "  run = () => {",
      "    // hazard: the default is rebuilt on every call",
      "    return 1",
      "  }",
      ") {",
      "  return run()",
      "}"
    ],
    kinds: ["hazard"]
  },
  {
    title: "a class body declared inside a function body",
    source: [
      "export function build() {",
      "  class Local {",
      "    // hazard: the class is rebuilt on every call",
      "    value = 1",
      "  }",
      "  return new Local()",
      "}"
    ],
    kinds: ["hazard"]
  },
  {
    title: "an async generator function expression",
    source: [
      "export const stream = async function* () {",
      "  // hazard: the generator is consumed once",
      "  yield 1",
      "}"
    ],
    kinds: ["hazard"]
  },
  {
    title: "a component body in TSX",
    source: [
      "export const View = () => {",
      "  // hazard: the key keeps rows stable across renders",
      "  return <ul>{[1].map((n) => <li key={n}>{n}</li>)}</ul>",
      "}"
    ],
    kinds: ["hazard"],
    filename: "fixture.tsx"
  },
  {
    title: "the lines before the closing parenthesis of an expression body",
    source: [
      "export const order = (rows: ReadonlyArray<number>) => (",
      "  rows.slice()",
      "  // hazard: the copy keeps the caller's array intact",
      ")",
      "export const options = () => ({ retries: 1 }",
      "  // hazard: callers mutate the options they receive",
      ")",
      "export const last = () => ((1,",
      "  2",
      "  // hazard: the sequence returns its last operand",
      "))"
    ],
    kinds: ["hazard", "hazard", "hazard"]
  },
  {
    title: "a JSX body before its closing parenthesis",
    source: ["export const View = () => (", "  <ul />", "  // hazard: the list renders empty until data arrives", ")"],
    kinds: ["hazard"],
    filename: "fixture.tsx"
  },
  {
    title: "a bare block and a static block that a function body encloses",
    source: [
      "export function build() {",
      "  {",
      "    // hazard: the block scopes the cache to one call",
      "  }",
      "  class Local {",
      "    static {",
      "      // hazard: the static block runs once per call of build",
      "    }",
      "  }",
      "  return Local",
      "}"
    ],
    kinds: ["hazard", "hazard"]
  },
  {
    title: "a body whose lines end in carriage returns",
    source: ["export function f() {", "  // hazard: the cache is shared", "  return 1", "}"],
    kinds: ["hazard"],
    lineEnd: "\r"
  },
  {
    title: "a body whose lines end in carriage returns and line feeds",
    source: ["export function f() {", "  // hazard: the cache is shared", "  return 1", "}"],
    kinds: ["hazard"],
    lineEnd: "\r\n"
  },
  {
    title: "a body that also holds a decision pointer and a directive",
    source: [
      "export function parse(input: string) {",
      "  // decision: comment-law-scope",
      "  // hazard: the order of these checks is the precedence order",
      "  // @ts-expect-error the fixture passes a string where a number is expected",
      "  const value: number = input",
      "  return value",
      "}"
    ],
    kinds: ["decision-pointer", "hazard", "directive"]
  },
  {
    title: "a warning that names a directive and does not act as one",
    source: [
      "export function f() {",
      "  // hazard: oxlint-disable-next-line beep/no-comments would hide the next note",
      "  // a prose note",
      "  return 1",
      "}"
    ],
    kinds: ["hazard", "prose"]
  }
]

const MISPLACED: ReadonlyArray<HazardCase> = [
  {
    title: "the top of a module",
    source: ["// hazard: at the top of a module there is no body", "export const a = 1"],
    kinds: ["bad-hazard"]
  },
  {
    title: "the top level above a function",
    source: [
      "export const first = 0",
      "// hazard: above the function is not inside it",
      "export function f() {",
      "  return 1",
      "}"
    ],
    kinds: ["bad-hazard"]
  },
  {
    title: "the top level after a function closes",
    source: ["export function f() {", "  return 1", "}", "// hazard: after the body closes", "export const b = 2"],
    kinds: ["bad-hazard"]
  },
  {
    title: "a parameter list",
    source: [
      "export function f(",
      "  // hazard: a parameter list is not the body",
      "  a: number",
      ") {",
      "  return a",
      "}"
    ],
    kinds: ["bad-hazard"]
  },
  {
    title: "a return type before the arrow",
    source: ["export const f = (): {", "  // hazard: a return type is not the body", "  a: number", "} => ({ a: 1 })"],
    kinds: ["bad-hazard"]
  },
  {
    title: "the lines between an arrow and a block body",
    source: [
      "export const f = () =>",
      "  // hazard: before the brace is not inside the block",
      "  {",
      "    return 1",
      "  }"
    ],
    kinds: ["bad-hazard"]
  },
  {
    title: "a class body at the top level",
    source: ["export class Ledger {", "  // hazard: a class body is not a function body", "  value = 1", "}"],
    kinds: ["bad-hazard"]
  },
  {
    title: "a class static block",
    source: [
      "export class Registry {",
      "  static ready = false",
      "  static {",
      "    // hazard: a static block is not a function body",
      "    Registry.ready = true",
      "  }",
      "}"
    ],
    kinds: ["bad-hazard"]
  },
  {
    title: "a namespace body",
    source: [
      "export namespace Rules {",
      "  // hazard: a namespace body is not a function body",
      "  export const a = 1",
      "}"
    ],
    kinds: ["bad-hazard"]
  },
  {
    title: "a top-level branch, loop and bare block",
    source: [
      "if (Math.random() > 2) {",
      "  // hazard: a branch at the top level is not a function body",
      "}",
      "for (const a of [1]) {",
      "  // hazard: nor is a loop",
      "  void a",
      "}",
      "{",
      "  // hazard: nor is a bare block",
      "}",
      "export const a = 1"
    ],
    kinds: ["bad-hazard", "bad-hazard", "bad-hazard"]
  },
  {
    title: "a top-level call and object literal",
    source: [
      "export const config = Object.freeze({",
      "  // hazard: an object literal at the top level is not a function body",
      "  a: 1",
      "})"
    ],
    kinds: ["bad-hazard"]
  },
  {
    title: "code before it on its line",
    source: [
      "export function f() {",
      "  const a = 1 // hazard: a trailing warning is not alone on its line",
      "  /* a note */ // hazard: nor is one after a block comment",
      "  return a",
      "}"
    ],
    kinds: ["bad-hazard", "prose", "bad-hazard"]
  },
  {
    title: "code before it on a line that ends in a carriage return",
    source: [
      "export function f() {",
      "  const a = 1 // hazard: a trailing warning is not alone on its line",
      "  return a",
      "}"
    ],
    kinds: ["bad-hazard"],
    lineEnd: "\r"
  },
  {
    title: "a leading licence run",
    source: [
      "// SPDX-License-Identifier: MIT",
      "// hazard: a warning beside a licence header",
      "/* Copyright 2026 Example */",
      "// Warning: another beside a licence header",
      "export const a = 1"
    ],
    kinds: ["license", "bad-hazard", "license", "bad-hazard"]
  },
  {
    title: "the lines after an arrow ends",
    source: [
      "export const handlers = [",
      "  () => (",
      "    1",
      "  )",
      "  // hazard: past the arrow's closing parenthesis",
      "]"
    ],
    kinds: ["bad-hazard"]
  }
]

const MALFORMED: ReadonlyArray<HazardCase> = [
  {
    title: "a block comment",
    source: [
      "export function f() {",
      "  /* hazard: a block comment is not the line form */",
      "  /*",
      "   * hazard: nor is a block over several lines",
      "   */",
      "  return 1",
      "}"
    ],
    kinds: ["bad-hazard", "bad-hazard"]
  },
  {
    title: "another case",
    source: [
      "export function f() {",
      "  // Hazard: spelt with a capital",
      "  // HAZARD: spelt in capitals",
      "  return 1",
      "}"
    ],
    kinds: ["bad-hazard", "bad-hazard"]
  },
  {
    title: "other spacing",
    source: [
      "export function f() {",
      "  // hazard:no blank after the colon",
      "  // hazard:  two blanks after the colon",
      "  // hazard:\ta tab after the colon",
      "  //hazard: no blank after the slashes",
      "  //  hazard: two blanks after the slashes",
      "  // hazard : a blank before the colon",
      "  return 1",
      "}"
    ],
    kinds: A.replicate("bad-hazard", 6)
  },
  {
    title: "a blank warning",
    source: [
      "export function f() {",
      "  // hazard:",
      "  // hazard: ",
      "  // hazard:    ",
      "  // hazard",
      "  return 1",
      "}"
    ],
    kinds: ["bad-hazard", "bad-hazard", "bad-hazard", "bad-hazard"]
  },
  {
    title: "another separator or warning word",
    source: [
      "export function f() {",
      "  // hazard - a dash is not the colon",
      "  // hazard! an exclamation is not the colon",
      "  // Warning: another word for it",
      "  // gotcha: another word for it",
      "  // Gotchas: another word for it",
      "  // caution: another word for it",
      "  // danger - another word for it",
      "  // Beware: another word for it",
      "  // careful! another word for it",
      "  // Warning, a comma after the word",
      "  // Hazard? a question mark after the word",
      "  // Careful; a semicolon after the word",
      "  // Caution (a parenthesis after the word)",
      "  // careful.",
      "  return 1",
      "}"
    ],
    kinds: A.replicate("bad-hazard", 14)
  }
]

const NEIGHBOURS: ReadonlyArray<HazardCase> = [
  {
    title: "ordinary prose in a function body",
    source: [
      "export function f() {",
      "  // sorts rows by append order",
      "  // hazardous input is filtered first",
      "  // Hazard ratio is computed below",
      "  // hazards: the plural is prose",
      "  // warning-free path for cached rows",
      "  // warning.ts holds the message table",
      "  return 1",
      "}"
    ],
    kinds: A.replicate("prose", 6)
  },
  {
    title: "a continuation line after a warning",
    source: [
      "export function f() {",
      "  // hazard: sorting by judgment time loses append order",
      "  //   because judgments can arrive late",
      "  return 1",
      "}"
    ],
    kinds: ["hazard", "prose"]
  },
  {
    title: "JSDoc in a function body",
    source: [
      "export function f() {",
      "  /** hazard: JSDoc is not the line form */",
      "  const a = 1",
      "  return a",
      "}"
    ],
    kinds: ["jsdoc-local"]
  },
  {
    title: "JSDoc on an export",
    source: ["/** Warning: an export documents its risks in Gotchas. */", "export const a = 1"],
    kinds: ["jsdoc-export"]
  },
  {
    title: "strings and templates that look like warnings",
    source: [
      'export const line = "// hazard: in a string"',
      "export const block = `/* hazard: in a template */`",
      "export function f() {",
      '  return "// Hazard: in a string inside a body"',
      "}"
    ],
    kinds: []
  },
  {
    title: "directives that give a warning as their reason",
    source: [
      "export function f() {",
      "  // oxlint-disable-next-line no-console -- hazard: the fixture prints",
      "  console.log(1)",
      "  // @ts-expect-error hazard: the fixture is untyped",
      '  const a: number = "a"',
      "  return a",
      "}"
    ],
    kinds: ["directive", "directive"]
  },
  {
    title: "a directive that disables the law with a warning as its reason",
    source: [
      "export function f() {",
      "  return 1",
      "}",
      "// oxlint-disable-next-line beep/no-comments -- hazard: hide it"
    ],
    kinds: ["law-disable"]
  },
  {
    title: "decision pointers in and out of a body",
    source: [
      "// decision: comment-law-scope",
      "export function f() {",
      "  // decision: comment-law-scope",
      "  return 1",
      "}"
    ],
    kinds: ["decision-pointer", "decision-pointer"]
  }
]

const GROUPS = [
  { name: "accepts a hazard in", cases: ACCEPTED },
  { name: "refuses a hazard in", cases: MISPLACED },
  { name: "refuses a hazard written as", cases: MALFORMED },
  { name: "keeps the other kinds of", cases: NEIGHBOURS }
] as const

const ALL_CASES = A.flatMap(GROUPS, ({ cases }) => cases)

const sourceOf = (hazardCase: HazardCase): string => A.join(hazardCase.source, hazardCase.lineEnd ?? "\n")

const parse = (source: string, file: string, preserveParens = true) => {
  const parsed = parseSync(file, source, { sourceType: "module", preserveParens })
  const comments = A.map(parsed.comments, (comment) =>
    SourceComment.make({ type: comment.type, value: comment.value, start: comment.start, end: comment.end })
  )
  return { program: parsed.program, comments }
}

const classify = (hazardCase: HazardCase, preserveParens = true) => {
  const source = sourceOf(hazardCase)
  const { program, comments } = parse(source, hazardCase.filename ?? "fixture.ts", preserveParens)
  return classifyComments(CommentGrammarInput.make({ source, program, comments }))
}

const lineOf = (source: string, offset: number): number =>
  A.length(Str.split(Str.slice(0, offset)(source), /\r\n|[\n\r\u2028\u2029]/))

const reportedLines = (hazardCase: HazardCase): ReadonlyArray<number> => {
  const source = sourceOf(hazardCase)
  return A.flatMap(classify(hazardCase), (comment) =>
    !isBannedCommentKind(comment.kind)
      ? A.empty<number>()
      : [comment.kind === "law-disable" ? 1 : lineOf(source, comment.start)]
  )
}

class HazardRuns extends Context.Service<
  HazardRuns,
  { readonly findings: Effect.Success<ReturnType<typeof lintOxlintFixtures>> }
>()("@beep/lint-rules/test/hazard-comments.test/HazardRuns") {
  static readonly layer = Layer.effect(
    HazardRuns,
    Effect.map(
      lintOxlintFixtures(
        A.map(ALL_CASES, (hazardCase) => ({
          id: hazardCase.title,
          rule: "no-comments" as const,
          source: sourceOf(hazardCase),
          filename: hazardCase.filename
        }))
      ),
      (findings) => ({ findings })
    )
  ).pipe(Layer.provide(NodeServices.layer))
}

describe("hazard warnings in the comment grammar", () => {
  it("gives every fixture a title of its own", () => {
    expect(HashSet.size(HashSet.fromIterable(A.map(ALL_CASES, ({ title }) => title)))).toBe(A.length(ALL_CASES))
  })

  for (const group of GROUPS)
    describe(group.name, () => {
      for (const hazardCase of group.cases)
        it(hazardCase.title, () => {
          expect(A.map(classify(hazardCase), ({ kind }) => kind)).toEqual(hazardCase.kinds)
        })
    })

  describe("keeps every kind when the parser drops parentheses as oxlint does", () => {
    for (const hazardCase of ALL_CASES)
      it(hazardCase.title, () => {
        expect(A.map(classify(hazardCase, false), ({ kind }) => kind)).toEqual(hazardCase.kinds)
      })
  })

  it("records the body of every function that has one, in walk order", () => {
    const source = A.join(
      [
        "export function f() {}",
        "export const g = (a: number) => a",
        "export const h = function () {}",
        "declare function d(): void",
        "export abstract class K {",
        "  abstract m(): void",
        "  n(): void",
        "  n() {}",
        "}"
      ],
      "\n"
    )
    const spans = attachmentOf(parse(source, "fixture.ts").program).functionBodies
    expect(A.map(spans, (span) => [Str.slice(span.start, span.end)(source), span.block])).toEqual([
      ["{}", true],
      ["a", false],
      ["{}", true],
      ["{}", true]
    ])
    expect(A.map(spans, (span) => Str.slice(span.functionStart, span.functionStart + 3)(source))).toEqual([
      "fun",
      "(a:",
      "fun",
      "() "
    ])
  })

  it("keeps an earlier index result when the walk goes on", () => {
    const index = makeAttachmentIndex({ type: "Program", start: 0, end: 20 })
    const arrow = {
      type: "ArrowFunctionExpression",
      start: 0,
      end: 10,
      body: { type: "Identifier", start: 6, end: 10 }
    }
    index.enter(arrow)
    index.exit(arrow)
    const first = index.result()
    const block = { type: "BlockStatement", start: 17, end: 20 }
    const expression = { type: "FunctionExpression", start: 11, end: 20, body: block }
    index.enter(expression)
    expect(A.length(first.functionBodies)).toBe(1)
    expect(A.map(index.result().functionBodies, ({ block }) => block)).toEqual([false, true])
  })

  it("places a hazard by the supplied function bodies instead of walking the program", () => {
    const source = "export function f() {\n  // hazard: the cache is shared\n  return 1\n}\n"
    const { program, comments } = parse(source, "fixture.ts")
    const kindWith = (attachment: CommentAttachment) =>
      A.map(classifyComments(CommentGrammarInput.make({ source, program, comments, attachment })), ({ kind }) => kind)
    const empty = CommentAttachment.make({
      publicStarts: HashSet.empty(),
      memberStarts: HashMap.empty(),
      functionBodies: []
    })
    expect(kindWith(empty)).toEqual(["bad-hazard"])
    expect(kindWith(attachmentOf(program))).toEqual(["hazard"])
  })
})

describe("hazard warnings under oxlint", () => {
  it.layer(HazardRuns.layer, { timeout: "60 seconds" })((it) => {
    for (const hazardCase of ALL_CASES)
      it.effect(`reports what the grammar bans in ${hazardCase.title}`, () =>
        Effect.gen(function* () {
          const { findings } = yield* HazardRuns
          const found = yield* Effect.fromOption(HashMap.get(findings, hazardCase.title))
          expect(A.every(found, ({ ruleId }) => ruleId === "no-comments")).toBe(true)
          expect(A.map(found, ({ line }) => line)).toEqual(reportedLines(hazardCase))
        })
      )
  })

  it.layer(NodeServices.layer, { timeout: "60 seconds" })((it) =>
    it.effect("accepts a hazard in a function body and refuses one at the top level under the repository config", () =>
      Effect.gen(function* () {
        const rows = yield* lintWithRootConfig([
          ["pkg/src/accepted.ts", "export function f() {\n  // hazard: the cache is shared\n  return 1\n}"],
          ["pkg/src/refused.ts", "// hazard: a module has no body\nexport const x = 1"],
          ["pkg/test/refused.test.ts", "export function f() {\n  // Hazard: spelt with a capital\n  return 1\n}"]
        ])
        expect(rows).toEqual([
          "pkg/src/refused.ts:1 beep(no-comments) error",
          "pkg/test/refused.test.ts:2 beep(no-comments) error"
        ])
      })
    )
  )
})
