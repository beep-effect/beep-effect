"use client"

import { Separator as SeparatorPrimitive } from "@ui-sdk/react/separator"
import type * as React from "react"

import { cn } from "../lib/index.ts"

/**
 * Properties for `Separator`.
 *
 * **Example** (Configure Separator)
 *
 * ```ts
 * import type { SeparatorProps } from "@beep/ui/components/Separator"
 *
 * const props: SeparatorProps = { orientation: "vertical" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type SeparatorProps = React.ComponentProps<typeof SeparatorPrimitive>

/**
 * Separator component.
 *
 * **Example** (Import and log Separator)
 *
 * ```tsx
 * import { Separator } from "@beep/ui/components/Separator"
 *
 * console.log(Separator)
 * ```
 *
 * @category components
 */
function Separator({ className, orientation = "horizontal", ...props }: SeparatorProps) {
  return (
    <SeparatorPrimitive
      data-slot="separator"
      orientation={orientation}
      className={cn(
        "bg-border shrink-0 data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:w-px data-[orientation=vertical]:self-stretch",
        className
      )}
      {...props}
    />
  )
}

/**
 * @category components
 */
export { Separator }
