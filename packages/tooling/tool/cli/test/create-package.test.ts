import { Jsonc } from "@beep/jsonc/Jsonc";
import {
  applyCanonicalSliceOperationPlan,
  architectureCommand,
  encodeCanonicalSliceOperationPlanJson,
  makeModelFirstContextOperationPlan,
} from "@beep/repo-cli/commands/Architecture";
import { CI_LANE_PARTITIONS, proveCiLanePartition } from "@beep/repo-cli/commands/Ci";
import {
  CreatePackageScripts,
  createPackageCommand,
  registerScaffoldedWorkspaces,
} from "@beep/repo-cli/commands/CreatePackage";
import { CreatePackageIdentityRegistration } from "@beep/repo-cli/commands/CreatePackage/internal/IdentityRegistration";
import { syncTsconfigAtRoot, TsconfigSyncRunOptionsCheck } from "@beep/repo-cli/commands/TsconfigSync";
import { workspaceSubject } from "@beep/repo-cli-kit/CheckoutSubject";
import { DECLARATION_CHECK_COMMAND } from "@beep/repo-cli-kit/package-scripts/PackageScripts.schemas";
import { FsUtilsLive, findRepoRoot, TSMorphServiceLive } from "@beep/repo-utils";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { A, Str } from "@beep/utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as TestConsole from "effect/testing/TestConsole";
import { currentCheckoutInventory, skipWhenCheckoutPruned } from "./support/CheckoutSkip.ts";
import { temporaryWorkingDirectory } from "./support/CommandTest.ts";

const UnknownJson = S.fromJsonString(S.Unknown);
const OIP_WEB = "@beep/oip-web";

const CommandPlatformLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);
const CommandTestLayer = Layer.mergeAll(
  CommandPlatformLayer,
  FsUtilsLive.pipe(Layer.provideMerge(CommandPlatformLayer)),
  TSMorphServiceLive.pipe(Layer.provideMerge(CommandPlatformLayer))
);
const runCreatePackageCommandRaw = Command.runWith(createPackageCommand, { version: "0.0.0" });
const runArchitectureCommand = Command.runWith(architectureCommand, { version: "0.0.0" });
const shouldAppendSkipLockfile = (args: ReadonlyArray<string>): boolean =>
  !A.some(args, (arg) => arg === "--dry-run" || arg === "--skip-lockfile");
const runCreatePackageCommand = (args: ReadonlyArray<string>) =>
  runCreatePackageCommandRaw(shouldAppendSkipLockfile(args) ? [...args, "--skip-lockfile"] : args);
const encodeJson = S.encodeUnknownEffect(UnknownJson);
const decodeUnknownJson = S.decodeUnknownEffect(UnknownJson);
const CreatePackageTestTimeoutMs = 30_000;
const RootPackage = S.Struct({
  workspaces: S.Array(S.String),
});
const TsconfigReferences = S.Struct({
  references: S.Array(
    S.Struct({
      path: S.String,
    })
  ),
});
const PackageScripts = S.Struct({
  scripts: S.Record(S.String, S.String),
});
// A package tsconfig or its check overlay: `references` is optional because a
// package with no workspace dependencies never gains the key.
const TsconfigOptionalReferences = S.Struct({
  references: S.Struct({ path: S.String }).pipe(S.Array, S.optionalKey),
  compilerOptions: S.Record(S.String, S.Unknown),
});
const decodeTsconfigOptionalReferences = S.decodeUnknownEffect(TsconfigOptionalReferences);
const referencePathsOf = (tsconfig: typeof TsconfigOptionalReferences.Type): ReadonlyArray<string> =>
  A.map(tsconfig.references ?? [], (entry) => entry.path);
const TsconfigPaths = S.Struct({
  compilerOptions: S.Struct({
    paths: S.Record(S.String, S.Array(S.String)),
  }),
});
const TsconfigIncludes = S.Struct({
  include: S.Array(S.String),
});
const StoriesTsconfig = S.Struct({
  include: S.Array(S.String),
  compilerOptions: S.Struct({
    module: S.tag("ESNext"),
    moduleResolution: S.tag("Bundler"),
    rootDir: S.String,
    types: S.Array(S.String),
  }),
});
const encodeStoriesTsconfigEffect = S.encodeEffect(StoriesTsconfig);
const StoriesDirectoryTsconfig = S.Struct({
  extends: S.tag("../tsconfig.stories.json"),
});
const encodeStoriesDirectoryTsconfigEffect = S.encodeEffect(StoriesDirectoryTsconfig);
const TypeScriptPluginsConfig = S.Struct({
  compilerOptions: S.Struct({
    plugins: S.Array(S.Record(S.String, S.Unknown)),
  }),
});
const GeneratedPackageManifest = S.Struct({
  scripts: S.Record(S.String, S.String),
  exports: S.optionalKey(S.Unknown),
  files: S.optionalKey(S.Unknown),
  publishConfig: S.optionalKey(S.Unknown),
  dependencies: S.optionalKey(S.Record(S.String, S.String)),
  devDependencies: S.optionalKey(S.Record(S.String, S.String)),
});
const FoundationPackageMetadata = S.Struct({
  beep: S.Struct({
    family: S.tag("foundation"),
    kind: S.Literals(["primitive", "modeling", "capability", "ui-system"] as const),
  }),
  scripts: S.Record(S.String, S.String),
});
const ToolingPackageMetadata = S.Struct({
  beep: S.Struct({
    family: S.tag("tooling"),
    kind: S.Literals(["library", "tool", "policy-pack", "test-kit", "infra"] as const),
  }),
  scripts: S.Record(S.String, S.String),
});
const DriverPackageMetadata = S.Struct({
  beep: S.Struct({
    family: S.tag("drivers"),
  }),
  scripts: S.Record(S.String, S.String),
  publishConfig: S.Struct({ exports: S.Record(S.String, S.NullOr(S.String)) }),
});
const EcosystemPackageMetadata = S.Struct({
  private: S.tag(true),
  beep: S.Struct({
    family: S.tag("ecosystem"),
    kind: S.optionalKey(S.String),
  }),
  sideEffects: S.tag(false),
  exports: S.Record(S.String, S.String),
  files: S.Array(S.String),
  publishConfig: S.Struct({
    access: S.tag("public"),
    provenance: S.tag(true),
    exports: S.Record(S.String, S.String),
  }),
  scripts: S.Record(S.String, S.String),
  dependencies: S.optionalKey(S.Record(S.String, S.String)),
  peerDependencies: S.Record(S.String, S.String),
  optionalDependencies: S.optionalKey(S.Record(S.String, S.String)),
  bundledDependencies: S.optionalKey(S.Unknown),
  bundleDependencies: S.optionalKey(S.Unknown),
  devDependencies: S.Record(S.String, S.String),
});
const EcosystemProductionTsconfig = S.Struct({
  compilerOptions: S.Struct({
    stripInternal: S.tag(true),
    plugins: S.Array(S.Record(S.String, S.Unknown)),
  }),
});
const EcosystemTestTsconfig = S.Struct({
  compilerOptions: S.Struct({
    plugins: S.Array(S.Record(S.String, S.Unknown)),
  }),
});

const decodeRootPackage = S.decodeUnknownEffect(RootPackage);
const decodeTsconfigReferences = S.decodeUnknownEffect(TsconfigReferences);
const decodeTsconfigPaths = S.decodeUnknownEffect(TsconfigPaths);
const decodeTsconfigIncludes = S.decodeUnknownEffect(TsconfigIncludes);
const decodeStoriesTsconfig = S.decodeUnknownEffect(StoriesTsconfig);
const decodeStoriesDirectoryTsconfig = S.decodeUnknownEffect(StoriesDirectoryTsconfig);
const decodeTypeScriptPluginsConfig = S.decodeUnknownEffect(TypeScriptPluginsConfig);
const decodePackageScripts = S.decodeUnknownEffect(PackageScripts);
const ToolPackageManifest = S.Struct({
  scripts: S.Record(S.String, S.String),
  dependencies: S.Record(S.String, S.String),
});
const decodeToolPackageManifest = S.decodeUnknownEffect(ToolPackageManifest);
const decodeGeneratedPackageManifest = S.decodeUnknownEffect(GeneratedPackageManifest);
const decodeFoundationPackageMetadata = S.decodeUnknownEffect(FoundationPackageMetadata);
const decodeToolingPackageMetadata = S.decodeUnknownEffect(ToolingPackageMetadata);
const decodeDriverPackageMetadata = S.decodeUnknownEffect(DriverPackageMetadata);
const decodeEcosystemPackageMetadata = S.decodeUnknownEffect(EcosystemPackageMetadata);
const decodeEcosystemProductionTsconfig = S.decodeUnknownEffect(EcosystemProductionTsconfig);
const decodeEcosystemTestTsconfig = S.decodeUnknownEffect(EcosystemTestTsconfig);
const decodeUnknownRecord = S.decodeUnknownEffect(S.Record(S.String, S.Unknown));
const StoriesTsconfigArbitrary = Arbitrary.schema(StoriesTsconfig);
const StoriesDirectoryTsconfigArbitrary = Arbitrary.schema(StoriesDirectoryTsconfig);
const TestRootTypeScriptPlugins = [
  {
    name: "@effect/language-service",
    namespaceImportPackages: ["effect", "@effect/*", "@beep/*"],
    includeSuggestionsInTsc: true,
    importAliases: {
      Array: "A",
      Schema: "S",
    },
    diagnosticSeverity: {
      canonicalFixtureRule: "error",
      missedPipeableOpportunity: "error",
      missingPipeableSignature: "error",
    },
  },
  {
    name: "canonical-fixture-plugin",
    fixtureOption: true,
  },
];
type TypeScriptPluginConfig = (typeof TypeScriptPluginsConfig.Type)["compilerOptions"]["plugins"][number];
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
              missingPipeableSignature: "off",
            },
          }
        : plugin;
    }),
    { concurrency: 1 }
  );
});
const NoEmitTurboConfig = {
  $schema: "https://v2-11-8.turborepo.dev/schema.json",
  extends: ["//"],
  tasks: { build: { outputs: [] }, check: { dependsOn: ["^build"] } },
};
// Bundler apps keep `check` off their own `next build` / `vite build`.
const BundlerTurboConfig = {
  $schema: "https://v2-11-8.turborepo.dev/schema.json",
  extends: ["//"],
  tasks: { check: { dependsOn: ["^build"] } },
};

const ExpectedGeneratedQualityScripts = {
  "beep:build": "tsrs -p tsconfig.json --emitDeclarationOnly",
  "beep:check": "tsrs -p tsconfig.json --emitDeclarationOnly && bun run beep:check:tests",
  "beep:check:tests": "tsrs -p tsconfig.test.json --noEmit",
  "beep:docgen": "bunx --bun --no-install docgen",
  docgen: "bun run beep:docgen",
  "beep:lint": "biome check .",
  "beep:lint:fix": "biome check . --write",
  "beep:test": "bunx --bun vitest run --passWithNoTests --exclude=test/integration/**",
  "beep:test:integration": "bunx --bun vitest run test/integration --passWithNoTests",
  build: "bun run beep:build",
  check: "beep-cli gate run check",
  coverage: "bunx vitest run --coverage --exclude=test/integration/**",
  "lint:deprecated-apis": "beep-cli lint deprecated-apis --package .",
  "lint:jsdoc": "beep-cli lint jsdoc --package .",
  "lint:laws": "beep-cli lint laws --package .",
  "package-test-typecheck": "beep-cli quality test-tsgo-package",
  lint: "bun run beep:lint",
  "lint:fix": "bun run beep:lint:fix",
  test: "bun run beep:test",
  "test:integration": "bun run beep:test:integration",
} as const;
const ExpectedGeneratedStoriesQualityScripts = {
  ...ExpectedGeneratedQualityScripts,
  "beep:check": "tsrs -p tsconfig.json --emitDeclarationOnly && bun run beep:check:tests && bun run beep:check:stories",
  "beep:check:stories": "tsrs -p tsconfig.stories.json --noEmit",
} as const;
const ExpectedNextjsAppScripts = {
  dev: "portless marketing-web.beep next dev --turbopack",
  "beep:build": "next build --turbopack",
  "beep:check": DECLARATION_CHECK_COMMAND,
  "beep:lint": "biome check .",
  "beep:lint:fix": "biome check . --write",
  "beep:test": "bunx --bun vitest run",
  build: "bun run beep:build",
  check: "beep-cli gate run check",
  coverage: "bunx vitest run --coverage",
  "lint:deprecated-apis": "beep-cli lint deprecated-apis --package .",
  "lint:jsdoc": "beep-cli lint jsdoc --package .",
  "lint:laws": "beep-cli lint laws --package .",
  "package-test-typecheck": "beep-cli quality test-tsgo-package",
  lint: "bun run beep:lint",
  "lint:fix": "bun run beep:lint:fix",
  start: "next start",
  test: "bun run beep:test",
} as const;
const ExpectedTauriAppScripts = {
  dev: "portless desktop-shell.beep sh -c 'vite --host 127.0.0.1 --port \"${PORT:-1420}\" --strictPort'",
  "dev:tauri": "tauri dev",
  "beep:build": "vite build",
  "beep:check": DECLARATION_CHECK_COMMAND,
  "beep:lint": "biome check .",
  "beep:lint:fix": "biome check . --write",
  "beep:test": "bunx --bun vitest run",
  build: "bun run beep:build",
  check: "beep-cli gate run check",
  coverage: "bunx vitest run --coverage",
  "lint:deprecated-apis": "beep-cli lint deprecated-apis --package .",
  "lint:jsdoc": "beep-cli lint jsdoc --package .",
  "lint:laws": "beep-cli lint laws --package .",
  "package-test-typecheck": "beep-cli quality test-tsgo-package",
  lint: "bun run beep:lint",
  "lint:fix": "bun run beep:lint:fix",
  test: "bun run beep:test",
} as const;

it.layer(CommandTestLayer, { concurrent: false, timeout: "30 seconds" })((it) => {
  describe("create-package script writers", () => {
    it("renders the literal canonical block for library, tool and ecosystem packages", () => {
      for (const kind of ["library", "ecosystem"] as const) {
        expect(CreatePackageScripts.package(kind, false)).toEqual(ExpectedGeneratedQualityScripts);
      }
      // A tool has no `test:integration` task, and since #2526 removed `beep:audit` (the only script that
      // called `bun run beep:test:integration`) nothing pulls that implementation into the block either.
      expect(CreatePackageScripts.package("tool", false)).toEqual(
        pipe(ExpectedGeneratedQualityScripts, R.remove("test:integration"), R.remove("beep:test:integration"))
      );
      expect(CreatePackageScripts.package("library", true)).toEqual(ExpectedGeneratedStoriesQualityScripts);
    });
    it("renders application and lab blocks without codegen placeholders or unneeded derived tasks", () => {
      expect({
        ...CreatePackageScripts.app(
          "portless marketing-web.beep next dev --turbopack",
          "next build --turbopack",
          false
        ),
        start: "next start",
      }).toEqual(ExpectedNextjsAppScripts);
      expect({
        ...CreatePackageScripts.app(
          "portless desktop-shell.beep sh -c 'vite --host 127.0.0.1 --port \"${PORT:-1420}\" --strictPort'",
          "vite build",
          false
        ),
        "dev:tauri": "tauri dev",
      }).toEqual(ExpectedTauriAppScripts);
      expect(
        CreatePackageScripts.app("portless example.labs.beep bun src/main.ts", "tsrs -p tsconfig.check.json", true)
      ).toEqual({
        dev: "portless example.labs.beep bun src/main.ts",
        "beep:build": "tsrs -p tsconfig.check.json",
        "beep:check": DECLARATION_CHECK_COMMAND,
        "beep:coverage": "bunx vitest run --coverage --exclude=test/integration/**",
        "beep:lint": "biome check .",
        "beep:lint:fix": "biome check . --write",
        "beep:test": "bunx --bun vitest run",
        build: "bun run beep:build",
        check: "beep-cli gate run check",
        coverage: "bun run beep:coverage",
        lint: "bun run beep:lint",
        "lint:fix": "bun run beep:lint:fix",
        "lint:deprecated-apis": "beep-cli lint deprecated-apis --package .",
        "lint:laws": "beep-cli lint laws --package .",
        "package-test-typecheck": "beep-cli quality test-tsgo-package",
        test: "bun run beep:test",
      });
      expect(
        CreatePackageScripts.app("portless api.beep bun src/main.ts", "tsrs -p tsconfig.check.json", false)
      ).toEqual({
        ...R.remove(ExpectedNextjsAppScripts, "start"),
        dev: "portless api.beep bun src/main.ts",
        "beep:build": "tsrs -p tsconfig.check.json",
      });
    });
  });

  const temporaryRepository = Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* temporaryWorkingDirectory;
    yield* fs.makeDirectory(path.join(directory, ".git"), { recursive: true });
    return directory;
  });

  const writeTextFile = Effect.fn(function* (filePath: string, content: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.makeDirectory(path.dirname(filePath), { recursive: true });
    yield* fs.writeFileString(filePath, content);
  });

  const writeJsonFile = Effect.fn(function* (filePath: string, value: unknown) {
    yield* writeTextFile(filePath, `${yield* encodeJson(value)}\n`);
  });

  const readJsonFile = Effect.fn(function* (filePath: string) {
    const fs = yield* FileSystem.FileSystem;
    const readFileString1 = yield* fs.readFileString(filePath);
    return yield* decodeUnknownJson(readFileString1);
  });

  const readJsoncFile = Effect.fn(function* (filePath: string) {
    const fs = yield* FileSystem.FileSystem;
    const readFileString2 = yield* fs.readFileString(filePath);
    return yield* Jsonc.parse(readFileString2);
  });

  const toFailureMessage = (error: unknown): string =>
    typeof error === "object" && error !== null && "message" in error && typeof error.message === "string"
      ? error.message
      : String(error);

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
    );

  const IdentityRegistryWithLabMarkers = `import * as Identity from "./Id.ts";

export const $I = {
  compose: (..._segments: ReadonlyArray<string>) => ({}) as Record<string, Identity.IdentityComposer<string>>,
  create: (slug: string) => \`@beep/\${slug}\` as Identity.IdentityComposer<string>,
};

const generatedComposers = /*#__PURE__*/ $I.compose(
  "identity"
);

// GENERATED LAB COMPOSERS START
const generatedLabComposers = /*#__PURE__*/ $I.compose();
// GENERATED LAB COMPOSERS END

export type RegisteredComposers = typeof generatedComposers & typeof generatedLabComposers;

// GENERATED LAB EXPORTS START
// GENERATED LAB EXPORTS END

export const $IdentityId: Identity.IdentityComposer<"@beep/identity"> = /*#__PURE__*/ $I.create("identity");
`;

  const withBunShim = <A, E, R>(binDir: string, argsFilePath: string, use: Effect.Effect<A, E, R>) =>
    Effect.acquireUseRelease(
      Effect.sync(() => {
        const previousPath = Bun.env.PATH;
        const previousArgsFilePath = Bun.env.BEEP_CREATE_PACKAGE_BUN_ARGS_FILE;
        Bun.env.PATH = previousPath === undefined ? binDir : `${binDir}:${previousPath}`;
        Bun.env.BEEP_CREATE_PACKAGE_BUN_ARGS_FILE = argsFilePath;
        return { previousArgsFilePath, previousPath } as const;
      }),
      () => use,
      ({ previousArgsFilePath, previousPath }) =>
        Effect.sync(() => {
          Bun.env.PATH = previousPath;
          Bun.env.BEEP_CREATE_PACKAGE_BUN_ARGS_FILE = previousArgsFilePath;
        })
    );

  const writeBunShim = Effect.fn(function* (binDir: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const shimPath = path.join(binDir, "bun");
    yield* writeTextFile(
      shimPath,
      `#!/usr/bin/env bash
set -euo pipefail
: "\${BEEP_CREATE_PACKAGE_BUN_ARGS_FILE:?}"
printf '%s\\n' "$@" > "$BEEP_CREATE_PACKAGE_BUN_ARGS_FILE"
`
    );
    yield* fs.chmod(shimPath, 0o755);
  });

  const bootstrapIdentityWorkspace = Effect.fn(function* (
    rootDir: string,
    relativeDir = "packages/foundation/modeling/identity"
  ) {
    const path = yield* Path.Path;
    const identityDir = path.join(rootDir, ...Str.split("/")(relativeDir));

    yield* writeJsonFile(path.join(identityDir, "package.json"), {
      name: "@beep/identity",
      version: "0.0.0",
      exports: {
        ".": "./src/index.ts",
        "./*": "./src/*.ts",
      },
    });
    yield* writeJsonFile(path.join(identityDir, "tsconfig.json"), {
      compilerOptions: {
        outDir: "dist",
        rootDir: "src",
      },
      include: ["src/**/*.ts"],
    });
    yield* writeTextFile(path.join(identityDir, "src", "index.ts"), `export * from "./packages.ts";\n`);
    yield* writeTextFile(
      path.join(identityDir, "src", "Id.ts"),
      `export type IdentityComposer<T extends string> = T;\n`
    );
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
    );
  });

  type RootConfigOptions = {
    readonly workspaces: ReadonlyArray<string>;
    readonly references: ReadonlyArray<string>;
    readonly paths: Record<string, ReadonlyArray<string>>;
    readonly syncpackSources: ReadonlyArray<string>;
  };

  type TempRepoCommandContext = {
    readonly fs: FileSystem.FileSystem;
    readonly path: Path.Path;
    readonly rootDir: string;
  };

  // See create-package-lab.test.ts: without a root biome config the fixture gets
  // biome's default tab indentation, which desynchronizes generated JSON from the
  // repo's canonical two-space renderer.
  const TestRootBiomeConfig = {
    formatter: { enabled: true, lineWidth: 120, indentStyle: "space", indentWidth: 2 },
    json: {
      formatter: { indentStyle: "space", indentWidth: 2, trailingCommas: "none", lineWidth: 80 },
      parser: { allowComments: true },
    },
  } as const;

  const bootstrapRootConfig = Effect.fn(function* (rootDir: string, options: RootConfigOptions) {
    const path = yield* Path.Path;

    yield* writeJsonFile(path.join(rootDir, "package.json"), {
      name: "@beep/test-root",
      private: true,
      catalog: {
        effect: "4.0.0-beta.106",
      },
      workspaces: options.workspaces,
    });
    yield* writeJsonFile(path.join(rootDir, "tsconfig.json"), {
      compilerOptions: {
        paths: options.paths,
      },
    });
    yield* writeJsonFile(path.join(rootDir, "tsconfig.base.json"), {
      compilerOptions: {
        plugins: TestRootTypeScriptPlugins,
      },
    });
    yield* writeJsonFile(path.join(rootDir, "tsconfig.packages.json"), {
      references: A.map(options.references, (referencePath) => ({ path: referencePath })),
    });
    yield* writeJsonFile(path.join(rootDir, "biome.json"), TestRootBiomeConfig);
    yield* writeSyncpackConfig(path.join(rootDir, "syncpack.config.ts"), options.syncpackSources);
  });

  describe("create-package", { concurrent: false }, () => {
    const FoundationIdentityRootConfig = {
      workspaces: ["packages/foundation/*/*"],
      references: ["packages/foundation/modeling/identity"],
      paths: {
        "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
        "@beep/identity/*": ["./packages/foundation/modeling/identity/src/*"],
      },
      syncpackSources: ["package.json", "packages/foundation/*/*/package.json"],
    } satisfies RootConfigOptions;

    const PackageParentRootConfig = {
      workspaces: ["packages/foundation/*/*"],
      references: ["packages/foundation/modeling/identity"],
      paths: {
        "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
        "@beep/identity/*": ["./packages/foundation/modeling/identity/src/*"],
      },
      syncpackSources: ["package.json", "packages/foundation/*/*/package.json"],
    } satisfies RootConfigOptions;

    const IdentityOnlyRootConfig = {
      workspaces: ["packages/foundation/modeling/identity"],
      references: ["packages/foundation/modeling/identity"],
      paths: {
        "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
        "@beep/identity/*": ["./packages/foundation/modeling/identity/src/*"],
      },
      syncpackSources: ["package.json", "packages/foundation/modeling/identity/package.json"],
    } satisfies RootConfigOptions;

    const withBootstrappedRootConfig = <A, E, R>(
      options: RootConfigOptions,
      use: (context: TempRepoCommandContext) => Effect.Effect<A, E, R>
    ) =>
      Effect.andThen(
        temporaryRepository,
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const rootDir = process.cwd();
          yield* bootstrapRootConfig(rootDir, options);
          return yield* use({ fs, path, rootDir });
        })
      ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make), Effect.orDie);

    const expectIdentityRegistration = Effect.fn(function* (
      context: TempRepoCommandContext,
      packageName: string,
      composerName: string
    ) {
      const identityPackages = yield* context.fs.readFileString(
        context.path.join(context.rootDir, "packages", "foundation", "modeling", "identity", "src", "packages.ts")
      );
      expect(identityPackages).toContain(`"${packageName}"`);
      expect(identityPackages).toContain(`export const $${composerName}Id`);
      // The registered export is an independent pure leaf over the package's own slug.
      expect(
        CreatePackageIdentityRegistration.registeredIdentityExportSlugs(identityPackages),
        "registry export slugs"
      ).toContain(packageName);
      expect(
        A.filter(CreatePackageIdentityRegistration.identityLeafMismatches(identityPackages), ([, slug]) =>
          Str.equivalence(slug, packageName)
        )
      ).toEqual([]);
    });

    const bootstrapFoundationIdentityRoot = Effect.fn(function* (rootDir: string) {
      yield* bootstrapRootConfig(rootDir, FoundationIdentityRootConfig);
      yield* bootstrapIdentityWorkspace(rootDir);
    });

    it.effect.prop(
      "property: Storybook tsconfig schemas round-trip derived values",
      [StoriesTsconfigArbitrary, StoriesDirectoryTsconfigArbitrary],
      flow(
        Effect.fnUntraced(function* ([storiesTsconfig, storiesDirectory]) {
          const encodedStoriesTsconfigEffect = yield* encodeStoriesTsconfigEffect(storiesTsconfig);
          const decodedStoriesTsconfig = yield* decodeStoriesTsconfig(encodedStoriesTsconfigEffect);
          expect(decodedStoriesTsconfig).toEqual(storiesTsconfig);
          const encodedStoriesDirectoryTsconfigEffect = yield* encodeStoriesDirectoryTsconfigEffect(storiesDirectory);
          const decodedStoriesDirectoryTsconfig = yield* decodeStoriesDirectoryTsconfig(
            encodedStoriesDirectoryTsconfigEffect
          );
          expect(decodedStoriesDirectoryTsconfig).toEqual(storiesDirectory);
        }),
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      ),
      { arbitrary: fcRuns(16) }
    );

    it.effect(
      "keeps the checked-in OIP plugin profile aligned with the canonical root profile",
      (ctx) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          // The OIP app is read from wherever @beep/oip-web lives; a checkout without it skips.
          const inventory = yield* currentCheckoutInventory;
          skipWhenCheckoutPruned(ctx, inventory, [workspaceSubject(OIP_WEB)]);
          const oipDirectory = yield* Effect.fromOption(HashMap.get(inventory.workspaces, OIP_WEB));
          const repoRoot = yield* findRepoRoot();
          const readJsoncFile3 = yield* readJsoncFile(path.join(repoRoot, "tsconfig.base.json"));
          const rootConfig = yield* decodeTypeScriptPluginsConfig(readJsoncFile3);
          const readJsoncFile4 = yield* readJsoncFile(path.join(repoRoot, oipDirectory, "tsconfig.json"));
          const oipConfig = yield* decodeTypeScriptPluginsConfig(readJsoncFile4);

          expect(oipConfig.compilerOptions.plugins).toEqual(
            A.append(rootConfig.compilerOptions.plugins, { name: "next" })
          );
        }).pipe(
          Effect.provideServiceEffect(Console.Console, TestConsole.make),
          Effect.orDie,
          Effect.provideServiceEffect(Console.Console, TestConsole.make)
        ),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "refreshes bun.lock with bun install --lockfile-only by default",
      () =>
        withBootstrappedRootConfig(PackageParentRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            const binDir = path.join(rootDir, ".bin");
            const bunArgsPath = path.join(rootDir, "bun-args.txt");

            yield* bootstrapIdentityWorkspace(rootDir);
            yield* fs.makeDirectory(binDir, { recursive: true });
            yield* writeBunShim(binDir);

            yield* withBunShim(
              binDir,
              bunArgsPath,
              runCreatePackageCommandRaw(["box", "--family", "drivers", "--description", "Box driver package"])
            );

            const readFileString5 = yield* fs.readFileString(bunArgsPath);
            expect(readFileString5).toBe("install\n--lockfile-only\n");
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "registers scaffolded package directories as workspaces, composers, synced references and a refreshed lockfile",
      () =>
        withBootstrappedRootConfig(PackageParentRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            const binDir = path.join(rootDir, ".bin");
            const bunArgsPath = path.join(rootDir, "bun-args.txt");
            yield* bootstrapIdentityWorkspace(rootDir);
            // A registry with the four generated-labs markers bulk registration requires
            // and no Notes composer, so the test always starts from missing ones.
            yield* writeTextFile(
              path.join(rootDir, "packages/foundation/modeling/identity/src/packages.ts"),
              IdentityRegistryWithLabMarkers
            );
            yield* fs.makeDirectory(binDir, { recursive: true });
            yield* writeBunShim(binDir);
            // Two packages another scaffolder wrote outside the workspace globs.
            const packagePaths = ["packages/notes/contract", "packages/notes/model"] as const;
            for (const packagePath of packagePaths) {
              const role = Str.replace("packages/notes/", "")(packagePath);
              yield* writeJsonFile(path.join(rootDir, packagePath, "package.json"), {
                name: `@beep/notes-${role}`,
                version: "0.0.0",
                exports: { "./package.json": "./package.json" },
              });
              yield* writeJsonFile(path.join(rootDir, packagePath, "tsconfig.json"), {
                compilerOptions: { outDir: "dist", rootDir: "src" },
                include: ["src"],
              });
            }

            const registered = yield* withBunShim(
              binDir,
              bunArgsPath,
              registerScaffoldedWorkspaces(rootDir, packagePaths)
            );

            expect(registered.addedWorkspaces).toEqual(packagePaths);
            expect(registered.registeredSlugs).toEqual(["notes-contract", "notes-model"]);
            const rootManifest = yield* fs.readFileString(path.join(rootDir, "package.json"));
            expect(rootManifest).toContain('"packages/notes/contract"');
            expect(rootManifest).toContain('"packages/notes/model"');
            const packagesConfig = yield* readJsoncFile(path.join(rootDir, "tsconfig.packages.json"));
            const references = yield* decodeTsconfigReferences(packagesConfig);
            const referencePaths = A.map(references.references, (reference) => reference.path);
            expect(A.filter(referencePaths, Str.startsWith("packages/notes/"))).toEqual(packagePaths);
            const identityPackages = yield* fs.readFileString(
              path.join(rootDir, "packages", "foundation", "modeling", "identity", "src", "packages.ts")
            );
            expect(identityPackages).toContain("export const $NotesContractId");
            expect(identityPackages).toContain("export const $NotesModelId");
            const bunArgs = yield* fs.readFileString(bunArgsPath);
            expect(bunArgs).toBe("install\n--lockfile-only\n");
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "check refuses an unregistered model-first context, apply registers it and says to install, then check passes",
      () =>
        withBootstrappedRootConfig(PackageParentRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            const binDir = path.join(rootDir, ".bin");
            const bunArgsPath = path.join(rootDir, "bun-args.txt");
            yield* bootstrapIdentityWorkspace(rootDir);
            yield* writeTextFile(
              path.join(rootDir, "packages/foundation/modeling/identity/src/packages.ts"),
              IdentityRegistryWithLabMarkers
            );
            const kit = path.join(rootDir, "packages/foundation/modeling/contract-kit");
            yield* writeJsonFile(path.join(kit, "package.json"), { name: "@beep/contract-kit", version: "0.0.0" });
            yield* writeJsonFile(path.join(kit, "tsconfig.json"), { include: ["src"] });
            yield* fs.makeDirectory(binDir, { recursive: true });
            yield* writeBunShim(binDir);

            const plan = yield* makeModelFirstContextOperationPlan({
              repoRoot: rootDir,
              context: "notes",
              module: "Note",
            });
            const planPath = path.join(rootDir, "notes-plan.json");
            const planJson = yield* encodeCanonicalSliceOperationPlanJson(plan);
            yield* writeTextFile(planPath, planJson);
            // An interrupted apply: every file written, nothing registered.
            yield* applyCanonicalSliceOperationPlan(rootDir, plan);

            const unregistered = yield* Effect.flip(runArchitectureCommand(["check", "--file", planPath]));
            expect(String(unregistered)).toContain("Architecture operation plan is not registered.");
            expect(String(unregistered)).toContain(
              "missing-workspaces=packages/notes/contract,packages/notes/model,packages/notes/host"
            );

            yield* withBunShim(binDir, bunArgsPath, runArchitectureCommand(["apply", "--file", planPath]));
            const applyLines = yield* TestConsole.logLines;
            const applyLog = A.join(A.filter(applyLines, P.isString), "\n");
            expect(applyLog).toContain("run `bun install` from the repository root");

            yield* runArchitectureCommand(["check", "--file", planPath]);
            const checkLines = yield* TestConsole.logLines;
            const checkLog = A.join(A.filter(checkLines, P.isString), "\n");
            expect(checkLog).toContain("idempotent=true");
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "scaffolds tool packages with the tool script block and the platform-node dependency",
      () =>
        withBootstrappedRootConfig(PackageParentRootConfig, ({ path, rootDir }) =>
          Effect.gen(function* () {
            yield* bootstrapIdentityWorkspace(rootDir);

            yield* runCreatePackageCommand([
              "example-tool",
              "--type",
              "tool",
              "--parent-dir",
              "packages",
              "--description",
              "A tool package",
            ]);

            const readJsonFile6 = yield* readJsonFile(path.join(rootDir, "packages", "example-tool", "package.json"));
            const manifest = yield* decodeToolPackageManifest(readJsonFile6);
            expect(manifest.scripts).toEqual(CreatePackageScripts.package("tool", false));
            expect(manifest.dependencies["@effect/platform-node"]).toBe("catalog:");
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "adds top-level package workspaces, identity exports, and shared config sync outputs",
      () =>
        withBootstrappedRootConfig(PackageParentRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            yield* bootstrapIdentityWorkspace(rootDir);

            yield* runCreatePackageCommand([
              "example-domain",
              "--parent-dir",
              "packages",
              "--description",
              "An editor package",
            ]);

            const readJsonFile7 = yield* readJsonFile(path.join(rootDir, "package.json"));
            const rootPackage = yield* decodeRootPackage(readJsonFile7);
            expect(rootPackage.workspaces).toEqual(["packages/foundation/*/*", "packages/example-domain"]);

            const readJsonFile8 = yield* readJsonFile(path.join(rootDir, "packages", "example-domain", "package.json"));
            const generatedPackage = yield* decodePackageScripts(readJsonFile8);
            expect(generatedPackage.scripts).toMatchObject(ExpectedGeneratedQualityScripts);
            expect(generatedPackage.scripts.docgen).toBe("bun run beep:docgen");
            expect(generatedPackage.scripts.codegen).toBeUndefined();
            const exists9 = yield* fs.exists(path.join(rootDir, "packages", "example-domain", "ai-context.md"));
            expect(exists9).toBe(false);

            const readJsoncFile10 = yield* readJsoncFile(path.join(rootDir, "tsconfig.json"));
            const rootTsconfig = yield* decodeTsconfigPaths(readJsoncFile10);
            expect(rootTsconfig.compilerOptions.paths).toMatchObject({
              "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
              "@beep/identity/*": ["./packages/foundation/modeling/identity/src/*"],
              "@beep/example-domain": ["./packages/example-domain/src/index.ts"],
              "@beep/example-domain/*": ["./packages/example-domain/src/*"],
            });

            const readJsoncFile11 = yield* readJsoncFile(path.join(rootDir, "tsconfig.packages.json"));
            const packageRefs = yield* decodeTsconfigReferences(readJsoncFile11);
            expect(A.map(packageRefs.references, (entry) => entry.path)).toEqual([
              "packages/example-domain",
              "packages/foundation/modeling/identity",
            ]);

            // The post-scaffold sync leaves the check overlay carrying exactly
            // the canonical references (quality-lane audit D3), with no module
            // overrides of its own.
            const packageDir = path.join(rootDir, "packages", "example-domain");
            const readJsoncFile12 = yield* readJsoncFile(path.join(packageDir, "tsconfig.json"));
            const canonicalTsconfig = yield* decodeTsconfigOptionalReferences(readJsoncFile12);
            const readJsoncFile13 = yield* readJsoncFile(path.join(packageDir, "tsconfig.check.json"));
            const checkOverlay = yield* decodeTsconfigOptionalReferences(readJsoncFile13);
            expect(referencePathsOf(checkOverlay)).toEqual(referencePathsOf(canonicalTsconfig));
            expect(checkOverlay.compilerOptions).not.toHaveProperty("module");
            expect(checkOverlay.compilerOptions).not.toHaveProperty("moduleResolution");

            const syncpackConfig = yield* fs.readFileString(path.join(rootDir, "syncpack.config.ts"));
            expect(syncpackConfig).toContain(`"packages/example-domain/package.json"`);

            yield* expectIdentityRegistration({ fs, path, rootDir }, "example-domain", "ExampleDomain");
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "requires an explicit app kind for app scaffolds",
      () =>
        Effect.andThen(
          temporaryRepository,
          Effect.gen(function* () {
            const result = yield* runCreatePackageCommand(["proof-app", "--type", "app"]).pipe(
              Effect.match({
                onFailure: toFailureMessage,
                onSuccess: () => "success",
              })
            );

            expect(result).toContain("--type app requires --app-kind nextjs, vite, service, tauri, or runtime-proof");
          })
        ).pipe(
          Effect.provideServiceEffect(Console.Console, TestConsole.make),
          Effect.orDie,
          Effect.provideServiceEffect(Console.Console, TestConsole.make)
        ),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "refuses to scaffold into a directory that already exists",
      () =>
        withBootstrappedRootConfig(IdentityOnlyRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            yield* bootstrapIdentityWorkspace(rootDir);
            yield* runCreatePackageCommand([
              "occupied-app",
              "--type",
              "app",
              "--app-kind",
              "vite",
              "--description",
              "First scaffold",
            ]);

            const packageDir = path.join(rootDir, "apps", "occupied-app");
            const sentinel = path.join(packageDir, "src-tauri", "icons", "icon.png");
            yield* fs.makeDirectory(path.dirname(sentinel), { recursive: true });
            yield* fs.writeFileString(sentinel, "author-replaced");

            const result = yield* runCreatePackageCommand([
              "occupied-app",
              "--type",
              "app",
              "--app-kind",
              "tauri",
              "--description",
              "Second scaffold over the first",
            ]).pipe(
              Effect.match({
                onFailure: toFailureMessage,
                onSuccess: () => "success",
              })
            );

            expect(result).toContain("Directory already exists");
            // This refusal is what keeps the plan's `copy-asset` action safe to
            // write unconditionally: a generated asset can never land on top of
            // one an author edited, because a second scaffold never runs. If this
            // guard is ever relaxed, the overwrite in
            // `FileGenerationPlanService` becomes reachable and needs its own
            // skip-if-present branch.
            const readFileString14 = yield* fs.readFileString(sentinel);
            expect(readFileString14).toBe("author-replaced");
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "creates Next.js apps without package API boilerplate",
      () =>
        withBootstrappedRootConfig(IdentityOnlyRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            yield* bootstrapIdentityWorkspace(rootDir);

            yield* runCreatePackageCommand([
              "marketing-web",
              "--type",
              "app",
              "--app-kind",
              "nextjs",
              "--description",
              "A Next.js marketing app",
            ]);

            const packageDir = path.join(rootDir, "apps", "marketing-web");
            const readJsonFile15 = yield* readJsonFile(path.join(packageDir, "package.json"));
            const generatedPackage = yield* decodeGeneratedPackageManifest(readJsonFile15);

            expect(generatedPackage.scripts).toEqual(ExpectedNextjsAppScripts);
            const bundlerTurbo = yield* readJsonFile(path.join(packageDir, "turbo.json"));
            expect(bundlerTurbo).toEqual(BundlerTurboConfig);
            expect(generatedPackage.scripts.docgen).toBeUndefined();
            expect(generatedPackage.exports).toBeUndefined();
            expect(generatedPackage.files).toBeUndefined();
            expect(generatedPackage.publishConfig).toBeUndefined();
            expect(generatedPackage.dependencies).toMatchObject({
              next: "catalog:",
              react: "catalog:",
              "react-dom": "catalog:",
            });

            const exists16 = yield* fs.exists(path.join(packageDir, "src", "index.ts"));
            expect(exists16).toBe(false);
            const exists17 = yield* fs.exists(path.join(packageDir, "docgen.json"));
            expect(exists17).toBe(false);
            const exists18 = yield* fs.exists(path.join(packageDir, "src", "app", "page.tsx"));
            expect(exists18).toBe(true);

            const appTsconfigDocument = yield* readJsoncFile(path.join(packageDir, "tsconfig.json"));
            const appTsconfig = yield* decodeTsconfigPaths(appTsconfigDocument);
            expect((yield* decodeTsconfigIncludes(appTsconfigDocument)).include).toContain(
              "../../vitest.aliases.generated.json"
            );
            expect((yield* decodeTsconfigIncludes(appTsconfigDocument)).include).toContain("../../vite.shared.ts");
            const appPlugins = yield* decodeTypeScriptPluginsConfig(appTsconfigDocument);
            expect(appTsconfig.compilerOptions.paths).toMatchObject({
              "@/*": ["./src/*"],
            });
            expect(appPlugins.compilerOptions.plugins).toEqual(A.append(TestRootTypeScriptPlugins, { name: "next" }));

            const readJsoncFile19 = yield* readJsoncFile(path.join(rootDir, "tsconfig.json"));
            const rootTsconfig = yield* decodeTsconfigPaths(readJsoncFile19);
            expect(rootTsconfig.compilerOptions.paths["@beep/marketing-web"]).toBeUndefined();
            expect(rootTsconfig.compilerOptions.paths["@beep/marketing-web/*"]).toBeUndefined();

            const syncpackConfig = yield* fs.readFileString(path.join(rootDir, "syncpack.config.ts"));
            expect(syncpackConfig).toContain(`"apps/marketing-web/package.json"`);

            yield* expectIdentityRegistration({ fs, path, rootDir }, "marketing-web", "MarketingWeb");
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "creates Tauri apps without package API boilerplate",
      () =>
        withBootstrappedRootConfig(IdentityOnlyRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            yield* bootstrapIdentityWorkspace(rootDir);

            yield* runCreatePackageCommand([
              "desktop-shell",
              "--type",
              "app",
              "--app-kind",
              "tauri",
              "--description",
              "A Tauri desktop shell",
            ]);

            const packageDir = path.join(rootDir, "apps", "desktop-shell");
            const readJsonFile20 = yield* readJsonFile(path.join(packageDir, "package.json"));
            const generatedPackage = yield* decodeGeneratedPackageManifest(readJsonFile20);

            expect(generatedPackage.scripts).toEqual(ExpectedTauriAppScripts);
            const bundlerTurbo = yield* readJsonFile(path.join(packageDir, "turbo.json"));
            expect(bundlerTurbo).toEqual(BundlerTurboConfig);
            expect(generatedPackage.scripts.docgen).toBeUndefined();
            expect(generatedPackage.exports).toBeUndefined();
            expect(generatedPackage.files).toBeUndefined();
            expect(generatedPackage.publishConfig).toBeUndefined();
            expect(generatedPackage.dependencies).toMatchObject({
              "@tauri-apps/api": "catalog:",
              react: "catalog:",
              "react-dom": "catalog:",
            });

            const exists21 = yield* fs.exists(path.join(packageDir, "src", "index.ts"));
            expect(exists21).toBe(false);
            const exists22 = yield* fs.exists(path.join(packageDir, "docgen.json"));
            expect(exists22).toBe(false);
            const exists23 = yield* fs.exists(path.join(packageDir, "src", "App.tsx"));
            expect(exists23).toBe(true);
            const exists24 = yield* fs.exists(path.join(packageDir, "src-tauri", "tauri.conf.json"));
            expect(exists24).toBe(true);

            // `tauri::generate_context!()` opens this icon while the macro expands, so
            // a Tauri crate without it does not compile. Assert the PNG signature
            // rather than mere existence: the asset path exists precisely because a
            // Handlebars string round-trip would corrupt these high bytes.
            const iconBytes = yield* fs.readFile(path.join(packageDir, "src-tauri", "icons", "icon.png"));
            expect(A.take(A.fromIterable(iconBytes), 8)).toStrictEqual([
              0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
            ]);
            expect(iconBytes.length).toBeGreaterThan(1024);

            const tauriConf = yield* fs.readFileString(path.join(packageDir, "src-tauri", "tauri.conf.json"));
            expect(tauriConf).toContain(`"icon": ["icons/icon.png"]`);
            // The webview must load the same portless route the `dev` script serves.
            expect(tauriConf).toContain(`"devUrl": "http://desktop-shell.beep.localhost:1355"`);

            const appTsconfigDocument = yield* readJsoncFile(path.join(packageDir, "tsconfig.json"));
            const appTsconfig = yield* decodeTsconfigPaths(appTsconfigDocument);
            expect((yield* decodeTsconfigIncludes(appTsconfigDocument)).include).toContain(
              "../../vitest.aliases.generated.json"
            );
            expect((yield* decodeTsconfigIncludes(appTsconfigDocument)).include).toContain("../../vite.shared.ts");
            expect(appTsconfig.compilerOptions.paths).toMatchObject({
              "@/*": ["./src/*"],
            });

            const viteConfig = yield* fs.readFileString(path.join(packageDir, "vite.config.ts"));
            const vitestConfig = yield* fs.readFileString(path.join(packageDir, "vitest.config.ts"));
            expect(viteConfig).toContain(`"@": fileURLToPath(new URL("./src", import.meta.url))`);
            expect(vitestConfig).toContain(`"@": fileURLToPath(new URL("./src", import.meta.url))`);

            const readJsoncFile25 = yield* readJsoncFile(path.join(rootDir, "tsconfig.json"));
            const rootTsconfig = yield* decodeTsconfigPaths(readJsoncFile25);
            expect(rootTsconfig.compilerOptions.paths["@beep/desktop-shell"]).toBeUndefined();
            expect(rootTsconfig.compilerOptions.paths["@beep/desktop-shell/*"]).toBeUndefined();

            yield* expectIdentityRegistration({ fs, path, rootDir }, "desktop-shell", "DesktopShell");
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "creates Vite apps without package API boilerplate and skips workspace append when apps/* covers the path",
      () =>
        withBootstrappedRootConfig(
          {
            workspaces: ["packages/foundation/modeling/identity", "apps/*"],
            references: ["packages/foundation/modeling/identity"],
            paths: {
              "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
              "@beep/identity/*": ["./packages/foundation/modeling/identity/src/*"],
            },
            syncpackSources: ["package.json", "packages/foundation/modeling/identity/package.json"],
          },
          ({ fs, path, rootDir }) =>
            Effect.gen(function* () {
              yield* bootstrapIdentityWorkspace(rootDir);

              yield* runCreatePackageCommand([
                "vite-shell",
                "--type",
                "app",
                "--app-kind",
                "vite",
                "--description",
                "A Vite app shell",
              ]);

              const packageDir = path.join(rootDir, "apps", "vite-shell");
              const readJsonFile26 = yield* readJsonFile(path.join(packageDir, "package.json"));
              const generatedPackage = yield* decodeGeneratedPackageManifest(readJsonFile26);

              expect(generatedPackage.scripts["beep:check"]).toBe(DECLARATION_CHECK_COMMAND);
              expect(generatedPackage.scripts.dev).toBe(
                "portless vite-shell.beep sh -c 'vite --host 127.0.0.1 --port \"${PORT:-5173}\" --strictPort'"
              );
              expect(generatedPackage.scripts.docgen).toBeUndefined();
              expect(generatedPackage.exports).toBeUndefined();
              expect(generatedPackage.files).toBeUndefined();
              expect(generatedPackage.publishConfig).toBeUndefined();
              expect(generatedPackage.dependencies).toMatchObject({
                react: "catalog:",
                "react-dom": "catalog:",
              });

              const readJsonFile27 = yield* readJsonFile(path.join(rootDir, "package.json"));
              const rootPackage = yield* decodeRootPackage(readJsonFile27);
              expect(rootPackage.workspaces).toEqual(["packages/foundation/modeling/identity", "apps/*"]);

              const exists28 = yield* fs.exists(path.join(packageDir, "src", "App.tsx"));
              expect(exists28).toBe(true);
              const exists29 = yield* fs.exists(path.join(packageDir, "index.html"));
              expect(exists29).toBe(true);
              const exists30 = yield* fs.exists(path.join(packageDir, "postcss.config.mjs"));
              expect(exists30).toBe(false);
              const exists31 = yield* fs.exists(path.join(packageDir, "docgen.json"));
              expect(exists31).toBe(false);
              const globalsCss = yield* fs.readFileString(path.join(packageDir, "src", "styles", "globals.css"));
              expect(globalsCss).toContain(":root");
              const appTsconfig = yield* readJsoncFile(path.join(packageDir, "tsconfig.json"));
              expect((yield* decodeTsconfigIncludes(appTsconfig)).include).toContain(
                "../../vitest.aliases.generated.json"
              );
              expect((yield* decodeTsconfigIncludes(appTsconfig)).include).toContain("../../vite.shared.ts");
              expect(appTsconfig).toMatchObject({ compilerOptions: { rootDir: "../.." } });

              yield* expectIdentityRegistration({ fs, path, rootDir }, "vite-shell", "ViteShell");
            })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "creates service apps with canonical composite checks and JSON dependencies",
      () =>
        withBootstrappedRootConfig(IdentityOnlyRootConfig, ({ path, rootDir }) =>
          Effect.gen(function* () {
            yield* bootstrapIdentityWorkspace(rootDir);

            yield* runCreatePackageCommand([
              "api-service",
              "--type",
              "app",
              "--app-kind",
              "service",
              "--description",
              "An HTTP service app",
            ]);

            const packageDir = path.join(rootDir, "apps", "api-service");
            const readJsonFile32 = yield* readJsonFile(path.join(packageDir, "package.json"));
            const generatedPackage = yield* decodeGeneratedPackageManifest(readJsonFile32);
            expect(generatedPackage.scripts["beep:check"]).toBe(DECLARATION_CHECK_COMMAND);

            const appTsconfig = yield* readJsoncFile(path.join(packageDir, "tsconfig.json"));
            expect((yield* decodeTsconfigIncludes(appTsconfig)).include).toContain(
              "../../vitest.aliases.generated.json"
            );
            expect((yield* decodeTsconfigIncludes(appTsconfig)).include).toContain("../../vite.shared.ts");

            // The service app depends on @beep/identity, so the post-scaffold
            // sync gives tsconfig.json one reference and the check overlay must
            // carry the same one (quality-lane audit D3).
            const canonicalTsconfig = yield* decodeTsconfigOptionalReferences(appTsconfig);
            const readJsoncFile33 = yield* readJsoncFile(path.join(packageDir, "tsconfig.check.json"));
            const checkOverlay = yield* decodeTsconfigOptionalReferences(readJsoncFile33);
            expect(referencePathsOf(canonicalTsconfig)).toEqual([
              "../../packages/foundation/modeling/identity/tsconfig.json",
            ]);
            expect(referencePathsOf(checkOverlay)).toEqual(referencePathsOf(canonicalTsconfig));
            expect(checkOverlay.compilerOptions).not.toHaveProperty("module");
            expect(checkOverlay.compilerOptions).not.toHaveProperty("moduleResolution");

            // The service build is the noEmit check, so the scaffold declares
            // empty build outputs or Turbo warns on every root build.
            const readJsonFile34 = yield* readJsonFile(path.join(packageDir, "turbo.json"));
            expect(readJsonFile34).toEqual(NoEmitTurboConfig);
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "keeps runtime-proof apps package-like",
      () =>
        withBootstrappedRootConfig(IdentityOnlyRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            yield* bootstrapIdentityWorkspace(rootDir);

            yield* runCreatePackageCommand([
              "runtime-proof-lab",
              "--type",
              "app",
              "--app-kind",
              "runtime-proof",
              "--description",
              "A runtime proof harness",
            ]);

            const packageDir = path.join(rootDir, "apps", "runtime-proof-lab");
            const readJsonFile35 = yield* readJsonFile(path.join(packageDir, "package.json"));
            const generatedPackage = yield* decodeGeneratedPackageManifest(readJsonFile35);

            expect(generatedPackage.scripts).toMatchObject({
              ...ExpectedGeneratedQualityScripts,
              "beep:build": "tsrs -p tsconfig.check.json",
              "beep:check": DECLARATION_CHECK_COMMAND,
              "beep:test": "bunx --bun vitest run",
            });
            expect(generatedPackage.scripts.docgen).toBe("bun run beep:docgen");
            expect(generatedPackage.exports).toMatchObject({
              ".": "./src/index.ts",
              "./package.json": "./package.json",
            });
            const exists36 = yield* fs.exists(path.join(packageDir, "src", "index.ts"));
            expect(exists36).toBe(true);
            const exists37 = yield* fs.exists(path.join(packageDir, "docgen.json"));
            expect(exists37).toBe(true);
            const readJsonFile38 = yield* readJsonFile(path.join(packageDir, "turbo.json"));
            expect(readJsonFile38).toEqual(NoEmitTurboConfig);

            const readJsoncFile39 = yield* readJsoncFile(path.join(rootDir, "tsconfig.json"));
            const rootTsconfig = yield* decodeTsconfigPaths(readJsoncFile39);
            expect(rootTsconfig.compilerOptions.paths).toMatchObject({
              "@beep/runtime-proof-lab": ["./apps/runtime-proof-lab/src/index.ts"],
              "@beep/runtime-proof-lab/*": ["./apps/runtime-proof-lab/src/*"],
            });

            yield* expectIdentityRegistration({ fs, path, rootDir }, "runtime-proof-lab", "RuntimeProofLab");
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "creates canonical foundation packages with family metadata and workspace-resolved identity registration",
      () =>
        Effect.andThen(
          temporaryRepository,
          Effect.gen(function* () {
            const rootDir = process.cwd();
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;

            yield* bootstrapFoundationIdentityRoot(rootDir);

            yield* runCreatePackageCommand([
              "schema-kit",
              "--family",
              "foundation",
              "--kind",
              "modeling",
              "--description",
              "A schema helper package",
            ]);

            const readJsonFile40 = yield* readJsonFile(path.join(rootDir, "package.json"));
            const rootPackage = yield* decodeRootPackage(readJsonFile40);
            expect(rootPackage.workspaces).toEqual(["packages/foundation/*/*"]);

            const readJsonFile41 = yield* readJsonFile(
              path.join(rootDir, "packages", "foundation", "modeling", "schema-kit", "package.json")
            );
            const generatedPackage = yield* decodeFoundationPackageMetadata(readJsonFile41);
            expect(generatedPackage.beep).toEqual({
              family: "foundation",
              kind: "modeling",
            });
            expect(generatedPackage.scripts).toMatchObject(ExpectedGeneratedQualityScripts);
            expect(generatedPackage.scripts.docgen).toBe("bun run beep:docgen");

            const readJsoncFile42 = yield* readJsoncFile(path.join(rootDir, "tsconfig.json"));
            const rootTsconfig = yield* decodeTsconfigPaths(readJsoncFile42);
            expect(rootTsconfig.compilerOptions.paths).toMatchObject({
              "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
              "@beep/identity/*": ["./packages/foundation/modeling/identity/src/*"],
              "@beep/schema-kit": ["./packages/foundation/modeling/schema-kit/src/index.ts"],
              "@beep/schema-kit/*": ["./packages/foundation/modeling/schema-kit/src/*"],
            });

            const syncpackConfig = yield* fs.readFileString(path.join(rootDir, "syncpack.config.ts"));
            expect(syncpackConfig).toContain(`"packages/foundation/*/*/package.json"`);
            expect(syncpackConfig).not.toContain(`"packages/foundation/modeling/schema-kit/package.json"`);

            yield* expectIdentityRegistration({ fs, path, rootDir }, "schema-kit", "SchemaKit");
          })
        ).pipe(
          Effect.provideServiceEffect(Console.Console, TestConsole.make),
          Effect.orDie,
          Effect.provideServiceEffect(Console.Console, TestConsole.make)
        ),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "generates opt-in Storybook story typecheck config for foundation ui-system packages",
      () =>
        Effect.andThen(
          temporaryRepository,
          Effect.gen(function* () {
            const path = yield* Path.Path;
            const rootDir = process.cwd();

            yield* bootstrapFoundationIdentityRoot(rootDir);

            yield* runCreatePackageCommand([
              "design-kit",
              "--family",
              "foundation",
              "--kind",
              "ui-system",
              "--description",
              "A UI system package",
              "--with-stories-tsconfig",
            ]);

            const packageDir = path.join(rootDir, "packages", "foundation", "ui-system", "design-kit");
            const readJsonFile43 = yield* readJsonFile(path.join(packageDir, "package.json"));
            const generatedPackage = yield* decodeFoundationPackageMetadata(readJsonFile43);
            expect(generatedPackage.beep).toEqual({
              family: "foundation",
              kind: "ui-system",
            });
            expect(generatedPackage.scripts).toMatchObject(ExpectedGeneratedStoriesQualityScripts);

            const readJsoncFile44 = yield* readJsoncFile(path.join(packageDir, "tsconfig.stories.json"));
            const storiesTsconfig = yield* decodeStoriesTsconfig(readJsoncFile44);
            expect(storiesTsconfig.include).toEqual(["src", "stories"]);
            expect(storiesTsconfig.compilerOptions).toMatchObject({
              module: "ESNext",
              moduleResolution: "Bundler",
              rootDir: "../../../../.",
              types: ["node", "vite/client"],
            });
            const readJsoncFile63 = yield* readJsoncFile(path.join(packageDir, "stories", "tsconfig.json"));
            const decodedStoriesDirectoryTsconfig45 = yield* decodeStoriesDirectoryTsconfig(readJsoncFile63);
            expect(decodedStoriesDirectoryTsconfig45).toEqual({
              extends: "../tsconfig.stories.json",
            });

            yield* runCreatePackageCommand([
              "story-dry-run",
              "--family",
              "foundation",
              "--kind",
              "ui-system",
              "--description",
              "A dry-run UI system package",
              "--with-stories-tsconfig",
              "--dry-run",
            ]);
            const logLines46 = yield* TestConsole.logLines;
            const dryRunOutput = A.join(A.map(logLines46, String), "\n");
            expect(dryRunOutput).toContain("tsconfig.stories.json");
            expect(dryRunOutput).toContain("stories/tsconfig.json");
          })
        ).pipe(
          Effect.provideServiceEffect(Console.Console, TestConsole.make),
          Effect.orDie,
          Effect.provideServiceEffect(Console.Console, TestConsole.make)
        ),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "rejects stories tsconfig generation outside foundation ui-system package scaffolds",
      () =>
        Effect.andThen(
          temporaryRepository,
          Effect.gen(function* () {
            const result = yield* runCreatePackageCommand([
              "schema-kit",
              "--family",
              "foundation",
              "--kind",
              "modeling",
              "--description",
              "A schema helper package",
              "--with-stories-tsconfig",
            ]).pipe(
              Effect.match({
                onFailure: toFailureMessage,
                onSuccess: () => "success",
              })
            );

            expect(result).toContain("--with-stories-tsconfig is only valid for --family foundation --kind ui-system");
          })
        ).pipe(
          Effect.provideServiceEffect(Console.Console, TestConsole.make),
          Effect.orDie,
          Effect.provideServiceEffect(Console.Console, TestConsole.make)
        ),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "creates canonical tooling packages with family metadata",
      () =>
        withBootstrappedRootConfig(
          {
            workspaces: ["packages/foundation/*/*", "packages/tooling/tool/cli"],
            references: ["packages/foundation/modeling/identity", "packages/tooling/tool/cli"],
            paths: {
              "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
              "@beep/identity/*": ["./packages/foundation/modeling/identity/src/*"],
              "@beep/repo-cli": ["./packages/tooling/tool/cli/src/index.ts"],
              "@beep/repo-cli/*": ["./packages/tooling/tool/cli/src/*"],
            },
            syncpackSources: [
              "package.json",
              "packages/foundation/*/*/package.json",
              "packages/tooling/tool/cli/package.json",
            ],
          },
          ({ fs, path, rootDir }) =>
            Effect.gen(function* () {
              yield* bootstrapIdentityWorkspace(rootDir);
              yield* writeJsonFile(path.join(rootDir, "packages", "tooling", "tool", "cli", "package.json"), {
                name: "@beep/repo-cli",
                version: "0.0.0",
                exports: {
                  ".": "./src/index.ts",
                  "./*": "./src/*.ts",
                },
              });
              yield* writeJsonFile(path.join(rootDir, "packages", "tooling", "tool", "cli", "tsconfig.json"), {
                compilerOptions: {
                  outDir: "dist",
                  rootDir: "src",
                },
                include: ["src/**/*.ts"],
              });
              yield* writeTextFile(
                path.join(rootDir, "packages", "tooling", "tool", "cli", "src", "index.ts"),
                "export {};\n"
              );

              yield* runCreatePackageCommand([
                "repo-utils",
                "--family",
                "tooling",
                "--kind",
                "library",
                "--description",
                "Repo helpers",
              ]);

              const readJsonFile47 = yield* readJsonFile(path.join(rootDir, "package.json"));
              const rootPackage = yield* decodeRootPackage(readJsonFile47);
              expect(rootPackage.workspaces).toEqual([
                "packages/foundation/*/*",
                "packages/tooling/tool/cli",
                "packages/tooling/library/repo-utils",
              ]);
              expect(rootPackage.workspaces).not.toContain("packages/tooling/*/*");

              const readJsonFile48 = yield* readJsonFile(
                path.join(rootDir, "packages", "tooling", "library", "repo-utils", "package.json")
              );
              const generatedPackage = yield* decodeToolingPackageMetadata(readJsonFile48);
              expect(generatedPackage.beep).toEqual({
                family: "tooling",
                kind: "library",
              });
              expect(generatedPackage.scripts.docgen).toBe("bun run beep:docgen");

              const readJsoncFile49 = yield* readJsoncFile(path.join(rootDir, "tsconfig.packages.json"));
              const packageRefs = yield* decodeTsconfigReferences(readJsoncFile49);
              expect(A.map(packageRefs.references, (entry) => entry.path)).toEqual([
                "packages/foundation/modeling/identity",
                "packages/tooling/library/repo-utils",
                "packages/tooling/tool/cli",
              ]);

              const syncpackConfig = yield* fs.readFileString(path.join(rootDir, "syncpack.config.ts"));
              expect(syncpackConfig).toContain(`"packages/tooling/library/repo-utils/package.json"`);
              expect(syncpackConfig).not.toContain(`"packages/tooling/*/*/package.json"`);
            })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "creates infra packages under packages/tooling/infra with the infra kind",
      () =>
        withBootstrappedRootConfig(
          {
            workspaces: ["packages/foundation/*/*"],
            references: ["packages/foundation/modeling/identity"],
            paths: {
              "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
              "@beep/identity/*": ["./packages/foundation/modeling/identity/src/*"],
            },
            syncpackSources: ["package.json", "packages/foundation/*/*/package.json"],
          },
          ({ fs, path, rootDir }) =>
            Effect.gen(function* () {
              yield* bootstrapIdentityWorkspace(rootDir);

              yield* runCreatePackageCommand([
                "infra-turbo-cache",
                "--family",
                "tooling",
                "--kind",
                "infra",
                "--description",
                "Turbo cache stack",
              ]);

              const rootPackageJson = yield* readJsonFile(path.join(rootDir, "package.json"));
              const rootPackage = yield* decodeRootPackage(rootPackageJson);
              expect(rootPackage.workspaces).toEqual([
                "packages/foundation/*/*",
                "packages/tooling/infra/infra-turbo-cache",
              ]);

              const generatedPackageJson = yield* readJsonFile(
                path.join(rootDir, "packages", "tooling", "infra", "infra-turbo-cache", "package.json")
              );
              const generatedPackage = yield* decodeToolingPackageMetadata(generatedPackageJson);
              expect(generatedPackage.beep).toEqual({
                family: "tooling",
                kind: "infra",
              });

              const tsconfigPackages = yield* readJsoncFile(path.join(rootDir, "tsconfig.packages.json"));
              const packageRefs = yield* decodeTsconfigReferences(tsconfigPackages);
              expect(A.map(packageRefs.references, (entry) => entry.path)).toEqual([
                "packages/foundation/modeling/identity",
                "packages/tooling/infra/infra-turbo-cache",
              ]);

              const syncpackConfig = yield* fs.readFileString(path.join(rootDir, "syncpack.config.ts"));
              expect(syncpackConfig).toContain(`"packages/tooling/infra/infra-turbo-cache/package.json"`);
            })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "creates canonical driver packages with flat family metadata",
      () =>
        withBootstrappedRootConfig(
          {
            workspaces: ["packages/foundation/*/*", "packages/drivers/*"],
            references: ["packages/foundation/modeling/identity"],
            paths: {
              "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
              "@beep/identity/*": ["./packages/foundation/modeling/identity/src/*"],
            },
            syncpackSources: [
              "package.json",
              "packages/foundation/*/*/package.json",
              "packages/drivers/*/package.json",
            ],
          },
          ({ fs, path, rootDir }) =>
            Effect.gen(function* () {
              yield* bootstrapIdentityWorkspace(rootDir);

              yield* runCreatePackageCommand([
                "runpod",
                "--family",
                "drivers",
                "--description",
                "Runpod API driver package",
              ]);

              const readJsonFile50 = yield* readJsonFile(path.join(rootDir, "package.json"));
              const rootPackage = yield* decodeRootPackage(readJsonFile50);
              expect(rootPackage.workspaces).toEqual(["packages/foundation/*/*", "packages/drivers/*"]);

              const readJsonFile51 = yield* readJsonFile(
                path.join(rootDir, "packages", "drivers", "runpod", "package.json")
              );
              const generatedPackage = yield* decodeDriverPackageMetadata(readJsonFile51);
              expect(generatedPackage.beep).toEqual({
                family: "drivers",
              });
              expect(generatedPackage.publishConfig.exports["."]).toBe("./dist/index.js");
              expect(generatedPackage.publishConfig.exports["./*"]).toBe("./dist/*.js");
              expect(generatedPackage.scripts).toMatchObject(ExpectedGeneratedQualityScripts);
              expect(generatedPackage.scripts.docgen).toBe("bun run beep:docgen");

              const readJsoncFile52 = yield* readJsoncFile(path.join(rootDir, "tsconfig.json"));
              const rootTsconfig = yield* decodeTsconfigPaths(readJsoncFile52);
              expect(rootTsconfig.compilerOptions.paths).toMatchObject({
                "@beep/runpod": ["./packages/drivers/runpod/src/index.ts"],
                "@beep/runpod/*": ["./packages/drivers/runpod/src/*"],
              });

              const syncpackConfig = yield* fs.readFileString(path.join(rootDir, "syncpack.config.ts"));
              expect(syncpackConfig).toContain(`"packages/drivers/*/package.json"`);
              expect(syncpackConfig).not.toContain(`"packages/drivers/runpod/package.json"`);

              yield* expectIdentityRegistration({ fs, path, rootDir }, "runpod", "Runpod");
            })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    );

    it.effect(
      "creates polarity-correct ecosystem packages with flat family metadata",
      () =>
        withBootstrappedRootConfig(
          {
            workspaces: ["packages/foundation/*/*", "packages/ecosystem/*"],
            references: ["packages/foundation/modeling/identity"],
            paths: {
              "@beep/identity": ["./packages/foundation/modeling/identity/src/index.ts"],
              "@beep/identity/*": ["./packages/foundation/modeling/identity/src/*"],
            },
            syncpackSources: [
              "package.json",
              "packages/foundation/*/*/package.json",
              "packages/ecosystem/*/package.json",
            ],
          },
          ({ fs, path, rootDir }) =>
            Effect.gen(function* () {
              yield* bootstrapIdentityWorkspace(rootDir);

              yield* runCreatePackageCommand([
                "portable-effect",
                "--family",
                "ecosystem",
                "--description",
                "Portable Effect library",
              ]);

              const readJsonFile53 = yield* readJsonFile(path.join(rootDir, "package.json"));
              const rootPackage = yield* decodeRootPackage(readJsonFile53);
              expect(rootPackage.workspaces).toEqual(["packages/foundation/*/*", "packages/ecosystem/*"]);

              const readJsonFile54 = yield* readJsonFile(
                path.join(rootDir, "packages", "ecosystem", "portable-effect", "package.json")
              );
              const generatedPackage = yield* decodeEcosystemPackageMetadata(readJsonFile54);
              expect(generatedPackage.beep).toEqual({ family: "ecosystem" });
              expect(generatedPackage.beep.kind).toBeUndefined();
              expect(generatedPackage.sideEffects).toBe(false);
              expect(generatedPackage.exports).toEqual({
                "./package.json": "./package.json",
                ".": "./src/index.ts",
              });
              expect(generatedPackage.files).toEqual([
                "dist/**/*.js",
                "dist/**/*.js.map",
                "dist/**/*.d.ts",
                "dist/**/*.d.ts.map",
              ]);
              expect(generatedPackage.publishConfig).toEqual({
                access: "public",
                provenance: true,
                exports: {
                  "./package.json": "./package.json",
                  ".": "./dist/index.js",
                },
              });
              expect(generatedPackage.dependencies).toBeUndefined();
              expect(generatedPackage.peerDependencies).toEqual({ effect: "4.0.0-beta.106" });
              expect(generatedPackage.optionalDependencies).toBeUndefined();
              expect(generatedPackage.bundledDependencies).toBeUndefined();
              expect(generatedPackage.bundleDependencies).toBeUndefined();
              expect(generatedPackage.devDependencies.effect).toBe("catalog:");
              expect(generatedPackage.scripts).toMatchObject(ExpectedGeneratedQualityScripts);
              expect(generatedPackage.scripts.docgen).toBe("bun run beep:docgen");

              const ecosystemPackageDir = path.join(rootDir, "packages", "ecosystem", "portable-effect");
              const readJsoncFile55 = yield* readJsoncFile(path.join(ecosystemPackageDir, "tsconfig.json"));
              const productionTsconfig = yield* decodeEcosystemProductionTsconfig(readJsoncFile55);
              const readJsoncFile56 = yield* readJsoncFile(path.join(ecosystemPackageDir, "tsconfig.test.json"));
              const testTsconfig = yield* decodeEcosystemTestTsconfig(readJsoncFile56);
              const readJsoncFile57 = yield* readJsoncFile(path.join(rootDir, "tsconfig.base.json"));
              const rootTypeScriptPlugins = yield* decodeTypeScriptPluginsConfig(readJsoncFile57);
              const expectedEcosystemPlugins = yield* withSanctionedEcosystemDiagnosticDelta(
                rootTypeScriptPlugins.compilerOptions.plugins
              );
              expect(productionTsconfig.compilerOptions.stripInternal).toBe(true);
              expect(productionTsconfig.compilerOptions.plugins).toEqual(expectedEcosystemPlugins);
              expect(testTsconfig.compilerOptions.plugins).toEqual(expectedEcosystemPlugins);

              const syncpackConfig = yield* fs.readFileString(path.join(rootDir, "syncpack.config.ts"));
              expect(syncpackConfig).toContain(`"packages/ecosystem/*/package.json"`);
              expect(syncpackConfig).not.toContain(`"packages/ecosystem/portable-effect/package.json"`);
            })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    );

    // Regression for the hosted reds a freshly created package used to hit:
    // partition placement, generated-config drift, the JSDoc ratchet, Fallow,
    // the effect-vitest inventory, and a service template that no longer
    // compiled against the installed Effect.
    it.effect(
      "scaffolds a library and a service app that pass the repo gates create-package owns",
      () =>
        withBootstrappedRootConfig(FoundationIdentityRootConfig, ({ fs, path, rootDir }) =>
          Effect.gen(function* () {
            const aliasesPath = path.join(rootDir, "vitest.aliases.generated.json");
            const boundariesPath = path.join(rootDir, "standards", "fallow.boundaries.generated.jsonc");
            const libraryDir = path.join(rootDir, "packages", "foundation", "modeling", "fresh-lib");
            const serviceDir = path.join(rootDir, "apps", "fresh-svc");
            const created = ["@beep/fresh-lib", "@beep/fresh-svc"];

            yield* bootstrapIdentityWorkspace(rootDir);
            yield* writeTextFile(aliasesPath, "{}\n");
            yield* writeTextFile(boundariesPath, "{}\n");

            yield* runCreatePackageCommand([
              "fresh-lib",
              "--family",
              "foundation",
              "--kind",
              "modeling",
              "--description",
              "A fresh library",
            ]);
            yield* runCreatePackageCommand([
              "fresh-svc",
              "--type",
              "app",
              "--app-kind",
              "service",
              "--description",
              "A fresh service app",
            ]);

            // config-sync:check, fallow:boundaries:config-check, and the tsgo-rules alias mirror.
            const check = yield* syncTsconfigAtRoot(
              rootDir,
              TsconfigSyncRunOptionsCheck.make({ mode: "check", filter: undefined, verbose: false })
            );
            expect(check.changedFiles).toBe(0);
            const readJsoncFile58 = yield* readJsoncFile(path.join(rootDir, "tsconfig.json"));
            const rootPaths = yield* decodeTsconfigPaths(readJsoncFile58);
            const readJsonFile59 = yield* readJsonFile(aliasesPath);
            expect(readJsonFile59).toEqual(rootPaths.compilerOptions.paths);
            expect(R.keys(rootPaths.compilerOptions.paths)).toContain("@beep/fresh-lib");
            const boundaries = yield* fs.readFileString(boundariesPath);
            expect(boundaries).toContain(`"packages/foundation/modeling/fresh-lib/src/**"`);
            expect(boundaries).toContain(`"apps/fresh-svc/src/**"`);

            // Lint and Test Unit partition proofs: each new package lands in exactly one shard.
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
                  "law-practice-1",
                  "law-practice-2",
                  "law-practice-3",
                  "law-practice-4",
                  "law-practice-5",
                  "law-practice-6",
                  "law-practice-7",
                  "law-practice-8",
                  "unit-a",
                  "unit-b",
                  "unit-c",
                  "unit-d",
                  "unit-e",
                  "unit-f",
                  "unit-g",
                ],
              ],
            ] as const) {
              const taskPackages = pipe(
                CI_LANE_PARTITIONS,
                A.filter((partition) => partition.lane === laneId),
                A.flatMap((partition) => partition.packages),
                A.dedupe,
                A.appendAll(created)
              );
              const proofs = yield* Effect.forEach(
                partitions,
                (partition) => proveCiLanePartition(laneId, partition, taskPackages, taskPackages, taskPackages, false),
                { concurrency: 1 }
              );
              for (const packageName of created) {
                expect(A.length(A.filter(proofs, (proof) => A.contains(proof.packages, packageName)))).toBe(1);
              }
            }

            // The library entry point starts as an empty, documented barrel: no
            // placeholder export to drift from the manifest version.
            const argument = Str.split("\n");
            const readFileString3 = yield* fs.readFileString(path.join(libraryDir, "src", "index.ts"));
            const libraryIndex = argument(readFileString3);
            expect(A.filter(libraryIndex, Str.startsWith("export "))).toStrictEqual(["export {};"]);
            expect(libraryIndex).toContain(" * Package entry point for `@beep/fresh-lib`.");
            expect(A.some(libraryIndex, Str.startsWith(" * @packageDocumentation"))).toBe(true);

            // JSDoc ratchet: every scaffolded export carries a titled example.
            for (const filePath of [
              path.join(serviceDir, "src", "Api.ts"),
              path.join(serviceDir, "src", "runtime", "Layer.ts"),
            ]) {
              const argument1 = Str.split("\n");
              const readFileString4 = yield* fs.readFileString(filePath);
              const lines = argument1(readFileString4);
              const exportCount = A.length(A.filter(lines, Str.startsWith("export ")));
              expect(exportCount).toBeGreaterThan(0);
              expect(A.length(A.filter(lines, Str.startsWith(" * **Example** (")))).toBe(exportCount);
              expect(A.some(lines, Str.startsWith(" * @packageDocumentation"))).toBe(true);
            }

            // Dependency hygiene: declared dependencies are used and referenced types are declared.
            const readJsonFile60 = yield* readJsonFile(path.join(libraryDir, "package.json"));
            const libraryManifest = yield* decodeGeneratedPackageManifest(readJsonFile60);
            expect(libraryManifest.devDependencies?.["bun-types"]).toBe("catalog:");
            const libraryTest = yield* fs.readFileString(path.join(libraryDir, "test", "index.test.ts"));
            expect(libraryTest).toContain(`from "@beep/fresh-lib"`);
            expect(libraryTest).toContain(`from "@effect/vitest"`);
            expect(libraryTest).toContain(`from "effect/Effect"`);
            const exists61 = yield* fs.exists(path.join(libraryDir, "test", ".gitkeep"));
            expect(exists61).toBe(false);
            const readJsonFile62 = yield* readJsonFile(path.join(serviceDir, "package.json"));
            const serviceManifest = yield* decodeGeneratedPackageManifest(readJsonFile62);
            expect(R.keys(serviceManifest.devDependencies ?? {})).not.toContain("@beep/test-utils");

            // check, test, and the effect-vitest inventory for the service template.
            const serviceMain = yield* fs.readFileString(path.join(serviceDir, "src", "main.ts"));
            expect(serviceMain).toContain(`Config.Port("PORT")`);
            for (const [filePath, family, module] of [
              ["src/Api.ts", "http-api", "HttpApi"],
              ["src/Api.ts", "http-api", "HttpApiEndpoint"],
              ["src/Api.ts", "http-api", "HttpApiGroup"],
              ["src/runtime/Layer.ts", "http-api", "HttpApiBuilder"],
              ["src/main.ts", "http", "HttpRouter"],
              ["test/health.test.ts", "http", "FetchHttpClient"],
              ["test/health.test.ts", "http", "HttpClient"],
              ["test/health.test.ts", "http", "HttpRouter"],
              ["test/health.test.ts", "http", "HttpServer"],
            ] as const) {
              const source = yield* fs.readFileString(path.join(serviceDir, filePath));
              expect(source).not.toMatch(/from\s+["']effect(?:\/http(?:-api)?)?["']/u);
              expect(source).toContain(`import * as ${module} from "effect/${family}/${module}";`);
            }
            const serviceTest = yield* fs.readFileString(path.join(serviceDir, "test", "health.test.ts"));
            expect(serviceTest).toContain(`Match.tag("InetAddressV4", "InetAddressV6"`);
            expect(serviceTest).toContain(`it.layer(TestLayer, { timeout: "10 seconds" })`);
            expect(serviceTest).not.toContain("Effect.scoped");
            expect(serviceTest).not.toContain("@beep/test-utils");
          })
        ).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make)),
      CreatePackageTestTimeoutMs
    );
  });
});
