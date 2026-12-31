import * as Bool from "effect/Boolean"
import { dual } from "effect/Function"

import { LiteralKit } from "@beep/schema"

import { $UiId } from "../internal/UiId.ts"

const $I = $UiId.create("themes/theme-provider")
/**
 * **Example** (Import ThemeMode value)
 *
 * ```tsx
 * import { ThemeMode } from "@beep/ui/themes/theme-provider"
 *
 * console.log(ThemeMode)
 * ```
 *
 * @category configuration
 */
export const ThemeMode = LiteralKit(["light", "dark", "system"]).pipe(
  $I.annoteSchema("ThemeMode", {
    description: "The mode of the theme."
  })
)

/**
 * **Example** (Assign system ThemeMode)
 *
 * ```ts
 * import type { ThemeMode } from "@beep/ui/themes/theme-provider"
 *
 * const preference: ThemeMode = "system"
 *
 * console.log(preference)
 * ```
 *
 * @category configuration
 */
export type ThemeMode = typeof ThemeMode.Type

/**
 * **Example** (Import ResolvedThemeMode value)
 *
 * ```tsx
 * import { ResolvedThemeMode } from "@beep/ui/themes/theme-provider"
 *
 * console.log(ResolvedThemeMode)
 * ```
 *
 * @category configuration
 */
export const ResolvedThemeMode = ThemeMode.pick(["light", "dark"]).pipe(
  $I.annoteSchema("ResolvedThemeMode", {
    description: "The resolved mode of the theme, excluding 'system'."
  })
)

/**
 * **Example** (Assign dark ResolvedThemeMode)
 *
 * ```ts
 * import type { ResolvedThemeMode } from "@beep/ui/themes/theme-provider"
 *
 * const resolved: ResolvedThemeMode = "dark"
 *
 * console.log(resolved)
 * ```
 *
 * @category configuration
 */
export type ResolvedThemeMode = typeof ResolvedThemeMode.Type

/**
 * Resolve theme mode export.
 *
 * **Example** (Import resolveThemeMode function)
 *
 * ```tsx
 * import { resolveThemeMode } from "@beep/ui/themes/theme-provider"
 *
 * console.log(resolveThemeMode)
 * ```
 *
 * @category utilities
 */
export const resolveThemeMode: {
  (systemMode: ThemeMode | null | undefined): (mode: ThemeMode | null | undefined) => ResolvedThemeMode
  (mode: ThemeMode | null | undefined, systemMode: ThemeMode | null | undefined): ResolvedThemeMode
} = dual(2, (mode: ThemeMode | null | undefined, systemMode: ThemeMode | null | undefined): ResolvedThemeMode => {
  const prefersDarkMode = ThemeMode.is.dark(mode) || (!ThemeMode.is.light(mode) && ThemeMode.is.dark(systemMode))

  return Bool.match(prefersDarkMode, {
    onTrue: () => ThemeMode.Enum.dark,
    onFalse: () => ThemeMode.Enum.light
  })
})
