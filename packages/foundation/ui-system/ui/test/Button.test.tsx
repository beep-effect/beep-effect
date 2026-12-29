// @vitest-environment jsdom
import { afterEach, describe, expect } from "@effect/vitest"
import * as Effect from "effect/Effect"

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"
import { vi } from "vitest"

import { it } from "@beep/test-runner"
import { Button } from "@beep/ui/components/Button"
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@beep/ui/components/dialog"

afterEach(cleanup)

describe("Shared Button", { concurrent: false }, () => {
  it.effect("activates with Enter and Space without submitting until requested", () =>
    Effect.gen(function* () {
      const user = userEvent.setup()
      const pressed = vi.fn()
      const submitted = vi.fn()
      render(
        <form
          onSubmit={(event) => {
            event.preventDefault()
            submitted()
          }}
        >
          <Button onClick={pressed}>Preview</Button>
          <Button type="submit">Submit</Button>
        </form>
      )
      yield* Effect.promise(() => user.tab())
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Preview" }))
      yield* Effect.promise(() => user.keyboard("{Enter} "))
      expect(pressed).toHaveBeenCalledTimes(2)
      expect(submitted).not.toHaveBeenCalled()
      yield* Effect.promise(() => user.click(screen.getByRole("button", { name: "Submit" })))
      expect(submitted).toHaveBeenCalledTimes(1)
    })
  )

  it("keeps warning and muted disabled styles and renders a link without a nested button", () => {
    const pressed = vi.fn()
    render(
      <>
        <Button disabled variant="warning" disabledTone="muted" onClick={pressed}>
          Retry
        </Button>
        <Button render={<a href="#help" aria-label="Help" />}>Help</Button>
      </>
    )
    const retry = screen.getByRole("button", { name: "Retry" })
    fireEvent.click(retry)
    expect(pressed).not.toHaveBeenCalled()
    expect(retry.hasAttribute("data-disabled")).toBe(true)
    expect(retry.classList.contains("text-warning-text")).toBe(true)
    expect(retry.classList.contains("data-disabled:opacity-100")).toBe(true)
    const link = screen.getByRole("link", { name: "Help" })
    expect(link.getAttribute("href")).toBe("#help")
    expect(link.querySelector("button")).toBeNull()
  })

  it.effect("blocks duplicate actions until the returned promise settles", () =>
    Effect.gen(function* () {
      const action = Promise.withResolvers<void>()
      const save = vi.fn(() => action.promise)
      render(<Button onClick={save}>Save</Button>)
      const button = screen.getByRole("button", { name: "Save" })
      fireEvent.click(button)
      expect(button.hasAttribute("data-pending")).toBe(true)
      fireEvent.click(button)
      expect(save).toHaveBeenCalledTimes(1)
      action.resolve()
      yield* Effect.promise(() => waitFor(() => expect(button.hasAttribute("data-pending")).toBe(false)))
      fireEvent.click(button)
      expect(save).toHaveBeenCalledTimes(2)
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
})
