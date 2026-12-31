import * as NodeVM from "node:vm"

import { describe, expect } from "@effect/vitest"
import * as Effect from "effect/Effect"

import { renderToStaticMarkup } from "react-dom/server"
import { vi } from "vitest"

import { it } from "@beep/test-runner"
import { fixtureDefect } from "@beep/test-runner/Fixture"

import RootLayout from "@/app/layout"
import { ThemeModeToggle } from "@/components/ThemeModeToggle.component"

vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ "x-nonce": "test-nonce" }))
}))

vi.mock("next/server", () => ({
  connection: () => Promise.resolve(undefined)
}))

const start = Effect.fn("start")(function* (
  current: string | null,
  legacy: string | null,
  access: "available" | "readonly" | "blocked"
) {
  const markup = yield* Effect.promise(() => RootLayout({ children: <ThemeModeToggle /> }).then(renderToStaticMarkup))
  const shell = new DOMParser().parseFromString(markup, "text/html")
  const script = shell.querySelector("head script:not([src])")?.textContent
  if (script === undefined || script === "") return yield* fixtureDefect("Missing theme controller")
  const doc = document.implementation.createHTMLDocument()
  doc.documentElement.className = "antialiased light"
  const values = new Map([
    ["oip-theme-mode", current],
    ["mui-mode", legacy]
  ])
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (access === "readonly") throw new Error("Storage quota exceeded")
      values.set(key, value)
    }
  }
  const browser = {
    get localStorage() {
      if (access === "blocked") throw new Error("Storage unavailable")
      return storage
    },
    setTimeout: (callback: () => void) => queueMicrotask(callback)
  }
  NodeVM.runInNewContext(script, { document: doc, window: browser, Element, MutationObserver })
  const firstMode = doc.documentElement.style.colorScheme
  doc.body.innerHTML = shell.body.innerHTML
  doc.dispatchEvent(new Event("DOMContentLoaded"))
  yield* Effect.promise(() => Promise.resolve())
  const button = doc.querySelector<HTMLButtonElement>("[data-oip-theme-toggle]")
  if (button === null) return yield* fixtureDefect("Missing theme toggle")
  return { button, doc, firstMode, values }
})

const expectMode = (button: HTMLButtonElement, mode: "light" | "dark") => {
  const root = button.ownerDocument.documentElement
  const next = mode === "dark" ? "light" : "dark"
  expect(root.classList.contains("antialiased")).toBe(true)
  expect(root.classList.contains(mode)).toBe(true)
  expect(root.classList.contains(next)).toBe(false)
  expect(root.style.colorScheme).toBe(mode)
  expect(button.dataset.themeMode).toBe(mode)
  expect(button.getAttribute("aria-label")).toBe(`Switch to ${next} mode`)
  expect(button.getAttribute("aria-pressed")).toBe(String(mode === "dark"))
}

describe("OIP theme startup", () => {
  it.effect("prefers the app key before the body arrives and keeps legacy readers current", () =>
    Effect.gen(function* () {
      const { button, firstMode, values } = yield* start("dark", "light", "available")
      expect(firstMode).toBe("dark")
      expectMode(button, "dark")
      expect(values.get("mui-mode")).toBe("dark")
      button.click()
      expectMode(button, "light")
      expect(values.get("oip-theme-mode")).toBe("light")
      expect(values.get("mui-mode")).toBe("light")
      expect(values.get("mui-color-scheme-light")).toBe("light")
      expect(values.get("mui-color-scheme-dark")).toBe("dark")
    })
  )

  it.effect("migrates legacy choices and ignores malformed preferences", () =>
    Effect.gen(function* () {
      const legacy = yield* start(null, "dark", "available")
      expect(legacy.firstMode).toBe("dark")
      expect(legacy.values.get("oip-theme-mode")).toBe("dark")
      expectMode(legacy.button, "dark")
      expectMode((yield* start("invalid", "dark", "available")).button, "dark")
      expectMode((yield* start("invalid", "invalid", "available")).button, "light")
    })
  )

  it.effect("keeps toggling when storage reads succeed but writes fail", () =>
    Effect.gen(function* () {
      const { button, values } = yield* start("dark", null, "readonly")
      button.click()
      expectMode(button, "light")
      button.click()
      expectMode(button, "dark")
      expect(values.get("oip-theme-mode")).toBe("dark")
    })
  )

  it.effect("synchronizes late controls and nested clicks without storage", () =>
    Effect.gen(function* () {
      const { button, doc, firstMode } = yield* start(null, null, "blocked")
      expect(firstMode).toBe("light")
      button.click()
      expectMode(button, "dark")
      const section = doc.createElement("section")
      section.innerHTML = renderToStaticMarkup(<ThemeModeToggle />)
      doc.body.append(section)
      yield* Effect.promise(() => Promise.resolve())
      const late = section.querySelector("button")
      if (late === null) return yield* fixtureDefect("Missing late toggle")
      expectMode(late, "dark")
      late.querySelector("svg")?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
      expectMode(button, "light")
      expectMode(late, "light")
    })
  )
})
