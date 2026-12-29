/**
 * UI SDK Button with shared variants and a render slot.
 *
 * @packageDocumentation
 */
"use client"
import { Button as ButtonPrimitive } from "@ui-sdk/react/button"
import type { VariantProps } from "class-variance-authority"
import { cva } from "class-variance-authority"
import type { ComponentProps } from "react"

import { cn } from "../lib/index.ts"

/**
 * Class factory for shared button visual variants and sizes.
 *
 * **Example** (Destructive and icon variants)
 *
 * ```tsx
 * import { strictEqual } from "node:assert"
 * import { buttonVariants } from "@beep/ui/components/Button"
 *
 * const destructiveSmall = buttonVariants({ variant: "destructive", size: "sm" })
 * const iconOnly = buttonVariants({ variant: "ghost", size: "icon" })
 * const classes = [destructiveSmall, iconOnly].join(" ")
 * strictEqual(classes.includes("text-destructive"), true)
 * ```
 *
 * @category utilities
 */
const buttonVariants = cva(
  "focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 rounded-lg border border-transparent bg-clip-padding text-sm font-medium focus-visible:ring-3 aria-invalid:ring-3 [&_svg:not([class*='size-'])]:size-4 inline-flex items-center justify-center whitespace-nowrap transition-all data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none shrink-0 [&_svg]:shrink-0 outline-none group/button select-none",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [a]:hover:bg-primary/80",
        filled: "bg-primary text-primary-foreground hover:bg-primary/80",
        outline:
          "border-border bg-background hover:bg-muted hover:text-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50 aria-expanded:bg-muted aria-expanded:text-foreground",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80 aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground dark:hover:bg-muted/50 aria-expanded:bg-muted aria-expanded:text-foreground",
        destructive:
          "bg-destructive/10 hover:bg-destructive/20 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 dark:bg-destructive/20 text-destructive focus-visible:border-destructive/40 dark:hover:bg-destructive/30",
        link: "text-primary underline-offset-4 hover:underline",
        warning:
          "border-warning/40 bg-background text-warning-text hover:bg-warning/10 focus-visible:border-warning/60 focus-visible:ring-warning/30 aria-expanded:bg-warning/10 dark:border-warning/60 dark:bg-input/30 dark:hover:bg-warning/20"
      },
      size: {
        default: "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-control-sm px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-control px-2.5 text-xs-plus in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        icon: "size-8",
        "icon-xs":
          "size-6 rounded-control-sm in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-7 rounded-control in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-9"
      },
      disabledTone: {
        fade: "",
        muted: "data-disabled:bg-muted data-disabled:text-muted-foreground data-disabled:opacity-100"
      }
    },
    defaultVariants: {
      variant: "default",
      size: "default",
      disabledTone: "fade"
    }
  }
)

type ButtonProps = Omit<ComponentProps<typeof ButtonPrimitive>, "className" | "type" | "disabled"> &
  VariantProps<typeof buttonVariants> & {
    readonly className?: string | undefined
    readonly disabled?: boolean | undefined
    readonly type?: "button" | "reset" | "submit" | undefined
  }

/**
 * Shared interactive button with shared variant and size styling.
 *
 * **Details**
 *
 * `variant: "warning"` is the outline shape in the warning tones (border, label and hover
 * wash from `warning` / `warning-text`), for an action that sits on a warning notice; its
 * dark values carry the high-contrast tier the theme declares for that surface.
 * `disabledTone` picks how a disabled button reads. `"fade"` (the default) dims the
 * button's own variant to half opacity. `"muted"` swaps it for a full-opacity muted chip,
 * for a primary action that is disabled for long stretches, where a washed-out primary
 * reads as broken chrome rather than inactive.
 *
 * **Example** (Small submit save button)
 *
 * ```tsx
 * import { Button } from "@beep/ui/components/Button"
 *
 * export function SaveButton() {
 *   return (
 *     <Button variant="default" size="sm" type="submit">
 *       Save changes
 *     </Button>
 *   )
 * }
 * ```
 *
 * @category components
 */
function Button({
  className,
  variant = "default",
  size = "default",
  disabledTone = "fade",
  type = "button",
  disabled = false,
  ...props
}: ButtonProps) {
  return (
    <ButtonPrimitive
      type={type}
      disabled={disabled}
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, disabledTone, className }))}
      {...props}
    />
  )
}

/**
 * @category components
 */
export { Button, buttonVariants }
