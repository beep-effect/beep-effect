import type React from "react"

import { cn } from "../lib/index.ts"

/**
 * Properties for `Kbd`.
 *
 * **Example** (Configure Kbd)
 *
 * ```ts
 * import type { KbdProps } from "@beep/ui/components/Kbd"
 *
 * const props: KbdProps = { children: "Enter" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type KbdProps = React.ComponentProps<"kbd">

/**
 * Kbd component.
 *
 * **Example** (Render Kbd)
 *
 * ```tsx
 * import { Kbd } from "@beep/ui/components/Kbd"
 *
 * export const example = <Kbd>Enter</Kbd>
 * ```
 *
 * @category components
 */
function Kbd({ className, ...props }: KbdProps) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "forced-colors:outline forced-colors:outline-1 bg-muted text-muted-foreground [[data-slot=tooltip-content]_&]:bg-background/20 [[data-slot=tooltip-content]_&]:text-background dark:[[data-slot=tooltip-content]_&]:bg-background/10 h-5 w-fit min-w-5 gap-1 rounded-sm px-1 font-sans text-xs font-medium [&_svg:not([class*='size-'])]:size-3 pointer-events-none inline-flex items-center justify-center select-none",
        className
      )}
      {...props}
    />
  )
}

/**
 * Properties for `KbdGroup`.
 *
 * **Example** (Configure KbdGroup)
 *
 * ```ts
 * import type { KbdGroupProps } from "@beep/ui/components/Kbd"
 *
 * const props: KbdGroupProps = { "aria-label": "Save shortcut" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type KbdGroupProps = React.ComponentProps<"span">

/**
 * Kbd group component.
 *
 * **Example** (Render KbdGroup)
 *
 * ```tsx
 * import { KbdGroup } from "@beep/ui/components/Kbd"
 *
 * export const example = <KbdGroup><kbd>Ctrl</kbd> + <kbd>S</kbd></KbdGroup>
 * ```
 *
 * @category components
 */
function KbdGroup({ className, ...props }: KbdGroupProps) {
  return <span data-slot="kbd-group" className={cn("gap-1 inline-flex items-center", className)} {...props} />
}

/**
 * @category components
 */
export { Kbd, KbdGroup }
