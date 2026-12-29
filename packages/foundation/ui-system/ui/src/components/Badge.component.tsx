"use client"

import type { RenderProp } from "@ui-sdk/react/primitive"
import { renderElement } from "@ui-sdk/react/primitive"
import type { VariantProps } from "class-variance-authority"
import { cva } from "class-variance-authority"
import type * as React from "react"

import { cn } from "../lib/index.ts"

/**
 * Class variance helper for badge color and emphasis variants.
 *
 * **Example** (Secondary badge class names)
 *
 * ```ts
 * import { badgeVariants } from "@beep/ui/components/Badge"
 *
 * const className = badgeVariants({ variant: "secondary" })
 *
 * console.log(className.includes("bg-secondary"))
 * ```
 *
 * @category components
 */
const badgeVariants = cva(
  "h-5 gap-1 rounded-4xl border border-transparent px-2 py-0.5 text-xs font-medium transition-all has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&>svg]:size-3! inline-flex items-center justify-center w-fit whitespace-nowrap shrink-0 [&>svg]:pointer-events-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive transition-colors overflow-hidden group/badge",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [a]:hover:bg-primary/80",
        secondary: "bg-secondary text-secondary-foreground [a]:hover:bg-secondary/80",
        destructive:
          "bg-destructive/10 [a]:hover:bg-destructive/20 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 text-destructive dark:bg-destructive/20",
        outline: "border-border text-foreground [a]:hover:bg-muted [a]:hover:text-muted-foreground",
        ghost: "hover:bg-muted hover:text-muted-foreground dark:hover:bg-muted/50",
        link: "text-primary underline-offset-4 hover:underline"
      }
    },
    defaultVariants: {
      variant: "default"
    }
  }
)

/**
 * Properties for `Badge`.
 *
 * **Example** (Configure Badge)
 *
 * ```ts
 * import type { BadgeProps } from "@beep/ui/components/Badge"
 *
 * const props: BadgeProps = { variant: "secondary" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type BadgeProps = React.ComponentProps<"span"> & { readonly render?: RenderProp } & VariantProps<
    typeof badgeVariants
  >

/**
 * Inline status label that can render as a span or custom element.
 *
 * **Example** (Secondary draft badge)
 *
 * ```tsx
 * import { Badge } from "@beep/ui/components/Badge"
 *
 * export function DraftBadge() {
 *   return <Badge variant="secondary">Draft</Badge>
 * }
 * ```
 *
 * @category components
 */
function Badge({ className, variant = "default", render, ...props }: BadgeProps) {
  return renderElement(
    "span",
    { "data-slot": "badge", "data-variant": variant, className: cn(badgeVariants({ variant }), className), ...props },
    render
  )
}

/**
 * @category components
 */
export { Badge, badgeVariants }
