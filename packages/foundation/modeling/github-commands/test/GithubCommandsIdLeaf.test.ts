import * as NodeServices from "@effect/platform-node/NodeServices"
import { describe, expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HashMap from "effect/HashMap"
import * as Path from "effect/Path"
import * as SchemaAST from "effect/SchemaAST"
import * as Str from "effect/String"

import { AnnotationProperties } from "@beep/github-commands/WorkflowCommand"
import { $GithubCommandsId } from "@beep/identity/packages"
import * as ImportGraph from "@beep/test-runner/ImportGraph"

const FIELDS = ["title", "file", "startLine", "endLine", "startColumn", "endColumn"]

const SOURCE_MODULES = ["CommandNeutralizer.ts", "WorkflowCommand.ts", "internal/GithubCommandsId.ts"]

const identityOf = (annotations: Readonly<Record<string, unknown>> | undefined) => ({
  identifier: annotations?.["identifier"],
  iri: annotations?.["iri"],
  curie: annotations?.["curie"],
  title: annotations?.["title"]
})

const pinned = (name: string) => ({
  identifier: `@beep/github-commands/WorkflowCommand/${name}`,
  iri: `https://beep-effect.com/ns/github-commands/WorkflowCommand/${name}`,
  curie: `beep:github-commands/WorkflowCommand/${name}`,
  title: name
})

const fieldIdentities = () =>
  SchemaAST.isObjects(AnnotationProperties.ast)
    ? A.map(
        AnnotationProperties.ast.propertySignatures,
        ({ name, type }) => [name, identityOf(type.context?.annotations)] as const
      )
    : []

const sources = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const texts = yield* Effect.forEach(
    SOURCE_MODULES,
    (module) =>
      Effect.map(
        fs.readFileString(path.resolve(import.meta.dirname, "../src", module)),
        (text) => [module, text] as const
      ),
    { concurrency: 1 }
  )
  return HashMap.fromIterable(texts)
})

describe("@beep/github-commands identity leaf", () => {
  it("keeps every identifier, IRI, CURIE and title AnnotationProperties mints", () => {
    expect(
      { schema: identityOf(SchemaAST.resolve(AnnotationProperties.ast)), fields: fieldIdentities() },
      "a consumer that stored one of these identifiers would stop matching if the leaf's slug or root drifted"
    ).toStrictEqual({
      schema: pinned("AnnotationProperties"),
      fields: A.map(FIELDS, (field) => [field, pinned(`AnnotationProperties.${field}`)])
    })
  })

  it("derives the same identifiers the registry composer derives", () => {
    const registry = $GithubCommandsId.create("WorkflowCommand")
    expect(
      [
        SchemaAST.resolveIdentifier(AnnotationProperties.ast),
        ...A.map(fieldIdentities(), ([, { identifier }]) => identifier)
      ],
      "the package exports no internal/* path, so the leaf is read through the identifiers its module mints"
    ).toStrictEqual([
      registry.make("AnnotationProperties"),
      ...A.map(FIELDS, (field) => registry.make(`AnnotationProperties.${field}`))
    ])
  })

  it.layer(NodeServices.layer)((it) => {
    it.effect("loads the identity root, never the identity registry, from either public leaf", () =>
      Effect.gen(function* () {
        const graph = yield* sources
        const packagesOf = (entry: string) =>
          Effect.map(ImportGraph.closure({ sources: graph, entry }), ({ packages }) =>
            A.filter(packages, Str.startsWith("@beep/"))
          )
        expect({
          CommandNeutralizer: yield* packagesOf("CommandNeutralizer.ts"),
          WorkflowCommand: yield* packagesOf("WorkflowCommand.ts")
        }).toStrictEqual({
          CommandNeutralizer: [],
          WorkflowCommand: ["@beep/identity/Root"]
        })
      })
    )
  })
})
