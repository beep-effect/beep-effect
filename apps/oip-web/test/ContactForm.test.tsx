import { afterEach, expect } from "@effect/vitest"
import * as Effect from "effect/Effect"

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { vi } from "vitest"

import { EmailString } from "@beep/schema"
import { it } from "@beep/test-runner"

import { ContactForm } from "@/components/ContactForm.component"
import { OipAtomProvider } from "@/runtime/OipAtomProvider.component"

afterEach(cleanup)
const contactFormEmail = EmailString.make("example@example.com")

it.effect("sends one note while pending and keeps spam controls out of keyboard navigation", ({ onTestFinished }) =>
  Effect.gen(function* () {
    const pending = Promise.withResolvers<Response>()
    const request = vi.spyOn(globalThis, "fetch").mockImplementation(() => pending.promise)
    onTestFinished(() => request.mockRestore())
    const { container } = render(
      <OipAtomProvider>
        <ContactForm email={contactFormEmail} initialSubmittedAt={5000} status={undefined} />
      </OipAtomProvider>
    )
    const form = container.querySelector("form")
    if (form === null) return yield* Effect.die("Contact form missing")
    expect(form.getAttribute("action")).toBe("/api/contact")
    expect(form.method).toBe("post")
    const trap = form.querySelector<HTMLInputElement>('[name="website"]')
    expect(trap?.hidden).toBe(true)
    expect(trap?.tabIndex).toBe(-1)
    expect(screen.getAllByRole("textbox")).toHaveLength(6)
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Example User" } })
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "example@example.com" } })
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "A synthetic test message." } })
    expect(new FormData(form).get("submittedAt")).toBe("5000")
    fireEvent.submit(form)
    fireEvent.submit(form)
    yield* Effect.promise(() => waitFor(() => expect(request).toHaveBeenCalledOnce()))
    expect(screen.getByRole("button", { name: "Sending..." }).hasAttribute("disabled")).toBe(true)
    const receipt = Response.json({ status: "accepted", message: "Your note was received." }, { status: 202 })
    const bytes = yield* Effect.promise(() => receipt.clone().arrayBuffer())
    vi.spyOn(receipt, "arrayBuffer").mockResolvedValue(Uint8Array.from(new Uint8Array(bytes)).buffer)
    pending.resolve(receipt)
    yield* Effect.promise(() =>
      waitFor(() => expect(screen.getByRole("status").textContent).toBe("Your note was received."))
    )
    expect(request).toHaveBeenCalledOnce()
  })
)
