import { NodeCrypto, NodeServices } from "@effect/platform-node"
import { describe, expect } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { flow, pipe } from "effect/Function"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as R from "effect/Record"
import * as S from "effect/Schema"
import * as Command from "effect/cli/Command"
import * as TestConsole from "effect/testing/TestConsole"

import { Git } from "@beep/git/Git"
import { lintCommand } from "@beep/repo-cli"
import { workspaceSubject } from "@beep/repo-cli-kit/CheckoutSubject"
import { RETIRED_REGISTRY_PATH } from "@beep/repo-cli-kit/cli/RetiredPackages"
import { DECLARATION_CHECK_COMMAND } from "@beep/repo-cli-kit/package-scripts/PackageScripts.schemas"
import { decodeJsoncText } from "@beep/repo-cli-kit/schema/TextCodec"
import { CI_LANE_PARTITIONS, proveCiLanePartition } from "@beep/repo-cli/commands/Ci"
import { createPackageCommand, resolveCreatePackageTemplateDir } from "@beep/repo-cli/commands/CreatePackage"
import { CreatePackageIdentityRegistration } from "@beep/repo-cli/commands/CreatePackage/internal/IdentityRegistration"
import * as RetiredNameRegistry from "@beep/repo-cli/commands/CreatePackage/internal/RetiredNameRegistry"
import { TsconfigSyncRunOptionsCheck, syncTsconfigAtRoot } from "@beep/repo-cli/commands/TsconfigSync"
import { FsUtilsLive, TSMorphServiceLive, findRepoRoot } from "@beep/repo-utils"
import { it } from "@beep/test-runner"
import { fcRuns } from "@beep/test-runner/FastCheckRuns"
import { A, Str } from "@beep/utils"

import { currentCheckoutInventory, skipWhenCheckoutPruned } from "./support/CheckoutSkip.ts"
import { temporaryWorkingDirectory } from "./support/CommandTest.ts"

const UnknownJson = S.fromJsonString(S.Unknown)
const OIP_WEB = "@beep/oip-web"

const CommandPlatformLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)
const CommandTestLayer = Layer.mergeAll(
  Git.layer.pipe(Layer.provide(CommandPlatformLayer)),
  CommandPlatformLayer,
  FsUtilsLive.pipe(Layer.provideMerge(CommandPlatformLayer)),
  TSMorphServiceLive.pipe(Layer.provideMerge(CommandPlatformLayer))
)
const runCreatePackageCommandRaw = Command.runWith(createPackageCommand, { version: "0.0.0" })
const shouldAppendSkipLockfile = (args: ReadonlyArray<string>): boolean =>
  !A.some(args, (arg) => arg === "--dry-run" || arg === "--skip-lockfile")
const runCreatePackageCommand = (args: ReadonlyArray<string>) =>
  runCreatePackageCommandRaw(shouldAppendSkipLockfile(args) ? [...args, "--skip-lockfile"] : args)
const encodeJson = S.encodeUnknownEffect(UnknownJson)
const decodeUnknownJson = S.decodeUnknownEffect(UnknownJson)
const CreatePackageTestTimeoutMs = 30_000
const RootPackage = S.Struct({
  workspaces: S.Array(S.String)
})
const TsconfigReferences = S.Struct({
  references: S.Array(
    S.Struct({
      path: S.String
    })
  )
})
const PackageScripts = S.Struct({
  scripts: S.Record(S.String, S.String)
})
const TsconfigOptionalReferences = S.Struct({
  references: S.Struct({ path: S.String }).pipe(S.Array, S.optionalKey),
  compilerOptions: S.Record(S.String, S.Unknown)
})
const decodeTsconfigOptionalReferences = S.decodeUnknownEffect(TsconfigOptionalReferences)
const referencePathsOf = (tsconfig: typeof TsconfigOptionalReferences.Type): ReadonlyArray<string> =>
  A.map(tsconfig.references ?? [], (entry) => entry.path)
const TsconfigPaths = S.Struct({
  compilerOptions: S.Struct({
    paths: S.Record(S.String, S.Array(S.String))
  })
})
const TsconfigIncludes = S.Struct({
  include: S.Array(S.String)
})
const TypeScriptPluginsConfig = S.Struct({
  compilerOptions: S.Struct({
    plugins: S.Array(S.Record(S.String, S.Unknown))
  })
})
const GeneratedPackageManifest = S.Struct({
  scripts: S.Record(S.String, S.String),
  exports: S.optionalKey(S.Unknown),
  files: S.optionalKey(S.Unknown),
  publishConfig: S.optionalKey(S.Unknown),
  dependencies: S.optionalKey(S.Record(S.String, S.String)),
  devDependencies: S.optionalKey(S.Record(S.String, S.String))
})
const FoundationPackageMetadata = S.Struct({
  beep: S.Struct({
    family: S.tag("foundation"),
    kind: S.Literals(["primitive", "modeling", "capability", "ui-system"] as const)
  }),
  scripts: S.Record(S.String, S.String)
})
const ToolingPackageMetadata = S.Struct({
  beep: S.Struct({
    family: S.tag("tooling"),
    kind: S.Literals(["library", "tool", "policy-pack", "test-kit", "infra"] as const)
  }),
  scripts: S.Record(S.String, S.String)
})
const DriverPackageMetadata = S.Struct({
  exports: S.Record(S.String, S.NullOr(S.String)),
  beep: S.Struct({
    family: S.tag("drivers")
  }),
  scripts: S.Record(S.String, S.String),
  publishConfig: S.Struct({ exports: S.Record(S.String, S.NullOr(S.String)) })
})
const EcosystemPackageMetadata = S.Struct({
  private: S.tag(true),
  beep: S.Struct({
    family: S.tag("ecosystem"),
    kind: S.optionalKey(S.String)
  }),
  sideEffects: S.tag(false),
  exports: S.Record(S.String, S.String),
  files: S.Array(S.String),
  publishConfig: S.Struct({
    access: S.tag("public"),
    provenance: S.tag(true),
    exports: S.Record(S.String, S.String)
  }),
  scripts: S.Record(S.String, S.String),
  dependencies: S.optionalKey(S.Record(S.String, S.String)),
  peerDependencies: S.Record(S.String, S.String),
  optionalDependencies: S.optionalKey(S.Record(S.String, S.String)),
  bundledDependencies: S.optionalKey(S.Unknown),
  bundleDependencies: S.optionalKey(S.Unknown),
  devDependencies: S.Record(S.String, S.String)
})
const EcosystemProductionTsconfig = S.Struct({
  compilerOptions: S.Struct({
    stripInternal: S.tag(true),
    plugins: S.Array(S.Record(S.String, S.Unknown))
  })
})
const EcosystemTestTsconfig = S.Struct({
  compilerOptions: S.Struct({
    plugins: S.Array(S.Record(S.String, S.Unknown))
  })
})

const decodeRootPackage = S.decodeUnknownEffect(RootPackage)
const decodeTsconfigReferences = S.decodeUnknownEffect(TsconfigReferences)
const decodeTsconfigPaths = S.decodeUnknownEffect(TsconfigPaths)
const decodeTsconfigIncludes = S.decodeUnknownEffect(TsconfigIncludes)
const decodeTypeScriptPluginsConfig = S.decodeUnknownEffect(TypeScriptPluginsConfig)
const decodePackageScripts = S.decodeUnknownEffect(PackageScripts)
const ToolPackageManifest = S.Struct({
  scripts: S.Record(S.String, S.String),
  dependencies: S.Record(S.String, S.String)
})
const decodeToolPackageManifest = S.decodeUnknownEffect(ToolPackageManifest)
const decodeGeneratedPackageManifest = S.decodeUnknownEffect(GeneratedPackageManifest)
const decodeFoundationPackageMetadata = S.decodeUnknownEffect(FoundationPackageMetadata)
const decodeToolingPackageMetadata = S.decodeUnknownEffect(ToolingPackageMetadata)
const decodeDriverPackageMetadata = S.decodeUnknownEffect(DriverPackageMetadata)
const decodeEcosystemPackageMetadata = S.decodeUnknownEffect(EcosystemPackageMetadata)
const decodeEcosystemProductionTsconfig = S.decodeUnknownEffect(EcosystemProductionTsconfig)
const decodeEcosystemTestTsconfig = S.decodeUnknownEffect(EcosystemTestTsconfig)
const decodeUnknownRecord = S.decodeUnknownEffect(S.Record(S.String, S.Unknown))
const TestRootTypeScriptPlugins = [
  {
    name: "@effect/language-service",
    namespaceImportPackages: ["effect", "@effect/*", "@beep/*"],
    includeSuggestionsInTsc: true,
    importAliases: {
      Array: "A",
      Schema: "S"
    },
    diagnosticSeverity: {
      canonicalFixtureRule: "error",
      missedPipeableOpportunity: "error",
      missingPipeableSignature: "error"
    }
  },
  {
    name: "canonical-fixture-plugin",
    fixtureOption: true
  }
]
type TypeScriptPluginConfig = (typeof TypeScriptPluginsConfig.Type)["compilerOptions"]["plugins"][number]
const withSanctionedEcosystemDiagnosticDelta = Effect.fnUntraced(function* (
  plugins: ReadonlyArray<TypeScriptPluginConfig>
) {
  return yield* Effect.forEach(
    plugins,
    Effect.fnUntraced(function* (plugin) {
      return plugin.name === "@effect/language-service"
        ? {
            ...plugin,
            diagnosticSeverity: {
              ...(yield* decodeUnknownRecord(plugin.diagnosticSeverity)),
              missedPipeableOpportunity: "off",
              missingPipeableSignature: "off"
            }
          }
        : plugin
    }),
    { concurrency: 1 }
  )
})
const NoEmitTurboConfig = {
  $schema: "https://v2-11-8.turborepo.dev/schema.json",
  extends: ["//"],
  tasks: { build: { outputs: [] }, check: { dependsOn: ["^build"] } }
}
const BundlerTurboConfig = {
  $schema: "https://v2-11-8.turborepo.dev/schema.json",
  extends: ["//"],
  tasks: { check: { dependsOn: ["^build"] } }
}

const ExpectedGeneratedQualityScripts = {
  "beep:build": "tsrs -p tsconfig.json --emitDeclarationOnly",
  "beep:check": "tsrs -p tsconfig.json --emitDeclarationOnly && bun run beep:check:tests",
  "beep:check:tests": "tsrs -p tsconfig.test.json --noEmit",
  "beep:lint": "oxfmt --check .",
  "beep:lint:fix": "oxfmt --write .",
  "beep:test": "bunx --bun vitest run --passWithNoTests --exclude=test/integration/**",
  "beep:test:integration": "bunx --bun vitest run test/integration --passWithNoTests",
  build: "bun run beep:build",
  check: "beep-cli gate run check",
  coverage: "bunx vitest run --coverage --exclude=test/integration/**",
  "lint:deprecated-apis":
    'OXLINT_TSGOLINT_PATH="$(git rev-parse --show-toplevel)/node_modules/.bin/tsrs-lint" TSRS_FAST=0 oxlint --config "$(git rev-parse --show-cdup).oxlintrc.deprecated-apis.jsonc" --disable-nested-config .',
  "package-test-typecheck": "beep-cli quality test-tsgo-package",
  lint: "bun run beep:lint",
  "lint:fix": "bun run beep:lint:fix",
  test: "bun run beep:test",
  "test:integration": "bun run beep:test:integration"
} as const
const ExpectedNextjsAppScripts = {
  dev: "portless marketing-web.beep next dev --turbopack",
  "beep:build": "next build --turbopack",
  "beep:check": DECLARATION_CHECK_COMMAND,
  "beep:lint": "oxfmt --check .",
  "beep:lint:fix": "oxfmt --write .",
  "beep:test": "bunx --bun vitest run",
  build: "bun run beep:build",
  check: "beep-cli gate run check",
  coverage: "bunx vitest run --coverage",
  "lint:deprecated-apis":
    'OXLINT_TSGOLINT_PATH="$(git rev-parse --show-toplevel)/node_modules/.bin/tsrs-lint" TSRS_FAST=0 oxlint --config "$(git rev-parse --show-cdup).oxlintrc.deprecated-apis.jsonc" --disable-nested-config .',
  "package-test-typecheck": "beep-cli quality test-tsgo-package",
  lint: "bun run beep:lint",
  "lint:fix": "bun run beep:lint:fix",
  start: "next start",
  test: "bun run beep:test"
} as const
it.layer(CommandTestLayer, { concurrent: false, timeout: "30 seconds" })((it) => {
  const temporaryRepository = Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const directory = yield* temporaryWorkingDirectory
    yield* fs.makeDirectory(path.join(directory, ".git"), { recursive: true })
    return directory
  })

  const writeTextFile = Effect.fn(function* (filePath: string, content: string) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* fs.makeDirectory(path.dirname(filePath), { recursive: true })
    yield* fs.writeFileString(filePath, content)
  })

  const writeJsonFile = Effect.fn(function* (filePath: string, value: unknown) {
    yield* writeTextFile(filePath, `${yield* encodeJson(value)}\n`)
  })

  const readJsonFile = Effect.fn(function* (filePath: string) {
    const fs = yield* FileSystem.FileSystem
    const readFileString1 = yield* fs.readFileString(filePath)
    return yield* decodeUnknownJson(readFileString1)
  })

  const readJsoncFile = Effect.fn(function* (filePath: string) {
    const fs = yield* FileSystem.FileSystem
    const readFileString2 = yield* fs.readFileString(filePath)
    return yield* decodeJsoncText(S.Unknown)(readFileString2)
  })

  const toFailureMessage = (error: unknown): string =>
    typeof error === "object" && error !== null && "message" in error && typeof error.message === "string"
      ? error.message
      : String(error)

  const writeSyncpackConfig = (filePath: string, sources: ReadonlyArray<string>) =>
    writeTextFile(
      filePath,
      `import type { RcFile } from "syncpack";

const config = {
  source: [
${A.join(
  A.map(sources, (source) => `    "${source}",`),
  "\n"
)}
  ],
  customTypes: {},
  versionGroups: [],
} satisfies RcFile;

export default config;
`
    )

  const withBunShim = <A, E, R>(binDir: string, argsFilePath: string, use: Effect.Effect<A, E, R>) =>
    Effect.acquireUseRelease(
      Effect.sync(() => {
        const previousPath = Bun.env.PATH
        const previousArgsFilePath = Bun.env.BEEP_CREATE_PACKAGE_BUN_ARGS_FILE
        Bun.env.PATH = previousPath === undefined ? binDir : `${binDir}:${previousPath}`
        Bun.env.BEEP_CREATE_PACKAGE_BUN_ARGS_FILE = argsFilePath
        return { previousArgsFilePath, previousPath } as const
      }),
      () => use,
      ({ previousArgsFilePath, previousPath }) =>
        Effect.sync(() => {
          Bun.env.PATH = previousPath
          Bun.env.BEEP_CREATE_PACKAGE_BUN_ARGS_FILE = previousArgsFilePath
        })
    )

  const writeBunShim = Effect.fn(function* (binDir: string) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const shimPath = path.join(binDir, "bun")
    yield* writeTextFile(
      shimPath,
      `#!/usr/bin/env bash
set -euo pipefail
: "\${BEEP_CREATE_PACKAGE_BUN_ARGS_FILE:?}"
printf '%s\\n' "$@" > "$BEEP_CREATE_PACKAGE_BUN_ARGS_FILE"
`
    )
    yield* fs.chmod(shimPath, 0o755)
  })

  const bootstrapIdentityWorkspace = Effect.fn(function* (
    rootDir: string,
    relativeDir = "packages/foundation/modeling/identity"
  ) {
    const path = yield* Path.Path
    const identityDir = path.join(rootDir, ...Str.split("/")(relativeDir))

    yield* writeJsonFile(path.join(identityDir, "package.json"), {
      name: "@beep/identity",
      version: "0.0.0",
      exports: {
        ".": "./src/index.ts",
        "./index": "./src/index.ts"
      }
    })
    yield* writeJsonFile(path.join(identityDir, "tsconfig.json"), {
      compilerOptions: {
        outDir: "dist",
        rootDir: "src"
      },
      include: ["src/**/*.ts"]
    })
    yield* writeTextFile(path.join(identityDir, "src", "index.ts"), `export * from "./packages.ts";\n`)
    yield* writeTextFile(
      path.join(identityDir, "src", "Id.ts"),
      `export type IdentityComposer<T extends string> = T;\n`
    )
    yield* writeTextFile(
      path.join(identityDir, "src", "packages.ts"),
      `import * as Identity from "./Id.ts";

export const $I = {
  compose: (..._segments: ReadonlyArray<string>) => ({
    $IdentityId: "@beep/identity" as Identity.IdentityComposer<"@beep/identity">,
  }),
  create: <const Slug extends string>(slug: Slug): Identity.IdentityComposer<\`@beep/\${Slug}\`> => \`@beep/\${slug}\`,
};

const composers = /*#__PURE__*/ $I.compose(
  "identity",
);

export type RegisteredComposers = typeof composers;

export const $IdentityId: Identity.IdentityComposer<"@beep/identity"> = /*#__PURE__*/ $I.create("identity");
`
    )
  })

  type RootConfigOptions = {
    readonly workspaces: ReadonlyArray<string>
    readonly references: ReadonlyArray<string>
    readonly paths: Record<string, ReadonlyArray<string>>
    readonly syncpackSources: ReadonlyArray<string>
  }

  type TempRepoCommandContext = {
    readonly fs: FileSystem.FileSystem
    readonly path: Path.Path
    readonly rootDir: string
  }

  const TestRootFormatterConfig = { printWidth: 120, semi: false, trailingComma: "none" } as const

  const bootstrapRootConfig = Effect.fn(function* (rootDir: string, options: RootConfigOptions) {
    const path = yield* Path.Path

    yield* writeJsonFile(path.join(rootDir, "package.json"), {
      name: "@beep/test-root",
      private: true,
      catalog: {
        effect: "4.0.0-beta.106"
      },
      workspaces: options.workspaces
    })
    yield* writeJsonFile(path.join(rootDir, "tsconfig.json"), {
      compilerOptions: {
        paths: options.paths
      }
    })
    yield* writeJsonFile(path.join(rootDir, "tsconfig.base.json"), {
      compilerOptions: {
        plugins: TestRootTypeScriptPlugins
      }
    })
    yield* writeJsonFile(path.join(rootDir, "tsconfig.packages.json"), {
      references: A.map(options.references, (referencePath) => ({ path: referencePath }))
    })
    yield* writeJsonFile(path.join(rootDir, ".oxfmtrc.json"), TestRootFormatterConfig)
    yield* writeSyncpackConfig(path.join(rootDir, "syncpack.config.ts"), options.syncpackSources)
  })

  describe("create-package", { concurrent: false }, () => {
    const FoundationIdentityRootConfig = {
      workspaces: ["packages/foundation/*/*"],
      references: ["packages/foundation/modeling/identity"],
      paths: {
        "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
        "@beep/identity/index": ["./packages/foundation/modeling/identity/src/index.ts"]
      },
      syncpackSources: ["package.json", "packages/foundation/*/*/package.json"]
    } satisfies RootConfigOptions

    const PackageParentRootConfig = {
      workspaces: ["packages/foundation/*/*"],
      references: ["packages/foundation/modeling/identity"],
      paths: {
        "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
        "@beep/identity/index": ["./packages/foundation/modeling/identity/src/index.ts"]
      },
      syncpackSources: ["package.json", "packages/foundation/*/*/package.json"]
    } satisfies RootConfigOptions

    const IdentityOnlyRootConfig = {
      workspaces: ["packages/foundation/modeling/identity"],
      references: ["packages/foundation/modeling/identity"],
      paths: {
        "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
        "@beep/identity/index": ["./packages/foundation/modeling/identity/src/index.ts"]
      },
      syncpackSources: ["package.json", "packages/foundation/modeling/identity/package.json"]
    } satisfies RootConfigOptions

    const withBootstrappedRootConfig = <A, E, R>(
      options: RootConfigOptions,
      use: (context: TempRepoCommandContext) => Effect.Effect<A, E, R>
    ) =>
      Effect.andThen(
        temporaryRepository,
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const path = yield* Path.Path
          const rootDir = process.cwd()
          yield* bootstrapRootConfig(rootDir, options)
          return yield* use({ fs, path, rootDir })
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make), Effect.orDie)

    const expectIdentityRegistration = Effect.fn(function* (
      context: TempRepoCommandContext,
      packageName: string,
      composerName: string
    ) {
      const identityPackages = yield* context.fs.readFileString(
        context.path.join(context.rootDir, "packages", "foundation", "modeling", "identity", "src", "packages.ts")
      )
      expect(identityPackages).toContain(`"${packageName}"`)
      expect(identityPackages).toContain(`export const $${composerName}Id`)
      expect(
        CreatePackageIdentityRegistration.registeredIdentityExportSlugs(identityPackages),
        "registry export slugs"
      ).toContain(packageName)
      expect(
        A.filter(CreatePackageIdentityRegistration.identityLeafMismatches(identityPackages), ([, slug]) =>
          Str.equivalence(slug, packageName)
        )
      ).toEqual([])
    })

    const bootstrapFoundationIdentityRoot = Effect.fn(function* (rootDir: string) {
      yield* bootstrapRootConfig(rootDir, FoundationIdentityRootConfig)
      yield* bootstrapIdentityWorkspace(rootDir)
    })

    it.effect("reports both missing template locations and accepts a local template directory", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const root = yield* fs.makeTempDirectoryScoped()
        const base = path.join(root, "dist", "commands", "CreatePackage")
        const local = path.join(base, "templates")
        const error = yield* Effect.flip(resolveCreatePackageTemplateDir(base))
        expect(error.message).toContain(path.join(root, "src", "commands", "CreatePackage", "templates"))
        expect(error.message).toContain(local)
        yield* fs.makeDirectory(local, { recursive: true })
        const resolved = yield* resolveCreatePackageTemplateDir(base)
        expect(resolved).toBe(local)
      })
    )

    it.effect.prop(
      "round-trips generated project references through JSON",
      [Arbitrary.schema(TsconfigReferences)],
      flow(
        Effect.fnUntraced(function* ([references]) {
          const json = yield* encodeJson(references)
          const parsed = yield* decodeUnknownJson(json)
          const decoded = yield* decodeTsconfigReferences(parsed)
          expect(decoded).toEqual(references)
        }),
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      ),
      { arbitrary: fcRuns(16) }
    )

    it.effect(
      "keeps the checked-in OIP plugin profile aligned with the canonical root profile",
      (ctx) =>
        Effect.gen(function* () {
          const path = yield* Path.Path
          const inventory = yield* currentCheckoutInventory
          skipWhenCheckoutPruned(ctx, inventory, [workspaceSubject(OIP_WEB)])
          const oipDirectory = yield* Effect.fromOption(HashMap.get(inventory.workspaces, OIP_WEB))
          const repoRoot = yield* findRepoRoot()
          const readJsoncFile3 = yield* readJsoncFile(path.join(repoRoot, "tsconfig.base.json"))
          const rootConfig = yield* decodeTypeScriptPluginsConfig(readJsoncFile3)
          const readJsoncFile4 = yield* readJsoncFile(path.join(repoRoot, oipDirectory, "tsconfig.json"))
          const oipConfig = yield* decodeTypeScriptPluginsConfig(readJsoncFile4)

          expect(oipConfig.compilerOptions.plugins).toEqual(
            A.append(rootConfig.compilerOptions.plugins, { name: "next" })
          )
        }).pipe(
          Effect.provideServiceEffect(Console.Console, TestConsole.make),
          Effect.orDie,
          Effect.provideServiceEffect(Console.Console, TestConsole.make)
        ),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "refreshes bun.lock with bun install --lockfile-only by default",
      () =>
        withBootstrappedRootConfig(PackageParentRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            const binDir = path.join(rootDir, ".bin")
            const bunArgsPath = path.join(rootDir, "bun-args.txt")

            yield* bootstrapIdentityWorkspace(rootDir)
            yield* fs.makeDirectory(binDir, { recursive: true })
            yield* writeBunShim(binDir)

            yield* withBunShim(
              binDir,
              bunArgsPath,
              runCreatePackageCommandRaw(["box", "--family", "drivers", "--description", "Box driver package"])
            )

            const readFileString5 = yield* fs.readFileString(bunArgsPath)
            expect(readFileString5).toBe("install\n--lockfile-only\n")
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "scaffolds tool packages with the tool script block and the platform-node dependency",
      () =>
        withBootstrappedRootConfig(PackageParentRootConfig, ({ path, rootDir }) =>
          Effect.gen(function* () {
            yield* bootstrapIdentityWorkspace(rootDir)

            yield* runCreatePackageCommand([
              "example-tool",
              "--type",
              "tool",
              "--parent-dir",
              "packages",
              "--description",
              "A tool package"
            ])

            const readJsonFile6 = yield* readJsonFile(path.join(rootDir, "packages", "example-tool", "package.json"))
            const manifest = yield* decodeToolPackageManifest(readJsonFile6)
            expect(manifest.scripts).toEqual(
              pipe(ExpectedGeneratedQualityScripts, R.remove("test:integration"), R.remove("beep:test:integration"))
            )
            expect(manifest.dependencies["@effect/platform-node"]).toBe("catalog:")
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "adds top-level package workspaces, identity exports, and shared config sync outputs",
      () =>
        withBootstrappedRootConfig(PackageParentRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            yield* bootstrapIdentityWorkspace(rootDir)

            yield* runCreatePackageCommand([
              "example-domain",
              "--parent-dir",
              "packages",
              "--description",
              "An editor package"
            ])

            const scaffoldLines = yield* TestConsole.logLines
            const output = A.join(A.map(scaffoldLines, String), "\n")
            expect(output).toContain(
              "Check @beep/example-domain against packages/tooling/tool/cli/test/fixtures/runtime-obligations.json"
            )
            expect(output).toContain(
              'bun run --cwd packages/tooling/tool/cli test test/ci-coverage.test.ts -t "pins the workspace unit and coverage runtime obligations"'
            )
            const readJsonFile7 = yield* readJsonFile(path.join(rootDir, "package.json"))
            const rootPackage = yield* decodeRootPackage(readJsonFile7)
            expect(rootPackage.workspaces).toEqual(["packages/foundation/*/*", "packages/example-domain"])

            const readJsonFile8 = yield* readJsonFile(path.join(rootDir, "packages", "example-domain", "package.json"))
            const generatedPackage = yield* decodePackageScripts(readJsonFile8)
            expect(generatedPackage.scripts).toMatchObject(ExpectedGeneratedQualityScripts)
            expect(generatedPackage.scripts.codegen).toBeUndefined()
            const exists9 = yield* fs.exists(path.join(rootDir, "packages", "example-domain", "ai-context.md"))
            expect(exists9).toBe(false)
            const entries = yield* fs.readDirectory(path.join(rootDir, "packages", "example-domain"))
            expect(entries).toContain("README.md")
            expect(entries).not.toContain("AGENTS.md")
            expect(entries).not.toContain("CLAUDE.md")

            const readJsoncFile10 = yield* readJsoncFile(path.join(rootDir, "tsconfig.json"))
            const rootTsconfig = yield* decodeTsconfigPaths(readJsoncFile10)
            expect(rootTsconfig.compilerOptions.paths).toMatchObject({
              "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
              "@beep/identity/index": ["./packages/foundation/modeling/identity/src/index.ts"],
              "@beep/example-domain": ["./packages/example-domain/src/index.ts"]
            })
            expect(rootTsconfig.compilerOptions.paths["@beep/example-domain/*"]).toBeUndefined()

            const readJsoncFile11 = yield* readJsoncFile(path.join(rootDir, "tsconfig.packages.json"))
            const packageRefs = yield* decodeTsconfigReferences(readJsoncFile11)
            expect(A.map(packageRefs.references, (entry) => entry.path)).toEqual([
              "packages/example-domain",
              "packages/foundation/modeling/identity"
            ])

            const packageDir = path.join(rootDir, "packages", "example-domain")
            const readJsoncFile12 = yield* readJsoncFile(path.join(packageDir, "tsconfig.json"))
            const canonicalTsconfig = yield* decodeTsconfigOptionalReferences(readJsoncFile12)
            const readJsoncFile13 = yield* readJsoncFile(path.join(packageDir, "tsconfig.check.json"))
            const checkOverlay = yield* decodeTsconfigOptionalReferences(readJsoncFile13)
            expect(referencePathsOf(checkOverlay)).toEqual(referencePathsOf(canonicalTsconfig))
            expect(checkOverlay.compilerOptions).not.toHaveProperty("module")
            expect(checkOverlay.compilerOptions).not.toHaveProperty("moduleResolution")

            const syncpackConfig = yield* fs.readFileString(path.join(rootDir, "syncpack.config.ts"))
            expect(syncpackConfig).toContain(`"packages/example-domain/package.json"`)

            yield* expectIdentityRegistration({ fs, path, rootDir }, "example-domain", "ExampleDomain")
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "requires an explicit app kind for app scaffolds",
      () =>
        Effect.andThen(
          temporaryRepository,
          Effect.gen(function* () {
            const result = yield* runCreatePackageCommand(["proof-app", "--type", "app"]).pipe(
              Effect.match({
                onFailure: toFailureMessage,
                onSuccess: () => "success"
              })
            )

            expect(result).toContain("--type app requires --app-kind nextjs, vite, service, or runtime-proof")
          })
        ).pipe(
          Effect.provideServiceEffect(Console.Console, TestConsole.make),
          Effect.orDie,
          Effect.provideServiceEffect(Console.Console, TestConsole.make)
        ),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "gates every create on the retired-packages registry, dry-run included",
      () =>
        withBootstrappedRootConfig(PackageParentRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            yield* bootstrapIdentityWorkspace(rootDir)
            yield* writeJsonFile(path.join(rootDir, RETIRED_REGISTRY_PATH), {
              packages: [{ name: "@beep/probe", rationale: "Retired to keep historical changesets resolvable." }]
            })

            const refusal = yield* runCreatePackageCommand(["probe", "--description", "Recreated probe"]).pipe(
              Effect.match({
                onFailure: toFailureMessage,
                onSuccess: () => "success"
              })
            )
            expect(refusal).toContain("retired package name")
            expect(refusal).toContain("--reuse-retired-name")

            const dryRunRefusal = yield* runCreatePackageCommand([
              "probe",
              "--description",
              "Recreated probe",
              "--dry-run"
            ]).pipe(
              Effect.match({
                onFailure: toFailureMessage,
                onSuccess: () => "success"
              })
            )
            expect(dryRunRefusal).toContain("retired package name")

            yield* runCreatePackageCommand([
              "probe",
              "--description",
              "Recreated probe",
              "--dry-run",
              "--reuse-retired-name"
            ])
            const logLines29 = yield* TestConsole.logLines
            const dryRunOutput = A.join(A.map(logLines29, String), "\n")
            expect(dryRunOutput).toContain('[dry-run] Retired name: reusing "@beep/probe" (--reuse-retired-name)')
            expect(dryRunOutput).toContain(
              "[dry-run] After creation: Check @beep/probe against packages/tooling/tool/cli/test/fixtures/runtime-obligations.json"
            )

            const afterDryRun = yield* fs.readFileString(path.join(rootDir, RETIRED_REGISTRY_PATH))
            expect(afterDryRun).toContain("@beep/probe")

            yield* runCreatePackageCommand(["probe", "--description", "Recreated probe", "--reuse-retired-name"])
            const exists30 = yield* fs.exists(
              path.join(rootDir, "packages", "tooling", "library", "probe", "package.json")
            )
            expect(exists30).toBe(true)

            const registryAfterCreate = yield* fs.readFileString(path.join(rootDir, RETIRED_REGISTRY_PATH))
            expect(registryAfterCreate).not.toContain("@beep/probe")
            const logLines31 = yield* TestConsole.logLines
            const createOutput = A.join(A.map(logLines31, String), "\n")
            expect(createOutput).toContain(`${RETIRED_REGISTRY_PATH}: removed the retired entry for "@beep/probe"`)
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "leaves the retired registry untouched when the name is absent",
      () =>
        withBootstrappedRootConfig(PackageParentRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            const registryPath = path.join(rootDir, RETIRED_REGISTRY_PATH)
            yield* writeJsonFile(registryPath, {
              packages: [{ name: "@beep/other", rationale: "Retired to keep historical changesets resolvable." }]
            })
            const before = yield* fs.readFileString(registryPath)

            const removed = yield* RetiredNameRegistry.removeRetiredPackageName(rootDir, "@beep/absent")

            expect(removed).toBe(false)
            const readFileString32 = yield* fs.readFileString(registryPath)
            expect(readFileString32).toBe(before)
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "refuses to scaffold into a directory that already exists",
      () =>
        withBootstrappedRootConfig(IdentityOnlyRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            yield* bootstrapIdentityWorkspace(rootDir)
            yield* runCreatePackageCommand([
              "occupied-app",
              "--type",
              "app",
              "--app-kind",
              "vite",
              "--description",
              "First scaffold"
            ])

            const packageDir = path.join(rootDir, "apps", "occupied-app")
            const sentinel = path.join(packageDir, "public", "icon.png")
            yield* fs.makeDirectory(path.dirname(sentinel), { recursive: true })
            yield* fs.writeFileString(sentinel, "author-replaced")

            const result = yield* runCreatePackageCommand([
              "occupied-app",
              "--type",
              "app",
              "--app-kind",
              "nextjs",
              "--description",
              "Second scaffold over the first"
            ]).pipe(
              Effect.match({
                onFailure: toFailureMessage,
                onSuccess: () => "success"
              })
            )

            expect(result).toContain("Directory already exists")
            const readFileString14 = yield* fs.readFileString(sentinel)
            expect(readFileString14).toBe("author-replaced")
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "creates Next.js apps without package API boilerplate",
      () =>
        withBootstrappedRootConfig(IdentityOnlyRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            yield* bootstrapIdentityWorkspace(rootDir)

            yield* runCreatePackageCommand([
              "marketing-web",
              "--type",
              "app",
              "--app-kind",
              "nextjs",
              "--description",
              "A Next.js marketing app"
            ])

            const packageDir = path.join(rootDir, "apps", "marketing-web")
            const ambientTypes = yield* fs.readFileString(path.join(packageDir, "next-env.d.ts"))
            expect(Str.split(Str.trim(ambientTypes), /\r?\n/u)).toEqual([
              '/// <reference types="next" />',
              '/// <reference types="next/image-types/global" />'
            ])
            const entries = yield* fs.readDirectory(packageDir)
            expect(entries).toContain("README.md")
            expect(entries).not.toContain("AGENTS.md")
            expect(entries).not.toContain("CLAUDE.md")
            const readJsonFile15 = yield* readJsonFile(path.join(packageDir, "package.json"))
            const generatedPackage = yield* decodeGeneratedPackageManifest(readJsonFile15)

            expect(generatedPackage.scripts).toEqual(ExpectedNextjsAppScripts)
            const bundlerTurbo = yield* readJsonFile(path.join(packageDir, "turbo.json"))
            expect(bundlerTurbo).toEqual(BundlerTurboConfig)
            expect(generatedPackage.exports).toBeUndefined()
            expect(generatedPackage.files).toBeUndefined()
            expect(generatedPackage.publishConfig).toBeUndefined()
            expect(generatedPackage.dependencies).toMatchObject({
              next: "catalog:",
              react: "catalog:",
              "react-dom": "catalog:"
            })

            const exists16 = yield* fs.exists(path.join(packageDir, "src", "index.ts"))
            expect(exists16).toBe(false)
            const exists18 = yield* fs.exists(path.join(packageDir, "src", "app", "page.tsx"))
            expect(exists18).toBe(true)

            const appTsconfigDocument = yield* readJsoncFile(path.join(packageDir, "tsconfig.json"))
            const appTsconfig = yield* decodeTsconfigPaths(appTsconfigDocument)
            expect((yield* decodeTsconfigIncludes(appTsconfigDocument)).include).toContain(
              "../../vitest.aliases.generated.json"
            )
            const appPlugins = yield* decodeTypeScriptPluginsConfig(appTsconfigDocument)
            expect(appTsconfig.compilerOptions.paths).toMatchObject({
              "@/*": ["./src/*"]
            })
            expect(appPlugins.compilerOptions.plugins).toEqual(A.append(TestRootTypeScriptPlugins, { name: "next" }))

            const readJsoncFile19 = yield* readJsoncFile(path.join(rootDir, "tsconfig.json"))
            const rootTsconfig = yield* decodeTsconfigPaths(readJsoncFile19)
            expect(rootTsconfig.compilerOptions.paths["@beep/marketing-web"]).toBeUndefined()
            expect(rootTsconfig.compilerOptions.paths["@beep/marketing-web/*"]).toBeUndefined()

            const syncpackConfig = yield* fs.readFileString(path.join(rootDir, "syncpack.config.ts"))
            expect(syncpackConfig).toContain(`"apps/marketing-web/package.json"`)

            yield* expectIdentityRegistration({ fs, path, rootDir }, "marketing-web", "MarketingWeb")
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "creates Vite apps without package API boilerplate and skips workspace append when apps/* covers the path",
      () =>
        withBootstrappedRootConfig(
          {
            workspaces: ["packages/foundation/modeling/identity", "apps/*"],
            references: ["packages/foundation/modeling/identity"],
            paths: {
              "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
              "@beep/identity/index": ["./packages/foundation/modeling/identity/src/index.ts"]
            },
            syncpackSources: ["package.json", "packages/foundation/modeling/identity/package.json"]
          },
          ({ fs, path, rootDir }) =>
            Effect.gen(function* () {
              yield* bootstrapIdentityWorkspace(rootDir)

              yield* runCreatePackageCommand([
                "vite-shell",
                "--type",
                "app",
                "--app-kind",
                "vite",
                "--description",
                "A Vite app shell"
              ])

              const packageDir = path.join(rootDir, "apps", "vite-shell")
              const readJsonFile26 = yield* readJsonFile(path.join(packageDir, "package.json"))
              const generatedPackage = yield* decodeGeneratedPackageManifest(readJsonFile26)

              expect(generatedPackage.scripts["beep:check"]).toBe(DECLARATION_CHECK_COMMAND)
              expect(generatedPackage.scripts.dev).toBe(
                "portless vite-shell.beep sh -c 'vite --host 127.0.0.1 --port \"${PORT:-5173}\" --strictPort'"
              )
              expect(generatedPackage.exports).toBeUndefined()
              expect(generatedPackage.files).toBeUndefined()
              expect(generatedPackage.publishConfig).toBeUndefined()
              expect(generatedPackage.dependencies).toMatchObject({
                react: "catalog:",
                "react-dom": "catalog:"
              })

              const readJsonFile27 = yield* readJsonFile(path.join(rootDir, "package.json"))
              const rootPackage = yield* decodeRootPackage(readJsonFile27)
              expect(rootPackage.workspaces).toEqual(["packages/foundation/modeling/identity", "apps/*"])

              const exists28 = yield* fs.exists(path.join(packageDir, "src", "App.tsx"))
              expect(exists28).toBe(true)
              const exists29 = yield* fs.exists(path.join(packageDir, "index.html"))
              expect(exists29).toBe(true)
              const exists30 = yield* fs.exists(path.join(packageDir, "postcss.config.mjs"))
              expect(exists30).toBe(false)
              const globalsCss = yield* fs.readFileString(path.join(packageDir, "src", "styles", "globals.css"))
              expect(globalsCss).toContain(":root")
              const appTsconfig = yield* readJsoncFile(path.join(packageDir, "tsconfig.json"))
              expect((yield* decodeTsconfigIncludes(appTsconfig)).include).toContain(
                "../../vitest.aliases.generated.json"
              )
              expect(appTsconfig).toMatchObject({
                compilerOptions: { rootDir: "../..", paths: { "@/*": ["./src/*"] } }
              })

              const viteConfig = yield* fs.readFileString(path.join(packageDir, "vite.config.ts"))
              const vitestConfig = yield* fs.readFileString(path.join(packageDir, "vitest.config.ts"))
              expect(viteConfig).toContain(`"@": fileURLToPath(new URL("./src", import.meta.url))`)
              expect(vitestConfig).toContain(`"@": fileURLToPath(new URL("./src", import.meta.url))`)

              yield* expectIdentityRegistration({ fs, path, rootDir }, "vite-shell", "ViteShell")
            })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "creates service apps with canonical composite checks and JSON dependencies",
      () =>
        withBootstrappedRootConfig(IdentityOnlyRootConfig, ({ path, rootDir }) =>
          Effect.gen(function* () {
            yield* bootstrapIdentityWorkspace(rootDir)

            yield* runCreatePackageCommand([
              "api-service",
              "--type",
              "app",
              "--app-kind",
              "service",
              "--description",
              "An HTTP service app"
            ])

            const packageDir = path.join(rootDir, "apps", "api-service")
            const readJsonFile32 = yield* readJsonFile(path.join(packageDir, "package.json"))
            const generatedPackage = yield* decodeGeneratedPackageManifest(readJsonFile32)
            expect(generatedPackage.scripts).toEqual({
              ...R.remove(ExpectedNextjsAppScripts, "start"),
              dev: "portless api-service.beep sh -c 'bun --watch src/main.ts'",
              "beep:build": "tsrs -p tsconfig.check.json"
            })

            const appTsconfig = yield* readJsoncFile(path.join(packageDir, "tsconfig.json"))
            expect((yield* decodeTsconfigIncludes(appTsconfig)).include).toContain(
              "../../vitest.aliases.generated.json"
            )

            const canonicalTsconfig = yield* decodeTsconfigOptionalReferences(appTsconfig)
            const readJsoncFile33 = yield* readJsoncFile(path.join(packageDir, "tsconfig.check.json"))
            const checkOverlay = yield* decodeTsconfigOptionalReferences(readJsoncFile33)
            expect(referencePathsOf(canonicalTsconfig)).toEqual([
              "../../packages/foundation/modeling/identity/tsconfig.json"
            ])
            expect(referencePathsOf(checkOverlay)).toEqual(referencePathsOf(canonicalTsconfig))
            expect(checkOverlay.compilerOptions).not.toHaveProperty("module")
            expect(checkOverlay.compilerOptions).not.toHaveProperty("moduleResolution")

            const readJsonFile34 = yield* readJsonFile(path.join(packageDir, "turbo.json"))
            expect(readJsonFile34).toEqual(NoEmitTurboConfig)
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "keeps runtime-proof apps package-like",
      () =>
        withBootstrappedRootConfig(IdentityOnlyRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            yield* bootstrapIdentityWorkspace(rootDir)

            yield* runCreatePackageCommand([
              "runtime-proof-lab",
              "--type",
              "app",
              "--app-kind",
              "runtime-proof",
              "--description",
              "A runtime proof harness"
            ])

            const packageDir = path.join(rootDir, "apps", "runtime-proof-lab")
            const readJsonFile35 = yield* readJsonFile(path.join(packageDir, "package.json"))
            const generatedPackage = yield* decodeGeneratedPackageManifest(readJsonFile35)

            expect(generatedPackage.scripts).toMatchObject({
              ...ExpectedGeneratedQualityScripts,
              "beep:build": "tsrs -p tsconfig.check.json",
              "beep:check": DECLARATION_CHECK_COMMAND,
              "beep:test": "bunx --bun vitest run"
            })
            expect(generatedPackage.exports).toMatchObject({
              ".": "./src/index.ts",
              "./package.json": "./package.json"
            })
            const exists36 = yield* fs.exists(path.join(packageDir, "src", "index.ts"))
            expect(exists36).toBe(true)
            const readJsonFile38 = yield* readJsonFile(path.join(packageDir, "turbo.json"))
            expect(readJsonFile38).toEqual(NoEmitTurboConfig)

            const readJsoncFile39 = yield* readJsoncFile(path.join(rootDir, "tsconfig.json"))
            const rootTsconfig = yield* decodeTsconfigPaths(readJsoncFile39)
            expect(rootTsconfig.compilerOptions.paths).toMatchObject({
              "@beep/runtime-proof-lab": ["./apps/runtime-proof-lab/src/index.ts"]
            })
            expect(rootTsconfig.compilerOptions.paths["@beep/runtime-proof-lab/*"]).toBeUndefined()

            yield* expectIdentityRegistration({ fs, path, rootDir }, "runtime-proof-lab", "RuntimeProofLab")
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "creates canonical foundation packages with family metadata and workspace-resolved identity registration",
      () =>
        Effect.andThen(
          temporaryRepository,
          Effect.gen(function* () {
            const rootDir = process.cwd()
            const fs = yield* FileSystem.FileSystem
            const path = yield* Path.Path

            yield* bootstrapFoundationIdentityRoot(rootDir)

            yield* runCreatePackageCommand([
              "schema-kit",
              "--family",
              "foundation",
              "--kind",
              "modeling",
              "--description",
              "A schema helper package"
            ])

            const readJsonFile40 = yield* readJsonFile(path.join(rootDir, "package.json"))
            const rootPackage = yield* decodeRootPackage(readJsonFile40)
            expect(rootPackage.workspaces).toEqual(["packages/foundation/*/*"])

            const readJsonFile41 = yield* readJsonFile(
              path.join(rootDir, "packages", "foundation", "modeling", "schema-kit", "package.json")
            )
            const generatedPackage = yield* decodeFoundationPackageMetadata(readJsonFile41)
            expect(generatedPackage.beep).toEqual({
              family: "foundation",
              kind: "modeling"
            })
            expect(generatedPackage.scripts).toMatchObject(ExpectedGeneratedQualityScripts)

            const readJsoncFile42 = yield* readJsoncFile(path.join(rootDir, "tsconfig.json"))
            const rootTsconfig = yield* decodeTsconfigPaths(readJsoncFile42)
            expect(rootTsconfig.compilerOptions.paths).toMatchObject({
              "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
              "@beep/identity/index": ["./packages/foundation/modeling/identity/src/index.ts"],
              "@beep/schema-kit": ["./packages/foundation/modeling/schema-kit/src/index.ts"]
            })
            expect(rootTsconfig.compilerOptions.paths["@beep/schema-kit/*"]).toBeUndefined()

            const syncpackConfig = yield* fs.readFileString(path.join(rootDir, "syncpack.config.ts"))
            expect(syncpackConfig).toContain(`"packages/foundation/*/*/package.json"`)
            expect(syncpackConfig).not.toContain(`"packages/foundation/modeling/schema-kit/package.json"`)

            yield* expectIdentityRegistration({ fs, path, rootDir }, "schema-kit", "SchemaKit")
          })
        ).pipe(
          Effect.provideServiceEffect(Console.Console, TestConsole.make),
          Effect.orDie,
          Effect.provideServiceEffect(Console.Console, TestConsole.make)
        ),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "creates canonical tooling packages with family metadata",
      () =>
        withBootstrappedRootConfig(
          {
            workspaces: ["packages/foundation/*/*", "packages/tooling/tool/cli"],
            references: ["packages/foundation/modeling/identity", "packages/tooling/tool/cli"],
            paths: {
              "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
              "@beep/identity/index": ["./packages/foundation/modeling/identity/src/index.ts"],
              "@beep/repo-cli": ["./packages/tooling/tool/cli/src/index.ts"],
              "@beep/repo-cli/index": ["./packages/tooling/tool/cli/src/index.ts"]
            },
            syncpackSources: [
              "package.json",
              "packages/foundation/*/*/package.json",
              "packages/tooling/tool/cli/package.json"
            ]
          },
          ({ fs, path, rootDir }) =>
            Effect.gen(function* () {
              yield* bootstrapIdentityWorkspace(rootDir)
              yield* writeJsonFile(path.join(rootDir, "packages", "tooling", "tool", "cli", "package.json"), {
                name: "@beep/repo-cli",
                version: "0.0.0",
                exports: {
                  ".": "./src/index.ts",
                  "./index": "./src/index.ts"
                }
              })
              yield* writeJsonFile(path.join(rootDir, "packages", "tooling", "tool", "cli", "tsconfig.json"), {
                compilerOptions: {
                  outDir: "dist",
                  rootDir: "src"
                },
                include: ["src/**/*.ts"]
              })
              yield* writeTextFile(
                path.join(rootDir, "packages", "tooling", "tool", "cli", "src", "index.ts"),
                "export {};\n"
              )

              yield* runCreatePackageCommand([
                "repo-utils",
                "--family",
                "tooling",
                "--kind",
                "library",
                "--description",
                "Repo helpers"
              ])

              const readJsonFile47 = yield* readJsonFile(path.join(rootDir, "package.json"))
              const rootPackage = yield* decodeRootPackage(readJsonFile47)
              expect(rootPackage.workspaces).toEqual([
                "packages/foundation/*/*",
                "packages/tooling/tool/cli",
                "packages/tooling/library/repo-utils"
              ])
              expect(rootPackage.workspaces).not.toContain("packages/tooling/*/*")

              const readJsonFile48 = yield* readJsonFile(
                path.join(rootDir, "packages", "tooling", "library", "repo-utils", "package.json")
              )
              const generatedPackage = yield* decodeToolingPackageMetadata(readJsonFile48)
              expect(generatedPackage.beep).toEqual({
                family: "tooling",
                kind: "library"
              })

              const readJsoncFile49 = yield* readJsoncFile(path.join(rootDir, "tsconfig.packages.json"))
              const packageRefs = yield* decodeTsconfigReferences(readJsoncFile49)
              expect(A.map(packageRefs.references, (entry) => entry.path)).toEqual([
                "packages/foundation/modeling/identity",
                "packages/tooling/library/repo-utils",
                "packages/tooling/tool/cli"
              ])

              const syncpackConfig = yield* fs.readFileString(path.join(rootDir, "syncpack.config.ts"))
              expect(syncpackConfig).toContain(`"packages/tooling/library/repo-utils/package.json"`)
              expect(syncpackConfig).not.toContain(`"packages/tooling/*/*/package.json"`)
            })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "creates infra packages under packages/tooling/infra with the infra kind",
      () =>
        withBootstrappedRootConfig(
          {
            workspaces: ["packages/foundation/*/*"],
            references: ["packages/foundation/modeling/identity"],
            paths: {
              "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
              "@beep/identity/index": ["./packages/foundation/modeling/identity/src/index.ts"]
            },
            syncpackSources: ["package.json", "packages/foundation/*/*/package.json"]
          },
          ({ fs, path, rootDir }) =>
            Effect.gen(function* () {
              yield* bootstrapIdentityWorkspace(rootDir)

              yield* runCreatePackageCommand([
                "infra-turbo-cache",
                "--family",
                "tooling",
                "--kind",
                "infra",
                "--description",
                "Turbo cache stack"
              ])

              const rootPackageJson = yield* readJsonFile(path.join(rootDir, "package.json"))
              const rootPackage = yield* decodeRootPackage(rootPackageJson)
              expect(rootPackage.workspaces).toEqual([
                "packages/foundation/*/*",
                "packages/tooling/infra/infra-turbo-cache"
              ])

              const generatedPackageJson = yield* readJsonFile(
                path.join(rootDir, "packages", "tooling", "infra", "infra-turbo-cache", "package.json")
              )
              const generatedPackage = yield* decodeToolingPackageMetadata(generatedPackageJson)
              expect(generatedPackage.beep).toEqual({
                family: "tooling",
                kind: "infra"
              })

              const tsconfigPackages = yield* readJsoncFile(path.join(rootDir, "tsconfig.packages.json"))
              const packageRefs = yield* decodeTsconfigReferences(tsconfigPackages)
              expect(A.map(packageRefs.references, (entry) => entry.path)).toEqual([
                "packages/foundation/modeling/identity",
                "packages/tooling/infra/infra-turbo-cache"
              ])

              const syncpackConfig = yield* fs.readFileString(path.join(rootDir, "syncpack.config.ts"))
              expect(syncpackConfig).toContain(`"packages/tooling/infra/infra-turbo-cache/package.json"`)
            })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    )
    it.effect(
      "generates identical context files and registrations in two independent repositories",
      () =>
        Effect.gen(function* () {
          const generate = Effect.scoped(
            withBootstrappedRootConfig(PackageParentRootConfig, ({ fs, path, rootDir }) =>
              Effect.gen(function* () {
                yield* bootstrapIdentityWorkspace(rootDir)
                yield* runCreatePackageCommand([
                  "case-review-domain",
                  "--family",
                  "context",
                  "--description",
                  "Case review"
                ])
                yield* expectIdentityRegistration({ fs, path, rootDir }, "case-review-domain", "CaseReviewDomain")
                const entries = yield* fs.readDirectory(rootDir, { recursive: true })
                const files = yield* Effect.filter(entries, (entry) =>
                  Effect.map(fs.stat(path.join(rootDir, entry)), (info) => info.type === "File")
                )
                expect(files).toContain(path.join("packages", "case-review", "domain", "src", "index.ts"))
                return yield* Effect.forEach(
                  A.sort(files, Str.Order),
                  (entry) => Effect.map(fs.readFile(path.join(rootDir, entry)), (bytes) => ({ entry, bytes })),
                  { concurrency: 1 }
                )
              })
            )
          )
          const first = yield* generate
          const second = yield* generate
          expect(second).toStrictEqual(first)
        }),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "derives each context package directory and manifest from its slice-layer name",
      () =>
        withBootstrappedRootConfig(PackageParentRootConfig, ({ path, rootDir }) =>
          Effect.gen(function* () {
            yield* bootstrapIdentityWorkspace(rootDir)
            for (const layer of ["contract", "domain", "host", "local", "web"]) {
              const name = `case-review-${layer}`
              yield* runCreatePackageCommand([name, "--family", "context", "--description", "Case review"])
              const manifest = yield* readJsonFile(path.join(rootDir, "packages", "case-review", layer, "package.json"))
              expect(manifest).toMatchObject({
                name: `@beep/${name}`,
                beep: { family: "context", context: "case-review", layer },
                scripts: ExpectedGeneratedQualityScripts
              })
            }
          })
        ),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "rejects invalid scaffold options before writing a workspace",
      () =>
        withBootstrappedRootConfig(PackageParentRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            yield* bootstrapIdentityWorkspace(rootDir)
            const cases: ReadonlyArray<readonly [ReadonlyArray<string>, string]> = [
              [["--type", "unknown"], "Invalid package type"],
              [["--app-kind", "vite"], "--app-kind is only valid"],
              [["--type", "app"], "--type app requires"],
              [["--type", "app", "--app-kind", "unknown"], "Invalid app kind"],
              [["--type", "app", "--app-kind", "vite", "--family", "drivers"], "--family is only valid"],
              [["--family", "unknown"], "Invalid package family"],
              [["--kind", "tool"], "requires --family"],
              [["--family", "foundation", "--kind", "unknown"], "Invalid foundation kind"],
              [["--family", "tooling", "--kind", "unknown"], "Invalid tooling kind"],
              [["--family", "drivers", "--kind", "tool"], "Drivers packages are a flat family"],
              [["--family", "ecosystem", "--kind", "tool"], "Ecosystem packages are a flat family"],
              [["--family", "tooling", "--kind", "tool", "--parent-dir", "apps"], "omit --parent-dir"],
              [["--dir-name", "../bad"], "Invalid dir name"],
              [["--parent-dir", "../bad"], "Invalid parent dir"]
            ]
            for (const [flags, message] of cases) {
              const result = yield* runCreatePackageCommand(["bad-options", ...flags]).pipe(
                Effect.match({ onFailure: toFailureMessage, onSuccess: () => "success" })
              )
              expect(result).toContain(message)
            }
            const created = yield* fs.exists(path.join(rootDir, "packages", "tooling", "library", "bad-options"))
            expect(created).toBe(false)
          })
        ),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "rejects conflicting slice flags and missing ownership before creating files",
      () =>
        withBootstrappedRootConfig(PackageParentRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            yield* bootstrapIdentityWorkspace(rootDir)
            for (const args of [
              ["review-server", "--family", "context"],
              ["law-practice-domain", "--parent-dir", "packages/law-practice", "--dir-name", "domain"],
              ["drivers-host", "--family", "context"],
              ["review-domain", "--family", "context", "--kind", "tool"],
              ["review-domain", "--family", "context", "--dir-name", "host"],
              ["review-domain", "--family", "context", "--parent-dir", "packages/other"],
              ["review-domain", "--parent-dir", "packages/review", "--dir-name", "domain"]
            ]) {
              const result = yield* runCreatePackageCommand(args).pipe(
                Effect.match({ onFailure: toFailureMessage, onSuccess: () => "success" })
              )
              expect(result).toContain("--family context")
            }
            const created = yield* fs.exists(path.join(rootDir, "packages", "review"))
            expect(created).toBe(false)
          })
        ),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "creates canonical driver packages with flat family metadata",
      () =>
        withBootstrappedRootConfig(
          {
            workspaces: ["packages/foundation/*/*", "packages/drivers/*"],
            references: ["packages/foundation/modeling/identity"],
            paths: {
              "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
              "@beep/identity/index": ["./packages/foundation/modeling/identity/src/index.ts"]
            },
            syncpackSources: ["package.json", "packages/foundation/*/*/package.json", "packages/drivers/*/package.json"]
          },
          ({ fs, path, rootDir }) =>
            Effect.gen(function* () {
              yield* bootstrapIdentityWorkspace(rootDir)

              yield* runCreatePackageCommand(["tika", "--family", "drivers", "--description", "Tika driver package"])

              const readJsonFile50 = yield* readJsonFile(path.join(rootDir, "package.json"))
              const rootPackage = yield* decodeRootPackage(readJsonFile50)
              expect(rootPackage.workspaces).toEqual(["packages/foundation/*/*", "packages/drivers/*"])

              const readJsonFile51 = yield* readJsonFile(
                path.join(rootDir, "packages", "drivers", "tika", "package.json")
              )
              const generatedPackage = yield* decodeDriverPackageMetadata(readJsonFile51)
              expect(generatedPackage.beep).toEqual({
                family: "drivers"
              })
              expect(generatedPackage.exports).toEqual({ "./package.json": "./package.json", ".": "./src/index.ts" })
              expect(generatedPackage.publishConfig.exports).toEqual({
                "./package.json": "./package.json",
                ".": "./dist/index.js"
              })
              expect(generatedPackage.scripts).toMatchObject(ExpectedGeneratedQualityScripts)

              const readJsoncFile52 = yield* readJsoncFile(path.join(rootDir, "tsconfig.json"))
              const rootTsconfig = yield* decodeTsconfigPaths(readJsoncFile52)
              expect(rootTsconfig.compilerOptions.paths).toMatchObject({
                "@beep/tika": ["./packages/drivers/tika/src/index.ts"]
              })
              expect(rootTsconfig.compilerOptions.paths["@beep/tika/*"]).toBeUndefined()

              const syncpackConfig = yield* fs.readFileString(path.join(rootDir, "syncpack.config.ts"))
              expect(syncpackConfig).toContain(`"packages/drivers/*/package.json"`)
              expect(syncpackConfig).not.toContain(`"packages/drivers/tika/package.json"`)

              yield* expectIdentityRegistration({ fs, path, rootDir }, "tika", "Tika")
            })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    )

    it.effect(
      "creates polarity-correct ecosystem packages with flat family metadata",
      () =>
        withBootstrappedRootConfig(
          {
            workspaces: ["packages/foundation/*/*", "packages/ecosystem/*"],
            references: ["packages/foundation/modeling/identity"],
            paths: {
              "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
              "@beep/identity/index": ["./packages/foundation/modeling/identity/src/index.ts"]
            },
            syncpackSources: [
              "package.json",
              "packages/foundation/*/*/package.json",
              "packages/ecosystem/*/package.json"
            ]
          },
          ({ fs, path, rootDir }) =>
            Effect.gen(function* () {
              yield* bootstrapIdentityWorkspace(rootDir)

              yield* runCreatePackageCommand([
                "portable-effect",
                "--family",
                "ecosystem",
                "--description",
                "Portable Effect library"
              ])

              const readJsonFile53 = yield* readJsonFile(path.join(rootDir, "package.json"))
              const rootPackage = yield* decodeRootPackage(readJsonFile53)
              expect(rootPackage.workspaces).toEqual(["packages/foundation/*/*", "packages/ecosystem/*"])

              const readJsonFile54 = yield* readJsonFile(
                path.join(rootDir, "packages", "ecosystem", "portable-effect", "package.json")
              )
              const generatedPackage = yield* decodeEcosystemPackageMetadata(readJsonFile54)
              expect(generatedPackage.beep).toEqual({ family: "ecosystem" })
              expect(generatedPackage.beep.kind).toBeUndefined()
              expect(generatedPackage.sideEffects).toBe(false)
              expect(generatedPackage.exports).toEqual({
                "./package.json": "./package.json",
                ".": "./src/index.ts"
              })
              expect(generatedPackage.files).toEqual([
                "dist/**/*.js",
                "dist/**/*.js.map",
                "dist/**/*.d.ts",
                "dist/**/*.d.ts.map"
              ])
              expect(generatedPackage.publishConfig).toEqual({
                access: "public",
                provenance: true,
                exports: {
                  "./package.json": "./package.json",
                  ".": "./dist/index.js"
                }
              })
              expect(generatedPackage.dependencies).toBeUndefined()
              expect(generatedPackage.peerDependencies).toEqual({ effect: "4.0.0-beta.106" })
              expect(generatedPackage.optionalDependencies).toBeUndefined()
              expect(generatedPackage.bundledDependencies).toBeUndefined()
              expect(generatedPackage.bundleDependencies).toBeUndefined()
              expect(generatedPackage.devDependencies.effect).toBe("catalog:")
              expect(generatedPackage.scripts).toMatchObject(ExpectedGeneratedQualityScripts)

              const ecosystemPackageDir = path.join(rootDir, "packages", "ecosystem", "portable-effect")
              const readJsoncFile55 = yield* readJsoncFile(path.join(ecosystemPackageDir, "tsconfig.json"))
              const productionTsconfig = yield* decodeEcosystemProductionTsconfig(readJsoncFile55)
              const readJsoncFile56 = yield* readJsoncFile(path.join(ecosystemPackageDir, "tsconfig.test.json"))
              const testTsconfig = yield* decodeEcosystemTestTsconfig(readJsoncFile56)
              const readJsoncFile57 = yield* readJsoncFile(path.join(rootDir, "tsconfig.base.json"))
              const rootTypeScriptPlugins = yield* decodeTypeScriptPluginsConfig(readJsoncFile57)
              const expectedEcosystemPlugins = yield* withSanctionedEcosystemDiagnosticDelta(
                rootTypeScriptPlugins.compilerOptions.plugins
              )
              expect(productionTsconfig.compilerOptions.stripInternal).toBe(true)
              expect(productionTsconfig.compilerOptions.plugins).toEqual(expectedEcosystemPlugins)
              expect(testTsconfig.compilerOptions.plugins).toEqual(expectedEcosystemPlugins)

              const syncpackConfig = yield* fs.readFileString(path.join(rootDir, "syncpack.config.ts"))
              expect(syncpackConfig).toContain(`"packages/ecosystem/*/package.json"`)
              expect(syncpackConfig).not.toContain(`"packages/ecosystem/portable-effect/package.json"`)
            })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    )

    for (const [parent, moduleName] of [
      ["apps", "identity"],
      ["apps/services", "FreshSvcId"],
      ["services", "FreshSvcId"]
    ] as const) {
      it.effect(
        `keeps service preview, imports and registry aligned under ${parent}`,
        () =>
          withBootstrappedRootConfig(FoundationIdentityRootConfig, ({ fs, path, rootDir }) =>
            Effect.gen(function* () {
              yield* bootstrapIdentityWorkspace(rootDir)
              const args = [
                "fresh-svc",
                "--type",
                "app",
                "--app-kind",
                "service",
                "--parent-dir",
                parent,
                "--description",
                "A fresh service app"
              ]
              yield* runCreatePackageCommand([...args, "--dry-run"])
              const preview = yield* TestConsole.logLines
              expect(A.join(A.map(preview, String), "\n")).toContain(`src/internal/${moduleName}.ts`)
              yield* runCreatePackageCommand(args)
              const src = path.join(rootDir, parent, "fresh-svc", "src")
              const leaf = yield* fs.readFileString(path.join(src, "internal", `${moduleName}.ts`))
              const api = yield* fs.readFileString(path.join(src, "Api.ts"))
              expect(leaf).toContain(`from "@/internal/${moduleName}"`)
              expect(api).toContain(`from "./internal/${moduleName}.ts"`)
              yield* Command.runWith(lintCommand, { version: "0.0.0" })(["identity-registry"])
            })
          ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
        CreatePackageTestTimeoutMs
      )
    }

    it.effect(
      "scaffolds a library and a service app that pass the repo gates create-package owns",
      () =>
        withBootstrappedRootConfig(FoundationIdentityRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            const aliasesPath = path.join(rootDir, "vitest.aliases.generated.json")
            const boundariesPath = path.join(rootDir, "ledgers", "fallow.boundaries.generated.jsonc")
            const libraryDir = path.join(rootDir, "packages", "foundation", "modeling", "fresh-lib")
            const serviceDir = path.join(rootDir, "apps", "fresh-svc")
            const created = ["@beep/fresh-lib", "@beep/fresh-svc"]

            yield* bootstrapIdentityWorkspace(rootDir)
            yield* writeTextFile(aliasesPath, "{}\n")
            yield* writeTextFile(boundariesPath, "{}\n")

            yield* runCreatePackageCommand([
              "fresh-lib",
              "--family",
              "foundation",
              "--kind",
              "modeling",
              "--description",
              "A fresh library"
            ])
            const serviceArgs = [
              "fresh-svc",
              "--type",
              "app",
              "--app-kind",
              "service",
              "--description",
              "A fresh service app"
            ]
            yield* runCreatePackageCommand([...serviceArgs, "--dry-run"])
            const preview = yield* TestConsole.logLines
            expect(A.join(A.map(preview, String), "\n")).toContain("src/internal/identity.ts")
            const createdDuringPreview = yield* fs.exists(serviceDir)
            expect(createdDuringPreview).toBe(false)
            yield* runCreatePackageCommand(serviceArgs)
            const leaf = yield* fs.readFileString(path.join(serviceDir, "src", "internal", "identity.ts"))
            expect(leaf).toContain("Package identity for fresh-svc.")
            expect(leaf).toContain("@beep/fresh-svc/Api/Health")
            expect(leaf).toContain('import { $BeepId } from "@beep/identity/Root"')
            expect(leaf).toContain('import { $FreshSvcId } from "@/internal/identity"')
            expect(leaf).toContain('export const $FreshSvcId = /*#__PURE__*/ $BeepId.create("fresh-svc")')
            const api = yield* fs.readFileString(path.join(serviceDir, "src", "Api.ts"))
            const runtime = yield* fs.readFileString(path.join(serviceDir, "src", "runtime", "Layer.ts"))
            expect(A.join([leaf, api, runtime], "\n")).not.toContain(" @beep/fresh-svc")
            expect(api).toContain('import { $FreshSvcId } from "./internal/identity.ts"')
            expect(api).toContain('$FreshSvcId.create("Api")')
            expect(api).not.toContain("@beep/identity/packages")
            yield* Command.runWith(lintCommand, { version: "0.0.0" })(["identity-registry"])

            yield* fs.writeFileString(
              path.join(rootDir, "packages", "foundation", "modeling", "fresh-lib", "src", "Private.ts"),
              "export const privateValue = 1\n"
            )
            const check = yield* syncTsconfigAtRoot(rootDir, TsconfigSyncRunOptionsCheck.make({ mode: "check" }))
            expect(check.changedFiles).toBe(0)
            const readJsoncFile58 = yield* readJsoncFile(path.join(rootDir, "tsconfig.json"))
            const rootPaths = yield* decodeTsconfigPaths(readJsoncFile58)
            const readJsonFile59 = yield* readJsonFile(aliasesPath)
            expect(readJsonFile59).toEqual(rootPaths.compilerOptions.paths)
            expect(R.keys(rootPaths.compilerOptions.paths)).toContain("@beep/fresh-lib")
            expect(rootPaths.compilerOptions.paths["@beep/fresh-lib/*"]).toBeUndefined()
            expect(rootPaths.compilerOptions.paths["@beep/fresh-lib/Private"]).toBeUndefined()
            const boundaries = yield* fs.readFileString(boundariesPath)
            expect(boundaries).toContain(`"packages/foundation/modeling/fresh-lib/src/**"`)
            expect(boundaries).toContain(`"apps/fresh-svc/src/**"`)

            for (const [laneId, partitions] of [
              ["lint", ["lint-a", "lint-b"]],
              [
                "test-unit",
                [
                  "repo-cli-1",
                  "repo-cli-2",
                  "repo-cli-3",
                  "repo-cli-4",
                  "repo-cli-5",
                  "repo-cli-6",
                  "repo-cli-7",
                  "repo-cli-8",
                  "repo-cli-9",
                  "repo-cli-10",
                  "repo-cli-11",
                  "repo-cli-12",
                  "repo-cli-13",
                  "repo-cli-14",
                  "law-practice",
                  "unit-a",
                  "unit-b",
                  "unit-c",
                  "unit-d",
                  "unit-e",
                  "unit-f",
                  "unit-g",
                  "unit-h"
                ]
              ]
            ] as const) {
              const taskPackages = pipe(
                CI_LANE_PARTITIONS,
                A.filter((partition) => partition.lane === laneId),
                A.flatMap((partition) => partition.packages),
                A.dedupe,
                A.appendAll(created)
              )
              const proofs = yield* Effect.forEach(
                partitions,
                (partition) => proveCiLanePartition(laneId, partition, taskPackages, taskPackages, taskPackages, false),
                { concurrency: 1 }
              )
              for (const packageName of created) {
                expect(A.length(A.filter(proofs, (proof) => A.contains(proof.packages, packageName)))).toBe(1)
              }
            }

            const argument = Str.split("\n")
            const readFileString3 = yield* fs.readFileString(path.join(libraryDir, "src", "index.ts"))
            const libraryIndex = argument(readFileString3)
            expect(A.filter(libraryIndex, Str.startsWith("export "))).toStrictEqual(["export {}"])
            expect(libraryIndex).toContain(" * Package entry point for `@beep/fresh-lib`.")
            expect(A.some(libraryIndex, Str.startsWith(" * @packageDocumentation"))).toBe(true)

            for (const filePath of [
              path.join(serviceDir, "src", "Api.ts"),
              path.join(serviceDir, "src", "internal", "identity.ts"),
              path.join(serviceDir, "src", "runtime", "Layer.ts")
            ]) {
              const argument1 = Str.split("\n")
              const readFileString4 = yield* fs.readFileString(filePath)
              const lines = argument1(readFileString4)
              const exportCount = A.length(A.filter(lines, Str.startsWith("export ")))
              expect(exportCount).toBeGreaterThan(0)
              expect(A.length(A.filter(lines, Str.startsWith(" * **Example** (")))).toBe(exportCount)
              expect(A.some(lines, Str.startsWith(" * @packageDocumentation"))).toBe(true)
            }

            const readJsonFile60 = yield* readJsonFile(path.join(libraryDir, "package.json"))
            const libraryManifest = yield* decodeGeneratedPackageManifest(readJsonFile60)
            expect(libraryManifest.devDependencies?.["bun-types"]).toBe("catalog:")
            const libraryTest = yield* fs.readFileString(path.join(libraryDir, "test", "index.test.ts"))
            expect(libraryTest).toContain(`from "@beep/fresh-lib"`)
            expect(libraryTest).toContain(`from "@effect/vitest"`)
            expect(libraryTest).toContain(`from "effect/Effect"`)
            const exists61 = yield* fs.exists(path.join(libraryDir, "test", ".gitkeep"))
            expect(exists61).toBe(false)
            const readJsonFile62 = yield* readJsonFile(path.join(serviceDir, "package.json"))
            const serviceManifest = yield* decodeGeneratedPackageManifest(readJsonFile62)
            expect(R.keys(serviceManifest.devDependencies ?? {})).not.toContain("@beep/test-runner")

            const serviceMain = yield* fs.readFileString(path.join(serviceDir, "src", "main.ts"))
            expect(serviceMain).toContain(`Config.Port("PORT")`)
            for (const [filePath, family, module] of [
              ["src/Api.ts", "http-api", "HttpApi"],
              ["src/Api.ts", "http-api", "HttpApiEndpoint"],
              ["src/Api.ts", "http-api", "HttpApiGroup"],
              ["src/runtime/Layer.ts", "http-api", "HttpApiBuilder"],
              ["src/main.ts", "http", "HttpRouter"],
              ["test/health.test.ts", "http", "FetchHttpClient"],
              ["test/health.test.ts", "http", "HttpClient"],
              ["test/health.test.ts", "http", "HttpRouter"],
              ["test/health.test.ts", "http", "HttpServer"]
            ] as const) {
              const source = yield* fs.readFileString(path.join(serviceDir, filePath))
              expect(source).not.toMatch(/from\s+["']effect(?:\/http(?:-api)?)?["']/u)
              expect(source).toContain(`import * as ${module} from "effect/${family}/${module}"`)
            }
            const serviceTest = yield* fs.readFileString(path.join(serviceDir, "test", "health.test.ts"))
            expect(serviceTest).toContain(`Match.tag("InetAddressV4", "InetAddressV6"`)
            expect(serviceTest).toContain(`it.layer(TestLayer, { timeout: "10 seconds" })`)
            expect(serviceTest).not.toContain("Effect.scoped")
            expect(serviceTest).not.toContain("@beep/test-runner")
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    )
  })
})
