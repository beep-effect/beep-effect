// @vitest-environment jsdom
import { afterEach, describe, expect } from "@effect/vitest"

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { renderToStaticMarkup } from "react-dom/server"
import { vi } from "vitest"

import { it } from "@beep/test-runner"
import { AppThemeInitScript } from "@beep/ui/themes/theme-init-script"
import { AppThemeProvider, useThemeMode } from "@beep/ui/themes/theme-provider"

function ModeButton() {
  const { resolvedMode, toggleMode } = useThemeMode()
  return (
    <button type="button" onClick={toggleMode}>
      {resolvedMode}
    </button>
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("Theme public entry points", { concurrent: false }, () => {
  it("passes the app storage key through to the first paint script", () => {
    expect(renderToStaticMarkup(<AppThemeInitScript modeStorageKey="test-preference" />)).toContain("test-preference")
  })

  it("resolves the system preference and toggles both ways with persistence disabled", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addListener: vi.fn(), removeListener: vi.fn() }))
    render(
      <AppThemeProvider storageManager={null}>
        <ModeButton />
      </AppThemeProvider>
    )
    fireEvent.click(screen.getByRole("button", { name: "dark" }))
    fireEvent.click(screen.getByRole("button", { name: "light" }))
    expect(screen.getByRole("button", { name: "dark" })).toBeDefined()
  })
})
