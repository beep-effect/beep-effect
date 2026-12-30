"use client"

import { XIcon } from "@phosphor-icons/react"
import * as Primitive from "@ui-sdk/react/dialog"
import * as React from "react"
import { createPortal } from "react-dom"

import { cn } from "../lib/index.ts"
import { Button } from "./Button.component.tsx"

const PortalContainer = React.createContext<Element | DocumentFragment | null>(null)

/**
 * Properties accepted by `Dialog`.
 *
 * **Example** (Configure Dialog)
 *
 * ```ts
 * import type { DialogProps } from "@beep/ui/components/Dialog"
 *
 * const props: DialogProps = { defaultOpen: true }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type DialogProps = React.ComponentProps<typeof Primitive.Dialog>

/**
 * Dialog component, composed with its part components via `Dialog.Trigger`,
 * `Dialog.Portal`, `Dialog.Overlay`, `Dialog.Content`, `Dialog.Header`,
 * `Dialog.Footer`, `Dialog.Title`, `Dialog.Description`, and `Dialog.Close`.
 *
 * **Example** (Confirm dialog with parts)
 *
 * ```tsx
 * import { Dialog } from "@beep/ui/components/Dialog"
 *
 * export function ConfirmDialog() {
 *   return (
 *     <Dialog>
 *       <Dialog.Trigger>Open</Dialog.Trigger>
 *       <Dialog.Content>
 *         <Dialog.Header>
 *           <Dialog.Title>Delete item</Dialog.Title>
 *           <Dialog.Description>This cannot be undone.</Dialog.Description>
 *         </Dialog.Header>
 *       </Dialog.Content>
 *     </Dialog>
 *   )
 * }
 * ```
 *
 * @category components
 */
function Dialog({ ...props }: DialogProps) {
  return <Primitive.Dialog {...props} />
}

/**
 * Properties accepted by `DialogTrigger`.
 *
 * **Example** (Configure DialogTrigger)
 *
 * ```ts
 * import type { DialogTriggerProps } from "@beep/ui/components/Dialog"
 *
 * const props: DialogTriggerProps = { children: "Open" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type DialogTriggerProps = React.ComponentProps<typeof Primitive.DialogTrigger>

/**
 * Dialog trigger component.
 *
 * **Example** (Import DialogTrigger component)
 *
 * ```tsx
 * import { DialogTrigger } from "@beep/ui/components/Dialog"
 *
 * export const example = <DialogTrigger>Open</DialogTrigger>
 * ```
 *
 * @category components
 */
function DialogTrigger({ ...props }: DialogTriggerProps) {
  return <Primitive.DialogTrigger data-slot="dialog-trigger" {...props} />
}

/**
 * Properties accepted by `DialogPortal`.
 *
 * **Example** (Configure DialogPortal)
 *
 * ```ts
 * import type { DialogPortalProps } from "@beep/ui/components/Dialog"
 *
 * const props: DialogPortalProps = { children: "Content" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type DialogPortalProps = {
  readonly container?: Element | DocumentFragment | null
  readonly children?: React.ReactNode
}

/**
 * Mount dialog parts in a specific container. The SDK uses the top layer in place by default.
 *
 * **Example** (Import DialogPortal component)
 *
 * ```tsx
 * import { DialogPortal } from "@beep/ui/components/Dialog"
 *
 * export const example = <DialogPortal>Content</DialogPortal>
 * ```
 *
 * @category components
 */
function DialogPortal({ children, container }: DialogPortalProps) {
  return container !== undefined && container !== null
    ? createPortal(<PortalContainer value={container}>{children}</PortalContainer>, container)
    : children
}

/**
 * Properties accepted by `DialogClose`.
 *
 * **Example** (Configure DialogClose)
 *
 * ```ts
 * import type { DialogCloseProps } from "@beep/ui/components/Dialog"
 *
 * const props: DialogCloseProps = { children: "Cancel" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type DialogCloseProps = React.ComponentProps<typeof Primitive.DialogClose>

/**
 * Dialog close component.
 *
 * **Example** (Import DialogClose component)
 *
 * ```tsx
 * import { DialogClose } from "@beep/ui/components/Dialog"
 *
 * export const example = <DialogClose>Cancel</DialogClose>
 * ```
 *
 * @category components
 */
function DialogClose({ ...props }: DialogCloseProps) {
  return <Primitive.DialogClose data-slot="dialog-close" {...props} />
}

/**
 * Properties accepted by `DialogOverlay`.
 *
 * **Example** (Configure DialogOverlay)
 *
 * ```ts
 * import type { DialogOverlayProps } from "@beep/ui/components/Dialog"
 *
 * const props: DialogOverlayProps = { className: "opacity-75" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type DialogOverlayProps = React.ComponentProps<typeof Primitive.DialogBackdrop>

/**
 * Dialog overlay component.
 *
 * **Example** (Import DialogOverlay component)
 *
 * ```tsx
 * import { DialogOverlay } from "@beep/ui/components/Dialog"
 *
 * export const example = <DialogOverlay className="opacity-75" />
 * ```
 *
 * @category components
 */
function DialogOverlay({ className, ...props }: DialogOverlayProps) {
  return (
    <Primitive.DialogBackdrop
      data-slot="dialog-backdrop"
      className={cn(
        "motion-safe:data-open:animate-in motion-safe:data-closed:animate-out motion-safe:data-closed:fade-out-0 motion-safe:data-open:fade-in-0 bg-black/50 duration-100 fixed inset-0 z-50",
        className
      )}
      {...props}
    />
  )
}

/**
 * Properties accepted by `DialogContent`.
 *
 * **Example** (Configure DialogContent)
 *
 * ```ts
 * import type { DialogContentProps } from "@beep/ui/components/Dialog"
 *
 * const props: DialogContentProps = { showCloseButton: false }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type DialogContentProps = Omit<React.ComponentProps<typeof Primitive.DialogContent>, "children"> & {
  readonly children?: React.ReactNode
  readonly showCloseButton?: undefined | boolean
}

/**
 * Dialog content component.
 *
 * **Example** (Import DialogContent component)
 *
 * ```tsx
 * import { DialogContent } from "@beep/ui/components/Dialog"
 *
 * export const example = <DialogContent showCloseButton={false} />
 * ```
 *
 * @category components
 */
function DialogContent({ className, children, showCloseButton = true, ...props }: DialogContentProps) {
  const container = React.useContext(PortalContainer)
  return (
    <>
      <DialogOverlay />

      <Primitive.DialogContent
        container={container}
        data-slot="dialog-content"
        className={cn(
          "bg-background motion-safe:data-open:animate-in motion-safe:data-closed:animate-out motion-safe:data-closed:fade-out-0 motion-safe:data-open:fade-in-0 motion-safe:data-closed:zoom-out-95 motion-safe:data-open:zoom-in-95 ring-foreground/10 fixed inset-0 m-auto grid h-fit max-h-full-gutter overflow-y-auto max-w-full-gutter gap-4 rounded-xl p-4 text-sm ring-1 shadow-lg duration-100 w-full outline-none",
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <Primitive.DialogClose
            data-slot="dialog-close"
            render={<Button variant="ghost" className="absolute top-2 end-2" size="icon-sm" />}
          >
            <XIcon aria-hidden="true" />
            <span className="sr-only">Close</span>
          </Primitive.DialogClose>
        )}
      </Primitive.DialogContent>
    </>
  )
}

/**
 * Properties accepted by `DialogHeader`.
 *
 * **Example** (Configure DialogHeader)
 *
 * ```ts
 * import type { DialogHeaderProps } from "@beep/ui/components/Dialog"
 *
 * const props: DialogHeaderProps = { children: "Preferences" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type DialogHeaderProps = React.ComponentProps<"div">

/**
 * Dialog header component.
 *
 * **Example** (Import DialogHeader component)
 *
 * ```tsx
 * import { DialogHeader } from "@beep/ui/components/Dialog"
 *
 * export const example = <DialogHeader>Preferences</DialogHeader>
 * ```
 *
 * @category components
 */
function DialogHeader({ className, ...props }: DialogHeaderProps) {
  return <div data-slot="dialog-header" className={cn("gap-2 flex flex-col", className)} {...props} />
}

/**
 * Properties accepted by `DialogFooter`.
 *
 * **Example** (Configure DialogFooter)
 *
 * ```ts
 * import type { DialogFooterProps } from "@beep/ui/components/Dialog"
 *
 * const props: DialogFooterProps = { showCloseButton: true }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type DialogFooterProps = React.ComponentProps<"div"> & {
  readonly showCloseButton?: undefined | boolean
}

/**
 * Dialog footer component.
 *
 * **Example** (Import DialogFooter component)
 *
 * ```tsx
 * import { DialogFooter } from "@beep/ui/components/Dialog"
 *
 * export const example = <DialogFooter showCloseButton={true} />
 * ```
 *
 * @category components
 */
function DialogFooter({ className, showCloseButton = false, children, ...props }: DialogFooterProps) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "bg-muted/50 -mx-4 -mb-4 rounded-b-xl border-t p-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && <Primitive.DialogClose render={<Button variant="outline" />}>Close</Primitive.DialogClose>}
    </div>
  )
}

/**
 * Properties accepted by `DialogTitle`.
 *
 * **Example** (Configure DialogTitle)
 *
 * ```ts
 * import type { DialogTitleProps } from "@beep/ui/components/Dialog"
 *
 * const props: DialogTitleProps = { children: "Preferences" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type DialogTitleProps = React.ComponentProps<typeof Primitive.DialogTitle>

/**
 * Dialog title component.
 *
 * **Example** (Import DialogTitle component)
 *
 * ```tsx
 * import { DialogTitle } from "@beep/ui/components/Dialog"
 *
 * export const example = <DialogTitle>Preferences</DialogTitle>
 * ```
 *
 * @category components
 */
function DialogTitle({ className, ...props }: DialogTitleProps) {
  return (
    <Primitive.DialogTitle
      data-slot="dialog-title"
      className={cn("text-sm leading-none font-medium", className)}
      {...props}
    />
  )
}

/**
 * Properties accepted by `DialogDescription`.
 *
 * **Example** (Configure DialogDescription)
 *
 * ```ts
 * import type { DialogDescriptionProps } from "@beep/ui/components/Dialog"
 *
 * const props: DialogDescriptionProps = { children: "Choose a color scheme." }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type DialogDescriptionProps = React.ComponentProps<typeof Primitive.DialogDescription>

/**
 * Dialog description component.
 *
 * **Example** (Import DialogDescription component)
 *
 * ```tsx
 * import { DialogDescription } from "@beep/ui/components/Dialog"
 *
 * export const example = <DialogDescription>Choose a color scheme.</DialogDescription>
 * ```
 *
 * @category components
 */
function DialogDescription({ className, ...props }: DialogDescriptionProps) {
  return (
    <Primitive.DialogDescription
      data-slot="dialog-description"
      className={cn(
        "text-muted-foreground *:[a]:hover:text-foreground text-sm *:[a]:underline *:[a]:underline-offset-3",
        className
      )}
      {...props}
    />
  )
}
Dialog.Close = DialogClose
Dialog.Content = DialogContent
Dialog.Description = DialogDescription
Dialog.Footer = DialogFooter
Dialog.Header = DialogHeader
Dialog.Overlay = DialogOverlay
Dialog.Portal = DialogPortal
Dialog.Title = DialogTitle
Dialog.Trigger = DialogTrigger

/**
 * @category components
 */
export {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
  Dialog
}
