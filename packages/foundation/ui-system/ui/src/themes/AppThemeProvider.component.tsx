/**
 * The theme provider module.
 *
 * **Example** (Import ResolvedThemeMode value)
 *
 * ```tsx
 * import { ResolvedThemeMode } from "@beep/ui/themes/theme-provider"
 *
 * console.log(ResolvedThemeMode)
 * ```
 *
 * **Example** (Import ThemeMode value)
 *
 * ```tsx
 * import { ThemeMode } from "@beep/ui/themes/theme-provider"
 *
 * console.log(ThemeMode)
 * ```
 *
 * **Example** (Import resolveThemeMode function)
 *
 * ```tsx
 * import { resolveThemeMode } from "@beep/ui/themes/theme-provider"
 *
 * console.log(resolveThemeMode)
 * ```
 *
 * **Example** (Import AppThemeProvider component)
 *
 * ```tsx
 * import { AppThemeProvider } from "@beep/ui/themes/theme-provider"
 *
 * console.log(AppThemeProvider)
 * ```
 *
 * **Example** (Import useThemeMode hook)
 *
 * ```tsx
 * import { useThemeMode } from "@beep/ui/themes/theme-provider"
 *
 * console.log(useThemeMode)
 * ```
 *
 * @packageDocumentation
 * @category themes
 * @since 0.0.0
 */
"use client"

import CssBaseline from "@mui/material/CssBaseline"
import type { StorageManager, Theme } from "@mui/material/styles"
import { ThemeProvider as MuiThemeProvider } from "@mui/material/styles"
import type * as React from "react"

import { ThemeMode } from "./ThemeMode.value.ts"
import { theme as defaultTheme } from "./theme.ts"

export { ResolvedThemeMode, ThemeMode, resolveThemeMode } from "./ThemeMode.value.ts"
export { useThemeMode } from "./useThemeMode.hook.ts"

interface AppThemeProviderProps {
  readonly children: React.ReactNode
  readonly defaultMode?: undefined | ThemeMode
  readonly storageManager?: StorageManager | null | undefined
  readonly theme?: undefined | Theme
}

/**
 * App theme provider component.
 *
 * **Details**
 *
 * `storageManager` controls how the active color scheme is persisted and defaults to MUI's
 * `localStorage` manager. Pass `null` to disable persistence entirely, for example in a story
 * host whose toolbar, not `localStorage`, is the source of truth.
 *
 * **Example** (Import AppThemeProvider component)
 *
 * ```tsx
 * import { AppThemeProvider } from "@beep/ui/themes/theme-provider"
 *
 * console.log(AppThemeProvider)
 * ```
 *
 * @category components
 * @since 0.0.0
 */
export function AppThemeProvider({
  children,
  defaultMode = ThemeMode.Enum.system,
  theme = defaultTheme,
  storageManager
}: AppThemeProviderProps) {
  return (
    <MuiThemeProvider theme={theme} defaultMode={defaultMode} storageManager={storageManager} disableTransitionOnChange>
      <CssBaseline enableColorScheme />
      {children}
    </MuiThemeProvider>
  )
}
