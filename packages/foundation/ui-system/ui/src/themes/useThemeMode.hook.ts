"use client"

import { useColorScheme } from "@mui/material/styles"

import type { ResolvedThemeMode } from "./ThemeMode.value.ts"
import { ThemeMode, resolveThemeMode } from "./ThemeMode.value.ts"

interface ThemeModeControls {
  readonly mode: ThemeMode
  readonly resolvedMode: ResolvedThemeMode
  readonly setMode: (mode: ThemeMode | null) => void
  readonly toggleMode: () => void
}

/**
 * Use theme mode hook.
 *
 * **Example** (Import useThemeMode hook)
 *
 * ```tsx
 * import { useThemeMode } from "@beep/ui/themes/theme-provider"
 *
 * console.log(useThemeMode)
 * ```
 *
 * @category hooks
 * @since 0.0.0
 */
export function useThemeMode(): ThemeModeControls {
  const { mode, setMode, systemMode } = useColorScheme()
  const resolvedMode = resolveThemeMode(mode, systemMode)

  return {
    mode: mode ?? ThemeMode.Enum.system,
    resolvedMode,
    setMode,
    toggleMode: () => setMode(ThemeMode.is.dark(resolvedMode) ? ThemeMode.Enum.light : ThemeMode.Enum.dark)
  }
}
