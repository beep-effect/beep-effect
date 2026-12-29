import { describe, expect } from "@effect/vitest"

import { it } from "@beep/test-runner"
import { createAppTheme, themeOptions } from "@beep/ui/themes"
import {
  CONTROL_HEIGHTS,
  CONTROL_TOUCH_HEIGHTS,
  SWITCH_SIZES,
  SWITCH_TOUCH_SIZES,
  TOUCH_MEDIA_QUERY
} from "@beep/ui/themes/scales"

describe("@beep/ui theme customization", () => {
  it("leaves component defaults to the consumer", () => {
    expect(themeOptions.components).toBeUndefined()
    const custom = createAppTheme({ components: { MuiChip: { defaultProps: { size: "small" } } } })
    expect(custom.components?.MuiChip?.defaultProps?.size).toBe("small")
    expect(createAppTheme().components?.MuiChip).toBeUndefined()
  })
})

it("keeps the public control and switch dimensions available to touch layouts", () => {
  expect(TOUCH_MEDIA_QUERY).toBe("@media (max-width: 768px)")
  expect(CONTROL_HEIGHTS).toEqual({ sm: 32, md: 36, lg: 42 })
  expect(CONTROL_TOUCH_HEIGHTS).toEqual({ sm: 34, md: 40, lg: 48 })
  expect(SWITCH_SIZES).toEqual({
    sm: { height: 22, width: 36, inset: 2 },
    md: { height: 28, width: 44, inset: 2 },
    lg: { height: 32, width: 52, inset: 3 }
  })
  expect(SWITCH_TOUCH_SIZES).toEqual({
    sm: { height: 28, width: 44, inset: 2 },
    md: { height: 34, width: 56, inset: 3 },
    lg: { height: 40, width: 64, inset: 4 }
  })
})
