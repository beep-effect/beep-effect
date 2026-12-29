"use client"

import { Input as InputPrimitive } from "@ui-sdk/react/input"
import type { VariantProps } from "class-variance-authority"
import { cva } from "class-variance-authority"
import type * as React from "react"

import { cn } from "../lib/index.ts"

/**
 * Class factory for the input's base styling and typeface.
 *
 * **Details**
 *
 * `font: "mono"` sets the compact monospace treatment for paths, identifiers, and other
 * machine text.
 *
 * **Example** (Monospace input classes)
 *
 * ```tsx
 * import { strictEqual } from "node:assert"
 * import { inputVariants } from "@beep/ui/components/Input"
 *
 * strictEqual(inputVariants({ font: "mono" }).includes("font-mono"), true)
 * ```
 *
 * @category utilities
 */
const inputVariants = cva(
  "dark:bg-input/30 border-input focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 disabled:bg-input/50 dark:disabled:bg-input/80 h-8 rounded-lg border bg-transparent px-2.5 py-1 text-base transition-colors file:h-6 file:text-sm file:font-medium focus-visible:ring-3 aria-invalid:ring-3 md:text-sm file:text-foreground placeholder:text-muted-foreground w-full min-w-0 outline-none file:inline-flex file:border-0 file:bg-transparent disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "",
        filled:
          "min-h-11 dark:bg-field-surface/18 focus-visible:border-field-accent focus-visible:ring-field-accent/35 rounded-md border-field-ink/22 bg-field-surface/18 px-3 py-2 text-sm text-field-ink placeholder:text-field-ink/52 focus:border-field-accent focus:ring-3 focus:ring-field-accent/35"
      },
      font: {
        sans: "",
        mono: "font-mono text-xs"
      }
    },
    defaultVariants: {
      variant: "default",
      font: "sans"
    }
  }
)

/**
 * Properties for `Input`.
 *
 * **Example** (Configure Input)
 *
 * ```ts
 * import type { InputProps } from "@beep/ui/components/Input"
 *
 * const props: InputProps = { type: "email" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type InputProps = Omit<React.ComponentProps<typeof InputPrimitive>, "className"> & {
  readonly className?: string
} & VariantProps<typeof inputVariants>

/**
 * Input component.
 *
 * **Example** (Monospace path input)
 *
 * ```tsx
 * import { Input } from "@beep/ui/components/Input"
 *
 * export function PathInput() {
 *   return <Input aria-label="Ontology file path" font="mono" />
 * }
 * ```
 *
 * @category components
 */
function Input({ className, type, style, variant = "default", font = "sans", ...props }: InputProps) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(inputVariants({ variant, font, className }))}
      {...(style !== undefined ? { style } : {})}
      {...props}
    />
  )
}

/**
 * @category components
 */
export { Input, inputVariants }
