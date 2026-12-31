/**
 * Leaf rendering helpers for identity composer registration.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { doctestFenceInfo } from "@beep/repo-utils/JSDoc/DoctestSource"
import { Str, Text } from "@beep/utils"

/**
 * Build the identity composer accessor name for a package.
 *
 * - `packageName` — Workspace package name to derive the composer accessor from.
 * - Result — The PascalCase identity composer accessor name (e.g. `$RepoCliId`).
 *
 * **Example** (Derive accessor from package)
 *
 * ```ts
 * import { toIdentityAccessorName } from "./IdentityExportBlock.ts"
 *
 * const result = toIdentityAccessorName("@beep/repo-cli")
 * console.log(result) // rendered command output
 * ```
 *
 * @category utilities
 */
export const toIdentityAccessorName = (packageName: string): string => `$${Str.pascalCase(packageName)}Id`

/**
 * Pure-annotation comment that lets bundlers drop an unused identity leaf.
 *
 * **Example** (Reference the pure annotation)
 *
 * ```ts
 * import { PURE_ANNOTATION } from "./IdentityExportBlock.ts"
 *
 * console.log(PURE_ANNOTATION) // the bundler pure-annotation comment
 * ```
 *
 * @category configuration
 */
export const PURE_ANNOTATION = "/*#__PURE__*/"

/**
 * Render the initializer of one registry leaf: an independent, pure-annotated
 * `$I.create("<slug>")` call, so a bundle keeps only the leaves it reads.
 *
 * - `packageName` — Workspace package slug the leaf composes from the root.
 * - Result — The leaf initializer text.
 *
 * **Example** (Render a leaf initializer)
 *
 * ```ts
 * import { identityLeafInitializer } from "./IdentityExportBlock.ts"
 *
 * const result = identityLeafInitializer("repo-cli")
 * console.log(result) // rendered leaf initializer
 * ```
 *
 * @category utilities
 */
export const identityLeafInitializer = (packageName: string): string => `${PURE_ANNOTATION} $I.create("${packageName}")`

/**
 * Render the typed identity composer export block for a package.
 *
 * - `packageName` — Workspace package name the exported identity composer targets.
 * - Result — The rendered TypeScript export block declaring the typed identity composer.
 *
 * **Example** (Render typed export block)
 *
 * ```ts
 * import { typedIdentityExportBlock } from "./IdentityExportBlock.ts"
 *
 * const result = typedIdentityExportBlock("repo-cli")
 * console.log(result) // rendered command output
 * ```
 *
 * @category utilities
 */
export const typedIdentityExportBlock = (packageName: string): string => {
  const accessorName = toIdentityAccessorName(packageName)
  const exampleName = Str.pascalCase(packageName)
  const fence = "\u0060\u0060\u0060"
  return Text.joinLines([
    "",
    "/**",
    ` * Identity composer for \`@beep/${packageName}\`.`,
    " *",
    " * **Example** (Make package ID)",
    " *",
    ` * ${fence}${doctestFenceInfo("Make package ID")}`,
    ` * import { ${accessorName} } from "@beep/identity/packages"`,
    " *",
    ` * const id = ${accessorName}.make("${exampleName}")`,
    " * console.log(id)",
    ` * ${fence}`,
    " *",
    " * @category configuration",
    " */",
    `export const ${accessorName}: Identity.IdentityComposer<"@beep/${packageName}"> = ${identityLeafInitializer(packageName)};`
  ])
}
