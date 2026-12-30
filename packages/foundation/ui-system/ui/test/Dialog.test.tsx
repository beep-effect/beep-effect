// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect } from "@effect/vitest"
import * as Effect from "effect/Effect"

import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"

import { it } from "@beep/test-runner"
import { Button } from "@beep/ui/components/Button"
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@beep/ui/components/Dialog"

beforeAll(() => {
  const styles = document.createElement("style")
  styles.textContent = "[popover][data-open] { display: block; }"
  document.head.append(styles)
  Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, value: () => [] })
  return () => {
    styles.remove()
    Reflect.deleteProperty(Element.prototype, "getAnimations")
  }
})

afterEach(cleanup)

describe("Shared Dialog", { concurrent: false }, () => {
  it.effect("names the dialog, describes the task and returns focus on Escape", () =>
    Effect.gen(function* () {
      const user = userEvent.setup()
      render(
        <Dialog>
          <Dialog.Trigger>Edit</Dialog.Trigger>
          <Dialog.Content showCloseButton={false}>
            <Dialog.Header>
              <Dialog.Title>Preferences</Dialog.Title>
              <Dialog.Description>Choose a color scheme</Dialog.Description>
            </Dialog.Header>
            <Dialog.Footer showCloseButton />
          </Dialog.Content>
        </Dialog>
      )
      const trigger = screen.getByRole("button", { name: "Edit" })
      yield* Effect.promise(() => user.click(trigger))
      const dialog = screen.getByRole("dialog", { name: "Preferences", description: "Choose a color scheme" })
      const backdrop = document.querySelector('[data-slot="dialog-backdrop"]')
      for (const surface of [dialog, backdrop]) {
        expect(surface?.classList.contains("motion-safe:data-open:animate-in")).toBe(true)
        expect(surface?.classList.contains("motion-safe:data-closed:animate-out")).toBe(true)
        expect(surface?.classList.contains("data-open:animate-in")).toBe(false)
        expect(surface?.classList.contains("data-closed:animate-out")).toBe(false)
      }
      expect(dialog.getAttribute("aria-modal")).toBe("true")
      expect(screen.getAllByRole("button", { name: "Close" })).toHaveLength(1)
      yield* Effect.promise(() => waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true)))
      yield* Effect.promise(() => user.tab())
      expect(dialog.contains(document.activeElement)).toBe(true)
      yield* Effect.promise(() => user.tab({ shift: true }))
      expect(dialog.contains(document.activeElement)).toBe(true)
      yield* Effect.promise(() => user.keyboard("{Escape}"))
      yield* Effect.promise(() => waitFor(() => expect(document.activeElement).toBe(trigger)))
      expect(screen.queryByRole("dialog")).toBeNull()
    })
  )

  it.effect("returns focus to the shared trigger after the dialog close button is pressed", () =>
    Effect.gen(function* () {
      const user = userEvent.setup()
      render(
        <Dialog>
          <DialogTrigger render={<Button />}>Open</DialogTrigger>
          <DialogContent>
            <DialogTitle>Settings</DialogTitle>
          </DialogContent>
        </Dialog>
      )
      const trigger = screen.getByRole("button", { name: "Open" })
      yield* Effect.promise(() => user.click(trigger))
      const close = yield* Effect.promise(() => screen.findByRole("button", { name: "Close" }))
      yield* Effect.promise(() => user.click(close))
      yield* Effect.promise(() => waitFor(() => expect(document.activeElement).toBe(trigger)))
    })
  )
  it.effect("mounts the requested portal and closes through a custom footer action", () =>
    Effect.gen(function* () {
      const user = userEvent.setup()
      const target = document.createElement("section")
      document.body.append(target)
      try {
        render(
          <Dialog>
            <Dialog.Portal>
              <Dialog.Trigger>Start</Dialog.Trigger>
            </Dialog.Portal>
            <Dialog.Portal container={target}>
              <Dialog.Content showCloseButton={false}>
                <Dialog.Title>Draft</Dialog.Title>
                <Dialog.Footer>
                  <Dialog.Close>Discard</Dialog.Close>
                </Dialog.Footer>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog>
        )
        yield* Effect.promise(() => user.click(screen.getByRole("button", { name: "Start" })))
        const discard = screen.getByRole("button", { name: "Discard" })
        expect(target.contains(discard)).toBe(true)
        yield* Effect.promise(() => user.click(discard))
        yield* Effect.promise(() => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull()))
      } finally {
        target.remove()
      }
    })
  )
})
