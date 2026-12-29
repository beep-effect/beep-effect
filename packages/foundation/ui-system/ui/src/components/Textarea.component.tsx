"use client"

import { Textarea as TextareaPrimitive } from "@ui-sdk/react/textarea"
import type { VariantProps } from "class-variance-authority"
import { cva } from "class-variance-authority"
import type * as React from "react"

import { cn } from "../lib/index.ts"

/**
 * Class factory for textarea chrome and typeface.
 *
 * **Details**
 *
 * `variant: "ghost"` drops the border, radius, shadow, and focus ring so the textarea can
 * fill a pane edge to edge (a source viewer inside a bordered panel). `font: "mono"` sets
 * the compact monospace treatment for code and query text.
 *
 * **Example** (Monospace ghost textarea classes)
 *
 * ```tsx
 * import { strictEqual } from "node:assert"
 * import { textareaVariants } from "@beep/ui/components/Textarea"
 *
 * const classes = textareaVariants({ variant: "ghost", font: "mono" })
 * strictEqual(classes.includes("font-mono"), true)
 * strictEqual(classes.includes("border-0"), true)
 * ```
 *
 * @category utilities
 */
const textareaVariants = cva(
  "border-input dark:bg-input/30 focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 disabled:bg-input/50 dark:disabled:bg-input/80 rounded-lg border bg-transparent px-2.5 py-2 text-base transition-colors focus-visible:ring-3 aria-invalid:ring-3 md:text-sm placeholder:text-muted-foreground flex field-sizing-content min-h-16 w-full outline-none disabled:cursor-not-allowed disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "",
        filled:
          "resize-y dark:bg-field-surface/18 focus-visible:border-field-accent focus-visible:ring-field-accent/35 rounded-md border-field-ink/22 bg-field-surface/18 px-3 py-2 text-sm text-field-ink placeholder:text-field-ink/52 focus:border-field-accent focus:ring-3 focus:ring-field-accent/35",
        ghost: "rounded-none border-0 shadow-none focus-visible:ring-0"
      },
      font: {
        sans: "",
        mono: "font-mono text-xs leading-5"
      }
    },
    defaultVariants: {
      variant: "default",
      font: "sans"
    }
  }
)

/**
 * Properties for `Textarea`.
 *
 * **Example** (Configure Textarea)
 *
 * ```ts
 * import type { TextareaProps } from "@beep/ui/components/Textarea"
 *
 * const props: TextareaProps = { rows: 4 }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type TextareaProps = Omit<React.ComponentProps<typeof TextareaPrimitive>, "className"> & {
  readonly className?: string
} & VariantProps<typeof textareaVariants>

/**
 * Textarea component.
 *
 * **Example** (Monospace query editor)
 *
 * ```tsx
 * import { Textarea } from "@beep/ui/components/Textarea"
 *
 * export function QueryEditor() {
 *   return <Textarea aria-label="SPARQL query" font="mono" className="h-40 resize-none" />
 * }
 * ```
 *
 * @category components
 */
function Textarea({ className, variant = "default", font = "sans", ...props }: TextareaProps) {
  return (
    <TextareaPrimitive data-slot="textarea" className={cn(textareaVariants({ variant, font, className }))} {...props} />
  )
}

/**
 * @category components
 */
export { Textarea, textareaVariants }
