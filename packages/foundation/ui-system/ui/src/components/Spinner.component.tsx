import type { IconProps } from "@phosphor-icons/react"
import { SpinnerGapIcon } from "@phosphor-icons/react"

import { cn } from "../lib/index.ts"

/**
 * Properties for `Spinner`.
 *
 * **Example** (Configure Spinner)
 *
 * ```ts
 * import type { SpinnerProps } from "@beep/ui/components/Spinner"
 *
 * const props: SpinnerProps = { "aria-label": "Saving" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type SpinnerProps = IconProps

/**
 * Announce pending work once. Set `aria-hidden` when adjacent text already describes it.
 *
 * **Example** (Render Spinner)
 *
 * ```tsx
 * import { Spinner } from "@beep/ui/components/Spinner"
 *
 * export const example = <Spinner aria-label="Saving" />
 * ```
 *
 * @category components
 */
function Spinner({ className, ...props }: SpinnerProps) {
  return (
    <SpinnerGapIcon
      data-slot="spinner"
      role="status"
      aria-hidden={false}
      aria-label="Loading"
      className={cn("size-4 motion-safe:animate-spin", className)}
      {...props}
    />
  )
}

/**
 * @category components
 */
export { Spinner }
