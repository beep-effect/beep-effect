"use client"

import type * as React from "react"

import { cn } from "../lib/index.ts"

/**
 * Properties for `Table`.
 *
 * **Example** (Configure Table)
 *
 * ```ts
 * import type { TableProps } from "@beep/ui/components/Table"
 *
 * const props: TableProps = { "aria-label": "Orders" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type TableProps = React.ComponentProps<"table">

/**
 * Table component.
 *
 * **Example** (Render Table)
 *
 * ```tsx
 * import { Table } from "@beep/ui/components/Table"
 *
 * export const example = <Table><caption>Orders</caption><tbody><tr><td>Pending</td></tr></tbody></Table>
 * ```
 *
 * @category components
 */
function Table({ className, ...props }: TableProps) {
  return (
    <div
      data-slot="table-container"
      className="relative w-full overflow-x-auto focus-visible:ring-2 focus-visible:ring-ring"
    >
      <table data-slot="table" className={cn("w-full caption-bottom text-sm", className)} {...props} />
    </div>
  )
}

/**
 * Properties for `TableHeader`.
 *
 * **Example** (Configure TableHeader)
 *
 * ```ts
 * import type { TableHeaderProps } from "@beep/ui/components/Table"
 *
 * const props: TableHeaderProps = { className: "bg-muted" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type TableHeaderProps = React.ComponentProps<"thead">

/**
 * Table header component.
 *
 * **Example** (Render TableHeader)
 *
 * ```tsx
 * import { TableHeader } from "@beep/ui/components/Table"
 *
 * export const example = <TableHeader><tr><th scope="col">Status</th></tr></TableHeader>
 * ```
 *
 * @category components
 */
function TableHeader({ className, ...props }: TableHeaderProps) {
  return <thead data-slot="table-header" className={cn("[&_tr]:border-b", className)} {...props} />
}

/**
 * Properties for `TableBody`.
 *
 * **Example** (Configure TableBody)
 *
 * ```ts
 * import type { TableBodyProps } from "@beep/ui/components/Table"
 *
 * const props: TableBodyProps = { id: "orders" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type TableBodyProps = React.ComponentProps<"tbody">

/**
 * Table body component.
 *
 * **Example** (Render TableBody)
 *
 * ```tsx
 * import { TableBody } from "@beep/ui/components/Table"
 *
 * export const example = <TableBody><tr><td>Pending</td></tr></TableBody>
 * ```
 *
 * @category components
 */
function TableBody({ className, ...props }: TableBodyProps) {
  return <tbody data-slot="table-body" className={cn("[&_tr:last-child]:border-0", className)} {...props} />
}

/**
 * Properties for `TableFooter`.
 *
 * **Example** (Configure TableFooter)
 *
 * ```ts
 * import type { TableFooterProps } from "@beep/ui/components/Table"
 *
 * const props: TableFooterProps = { className: "font-bold" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type TableFooterProps = React.ComponentProps<"tfoot">

/**
 * Table footer component.
 *
 * **Example** (Render TableFooter)
 *
 * ```tsx
 * import { TableFooter } from "@beep/ui/components/Table"
 *
 * export const example = <TableFooter><tr><td>Total</td></tr></TableFooter>
 * ```
 *
 * @category components
 */
function TableFooter({ className, ...props }: TableFooterProps) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn("bg-muted/50 border-t font-medium [&>tr]:last:border-b-0", className)}
      {...props}
    />
  )
}

/**
 * Properties for `TableRow`.
 *
 * **Example** (Configure TableRow)
 *
 * ```ts
 * import type { TableRowProps } from "@beep/ui/components/Table"
 *
 * const props: TableRowProps = { "aria-selected": true }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type TableRowProps = React.ComponentProps<"tr">

/**
 * Table row component.
 *
 * **Example** (Render TableRow)
 *
 * ```tsx
 * import { TableRow } from "@beep/ui/components/Table"
 *
 * export const example = <TableRow><td>Pending</td></TableRow>
 * ```
 *
 * @category components
 */
function TableRow({ className, ...props }: TableRowProps) {
  return (
    <tr
      data-slot="table-row"
      className={cn("hover:bg-muted/50 data-[state=selected]:bg-muted border-b transition-colors", className)}
      {...props}
    />
  )
}

/**
 * Properties for `TableHead`.
 *
 * **Example** (Configure TableHead)
 *
 * ```ts
 * import type { TableHeadProps } from "@beep/ui/components/Table"
 *
 * const props: TableHeadProps = { scope: "col" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type TableHeadProps = React.ComponentProps<"th">

/**
 * Table head component.
 *
 * **Example** (Render TableHead)
 *
 * ```tsx
 * import { TableHead } from "@beep/ui/components/Table"
 *
 * export const example = <TableHead scope="col">Status</TableHead>
 * ```
 *
 * @category components
 */
function TableHead({ className, ...props }: TableHeadProps) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "text-foreground h-10 px-2 text-start align-middle font-medium whitespace-nowrap [&:has([role=checkbox])]:pe-0",
        className
      )}
      {...props}
    />
  )
}

/**
 * Properties for `TableCell`.
 *
 * **Example** (Configure TableCell)
 *
 * ```ts
 * import type { TableCellProps } from "@beep/ui/components/Table"
 *
 * const props: TableCellProps = { colSpan: 2 }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type TableCellProps = React.ComponentProps<"td">

/**
 * Table cell component.
 *
 * **Example** (Render TableCell)
 *
 * ```tsx
 * import { TableCell } from "@beep/ui/components/Table"
 *
 * export const example = <TableCell colSpan={2}>Pending</TableCell>
 * ```
 *
 * @category components
 */
function TableCell({ className, ...props }: TableCellProps) {
  return (
    <td
      data-slot="table-cell"
      className={cn("p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pe-0", className)}
      {...props}
    />
  )
}

/**
 * Properties for `TableCaption`.
 *
 * **Example** (Configure TableCaption)
 *
 * ```ts
 * import type { TableCaptionProps } from "@beep/ui/components/Table"
 *
 * const props: TableCaptionProps = { children: "Open orders" }
 * console.log(props)
 * ```
 *
 * @category models
 */
export type TableCaptionProps = React.ComponentProps<"caption">

/**
 * Table caption component.
 *
 * **Example** (Render TableCaption)
 *
 * ```tsx
 * import { TableCaption } from "@beep/ui/components/Table"
 *
 * export const example = <TableCaption>Open orders</TableCaption>
 * ```
 *
 * @category components
 */
function TableCaption({ className, ...props }: TableCaptionProps) {
  return (
    <caption data-slot="table-caption" className={cn("text-muted-foreground mt-4 text-sm", className)} {...props} />
  )
}

/**
 * @category components
 */
export { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow }
