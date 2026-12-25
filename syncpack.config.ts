import heldDependencies from "./hold-ledger/syncpack-held.generated.json" with { type: "json" };
import type { RcFile } from "syncpack";

/**
 * Repo syncpack configuration.
 *
 * **Details**
 *
 * The held `updateGroups` entry is a projection of `hold-ledger/claims.jsonl`: each hold's
 * reason, probe and exit condition live in its record (`bun run beep holds why <package>`), and
 * `bun run deps:update` retires flipped holds first.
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
    "packages/drivers/ffmpeg/package.json",
    "packages/drivers/anthropic/package.json",
    "apps/practice-kg-mcp/package.json",
    "packages/drivers/onepassword-cli/package.json",
    "packages/drivers/sanity/package.json",
    "packages/drivers/hubspot/package.json",
    "packages/drivers/oxigraph/package.json",
    "packages/drivers/n3/package.json",
    "packages/drivers/shacl/package.json",
    "packages/drivers/tika/package.json",
    "packages/drivers/libpff/package.json",
    "packages/drivers/box/package.json",
    "packages/drivers/uspto/package.json",
    "packages/drivers/pglite/package.json",
    "packages/drivers/m365/package.json",
    "packages/drivers/m365-mcp/package.json",
    "packages/drivers/obs/package.json",
    "packages/drivers/exiftool/package.json",
    "packages/drivers/tesseract/package.json",
    "packages/drivers/poppler/package.json",
    "apps/docket-intake/package.json",
    "packages/drivers/occt/package.json",
    "packages/drivers/pdf-tools/package.json",
    "apps/practice-claude-mod/package.json",
    "apps/practice-review-hub/package.json",
    "packages/drivers/commands/package.json",
    "packages/drivers/git/package.json",
    "packages/drivers/github/package.json",
    "packages/drivers/github-actions/package.json",
    "apps/beep-effect-web/package.json",
    "packages/drivers/firecrawl/package.json",
    "packages/drivers/sqlite/package.json",
  ],
  customTypes: {
    catalog: {
      path: "catalog",
      strategy: "versionsByName",
    },
  },
  updateGroups:
    heldDependencies.length > 0
      ? [
          {
            label: "Held back — do not auto-update (see hold-ledger/claims.jsonl)",
            dependencies: heldDependencies,
            isIgnored: true,
          },
        ]
      : [],
  versionGroups: [
    {
      label: "Private workspace root is intentionally unversioned",
      dependencies: ["@beep/root"],
      packages: ["@beep/root"],
      dependencyTypes: ["local"],
      isIgnored: true,
    },
    {
      label: "Catalog (Pinned)",
      dependencies: ["**"],
      dependencyTypes: ["catalog"],
      preferVersion: "highestSemver",
    },
    {
      label: "Workspace packages use workspace: protocol",
      dependencies: ["@beep/**"],
      packages: ["**"],
      dependencyTypes: ["dev", "prod"],
      pinVersion: "workspace:^",
    },
    {
      label: "Peer dependencies allow broader ranges",
      dependencies: ["**"],
      dependencyTypes: ["peer"],
      isIgnored: true,
    },
    {
      label: "Root devDependencies (third-party) should use catalog references",
      dependencies: ["!@beep/**"],
      packages: ["@beep/root"],
      dependencyTypes: ["dev"],
      pinVersion: "catalog:",
    },
  ],
} satisfies RcFile;
export default config;
