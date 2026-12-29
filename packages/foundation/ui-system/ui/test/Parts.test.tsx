// @vitest-environment jsdom
import { afterEach, describe, expect } from "@effect/vitest"
import * as Effect from "effect/Effect"

import { cleanup, render, screen } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"

import { it } from "@beep/test-runner"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle
} from "@beep/ui/components/Card"
import { Kbd, KbdGroup } from "@beep/ui/components/Kbd"
import { Spinner } from "@beep/ui/components/Spinner"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow
} from "@beep/ui/components/Table"

afterEach(cleanup)

describe("Native UI parts", { concurrent: false }, () => {
  it("keeps card slots, compact spacing and the caller's heading level", () => {
    render(
      <Card size="sm">
        <CardHeader bordered>
          <CardTitle>
            <h3>Orders</h3>
          </CardTitle>
          <CardDescription>Today</CardDescription>
          <CardAction>Edit</CardAction>
        </CardHeader>
        <CardContent>Pending</CardContent>
        <CardFooter>Updated</CardFooter>
      </Card>
    )
    const title = screen.getByRole("heading", { level: 3, name: "Orders" })
    expect(title.closest('[data-slot="card"]')?.getAttribute("data-size")).toBe("sm")
    expect(title.closest('[data-slot="card-header"]')?.classList.contains("border-b")).toBe(true)
    expect(screen.getByText("Today").getAttribute("data-slot")).toBe("card-description")
    expect(screen.getByText("Edit").getAttribute("data-slot")).toBe("card-action")
    expect(screen.getByText("Pending").getAttribute("data-slot")).toBe("card-content")
    expect(screen.getByText("Updated").getAttribute("data-slot")).toBe("card-footer")
  })
  it("keeps keyboard text and a single status for pending work", () => {
    render(
      <Card>
        <CardHeader>
          <KbdGroup>
            <Kbd>Ctrl</Kbd>
            <Kbd>S</Kbd>
          </KbdGroup>
        </CardHeader>
        <Spinner aria-label="Saving" />
        <Spinner aria-hidden />
      </Card>
    )
    expect(screen.getByText("Ctrl").tagName).toBe("KBD")
    expect(screen.getByText("S").closest('[data-slot="card"]')?.getAttribute("data-size")).toBe("default")
    expect(screen.getAllByRole("status")).toHaveLength(1)
    expect(screen.getByRole("status", { name: "Saving" }).classList.contains("motion-safe:animate-spin")).toBe(true)
  })
  it.effect("retains captions and keyboard access to actions inside a scrolling table", () =>
    Effect.gen(function* () {
      const user = userEvent.setup()
      render(
        <Table>
          <TableCaption>Orders</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>
                <a href="#draft">Draft</a>
              </TableCell>
            </TableRow>
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell>Total</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      )
      const table = screen.getByRole("table", { name: "Orders" })
      expect(table.parentElement?.classList.contains("overflow-x-auto")).toBe(true)
      expect(screen.getByRole("columnheader", { name: "Status" }).getAttribute("scope")).toBe("col")
      expect(screen.getByText("Total").closest("tfoot")).not.toBeNull()
      yield* Effect.promise(() => user.tab())
      expect(document.activeElement).toBe(screen.getByRole("link", { name: "Draft" }))
    })
  )
})
