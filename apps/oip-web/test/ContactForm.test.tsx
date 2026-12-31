import { afterEach, describe, expect } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as R from "effect/Record"

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { renderToString } from "react-dom/server"
import { vi } from "vitest"

import { EmailString } from "@beep/schema"
import { it } from "@beep/test-runner"
import { fixtureDefect } from "@beep/test-runner/Fixture"

import { ContactForm } from "@/components/ContactForm.component"
import { OipAtomProvider } from "@/runtime/OipAtomProvider.component"

describe("Contact form submissions", { concurrent: false }, () => {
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
      if (form === null) return yield* fixtureDefect("Contact form missing")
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

  it.effect("keeps an early draft through hydration and offers direct email after rejection", ({ onTestFinished }) =>
    Effect.gen(function* () {
      const view = (
        <OipAtomProvider>
          <ContactForm email={contactFormEmail} initialSubmittedAt={5000} status={undefined} />
        </OipAtomProvider>
      )
      const container = document.body.appendChild(document.createElement("div"))
      container.innerHTML = renderToString(view)
      const form = container.querySelector("form")
      if (form === null) return yield* fixtureDefect("Missing server form")
      const name = screen.getByLabelText<HTMLInputElement>("Name")
      name.focus()
      name.value = "Early visitor"
      const recover = vi.fn()
      render(view, { container, hydrate: true, onRecoverableError: recover })
      expect(recover).not.toHaveBeenCalled()
      expect(screen.getByLabelText("Name")).toBe(name)
      expect(document.activeElement).toBe(name)
      expect(name.value).toBe("Early visitor")

      const request = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(
          Response.json({ status: "rejected", message: "The submission could not be accepted." }, { status: 400 })
        )
      onTestFinished(() => request.mockRestore())
      fireEvent.change(screen.getByLabelText("Email"), { target: { value: "visitor@example.com" } })
      fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Keep this synthetic draft." } })
      fireEvent.submit(form)
      yield* Effect.promise(() =>
        waitFor(() =>
          expect(screen.getByRole("status").textContent).toBe(
            "Your note could not be sent here. Email directly instead."
          )
        )
      )
      expect(request).toHaveBeenCalledOnce()
      const init = request.mock.calls[0]?.[1]
      expect(init?.method).toBe("POST")
      const payload = yield* Effect.promise(() => new Response(init?.body).json())
      expect(payload).toEqual({
        name: "Early visitor",
        email: "visitor@example.com",
        message: "Keep this synthetic draft.",
        submittedAt: 5000
      })
      expect(screen.getByRole("link", { name: "Email directly" }).getAttribute("href")).toBe(
        "mailto:example@example.com"
      )
      expect(screen.getByRole("button", { name: "Send note" }).hasAttribute("disabled")).toBe(false)
      expect(R.fromEntries(new FormData(form))).toMatchObject({
        name: "Early visitor",
        email: "visitor@example.com",
        message: "Keep this synthetic draft."
      })
    })
  )
})
