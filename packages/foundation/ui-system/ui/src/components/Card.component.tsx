import type * as React from "react"

import { cn } from "../lib/index.ts"

/**
 * Properties for `Card`.
 *
 * **Example** (Configure Card)
 *
 * ```ts
 * import type { CardProps } from "@beep/ui/components/Card"
 *
 * const props: CardProps = { size: "sm" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type CardProps = React.ComponentProps<"div"> & { readonly size?: undefined | "default" | "sm" }

/**
 * Framed content container with standard and compact density.
 *
 * **Example** (Compact billing card)
 *
 * ```tsx
 * import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@beep/ui/components/Card"
 *
 * export function BillingCard() {
 *   return (
 *     <Card size="sm">
 *       <CardHeader>
 *         <CardTitle><h2>Billing</h2></CardTitle>
 *         <CardDescription>Next invoice posts July 15.</CardDescription>
 *       </CardHeader>
 *       <CardContent>$248.00 due</CardContent>
 *     </Card>
 *   )
 * }
 * ```
 *
 * @category components
 */
function Card({ className, size = "default", ...props }: CardProps) {
  return (
    <div
      data-slot="card"
      data-size={size}
      className={cn(
        "ring-foreground/10 bg-card text-card-foreground gap-4 overflow-hidden rounded-xl py-4 text-sm ring-1 has-data-[slot=card-footer]:pb-0 has-[>img:first-child]:pt-0 data-[size=sm]:gap-3 data-[size=sm]:py-3 data-[size=sm]:has-data-[slot=card-footer]:pb-0 *:[img:first-child]:rounded-t-xl *:[img:last-child]:rounded-b-xl group/card flex flex-col",
        className
      )}
      {...props}
    />
  )
}

/**
 * Properties for `CardHeader`.
 *
 * **Example** (Configure CardHeader)
 *
 * ```ts
 * import type { CardHeaderProps } from "@beep/ui/components/Card"
 *
 * const props: CardHeaderProps = { bordered: true }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type CardHeaderProps = React.ComponentProps<"div"> & { readonly bordered?: undefined | boolean }

/**
 * Header grid for card title, description, and optional action.
 *
 * **Details**
 *
 * `bordered` draws a bottom rule under the header and adds the matching bottom padding,
 * for cards whose body is a scroll region or list that should read as separate from the
 * header.
 *
 * **Example** (Bordered header above a list)
 *
 * ```tsx
 * import { CardHeader, CardTitle } from "@beep/ui/components/Card"
 *
 * export function QueueHeader() {
 *   return (
 *     <CardHeader bordered>
 *       <CardTitle>Candidate queue</CardTitle>
 *     </CardHeader>
 *   )
 * }
 * ```
 *
 * **Example** (Header with action)
 *
 * ```tsx
 * import { CardAction, CardHeader, CardTitle } from "@beep/ui/components/Card"
 *
 * export function CardHeaderWithAction() {
 *   return (
 *     <CardHeader>
 *       <CardTitle>Documents</CardTitle>
 *       <CardAction>12 files</CardAction>
 *     </CardHeader>
 *   )
 * }
 * ```
 *
 * @category components
 */
function CardHeader({ className, bordered = false, ...props }: CardHeaderProps) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        "gap-1 rounded-t-xl px-4 group-data-[size=sm]/card:px-3 [.border-b]:pb-4 group-data-[size=sm]/card:[.border-b]:pb-3 group/card-header @container/card-header grid auto-rows-min items-start has-data-[slot=card-action]:grid-cols-fr-auto has-data-[slot=card-description]:grid-rows-auto-auto",
        bordered && "border-b",
        className
      )}
      {...props}
    />
  )
}

/**
 * Properties for `CardTitle`.
 *
 * **Example** (Configure CardTitle)
 *
 * ```ts
 * import type { CardTitleProps } from "@beep/ui/components/Card"
 *
 * const props: CardTitleProps = { children: "Orders" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type CardTitleProps = React.ComponentProps<"div">

/**
 * Primary heading slot for a card.
 *
 * **Example** (Simple card title)
 *
 * ```tsx
 * import { CardTitle } from "@beep/ui/components/Card"
 *
 * export function CardSectionTitle() {
 *   return <CardTitle>Recent activity</CardTitle>
 * }
 * ```
 *
 * @category components
 */
function CardTitle({ className, ...props }: CardTitleProps) {
  return (
    <div
      data-slot="card-title"
      className={cn("text-base leading-snug font-medium group-data-[size=sm]/card:text-sm", className)}
      {...props}
    />
  )
}

/**
 * Properties for `CardDescription`.
 *
 * **Example** (Configure CardDescription)
 *
 * ```ts
 * import type { CardDescriptionProps } from "@beep/ui/components/Card"
 *
 * const props: CardDescriptionProps = { children: "This week" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type CardDescriptionProps = React.ComponentProps<"div">

/**
 * Muted supporting text for a card heading.
 *
 * **Example** (Muted card subtitle)
 *
 * ```tsx
 * import { CardDescription } from "@beep/ui/components/Card"
 *
 * export function CardSubtitle() {
 *   return <CardDescription>Updated two minutes ago.</CardDescription>
 * }
 * ```
 *
 * @category components
 */
function CardDescription({ className, ...props }: CardDescriptionProps) {
  return <div data-slot="card-description" className={cn("text-muted-foreground text-sm", className)} {...props} />
}

/**
 * Properties for `CardAction`.
 *
 * **Example** (Configure CardAction)
 *
 * ```ts
 * import type { CardActionProps } from "@beep/ui/components/Card"
 *
 * const props: CardActionProps = { children: "Edit" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type CardActionProps = React.ComponentProps<"div">

/**
 * Top-right action slot in a card header.
 *
 * **Example** (Header action button)
 *
 * ```tsx
 * import { Button } from "@beep/ui/components/Button"
 * import { CardAction } from "@beep/ui/components/Card"
 *
 * export function CardHeaderAction() {
 *   return (
 *     <CardAction>
 *       <Button size="sm" variant="outline">Open</Button>
 *     </CardAction>
 *   )
 * }
 * ```
 *
 * @category components
 */
function CardAction({ className, ...props }: CardActionProps) {
  return (
    <div
      data-slot="card-action"
      className={cn("col-start-2 row-span-2 row-start-1 self-start justify-self-end", className)}
      {...props}
    />
  )
}

/**
 * Properties for `CardContent`.
 *
 * **Example** (Configure CardContent)
 *
 * ```ts
 * import type { CardContentProps } from "@beep/ui/components/Card"
 *
 * const props: CardContentProps = { children: "No orders" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type CardContentProps = React.ComponentProps<"div">

/**
 * Main body area for a card.
 *
 * **Example** (Monospace metric content)
 *
 * ```tsx
 * import { CardContent } from "@beep/ui/components/Card"
 *
 * export function CardMetricContent() {
 *   return <CardContent className="font-mono">$12,480</CardContent>
 * }
 * ```
 *
 * @category components
 */
function CardContent({ className, ...props }: CardContentProps) {
  return <div data-slot="card-content" className={cn("px-4 group-data-[size=sm]/card:px-3", className)} {...props} />
}

/**
 * Properties for `CardFooter`.
 *
 * **Example** (Configure CardFooter)
 *
 * ```ts
 * import type { CardFooterProps } from "@beep/ui/components/Card"
 *
 * const props: CardFooterProps = { children: "Updated today" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type CardFooterProps = React.ComponentProps<"div">

/**
 * Footer band for card totals, metadata, or secondary actions.
 *
 * **Example** (Footer action buttons)
 *
 * ```tsx
 * import { Button } from "@beep/ui/components/Button"
 * import { CardFooter } from "@beep/ui/components/Card"
 *
 * export function CardFooterActions() {
 *   return (
 *     <CardFooter className="justify-end gap-2">
 *       <Button variant="ghost" size="sm">Cancel</Button>
 *       <Button size="sm">Save</Button>
 *     </CardFooter>
 *   )
 * }
 * ```
 *
 * @category components
 */
function CardFooter({ className, ...props }: CardFooterProps) {
  return (
    <div
      data-slot="card-footer"
      className={cn("bg-muted/50 rounded-b-xl border-t p-4 group-data-[size=sm]/card:p-3 flex items-center", className)}
      {...props}
    />
  )
}

/**
 * @category components
 */
export { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle }
