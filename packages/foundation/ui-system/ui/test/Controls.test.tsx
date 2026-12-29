// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect } from "@effect/vitest"
import * as Effect from "effect/Effect"

import { cleanup, render, screen } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"
import { vi } from "vitest"

import { it } from "@beep/test-runner"
import { Badge } from "@beep/ui/components/Badge"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@beep/ui/components/Collapsible"
import { Input } from "@beep/ui/components/Input"
import { Separator } from "@beep/ui/components/Separator"
import { Textarea } from "@beep/ui/components/Textarea"

afterEach(cleanup)

describe("Shared controls", { concurrent: false }, () => {
  it("keeps badges noninteractive unless rendered as links", () => {
    render(
      <>
        <Badge>Draft</Badge>
        <Badge variant="secondary" render={<a href="#detail" aria-label="Details" />}>
          Details
        </Badge>
      </>
    )
    expect(screen.getByText("Draft").tagName).toBe("SPAN")
    const link = screen.getByRole("link", { name: "Details" })
    expect(link.getAttribute("href")).toBe("#detail")
    expect(link.getAttribute("data-variant")).toBe("secondary")
  })

  it("announces structural separators and hides decorative dividers", () => {
    render(
      <>
        <Separator />
        <Separator orientation="vertical" />
        <Separator decorative />
      </>
    )
    const [horizontal, vertical] = screen.getAllByRole("separator")
    expect(horizontal?.getAttribute("data-orientation")).toBe("horizontal")
    expect(vertical?.getAttribute("aria-orientation")).toBe("vertical")
    expect(screen.getByRole("none").hasAttribute("aria-orientation")).toBe(false)
  })

  it.effect("preserves labels, validation, keyboard focus and multiline form data", () =>
    Effect.gen(function* () {
      const user = userEvent.setup()
      render(
        <form aria-label="Profile">
          <label htmlFor="email">
            Email
            <Input variant="filled" id="email" name="email" type="email" autoComplete="email" required />
          </label>
          <label htmlFor="notes">
            Notes
            <Textarea variant="filled" id="notes" name="notes" minLength={3} required />
          </label>
        </form>
      )
      const form = screen.getByRole<HTMLFormElement>("form")
      const email = screen.getByLabelText("Email")
      const notes = screen.getByLabelText<HTMLTextAreaElement>("Notes")
      expect(form.checkValidity()).toBe(false)
      expect(email.getAttribute("autocomplete")).toBe("email")
      expect(email.classList.contains("text-field-ink")).toBe(true)
      expect(notes.classList.contains("text-field-ink")).toBe(true)
      expect(notes.minLength).toBe(3)
      yield* Effect.promise(() => user.type(email, "person@example.com"))
      yield* Effect.promise(() => user.tab())
      expect(document.activeElement).toBe(notes)
      yield* Effect.promise(() => user.keyboard("One{Enter}Two"))
      expect(form.checkValidity()).toBe(true)
      const data = new FormData(form)
      expect(data.get("email")).toBe("person@example.com")
      expect(data.get("notes")).toBe("One\nTwo")
    })
  )
})

describe("Disclosure controls", { concurrent: false }, () => {
  beforeAll(() => {
    Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, value: () => [] })
    return () => {
      Reflect.deleteProperty(Element.prototype, "getAnimations")
    }
  })

  it.effect("opens with Enter and closes with Space", () =>
    Effect.gen(function* () {
      const user = userEvent.setup()
      render(
        <Collapsible>
          <CollapsibleTrigger>Options</CollapsibleTrigger>
          <CollapsibleContent>Details</CollapsibleContent>
        </Collapsible>
      )
      const trigger = screen.getByRole("button", { name: "Options" })
      expect(trigger.getAttribute("aria-expanded")).toBe("false")
      yield* Effect.promise(() => user.tab())
      yield* Effect.promise(() => user.keyboard("{Enter}"))
      expect(trigger.getAttribute("aria-expanded")).toBe("true")
      expect(trigger.getAttribute("aria-controls")).toBe(screen.getByText("Details").id)
      yield* Effect.promise(() => user.keyboard(" "))
      expect(trigger.getAttribute("aria-expanded")).toBe("false")
    })
  )

  it.effect("leaves a controlled panel closed until the owner accepts the request", () =>
    Effect.gen(function* () {
      const user = userEvent.setup()
      const change = vi.fn()
      render(
        <Collapsible open={false} onOpenChange={change}>
          <CollapsibleTrigger>Options</CollapsibleTrigger>
          <CollapsibleContent>Details</CollapsibleContent>
        </Collapsible>
      )
      const trigger = screen.getByRole("button")
      yield* Effect.promise(() => user.click(trigger))
      expect(change).toHaveBeenCalledWith(true, expect.anything())
      expect(trigger.getAttribute("aria-expanded")).toBe("false")
    })
  )
})
