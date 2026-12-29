"use client"

import * as Primitive from "@ui-sdk/react/collapsible"
import type * as React from "react"

import { cn } from "../lib/index.ts"

/**
 * Properties for `Collapsible`.
 *
 * **Example** (Configure Collapsible)
 *
 * ```ts
 * import type { CollapsibleProps } from "@beep/ui/components/Collapsible"
 *
 * const props: CollapsibleProps = { defaultOpen: true }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type CollapsibleProps = React.ComponentProps<typeof Primitive.Collapsible>

/**
 * Disclosure root for content that can expand and collapse.
 *
 * **Example** (Default open filters panel)
 *
 * ```tsx
 * import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@beep/ui/components/Collapsible"
 *
 * export function AdvancedFilters() {
 *   return (
 *     <Collapsible defaultOpen>
 *       <CollapsibleTrigger>Filters</CollapsibleTrigger>
 *       <CollapsibleContent>Status, owner, and due date filters.</CollapsibleContent>
 *     </Collapsible>
 *   )
 * }
 * ```
 *
 * @category components
 */
function Collapsible({ className, ...props }: CollapsibleProps) {
  return <Primitive.Collapsible data-slot="collapsible" className={cn(className)} {...props} />
}

/**
 * Properties for `CollapsibleTrigger`.
 *
 * **Example** (Configure CollapsibleTrigger)
 *
 * ```ts
 * import type { CollapsibleTriggerProps } from "@beep/ui/components/Collapsible"
 *
 * const props: CollapsibleTriggerProps = { children: "Options" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type CollapsibleTriggerProps = React.ComponentProps<typeof Primitive.CollapsibleTrigger>

/**
 * Control that toggles a collapsible panel.
 *
 * **Example** (Show filters trigger)
 *
 * ```tsx
 * import { CollapsibleTrigger } from "@beep/ui/components/Collapsible"
 *
 * export function FiltersTrigger() {
 *   return <CollapsibleTrigger>Show filters</CollapsibleTrigger>
 * }
 * ```
 *
 * @category components
 */
function CollapsibleTrigger({ className, ...props }: CollapsibleTriggerProps) {
  return <Primitive.CollapsibleTrigger data-slot="collapsible-trigger" className={cn(className)} {...props} />
}

/**
 * Properties for `CollapsibleContent`.
 *
 * **Example** (Configure CollapsibleContent)
 *
 * ```ts
 * import type { CollapsibleContentProps } from "@beep/ui/components/Collapsible"
 *
 * const props: CollapsibleContentProps = { children: "Details" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type CollapsibleContentProps = React.ComponentProps<typeof Primitive.CollapsiblePanel>

/**
 * Animated panel body for collapsible content.
 *
 * **Example** (Overdue filters content)
 *
 * ```tsx
 * import { CollapsibleContent } from "@beep/ui/components/Collapsible"
 *
 * export function FiltersContent() {
 *   return <CollapsibleContent>Only show overdue matters.</CollapsibleContent>
 * }
 * ```
 *
 * @category components
 */
function CollapsibleContent({ className, ...props }: CollapsibleContentProps) {
  return (
    <Primitive.CollapsiblePanel
      data-slot="collapsible-panel"
      className={cn(
        "h-(--collapsible-panel-height) overflow-hidden transition-all motion-reduce:transition-none data-[ending-style]:h-0 data-[starting-style]:h-0",
        className
      )}
      {...props}
    />
  )
}

/**
 * @category components
 */
export { Collapsible, CollapsibleContent, CollapsibleTrigger }
