import * as NodeURL from "node:url"

import { NodeServices } from "@effect/platform-node"
import { describe, expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Str from "effect/String"

import {
  identityLeafInitializer,
  typedIdentityExportBlock
} from "@beep/repo-cli/commands/CreatePackage/internal/IdentityExportBlock"
import { CreatePackageIdentityRegistration } from "@beep/repo-cli/commands/CreatePackage/internal/IdentityRegistration"

const identityRegistrationPath = NodeURL.fileURLToPath(
  new URL("../src/commands/CreatePackage/internal/IdentityRegistration.ts", import.meta.url)
)
const identityExportBlockPath = NodeURL.fileURLToPath(
  new URL("../src/commands/CreatePackage/internal/IdentityExportBlock.ts", import.meta.url)
)
const templatesPath = NodeURL.fileURLToPath(new URL("../src/commands/CreatePackage/templates/", import.meta.url))

it.layer(NodeServices.layer)("create-package identity template", (it) => {
  it.effect(
    "keeps the identity registration template aligned with @beep/identity's generated surface",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const identityRegistrationSource = yield* fs.readFileString(identityRegistrationPath)
      const identityExportBlockSource = yield* fs.readFileString(identityExportBlockPath)

      expect(identityRegistrationSource).toContain('const IDENTITY_PACKAGE_NAME = "@beep/identity" as const')
      expect(identityExportBlockSource).toContain(
        "const toIdentityAccessorName = (packageName: string): string => `$${Str.pascalCase(packageName)}Id`"
      )
      expect(identityExportBlockSource).toContain('` * import { ${accessorName} } from "@beep/identity/packages"`')
      expect(identityRegistrationSource).toContain(
        'sourceFile.getVariableDeclaration("generatedComposers") ?? sourceFile.getVariableDeclarationOrThrow("composers")'
      )
    })
  )

  it.effect(
    "writes @since only in the package header of a generated source file",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem
      const entries = yield* fs.readDirectory(templatesPath)
      const templates = A.filter(entries, Str.endsWith(".ts.hbs"))
      const strays = yield* Effect.filter(templates, (name) =>
        Effect.map(fs.readFileString(`${templatesPath}${name}`), (source) =>
          Str.includes("@since")(Str.replaceAll("@packageDocumentation\n * @since 0.0.0", "")(source))
        )
      )

      expect(templates).toContain("app-service-src-Api.ts.hbs")
      expect(strays).toEqual([])
    })
  )
})

describe("identity export template", () => {
  it("renders every export as an independent pure $I.create leaf over its own slug", () => {
    expect(identityLeafInitializer("repo-cli")).toBe('/*#__PURE__*/ $I.create("repo-cli")')
    expect(typedIdentityExportBlock("repo-cli")).toContain(
      'export const $RepoCliId: Identity.IdentityComposer<"@beep/repo-cli"> = /*#__PURE__*/ $I.create("repo-cli");'
    )
  })

  it("leaves @since out, because lint:jsdoc refuses it on a declaration of @beep/identity", () => {
    expect(typedIdentityExportBlock("repo-cli")).toContain(" * @category configuration\n */\nexport const $RepoCliId")
  })

  it("reads a rendered leaf back as a registry export with no leaf mismatch", () => {
    const registry = `const generatedComposers = /*#__PURE__*/ $I.compose("repo-cli");\n${typedIdentityExportBlock("repo-cli")}\n`

    expect(CreatePackageIdentityRegistration.registeredIdentityExportSlugs(registry)).toEqual(["repo-cli"])
    expect(CreatePackageIdentityRegistration.identityLeafMismatches(registry)).toEqual([])
  })
})
