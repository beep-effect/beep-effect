import { describe, expect } from "@effect/vitest"

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import { it } from "@beep/test-runner"
import { Button } from "@beep/ui/components/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger
} from "@beep/ui/components/dialog"
import { Input } from "@beep/ui/components/input"
import { Textarea } from "@beep/ui/components/textarea"
import { cn } from "@beep/ui/lib/utils"

describe("@beep/ui", () => {
  it("merges tailwind classes with conflict resolution", () => {
    const optionalHiddenClass: false | string = false

    expect(cn("px-2 py-1", "px-4", optionalHiddenClass, ["text-sm"])).toBe("py-1 px-4 text-sm")
  })

  it("keeps the design system's custom scales apart from the stock groups they resemble", () => {
    expect(cn("text-xs-plus", "text-muted-foreground")).toBe("text-xs-plus text-muted-foreground")
    expect(cn("border-(--color-border)", "border-indicator")).toBe("border-(--color-border) border-indicator")
    expect(cn("gap-toggle-group", "gap-2")).toBe("gap-2")
    expect(cn("rounded-md", "rounded-inherit")).toBe("rounded-inherit")
  })

  it("keeps the dialog callable and exposes each named part on its root", () => {
    expect(Dialog.Close).toBe(DialogClose)
    expect(Dialog.Content).toBe(DialogContent)
    expect(Dialog.Description).toBe(DialogDescription)
    expect(Dialog.Footer).toBe(DialogFooter)
    expect(Dialog.Header).toBe(DialogHeader)
    expect(Dialog.Overlay).toBe(DialogOverlay)
    expect(Dialog.Portal).toBe(DialogPortal)
    expect(Dialog.Title).toBe(DialogTitle)
    expect(Dialog.Trigger).toBe(DialogTrigger)
    const markup = renderToStaticMarkup(createElement(Dialog, {}, createElement(Dialog.Trigger, {}, "Open")))
    expect(markup).toContain('data-slot="dialog-trigger"')
    expect(markup).toContain(">Open</button>")
  })

  it("renders a button with its variant, its size, and caller styling", () => {
    const markup = renderToStaticMarkup(
      createElement(Button, { type: "submit", variant: "destructive", size: "sm", className: "px-4" }, "Remove")
    )

    expect(markup).toContain('data-slot="button"')
    expect(markup).toContain('type="submit"')
    expect(markup).toContain("text-destructive")
    expect(markup).toContain(" h-7 ")
    expect(markup).toContain("px-4")
    expect(markup).not.toContain(" px-2.5 ")
    expect(markup).toContain(">Remove</button>")
  })

  it("renders input validation, form attributes, and caller styling", () => {
    const markup = renderToStaticMarkup(
      createElement(Input, {
        type: "email",
        name: "email",
        defaultValue: "person@example.com",
        "aria-invalid": true,
        disabled: true,
        className: "h-12",
        style: { width: 240 }
      })
    )

    expect(markup).toContain('data-slot="input"')
    expect(markup).toContain('type="email"')
    expect(markup).toContain('name="email"')
    expect(markup).toContain('value="person@example.com"')
    expect(markup).toContain('aria-invalid="true"')
    expect(markup).toContain('disabled=""')
    expect(markup).toContain('style="width:240px"')
    expect(markup).toContain("h-12")
    expect(markup).not.toContain(" h-8 ")
  })

  it("renders an input when no inline style is supplied", () => {
    const markup = renderToStaticMarkup(createElement(Input, { name: "title", defaultValue: "Draft" }))

    expect(markup).toContain('name="title"')
    expect(markup).toContain('value="Draft"')
    expect(markup).not.toContain("style=")
  })

  it("renders textarea form attributes and escapes its initial content", () => {
    const markup = renderToStaticMarkup(
      createElement(Textarea, {
        name: "notes",
        rows: 4,
        defaultValue: "<draft> & notes",
        "aria-label": "Notes",
        disabled: true,
        className: "min-h-32"
      })
    )

    expect(markup).toContain('data-slot="textarea"')
    expect(markup).toContain('name="notes"')
    expect(markup).toContain('rows="4"')
    expect(markup).toContain('aria-label="Notes"')
    expect(markup).toContain('disabled=""')
    expect(markup).toContain("&lt;draft&gt; &amp; notes</textarea>")
    expect(markup).toContain("min-h-32")
    expect(markup).not.toContain("min-h-16")
  })
})
