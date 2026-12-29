"use client"

import { useAtomSet, useAtomValue } from "@effect/atom-react"
import * as P from "effect/Predicate"
import * as S from "effect/Schema"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"

import { useId } from "react"

import { $OipWebId } from "@beep/identity"
import { EmailString } from "@beep/schema"
import { Button } from "@beep/ui/components/Button"
import { Input } from "@beep/ui/components/Input"
import { Textarea } from "@beep/ui/components/Textarea"

import { OipContactHttpApiClient } from "../contact/ContactSubmission.http.ts"
import { ContactSubmissionStatus, contactSubmissionPayloadFromFormData } from "../contact/ContactSubmission.model.ts"

const $I = $OipWebId.create("components/ContactForm")
const inputClass =
  "min-h-11 dark:bg-oip-soil/18 focus-visible:border-oip-gold focus-visible:ring-oip-gold/35 rounded-md border border-oip-on-soil/22 bg-oip-soil/18 px-3 py-2 text-sm text-oip-on-soil outline-none transition-colors placeholder:text-oip-on-soil/52 focus:border-oip-gold focus:ring-3 focus:ring-oip-gold/35"
const labelClass = "grid gap-2 text-xs font-medium uppercase tracking-oip-wide text-oip-on-burgundy-accent"
const submittedAtAtom = Atom.make(0)
const submitContactAtom = OipContactHttpApiClient.mutation("contact", "submit")
const contactReactivityKeys = ["oip-contact"] as const

const HTMLFormElementCtor = globalThis.HTMLFormElement
const isHTMLFormElement = (value: unknown): value is HTMLFormElement =>
  P.isFunction(HTMLFormElementCtor) && value instanceof HTMLFormElementCtor

const DOMHtmlFormElement = S.declare(isHTMLFormElement).pipe(
  $I.annoteSchema("DOMHtmlFormElement", {
    description: "A browser HTML form element."
  })
)

class SubmitContactForm extends S.Opaque<SubmitContactForm, { readonly brand: unique symbol }>()(
  S.Struct({
    form: DOMHtmlFormElement,
    initialSubmittedAt: S.Finite
  }).pipe(
    $I.annoteSchema("SubmitContactForm", {
      description: "A form for submitting contact information."
    })
  )
) {}

const currentTimestamp = (): number => Math.trunc(globalThis.performance.timeOrigin + globalThis.performance.now())

const effectiveSubmittedAtAtom = Atom.family((initialSubmittedAt: number) =>
  Atom.make((get) => {
    const submittedAt = get(submittedAtAtom)
    return submittedAt > 0 ? submittedAt : initialSubmittedAt
  })
)

const nextSubmittedAt = (submittedAt: number, initialSubmittedAt: number): number =>
  submittedAt > 0 ? submittedAt : initialSubmittedAt > 0 ? initialSubmittedAt : currentTimestamp()

const markContactStartedAtom = Atom.writable(
  (get) => get(submittedAtAtom),
  (ctx, initialSubmittedAt: number) => {
    if (ctx.get(submittedAtAtom) <= 0 && initialSubmittedAt <= 0) {
      ctx.set(submittedAtAtom, currentTimestamp())
    }
  }
)

const submitContactFormAtom = Atom.writable(
  (get) => get(submitContactAtom),
  (ctx, { form, initialSubmittedAt }: SubmitContactForm) => {
    if (AsyncResult.isWaiting(ctx.get(submitContactAtom))) return
    const submittedAt = ctx.get(submittedAtAtom)
    const next = nextSubmittedAt(submittedAt, initialSubmittedAt)

    if (submittedAt <= 0) {
      ctx.set(submittedAtAtom, next)
    }

    const formData = new FormData(form)
    formData.set("submittedAt", `${next}`)

    ctx.set(submitContactAtom, {
      payload: contactSubmissionPayloadFromFormData(formData),
      reactivityKeys: contactReactivityKeys
    })
  }
)

class ContactFormProps extends S.Opaque<ContactFormProps, { readonly brand: unique symbol }>()(
  S.Struct({
    email: EmailString,
    initialSubmittedAt: S.Finite,
    status: S.UndefinedOr(ContactSubmissionStatus)
  }).pipe(
    $I.annoteSchema("ContactFormProps", {
      description: "Contact address, initial timestamp and server submission status."
    })
  )
) {}

const contactFeedback = (waiting: boolean, status: ContactSubmissionStatus | undefined) => {
  if (waiting) return { message: "Sending note...", rejected: false }
  if (status === "accepted") return { message: "Your note was received.", rejected: false }
  return { message: null, rejected: status === "rejected" }
}

type ContactFeedbackProps = { readonly waiting: boolean; readonly status: ContactSubmissionStatus | undefined }
function ContactFeedback({ waiting, status }: ContactFeedbackProps) {
  const { message: statusMessage, rejected: isRejected } = contactFeedback(waiting, status)
  return (
    <>
      {" "}
      <p
        className="text-oip-gold-bright text-sm empty:hidden"
        id="contact-form-status"
        role={statusMessage === null ? undefined : "status"}
      >
        {statusMessage}
      </p>
      {isRejected && (
        <p className="text-oip-on-soil/88 text-sm" role="status">
          Your note could not be sent here. Email directly instead.
        </p>
      )}
    </>
  )
}

/**
 * Renders the OIP contact form.
 *
 * **Example** (Rendering ContactForm with props)
 *
 * ```tsx
 * import { EmailString } from "@beep/schema"
 * import { ContactForm } from "@/components/ContactForm.component"
 *
 * const email = EmailString.make("tom@example.com")
 * const form = <ContactForm email={email} initialSubmittedAt={0} status={undefined} />
 * console.log(form.type)
 * ```
 *
 * @category components
 */
export function ContactForm({ email, initialSubmittedAt, status }: S.Struct.Type<typeof ContactFormProps.fields>) {
  const prefix = useId()
  const effectiveSubmittedAt = useAtomValue(effectiveSubmittedAtAtom(initialSubmittedAt))
  const markStarted = useAtomSet(markContactStartedAtom)
  const submitForm = useAtomSet(submitContactFormAtom)
  const submitResult = useAtomValue(submitContactAtom)
  const isSubmitting = AsyncResult.isWaiting(submitResult)
  const submittedStatus = AsyncResult.matchWithWaiting(submitResult, {
    onDefect: () => "rejected" as const,
    onError: () => "rejected" as const,
    onSuccess: (result) => result.value.status,
    onWaiting: () => undefined
  })
  const contactStatus = submittedStatus ?? status

  return (
    <form
      action="/api/contact"
      className="border-oip-on-soil/22 bg-oip-soil/30 grid gap-4 rounded-lg border p-6"
      method="post"
      onFocus={() => markStarted(initialSubmittedAt)}
      onSubmit={(event) => {
        event.preventDefault()
        submitForm(SubmitContactForm.make({ form: event.currentTarget, initialSubmittedAt }))
      }}
    >
      <input hidden aria-hidden="true" className="hidden" name="website" tabIndex={-1} autoComplete="off" />
      <input name="submittedAt" type="hidden" value={effectiveSubmittedAt} />
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClass} htmlFor={`${prefix}-name`}>
          Name
          <Input id={`${prefix}-name`} className={inputClass} name="name" required minLength={2} autoComplete="name" />
        </label>
        <label className={labelClass} htmlFor={`${prefix}-email`}>
          Email
          <Input
            id={`${prefix}-email`}
            className={inputClass}
            name="email"
            required
            type="email"
            autoComplete="email"
          />
        </label>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClass} htmlFor={`${prefix}-company`}>
          Company
          <Input id={`${prefix}-company`} className={inputClass} name="company" autoComplete="organization" />
        </label>
        <label className={labelClass} htmlFor={`${prefix}-phone`}>
          Phone
          <Input id={`${prefix}-phone`} className={inputClass} name="phone" type="tel" autoComplete="tel" />
        </label>
      </div>
      <label className={labelClass} htmlFor={`${prefix}-technology`}>
        Technology
        <Input id={`${prefix}-technology`} className={inputClass} name="technology" />
      </label>
      <label className={labelClass} htmlFor={`${prefix}-message`}>
        Message
        <Textarea
          id={`${prefix}-message`}
          className={`${inputClass} min-h-32 resize-y`}
          name="message"
          required
          minLength={12}
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button className="hover:bg-primary/80" type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Sending..." : "Send note"}
        </Button>
        <a
          className="font-oip-mono tracking-oip-wide text-oip-on-burgundy-accent text-xs uppercase"
          href={`mailto:${email}`}
        >
          Email directly
        </a>
      </div>
      <ContactFeedback waiting={isSubmitting} status={contactStatus} />
    </form>
  )
}
