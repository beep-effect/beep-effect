import type { RcFile } from "syncpack"

const heldDependencies = [
  "@alchemy.run/**",
  "@distilled.cloud/**",
  "@electric-sql/pglite",
  "@oxlint/plugins",
  "alchemy",
  "fallow",
  "oxlint"
]

/**
 * Repo syncpack configuration.
 *
 * **Details**
 *
 * `bun run deps:update` skips every name in `heldDependencies`. For each name a file under `decisions/` says why it is
 * held and what must happen before it moves; `bun run beep holds lint` refuses a name without one.
 *
 * **Gotchas**
 *
 * An empty `dependencies` array would match every dependency, so the held group is omitted when
 * nothing is held.
 */
const config = {
  source: [
    "package.json",
    "tools/tsgo-shim/package.json",
    "packages/foundation/capability/*/package.json",
    "packages/foundation/modeling/*/package.json",
    "packages/foundation/primitive/*/package.json",
    "packages/foundation/ui-system/*/package.json",
    "packages/shared/domain/package.json",
    "packages/tooling/library/*/package.json",
    "packages/tooling/infra/*/package.json",
    "packages/tooling/policy-pack/*/package.json",
    "packages/tooling/test-kit/*/package.json",
    "packages/tooling/tool/*/package.json",
    "apps/oip-web/package.json",
    "packages/law-practice/domain/package.json",
    "packages/law-practice/use-cases/package.json",
    "packages/law-practice/server/package.json",
    "packages/drivers/duckdb/package.json",
    "packages/drivers/anthropic/package.json",
    "apps/practice-kg-mcp/package.json",
    "packages/drivers/sanity/package.json",
    "packages/drivers/hubspot/package.json",
    "packages/drivers/libpff/package.json",
    "packages/drivers/uspto/package.json",
    "packages/drivers/pglite/package.json",
    "packages/drivers/m365/package.json",
    "packages/drivers/m365-mcp/package.json",
    "packages/drivers/occt/package.json",
    "packages/drivers/pdf-tools/package.json",
    "packages/drivers/commands/package.json",
    "packages/drivers/git/package.json",
    "packages/drivers/github/package.json",
    "packages/drivers/github-actions/package.json",
    "apps/beep-effect-web/package.json",
    "packages/drivers/sqlite/package.json",
    "apps/practice-service/package.json",
    "packages/review/domain/package.json",
    "packages/review/host/package.json",
    "packages/review/contract/package.json",
    "packages/intake/domain/package.json",
    "packages/intake/host/package.json",
    "packages/matters/contract/package.json",
    "packages/matters/domain/package.json",
    "packages/intake/contract/package.json",
    "packages/matters/host/package.json"
  ],
  customTypes: {
    catalog: {
      path: "catalog",
      strategy: "versionsByName"
    }
  },
  updateGroups:
    heldDependencies.length > 0
      ? [
          {
            label: "Held back — do not auto-update (see decisions/)",
            dependencies: heldDependencies,
            isIgnored: true
          }
        ]
      : [],
  versionGroups: [
    {
      label: "Root overrides to kept archive files (bun run beep vendor alchemy check owns them)",
      dependencyTypes: ["overrides"],
      specifierTypes: ["file"],
      isIgnored: true
    },
    {
      label: "Private workspace root is intentionally unversioned",
      dependencies: ["@beep/root"],
      packages: ["@beep/root"],
      dependencyTypes: ["local"],
      isIgnored: true
    },
    {
      label: "Catalog (Pinned)",
      dependencies: ["**"],
      dependencyTypes: ["catalog"],
      preferVersion: "highestSemver"
    },
    {
      label: "Workspace packages use workspace: protocol",
      dependencies: ["@beep/**"],
      packages: ["**"],
      dependencyTypes: ["dev", "prod"],
      pinVersion: "workspace:^"
    },
    {
      label: "Peer dependencies allow broader ranges",
      dependencies: ["**"],
      dependencyTypes: ["peer"],
      isIgnored: true
    },
    {
      label: "Root devDependencies (third-party) should use catalog references",
      dependencies: ["!@beep/**"],
      packages: ["@beep/root"],
      dependencyTypes: ["dev"],
      pinVersion: "catalog:"
    }
  ]
} satisfies RcFile
export default config
