import * as NodeURL from "node:url"

import { NodeServices } from "@effect/platform-node"
import { describe, expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as O from "effect/Option"
import * as Path from "effect/Path"
import * as P from "effect/Predicate"
import * as Str from "effect/String"

import { Visitor, parseSync } from "oxc-parser"

import plugin from "@beep/lint-rules/oxlint"
import { it } from "@beep/test-runner"

import { validateLinterProcess } from "./codec.ts"
import { OXLINT_SOURCES } from "./oxlint-sources.ts"

type RuleName = keyof typeof plugin.rules
type SourceText = (node: { readonly value?: string; readonly start?: number; readonly end?: number }) => string

const oppositeExtension = (filename: string) =>
  Str.endsWith("tsx")(filename) ? Str.slice(0, -1)(filename) : `${filename}x`

const sliceFileCases: ReadonlyArray<{ readonly layers: ReadonlyArray<string>; readonly files: ReadonlyArray<string> }> =
  [
    {
      layers: ["contract", "domain"],
      files: [
        "values/Example.id.ts",
        "Example.rejection.ts",
        "commands/Example.command.ts",
        "Example.external.ts",
        "Example.port.ts"
      ]
    },
    { layers: ["contract", "domain", "web"], files: ["values/Example.value.ts", "Example.rules.ts"] },
    { layers: ["contract", "domain", "local"], files: ["Example.schema.ts"] },
    { layers: ["contract"], files: ["Example.read.ts", "Example.payload.ts", "Example.contract.ts"] },
    { layers: ["contract", "web"], files: ["Example.catalog.ts"] },
    {
      layers: ["domain"],
      files: [
        "events/Example.event.ts",
        "Example.transition.ts",
        "Example.union.ts",
        "Example.sealed.ts",
        "Example.aggregate.ts",
        "Example.decision.ts",
        "Example.reference.ts",
        "Example.context.ts",
        "Example.model.ts",
        "Example.middleware.ts",
        "Example.api.ts",
        "Example.view.ts",
        "Example.query.ts",
        "Example.stream.ts",
        "Example.projection.ts",
        "Example.policy.ts",
        "Example.saga.ts",
        "Example.rewrite.ts",
        "Example.compaction.ts",
        "Example.ports.ts",
        "Example.handler.ts",
        "Example.handlers.ts",
        "Example.memory.ts"
      ]
    },
    { layers: ["domain", "web"], files: ["Example.state.ts"] },
    {
      layers: ["host"],
      files: [
        "Example.adapter.ts",
        "Example.http.ts",
        "Example.test-layer.ts",
        "Example.host.ts",
        "Example.cron.ts",
        "Example.singleton.ts",
        "Example.cli.ts",
        "Example.toolkit.ts",
        "Example.mcp.ts",
        "Example.route.ts",
        "Example.config.ts",
        "Example.table.ts",
        "Example.relations.ts"
      ]
    },
    {
      layers: ["web"],
      files: [
        "Example.screen.tsx",
        "Example.atoms.ts",
        "Example.runtime.ts",
        "Example.form.ts",
        "Example.data.ts",
        "Example.component.tsx",
        "Example.hook.ts"
      ]
    },
    {
      layers: [],
      files: [
        "Example.service.ts",
        "Example.errors.ts",
        "Example.layer.ts",
        "Example.stack.ts",
        "Example.vocab.ts",
        "Example.check.ts",
        "Example.task.ts",
        "Example.fixture.ts"
      ]
    },
    { layers: ["host", "web", "local"], files: ["bin.main.ts"] },
    { layers: ["domain", "host"], files: ["Example.metrics.ts"] },
    { layers: ["web", "local"], files: ["Example.browser.ts"] }
  ]

const identifier = (name: string) => ({ name, type: "Identifier" })
const literal = (value: string) => ({
  range: [0, value.length + 2],
  type: "Literal",
  value
})
const member = (object: unknown, property: string) => ({
  computed: false,
  object,
  optional: false,
  property: identifier(property),
  type: "MemberExpression"
})
const namespaceImport = (source: string, local: string) =>
  ({
    importKind: "value",
    source: literal(source),
    specifiers: [{ local: identifier(local), type: "ImportNamespaceSpecifier" }],
    type: "ImportDeclaration"
  }) as never

const singleQuoted: SourceText = (node) => `'${node.value ?? ""}'`

const scopeWhere = (definition: string | undefined, upper: unknown = null) => ({
  set: { get: () => (P.isUndefined(definition) ? undefined : { defs: [{ type: definition }] }) },
  upper
})
const importingModule = scopeWhere("ImportBinding")

const createRule = (
  name: RuleName,
  filename: string,
  reports: Array<unknown>,
  getText: SourceText = singleQuoted,
  scope: unknown = importingModule,
  commentSource: object = {}
) => {
  const rule = plugin.rules[name]
  if (P.isUndefined(rule) || !("create" in rule)) {
    throw new Error(`Expected ${name} to expose create`)
  }
  return rule.create({
    cwd: "/repo",
    filename,
    report: (finding: unknown) => {
      reports.push(finding)
    },
    sourceCode: { getScope: () => scope, getText, ...commentSource }
  } as never)
}

const createOnceRule = (name: RuleName, filename: string, reports: Array<unknown>) => {
  const rule = plugin.rules[name]
  if (P.isUndefined(rule) || !("createOnce" in rule) || P.isUndefined(rule.createOnce)) {
    throw new Error(`Expected ${name} to expose createOnce`)
  }
  const visitors = rule.createOnce({
    cwd: "/repo",
    filename,
    report: (finding: unknown) => {
      reports.push(finding)
    }
  } as never)
  visitors.before?.()
  return visitors
}

const call = (callee: unknown, args: ReadonlyArray<unknown> = []) =>
  ({ arguments: args, callee, type: "CallExpression" }) as never
const computedMember = (object: unknown, property: string) => ({
  computed: true,
  object,
  optional: false,
  property: literal(property),
  type: "MemberExpression"
})
const params = (...names: ReadonlyArray<string>) =>
  ({
    params: [{ type: "ObjectPattern", properties: [] }, ...A.map(names, identifier)],
    type: "FunctionDeclaration"
  }) as never
const declarator = (id: unknown) => ({ id, type: "VariableDeclarator" }) as never
const namedImports = (source: string, ...names: ReadonlyArray<readonly [imported: string, local: string]>) =>
  ({
    importKind: "value",
    source: literal(source),
    specifiers: A.map(names, ([imported, local]) => ({
      imported: identifier(imported),
      importKind: "value",
      local: identifier(local),
      type: "ImportSpecifier"
    })),
    type: "ImportDeclaration"
  }) as never
const statement = { parent: null, type: "ExpressionStatement" }
const callInside = (callee: unknown, registration: unknown, callback = "ArrowFunctionExpression") =>
  ({ arguments: [], callee, parent: { parent: registration, type: callback }, type: "CallExpression" }) as never
const registeredBy = (callee: unknown) => ({ arguments: [], callee, parent: statement, type: "CallExpression" })
const manualRuntimeReports = (
  filename: string,
  imports: ReadonlyArray<never>,
  calls: ReadonlyArray<never>,
  scope: unknown = importingModule
) => {
  const reports: Array<unknown> = []
  const rule = createRule("no-manual-effect-runtime-in-tests", filename, reports, singleQuoted, scope)
  A.forEach(imports, (node) => rule.ImportDeclaration?.(node))
  A.forEach(calls, (node) => rule.CallExpression?.(node))
  return reports
}
const processExit = () => call(member(identifier("process"), "exit"))

describe("oxlint rules in process", () => {
  it("pairs each manual scope with its own release or guarded close", () => {
    const ast = parseSync(
      "fixture.ts",
      'import * as S from "effect/Scope";import * as E from "effect/Effect"; import * as F from "effect/Function"'
    ).program
    const id = identifier("s")
    const imports = A.flatMap(ast.body, (parent) =>
      parent.type === "ImportDeclaration" ? A.map(parent.specifiers, (node) => ({ node, parent })) : []
    )
    const outer = {
      upper: null,
      set: {
        get: (name: string) =>
          name === "s"
            ? { identifiers: [id] }
            : A.findFirst(imports, ({ node }) => node.local.name === name).pipe(
                O.map((def) => ({ defs: [def] })),
                O.getOrUndefined
              )
      }
    }
    const call = (module: string, name: string, args: ReadonlyArray<unknown> = []) => ({
      ...registeredBy(member(identifier(module), name)),
      arguments: args,
      parent: ast
    })
    const check = (owner: object, arg: object = id, guard = "onExit", wrapper = "") => {
      const reports: Array<unknown> = []
      const rule = createRule("no-unguarded-scope", "fixture.ts", reports, singleQuoted, scopeWhere(undefined, outer), {
        ast
      })
      const make = { ...call("S", "make"), parent: owner }
      const step = call("E", "tap")
      const callee = member(make, "pipe")
      const method = { ...registeredBy(callee), arguments: [step], parent: owner }
      Object.assign(callee, { parent: method })
      const direct = { ...call("F", "pipe", [make, step]), parent: owner }
      const input = wrapper === "method" ? method : wrapper === "direct" ? direct : make
      if (input !== make) Object.assign(make, { parent: input === method ? callee : direct })
      if ("arguments" in owner)
        Object.assign(owner, { arguments: [input, ...A.drop((owner as ReturnType<typeof call>).arguments, 1)] })
      const close = call("S", "close", [arg])
      Object.assign(close, { parent: call("E", guard, [close]) })
      rule.CallExpression?.(make as never)
      rule.CallExpression?.(close as never)
      rule["Program:exit"]?.(ast as never)
      return reports.length
    }
    const bound = { type: "YieldExpression", parent: { type: "VariableDeclarator", id } }
    expect(check(bound)).toBe(0)
    expect(check(bound, id, "map")).toBe(1)
    expect(check(bound, identifier("missing"))).toBe(1)
    expect(check(bound, literal("invalid"))).toBe(1)
    expect(check(ast)).toBe(1)
    const release = { type: "ArrowFunctionExpression", params: [id] }
    expect(check(call("E", "acquireRelease", [null, member(identifier("S"), "close")]))).toBe(0)
    expect(check(call("E", "acquireRelease", [null]))).toBe(1)
    expect(check(call("E", "acquireRelease", [null, release]))).toBe(0)
    expect(check(call("E", "acquireRelease", [null, call("E", "fnUntraced", [release])]), id, "onExit", "method")).toBe(
      0
    )
    expect(
      check(
        call("E", "acquireRelease", [null, { ...registeredBy(call("E", "fn")), arguments: [release] }]),
        id,
        "onExit",
        "direct"
      )
    ).toBe(0)
    expect(check(call("E", "acquireRelease", [null, call("other", "fn", [release])]))).toBe(1)
    expect(check({ ...member(id, "other"), computed: true })).toBe(1)
    expect(check({ ...member(id, "pipe"), parent: ast })).toBe(1)
    expect(check(call("E", "acquireUseRelease", [null, null, { ...release, type: "FunctionExpression" }]))).toBe(0)
    expect(check(call("E", "acquireRelease", [null, identifier("unknown")]))).toBe(1)
    expect(check(call("E", "map", [null, release]))).toBe(1)
    expect(
      createRule("no-unguarded-scope", "fixture.ts", [], singleQuoted, outer, {
        ast: parseSync("fixture.ts", "").program
      })
    ).toEqual({})
  })

  it("ignores writes, shadowed imports and unrelated calls when counting record keys", () => {
    const reports: Array<unknown> = []
    const ast = parseSync("fixture.ts", 'import * as R from "effect/Record"').program
    const [parent] = ast.body
    if (parent?.type !== "ImportDeclaration") throw new Error("Expected the record import")
    const binding = { defs: [{ node: parent.specifiers[0], parent }] }
    const outer = { upper: null, set: { get: (name: string) => (name === "R" ? binding : undefined) } }
    const rule = createRule("no-record-key-count", "fixture.ts", reports, singleQuoted, scopeWhere(undefined, outer), {
      ast
    })
    if (rule.MemberExpression === undefined) throw new Error("Expected the record member visitor")
    const keys = { ...registeredBy(member(identifier("R"), "keys")), arguments: [identifier("row")] }
    const count = member(keys, "length")
    const assignment = { type: "AssignmentExpression", left: count }
    rule.MemberExpression(Object.assign(count, { parent: assignment }) as never)
    rule.MemberExpression({ ...count, parent: { type: "UnaryExpression", operator: "delete" } } as never)
    rule.MemberExpression({ ...count, parent: { type: "UpdateExpression" } } as never)
    rule.MemberExpression({
      ...count,
      object: { ...keys, callee: member(identifier("other"), "keys") },
      parent: statement
    } as never)
    rule.CallExpression?.(registeredBy(identifier("unrelated")) as never)
    const shadow = createRule(
      "no-record-key-count",
      "fixture.ts",
      reports,
      singleQuoted,
      scopeWhere("Parameter", outer),
      { ast }
    )
    shadow.MemberExpression?.({ ...count, parent: statement } as never)
    const unrelated = createRule("no-record-key-count", "fixture.ts", reports, singleQuoted, outer, {
      ast: { body: [] }
    })
    expect(unrelated.MemberExpression).toBeUndefined()
    expect(reports).toHaveLength(0)
    rule.MemberExpression({ ...count, parent: statement } as never)
    expect(reports).toHaveLength(1)
  })

  it("distinguishes coercion from explicit rendering and tagged template arguments", () => {
    const cases = OXLINT_SOURCES["no-cause-coercion"]
    for (const { source, count } of [...cases.invalid, ...cases.valid]) {
      const { program } = parseSync("fixture.ts", source)
      const reports: Array<unknown> = []
      const tagged: Array<unknown> = []
      const rule = createRule("no-cause-coercion", "fixture.ts", reports, singleQuoted, importingModule, {
        isGlobalReference: () =>
          !A.some(
            program.body,
            (node) =>
              node.type === "FunctionDeclaration" &&
              A.some(
                node.params,
                (param) => param.type === "Identifier" && (param.name === "String" || param.name === "globalThis")
              )
          )
      })
      new Visitor({
        CallExpression: (node) => rule.CallExpression?.(node as never),
        TaggedTemplateExpression: (node) => {
          tagged.push(node.quasi)
        },
        TemplateLiteral: (node) => {
          const parent = A.contains(tagged, node)
            ? {
                type: "TaggedTemplateExpression",
                get quasi(): unknown {
                  return template
                }
              }
            : statement
          const template = { ...node, parent }
          rule.TemplateLiteral?.(template as never)
        }
      }).visit(program)
      expect(reports, source).toHaveLength(count)
    }
  })

  it("checks metric labels, imported logger layers, cause squashing, record counts and string defects", () => {
    for (const name of [
      "metric-placement",
      "no-dropped-tracer",
      "no-cause-squash",
      "no-record-key-count",
      "no-string-defect"
    ] as const) {
      const cases = OXLINT_SOURCES[name]
      const boundaries =
        name === "no-dropped-tracer"
          ? [
              {
                filename: "apps/practice-kg-mcp/src/runtime/Stderr.ts",
                source:
                  'import * as L from "effect/Logger"; L.layer([shapeOnlyStderrLogger]); L.layer([shapeOnlyStderrLogger, other]); L.layer([other])',
                count: 2
              },
              {
                filename: "packages/foundation/capability/cli-kit/src/internal/cliLoggerLayer.ts",
                source:
                  'import * as L from "effect/Logger"; L.layer([spanLogger,...sinks]); L.layer([spanLogger,...other]); L.layer([spanLogger,other]); L.layer([spanLogger,...other.sinks])',
                count: 3
              }
            ]
          : name === "metric-placement"
            ? [
                {
                  filename: "packages/foundation/capability/observability/src/catalog/MetricLabels.ts",
                  source:
                    'import * as M from "effect/Metric"; M.withAttributes(metric, entries); M.CurrentMetricAttributes; M.counter("x")',
                  count: 2
                }
              ]
            : []
      for (const { source, count, filename = "fixture.ts" } of name === "metric-placement" ||
      name === "no-dropped-tracer" ||
      name === "no-cause-squash"
        ? [...cases.invalid, ...cases.valid, ...boundaries]
        : cases.invalid) {
        const { program: ast, comments } = parseSync("fixture.ts", source)
        const reports: Array<unknown> = []
        const bindings = A.flatMap(ast.body, (parent) =>
          parent.type === "ImportDeclaration" ? A.map(parent.specifiers, (node) => ({ node, parent })) : []
        )
        const variables = A.flatMap(ast.body, (parent) =>
          parent.type === "VariableDeclaration" ? A.map(parent.declarations, (node) => ({ node, parent })) : []
        )
        const parameters: Array<ReadonlyArray<string>> = []
        const scope = {
          upper: null,
          set: {
            get: (name: string) => {
              if (A.some(parameters, A.contains(name))) return { defs: [] }
              const defs = [
                ...A.filter(bindings, ({ node }) => node.local.name === name),
                ...A.filter(variables, ({ node }) =>
                  node.id.type === "Identifier"
                    ? node.id.name === name
                    : node.id.type === "ArrayPattern" &&
                      A.some(node.id.elements, (item) =>
                        item?.type === "RestElement"
                          ? item.argument.type === "Identifier" && item.argument.name === name
                          : item?.type === "Identifier" && item.name === name
                      )
                )
              ]
              return defs.length === 0 ? undefined : { defs }
            }
          }
        }
        const rule = createRule(name, filename, reports, singleQuoted, scope, {
          ast,
          getAllComments: () => A.map(comments, (c) => ({ ...c, range: [c.start, c.end] })),
          getLocFromIndex: (column: number) => ({ line: 1, column })
        })
        rule.Program?.(ast as never)
        new Visitor({
          ImportExpression: (node) => rule.ImportExpression?.(node as never),
          ExportAllDeclaration: (node) => rule.ExportAllDeclaration?.(node as never),
          FunctionDeclaration: (parent) => {
            parameters.push(A.flatMap(parent.params, (param) => (param.type === "Identifier" ? [param.name] : [])))
            for (const param of parent.params) {
              if (param.type === "ObjectPattern") rule.ObjectPattern?.({ ...param, parent } as never)
            }
          },
          "FunctionDeclaration:exit": () => {
            parameters.pop()
          },
          ExportNamedDeclaration: (node) => rule.ExportNamedDeclaration?.(node as never),
          ImportDeclaration: (node) => rule.ImportDeclaration?.(node as never),
          VariableDeclarator: (parent) => {
            if (parent.id.type === "ObjectPattern") rule.ObjectPattern?.({ ...parent.id, parent } as never)
          },
          AssignmentExpression: (parent) => {
            if (parent.left.type === "ObjectPattern") rule.ObjectPattern?.({ ...parent.left, parent } as never)
          },
          AssignmentPattern: (parent) => {
            if (parent.left.type === "ObjectPattern") rule.ObjectPattern?.({ ...parent.left, parent } as never)
          },
          MemberExpression: (node) =>
            rule.MemberExpression?.((name === "metric-placement" ? node : { ...node, parent: statement }) as never),
          CallExpression: (node) => rule.CallExpression?.(node as never)
        }).visit(ast)
        expect(reports, source).toHaveLength(count)
      }
    }
  })

  const checkProgram = (
    name:
      | "component-names"
      | "model-role-imports"
      | "model-role-exports"
      | "model-file-folder"
      | "no-exported-data-type-in-domain"
  ) => {
    const { invalid, valid } = OXLINT_SOURCES[name]
    for (const { count, filename = "", scenario, source } of [...invalid, ...valid]) {
      const reports: Array<unknown> = []
      const rule = createRule(name, `/repo/${filename}`, reports, ({ start, end }) => Str.slice(start, end)(source))
      const program = parseSync("fixture.ts", source).program
      rule.Program?.(program as never)
      if (name === "component-names") {
        new Visitor({
          FunctionDeclaration: (node) => rule.FunctionDeclaration?.(node as never),
          VariableDeclarator: (node) => rule.VariableDeclarator?.(node as never)
        }).visit(program)
      }
      expect(reports, scenario ?? filename).toHaveLength(count)
    }
  }

  it("reports statements in code and executable example fences", () => {
    const cases = OXLINT_SOURCES["no-switch"]
    for (const { source, count } of [...cases.invalid, ...cases.valid]) {
      const reports: Array<unknown> = []
      const { program, comments } = parseSync("fixture.ts", source)
      const rule = createRule("no-switch", "fixture.ts", reports, singleQuoted, importingModule, {
        getAllComments: () => A.map(comments, (c) => ({ ...c, range: [c.start, c.end] })),
        getLocFromIndex: (column: number) => ({ line: 1, column })
      })
      rule.Program?.(program as never)
      new Visitor({
        SwitchStatement(node) {
          rule.SwitchStatement?.(node as never)
        }
      }).visit(program)
      expect(reports).toHaveLength(count)
      if (count === 1 && Str.startsWith(source, "/**")) {
        expect(reports[0]).toMatchObject({ loc: { start: { column: O.getOrThrow(Str.indexOf(source, "switch")) } } })
      }
    }
  })
  it("checks UI component and screen names and local props", () => checkProgram("component-names"))
  it("limits unchecked construction to the decode property of a schema call", () => {
    const program = { type: "Program" }
    const property = (name: string, parent: object) => ({ type: "Property", key: identifier(name), parent })
    const check = (callee: object, source: string, direction = "decode", position = 0) => {
      const reports: Array<unknown> = []
      const ast = parseSync("fixture.ts", `import * as S from "${source}"`).program
      const [parent] = ast.body
      if (parent?.type !== "ImportDeclaration") throw new Error("Expected a schema namespace")
      const binding = { defs: [{ node: parent.specifiers[0], parent }] }
      const outer = { upper: null, set: { get: (name: string) => (name === "S" ? binding : undefined) } }
      const scope = scopeWhere(undefined, outer)
      const rule = createRule("no-unchecked-construction", "fixture.ts", reports, singleQuoted, scope)
      const invocation = { type: "CallExpression", callee, parent: program }
      const argument = { type: "TSSatisfiesExpression", parent: invocation }
      const options = { type: "ObjectExpression", parent: { type: "TSAsExpression", parent: argument } }
      Object.assign(invocation, { arguments: { [position]: argument } })
      const option = property(direction, options)
      const value = { type: "ObjectExpression", parent: option }
      Object.assign(option, { value })
      rule.Property?.(property("disableChecks", value) as never)
      const computed = (key: object) =>
        rule.Property?.({ ...property("disableChecks", value), key, computed: true } as never)
      computed(identifier("disableChecks"))
      computed(literal("other"))
      computed({ type: "TemplateLiteral", expressions: [], quasis: [{ value: { cooked: "other" } }] })
      computed({ type: "TemplateLiteral", expressions: [schema], quasis: [] })
      return reports
    }
    const schema = identifier("S")
    const decode = member(schema, "decode")
    expect(check(decode, "effect/Schema")).toHaveLength(0)
    expect(check(member(schema, "decodeTo"), "effect/Schema", "decode", 1)).toHaveLength(0)
    expect(check(member(schema, "decodeTo"), "effect/Schema")).toHaveLength(1)
    expect(check(decode, "effect/Schema", "decode", 1)).toHaveLength(1)
    expect(check(member(schema, "isTransformation"), "effect/SchemaTransformation")).toHaveLength(1)
    expect(check(member(schema, "transform"), "effect/SchemaTransformation")).toHaveLength(0)
    expect(check(decode, "effect/Schema", "encode")).toHaveLength(1)
    expect(check(decode, "./local")).toHaveLength(1)
    expect(check(member(identifier("other"), "decode"), "effect/Schema")).toHaveLength(1)
    expect(check(identifier("decode"), "effect/Schema")).toHaveLength(1)
  })

  it("checks literal utilities in class expressions and templates including reused class maps", () => {
    const attr = { type: "JSXAttribute", name: { type: "JSXIdentifier", name: "className" } }
    const classes = { type: "Property", key: identifier("variants") }
    const variable = { type: "VariableDeclarator", id: identifier("faces") }
    const reference = { ...identifier("faces"), parent: attr }
    const reports: Array<unknown> = []
    const check = (container: object, source: string, filename = "apps/site/src/Page.tsx") => {
      const rule = createRule("direction-classes", filename, reports, singleQuoted, importingModule, {
        getDeclaredVariables: () => [{ references: [{ isRead: () => true, identifier: reference }] }]
      })
      new Visitor({
        Literal: (node) => rule.Literal?.({ ...node, parent: { ...container, parent: null } } as never),
        TemplateElement: (node) => rule.TemplateElement?.({ ...node, parent: { ...container, parent: null } } as never)
      }).visit(parseSync("fixture.tsx", source).program)
    }
    check(attr, '"right-2"; 1')
    check(classes, '"hover:!rounded-tr-lg text-end"')
    check(call(identifier("cn")), '"float-left [margin-right:1rem] pl-brand"')
    check(variable, "`[&:focus]:-mr-2 ${active} lg:left-[length:var(--x)]!`")
    expect(reports).toHaveLength(7)
    check({ type: "BinaryExpression", operator: "===" }, '"text-left"')
    check({ type: "BinaryExpression", operator: "+" }, '"text-right"')
    check(identifier("title"), '"left-2"')
    check(attr, '"left-2"', "apps/site/src/Page.test.tsx")
    check(attr, '"right-0"', "packages/site/domain/src/Page.ts")
    expect(reports).toHaveLength(7)
  })

  it("checks Alchemy role names and exports", () => checkProgram("model-role-exports"))
  it("checks namespace imports of model roles", () => checkProgram("model-role-imports"))
  it("checks all 67 file kinds and their extensions in each slice layer and the shared kernel", () => {
    const files = A.flatMap(sliceFileCases, (group) => group.files)
    expect(A.dedupe(files)).toHaveLength(67)
    const program = parseSync("fixture.ts", "export {}").program
    const check = (filename: string, accepted: boolean) => {
      const reports: Array<unknown> = []
      const rule = createRule("model-file-folder", filename, reports)
      rule.Program?.(program as never)
      expect(reports, filename).toHaveLength(accepted ? 0 : 1)
    }
    const kernelFiles = [
      "values/Example.id.ts",
      "Example.schema.ts",
      "Example.catalog.ts",
      "Example.rules.ts",
      "Example.context.ts",
      "Example.middleware.ts",
      "Example.port.ts",
      "Example.service.ts",
      "Example.errors.ts",
      "Example.vocab.ts"
    ]
    for (const file of files) {
      const filename = `/repo/packages/shared/domain/src/${file}`
      check(filename, A.contains(kernelFiles, file))
      check(oppositeExtension(filename), false)
    }
    for (const { layers, files } of sliceFileCases) {
      for (const layer of ["contract", "domain", "host", "web", "local"]) {
        for (const file of files) {
          const filename = `/repo/packages/review/${layer}/src/${file}`
          check(filename, A.contains(layers, layer))
          check(oppositeExtension(filename), false)
        }
      }
    }
  })

  it("checks file kinds and folders across slice layers", () => checkProgram("model-file-folder"))
  it("reports exported data types only in the source of a domain package", () =>
    checkProgram("no-exported-data-type-in-domain"))

  it("reports relative javascript specifiers across import and export forms", () => {
    const reports: Array<unknown> = []
    const rule = createRule("no-js-extension-imports", "/repo/packages/example/src/fixture.ts", reports)

    rule.ImportDeclaration?.({ source: literal("./ProviderInstance.service.js"), type: "ImportDeclaration" } as never)
    rule.ExportNamedDeclaration?.({ source: null, type: "ExportNamedDeclaration" } as never)
    rule.ImportExpression?.({ source: identifier("dynamic"), type: "ImportExpression" } as never)
    rule.ImportExpression?.({ source: literal("./dynamic.js"), type: "ImportExpression" } as never)
    rule.ExportAllDeclaration?.({ source: literal("./other.js"), type: "ExportAllDeclaration" } as never)
    rule.ImportDeclaration?.({ source: literal("effect"), type: "ImportDeclaration" } as never)
    rule.ImportDeclaration?.({ source: literal("./local.ts"), type: "ImportDeclaration" } as never)
    rule.ExportNamedDeclaration?.({ source: literal("./reexport.js"), type: "ExportNamedDeclaration" } as never)

    expect(reports).toHaveLength(4)
  })

  it("skips javascript sources and handles quote styles the fixer cannot rewrite", () => {
    const quotedReports: Array<unknown> = []
    const unfixableReports: Array<unknown> = []
    const skipped = createRule("no-js-extension-imports", "/repo/packages/example/src/fixture.js", [])
    const quoted = createRule(
      "no-js-extension-imports",
      "/repo/packages/example/src/fixture.ts",
      quotedReports,
      (node) => `"${node.value ?? ""}"`
    )
    const unfixable = createRule(
      "no-js-extension-imports",
      "/repo/packages/example/src/fixture.ts",
      unfixableReports,
      () => "./quoted.js"
    )

    quoted.ImportDeclaration?.({ source: literal("./quoted.js"), type: "ImportDeclaration" } as never)
    unfixable.ImportDeclaration?.({ source: literal("./quoted.js"), type: "ImportDeclaration" } as never)

    expect(skipped.ImportDeclaration).toBeUndefined()
    expect(quotedReports).toHaveLength(1)
    expect(quotedReports[0]).toHaveProperty("fix")
    expect(unfixableReports).toHaveLength(1)
    expect(unfixableReports[0]).not.toHaveProperty("fix")
  })

  it("reports non-namespace node builtin imports", () => {
    const reports: Array<unknown> = []
    const rule = createRule("namespace-node-imports", "/repo/packages/example/src/fixture.ts", reports)

    rule.ImportDeclaration?.({
      source: literal("node:fs"),
      specifiers: [{ local: identifier("fs"), type: "ImportDefaultSpecifier" }],
      type: "ImportDeclaration"
    } as never)
    rule.ImportDeclaration?.(namespaceImport("node:fs/promises", "NodeFSP"))
    rule.ImportDeclaration?.(namespaceImport("effect", "Effect"))
    rule.ImportDeclaration?.({
      source: literal("node:fs"),
      specifiers: [
        { local: identifier("a"), type: "ImportSpecifier" },
        { local: identifier("b"), type: "ImportSpecifier" }
      ],
      type: "ImportDeclaration"
    } as never)

    expect(reports).toHaveLength(2)
  })

  it("reports a manual Effect runtime call inside a test file", () => {
    const reports: Array<unknown> = []
    const rule = createRule("no-manual-effect-runtime-in-tests", "/repo/packages/example/test/fixture.test.ts", reports)

    rule.ImportDeclaration?.(namespaceImport("effect/Effect", "Effect"))
    rule.CallExpression?.({ callee: member(identifier("Effect"), "runPromise"), type: "CallExpression" } as never)

    expect(reports).toHaveLength(1)
  })

  it("reports an instance field declared on an opaque schema class", () => {
    const reports: Array<unknown> = []
    const rule = createRule("no-opaque-instance-fields", "/repo/packages/example/src/fixture.ts", reports)

    rule.ImportDeclaration?.(namespaceImport("effect/Schema", "S"))
    rule.ClassDeclaration?.({
      body: {
        body: [{ static: false, type: "PropertyDefinition" }],
        type: "ClassBody"
      },
      superClass: {
        callee: {
          callee: member(identifier("S"), "Opaque"),
          type: "CallExpression"
        },
        type: "CallExpression"
      },
      type: "ClassDeclaration"
    } as never)

    expect(reports).toHaveLength(1)
  })
  it("ignores process while a parameter binding shadows it in nested functions", () => {
    const reports: Array<unknown> = []
    const rule = createOnceRule("no-direct-process-io", "/repo/packages/example/src/fixture.ts", reports)

    rule.CallExpression?.(processExit())

    rule.ArrowFunctionExpression?.(params("other", "process"))
    rule.CallExpression?.(processExit())
    rule.FunctionExpression?.(params())
    rule.CallExpression?.(processExit())
    rule["FunctionExpression:exit"]?.(params())
    rule["ArrowFunctionExpression:exit"]?.(params())
    rule.CallExpression?.(processExit())

    expect(reports, "a parameter binding shadows process for the arrow and every nested function").toHaveLength(2)
  })

  it("ignores Bun only inside the function whose declarator binds it", () => {
    const reports: Array<unknown> = []
    const rule = createOnceRule("no-direct-process-io", "/repo/packages/example/src/fixture.ts", reports)

    rule.FunctionDeclaration?.(params())
    rule.VariableDeclarator?.(declarator(identifier("Bun")))
    rule.VariableDeclarator?.(declarator({ type: "ObjectPattern", properties: [] }))
    rule.VariableDeclarator?.(declarator(identifier("unrelated")))
    rule.CallExpression?.(call(member(identifier("Bun"), "exit")))
    rule.CallExpression?.(processExit())
    rule["FunctionDeclaration:exit"]?.(params())
    rule.CallExpression?.(call(member(identifier("Bun"), "exit")))

    expect(reports, "a declarator shadows only the names the rule tracks, and only inside its function").toHaveLength(2)
  })

  it("keeps the module scope on an unbalanced function exit", () => {
    const reports: Array<unknown> = []
    const rule = createOnceRule("no-direct-process-io", "/repo/packages/example/src/fixture.ts", reports)

    rule["FunctionDeclaration:exit"]?.(params())
    rule.CallExpression?.(call(member(identifier("Bun"), "exit")))

    expect(reports).toHaveLength(1)
  })

  it("reports wrapped, computed, and assigned process io in production files", () => {
    const reports: Array<unknown> = []
    const rule = createOnceRule("no-direct-process-io", "/repo/packages/example/src/fixture.ts", reports)
    const wrappedProcess = {
      expression: { expression: identifier("process"), type: "TSNonNullExpression" },
      type: "ParenthesizedExpression"
    }
    const globalStderr = computedMember(member(identifier("globalThis"), "process"), "stderr")
    const bun = identifier("Bun")

    rule.CallExpression?.(call(member(wrappedProcess, "exit")))
    rule.CallExpression?.(call(member(globalStderr, "write"), [literal("err")]))
    rule.CallExpression?.(call(member(bun, "write"), [member(bun, "stdout"), literal("out")]))
    rule.CallExpression?.(call(member(bun, "write"), [literal("output.txt"), literal("data")]))
    rule.CallExpression?.(call(identifier("exit")))
    rule.AssignmentExpression?.({
      left: member(identifier("process"), "exitCode"),
      right: literal("1"),
      type: "AssignmentExpression"
    } as never)
    rule.UpdateExpression?.({ argument: member(identifier("process"), "exitCode"), type: "UpdateExpression" } as never)

    expect(reports).toHaveLength(5)
  })

  it("allows the host-boundary process io listed for a file and nothing else", () => {
    const reports: Array<unknown> = []
    const rule = createOnceRule("no-direct-process-io", "/repo/packages/tooling/tool/cli/src/bin-main.ts", reports)

    rule.CallExpression?.(processExit())
    rule.CallExpression?.(call(member(member(identifier("process"), "stdout"), "write"), [literal("out")]))
    rule.CallExpression?.(call(member(member(identifier("process"), "stderr"), "write"), [literal("err")]))

    expect(reports).toHaveLength(1)
  })

  it("allows only the drain exit in the slim CI entrypoint", () => {
    const reports: Array<unknown> = []
    const rule = createOnceRule(
      "no-direct-process-io",
      "/repo/packages/tooling/tool/cli/src/commands/Ci/CiBinary.ts",
      reports
    )

    rule.CallExpression?.(processExit())
    rule.CallExpression?.(call(member(member(identifier("process"), "stdout"), "write"), [literal("out")]))

    expect(reports).toHaveLength(1)
  })

  it("leaves test files alone", () => {
    const reports: Array<unknown> = []
    const rule = createOnceRule("no-direct-process-io", "/repo/packages/example/test/fixture.test.ts", reports)

    rule.CallExpression?.(processExit())
    rule.AssignmentExpression?.({
      left: member(identifier("process"), "exitCode"),
      right: literal("1"),
      type: "AssignmentExpression"
    } as never)
    rule.UpdateExpression?.({ argument: member(identifier("process"), "exitCode"), type: "UpdateExpression" } as never)

    expect(reports).toHaveLength(0)
  })

  it("resolves globalThis.Bun and ignores non-stream and unresolvable receivers", () => {
    const reports: Array<unknown> = []
    const rule = createOnceRule("no-direct-process-io", "/repo/packages/example/src/fixture.ts", reports)
    const bun = identifier("Bun")
    const unresolvableStream = {
      computed: true,
      object: identifier("process"),
      optional: false,
      property: identifier("name"),
      type: "MemberExpression"
    }

    rule.CallExpression?.(call(member(member(identifier("globalThis"), "Bun"), "exit")))
    rule.CallExpression?.(call(member(bun, "write"), [member(bun, "env"), literal("x")]))
    rule.CallExpression?.(call(member(unresolvableStream, "write"), [literal("x")]))
    rule.CallExpression?.(call(member(member(identifier("process"), "stdin"), "write"), [literal("x")]))
    rule.AssignmentExpression?.({
      left: identifier("exitCode"),
      right: literal("1"),
      type: "AssignmentExpression"
    } as never)

    expect(reports).toHaveLength(1)
  })

  it("resets shadowed scopes between files", () => {
    const reports: Array<unknown> = []
    const rule = createOnceRule("no-global-process-runtime", "/repo/packages/example/src/fixture.ts", reports)
    const platformRead = member(identifier("process"), "platform") as never

    rule.FunctionDeclaration?.(params("process"))
    rule.MemberExpression?.(platformRead)
    rule.before?.()
    rule.MemberExpression?.(platformRead)

    expect(reports).toHaveLength(1)
  })

  it("classifies named, default, and type-only runtime imports in a test file", () => {
    const reports: Array<unknown> = []
    const rule = createRule("no-manual-effect-runtime-in-tests", "/repo/packages/example/test/fixture.test.ts", reports)

    rule.ImportDeclaration?.({
      importKind: "value",
      source: literal("effect"),
      specifiers: [
        { imported: identifier("Effect"), importKind: "value", local: identifier("Fx"), type: "ImportSpecifier" },
        { imported: identifier("Effect"), importKind: "type", local: identifier("T"), type: "ImportSpecifier" }
      ],
      type: "ImportDeclaration"
    } as never)
    rule.ImportDeclaration?.({
      importKind: "value",
      source: literal("effect/Effect"),
      specifiers: [{ local: identifier("EffectDefault"), type: "ImportDefaultSpecifier" }],
      type: "ImportDeclaration"
    } as never)
    rule.CallExpression?.(call(member(identifier("Fx"), "runPromise")))
    rule.CallExpression?.(call(member(identifier("EffectDefault"), "runSync")))
    rule.CallExpression?.(call(member(identifier("T"), "runSync")))

    expect(reports).toHaveLength(2)
  })
  it("follows runners imported by name, module namespaces and the effect root namespace", () => {
    const imports = [
      namedImports("effect/Effect", ["runSync", "run"], ["gen", "gen"]),
      namedImports("effect/ManagedRuntime", ["make", "makeRuntime"]),
      namedImports("effect", ["ManagedRuntime", "Runtime"]),
      namespaceImport("effect/ManagedRuntime", "RuntimeModule"),
      namespaceImport("effect", "Root"),
      namedImports("./runner.ts", ["runSync", "localRun"])
    ]
    const runners = [
      call(identifier("run")),
      call(identifier("makeRuntime")),
      call(member(identifier("Runtime"), "make")),
      call(member(identifier("RuntimeModule"), "make")),
      call(member(member(identifier("Root"), "Effect"), "runFork")),
      call(member(member(identifier("Root"), "ManagedRuntime"), "make"))
    ]
    const others = [
      call(identifier("gen")),
      call(identifier("localRun")),
      call(member(member(identifier("Root"), "Layer"), "make"))
    ]
    const file = "/repo/packages/example/test/fixture.test.ts"
    expect(manualRuntimeReports(file, imports, runners)).toHaveLength(runners.length)
    expect(manualRuntimeReports(file, imports, others)).toEqual([])
  })
  it("refuses a manual runner in a helper file only inside a test callback", () => {
    const imports = [
      namespaceImport("effect/Effect", "Effect"),
      namedImports("@effect/vitest", ["it", "it"], ["test", "check"])
    ]
    const runSync = member(identifier("Effect"), "runSync")
    const table = member(identifier("it"), "each")
    const rows = { ...registeredBy(table), parent: {} }
    rows.parent = registeredBy(rows)
    const inTests = [
      callInside(runSync, registeredBy(identifier("it"))),
      callInside(runSync, registeredBy(identifier("check")), "FunctionExpression"),
      callInside(runSync, registeredBy(member(identifier("it"), "only"))),
      callInside(runSync, registeredBy(call(table))),
      callInside(runSync, registeredBy({ tag: table, type: "TaggedTemplateExpression" }))
    ]
    const outsideTests = [
      callInside(runSync, rows),
      callInside(runSync, registeredBy(call(member(identifier("it"), "layer")))),
      callInside(runSync, registeredBy(identifier("describe"))),
      callInside(runSync, registeredBy(literal("it")))
    ]
    const file = "/repo/packages/example/test/support/suite.ts"
    expect(manualRuntimeReports(file, imports, inTests)).toHaveLength(inTests.length)
    expect(manualRuntimeReports(file, imports, outsideTests)).toEqual([])
  })
  it("ignores a runner whose import a nearer declaration hides", () => {
    const file = "/repo/packages/example/test/fixture.test.ts"
    const imports = [namedImports("effect/Effect", ["runSync", "run"]), namespaceImport("effect/Effect", "Effect")]
    const calls = [call(identifier("run")), call(member(identifier("Effect"), "runSync"))]
    const reportsIn = (scope: unknown) => manualRuntimeReports(file, imports, calls, scope)
    expect(reportsIn(scopeWhere("Parameter", importingModule))).toEqual([])
    expect(reportsIn(scopeWhere(undefined))).toEqual([])
    expect(reportsIn(scopeWhere(undefined, importingModule))).toHaveLength(calls.length)
  })
  it("leaves files outside a test folder to other rules", () => {
    expect(createRule("no-manual-effect-runtime-in-tests", "/repo/packages/example/src/suite.ts", [])).toEqual({})
  })
  it("restores enclosing global shadows across every function visitor", () => {
    const reports: Array<unknown> = []
    const rule = createOnceRule("no-direct-process-io", "/repo/packages/example/src/fixture.ts", reports)

    rule.VariableDeclarator?.(declarator(identifier("process")))
    rule.FunctionDeclaration?.(params("Bun"))
    rule.FunctionExpression?.(params("unrelated"))
    rule.CallExpression?.(call(member(identifier("Bun"), "exit")))
    rule["FunctionExpression:exit"]?.(params())
    rule["FunctionDeclaration:exit"]?.(params())
    rule.CallExpression?.(processExit())
    rule.CallExpression?.(call(member(identifier("Bun"), "exit")))
    expect(reports).toHaveLength(1)
  })
  it("drops the current scope and unclosed ancestors when a new file starts", () => {
    const reports: Array<unknown> = []
    const rule = createOnceRule("no-direct-process-io", "/repo/packages/example/src/fixture.ts", reports)

    rule.VariableDeclarator?.(declarator(identifier("process")))
    rule.ArrowFunctionExpression?.(params("Bun"))
    rule.before?.()
    rule.CallExpression?.(processExit())
    rule.CallExpression?.(call(member(identifier("Bun"), "exit")))
    expect(reports).toHaveLength(2)
  })
})

describe("inline suppression enforcement", () => {
  const findings = (filename: string, lines: ReadonlyArray<string>) => {
    const reports: Array<unknown> = []
    const source = A.join(lines, "\n")
    const { program, comments } = parseSync(filename, source)
    const rule = createRule("no-inline-suppression", `/repo/${filename}`, reports, singleQuoted, importingModule, {
      text: source,
      lines,
      getAllComments: () => comments,
      getLocFromIndex: (start: number) => ({ line: Str.split(Str.slice(0, start)(source), "\n").length, column: 0 })
    })
    rule.Program?.(program as never)
    return reports.length
  }

  it.layer(NodeServices.layer)((it) =>
    it.effect("runs the rule outside directive filtering for tracked files with line disables", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const cwd = NodeURL.fileURLToPath(new URL("../../../../../", import.meta.url))
        const candidates = yield* validateLinterProcess(
          Bun.spawnSync(
            [
              "git",
              "grep",
              "-lz",
              "-E",
              "(oxlint|eslint)-disable-line",
              "--",
              "*.ts",
              "*.tsx",
              "*.mts",
              "*.cts",
              "*.js",
              "*.jsx",
              "*.mjs",
              "*.cjs",
              ":(exclude).agents/**",
              ":(exclude).codex/**",
              ":(exclude)goals/**",
              ":(exclude)explorations/**"
            ],
            { cwd }
          )
        )
        for (const filename of Str.split(candidates.stdout.toString(), "\0")) {
          if (Str.isEmpty(filename)) continue
          const source = yield* fs.readFileString(path.join(cwd, filename))
          expect(findings(filename, Str.split(source, /\r?\n/u)), filename).toBe(0)
        }
      })
    )
  )

  it("reports each raw Effect setting even in strings and across lines", () => {
    const setting = A.join(["@effect-", "diagnostics"], "")
    const file = "pkg/src/diagnostics.ts"
    expect(findings(file, [`const text = "// ${setting} nodeBuiltinImport:skip-file"`])).toBe(1)
    expect(findings(file, [`/* ${setting}`, "floatingEffect:warning */", `// ${setting}-next-line *:OFF`])).toBe(2)
    expect(findings(file, [`// ${setting} explains settings`])).toBe(0)
  })

  it("finds coverage ranges in raw lines without treating quoted single-node hints as directives", () => {
    const range = A.join(['const sample = "v8 ignore', 'start"'], " ")
    expect(findings("pkg/src/range.ts", [range, "run()", "/* v8 ignore stop */"])).toBe(1)
    expect(findings("pkg/src/node.ts", ['const sample = "/* istanbul ignore next */"'])).toBe(0)
  })

  it("detects paired directives even when they cover every report location", () => {
    expect(
      findings("pkg/src/paired.ts", ["\uFEFF/* oxlint-disable */ // oxlint-disable-line", "export const x = 1"])
    ).toBe(2)
  })

  it("rejects the former inherited target on every occurrence and in every path", () => {
    const directive = "// oxlint-disable-next-line no-restricted-globals -- weak keys"
    const target = "const verifiedTextAnchorSnapshots = new WeakMap<object, VerifiedTextAnchorSnapshot>()"
    const file = "packages/foundation/modeling/text/src/VerifiedTextAnchor.ts"
    expect(findings(file, ["// @ts-expect-error wrong input", "const bad: string = 1"])).toBe(1)
    expect(findings(file, ["/* eslint-disable */"])).toBe(1)
    expect(findings(file, ["// @ts-nocheck"])).toBe(1)
    expect(findings(file, [directive, target])).toBe(1)
    expect(findings(file, [directive, target, directive, target])).toBe(2)
    expect(findings(file, [directive])).toBe(1)
    expect(findings(file, [directive, "const cache = new WeakMap()"])).toBe(1)
    expect(findings(file, ["// oxlint-disable-next-line no-console -- other", target])).toBe(1)
    expect(findings("packages/example/src/Other.ts", [directive, target])).toBe(1)
  })
})
