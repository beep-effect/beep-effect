import { describe, expect, it } from "@effect/vitest"

import { render, screen } from "@testing-library/react"

import { Home } from "@/screens/Home.screen"

describe("@beep/beep-effect-web", () => {
  it("renders the starter page", () => {
    render(<Home />)

    expect(screen.getByRole("heading", { name: "beep-effect" })).toBeDefined()
  })
})
