/**
 * App-wide MUI theme composition: options and the constructed theme.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
"use client"
import type { Theme } from "@mui/material/styles"
import { createTheme } from "@mui/material/styles"
import type {} from "@mui/material/themeCssVarsAugmentation"

import { colors } from "./colors.ts"
import { shadows } from "./shadows.ts"
import type { ThemeOptions } from "./types.ts"
import { typography } from "./typography.ts"

/**
 * Theme options theme value.
 *
 * **Example** (Import and log themeOptions)
 *
 * ```ts
 * import { themeOptions } from "@beep/ui/themes/theme"
 *
 * console.log(themeOptions)
 * ```
 *
 * @category themes
 * @since 0.0.0
 */
export const themeOptions: ThemeOptions = {
  cssVariables: {
    colorSchemeSelector: "class"
  },
  colorSchemes: colors,
  shape: {
    borderRadius: 8
  },
  typography,
  shadows
}

/**
 * Create app theme export.
 *
 * **Example** (Import and log createAppTheme)
 *
 * ```ts
 * import { createAppTheme } from "@beep/ui/themes/theme"
 *
 * console.log(createAppTheme)
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const createAppTheme = (overrides: ThemeOptions = {}): Theme => createTheme(themeOptions, overrides)

/**
 * Theme theme value.
 *
 * **Example** (Import and log theme)
 *
 * ```ts
 * import { theme } from "@beep/ui/themes/theme"
 *
 * console.log(theme)
 * ```
 *
 * @category themes
 * @since 0.0.0
 */
export const theme = createAppTheme()
