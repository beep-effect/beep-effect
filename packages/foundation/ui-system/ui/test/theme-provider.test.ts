import { describe, expect } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as S from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"

import { it } from "@beep/test-runner"
import { ResolvedThemeMode, ThemeMode, resolveThemeMode } from "@beep/ui/themes"

describe("@beep/ui themes", () => {
  it.effect("keeps theme identifiers and encoded preferences stable", () =>
    Effect.gen(function* () {
      expect(SchemaAST.resolveIdentifier(ThemeMode.ast)).toBe("@beep/ui/themes/theme-provider/ThemeMode")
      expect(SchemaAST.resolveIdentifier(ResolvedThemeMode.ast)).toBe(
        "@beep/ui/themes/theme-provider/ResolvedThemeMode"
      )
      const encode = S.encodeEffect(ThemeMode)
      const decode = S.decodeUnknownEffect(ThemeMode)
      const saved = ["dark", "light", "system"]
      const encoded = yield* Effect.forEach(saved, (mode) => Effect.flatMap(decode(mode), encode), { concurrency: 1 })
      expect(encoded).toEqual(saved)
      expect(S.is(ResolvedThemeMode)("system")).toBe(false)
      expect(S.is(ThemeMode)("unknown")).toBe(false)
    })
  )

  describe("resolveThemeMode", () => {
    it("preserves explicit light and dark modes", () => {
      expect(resolveThemeMode(ThemeMode.Enum.dark, ThemeMode.Enum.light)).toBe(ThemeMode.Enum.dark)
      expect(resolveThemeMode(ThemeMode.Enum.light, ThemeMode.Enum.dark)).toBe(ThemeMode.Enum.light)
    })

    it("resolves system mode from the detected system preference", () => {
      expect(resolveThemeMode(ThemeMode.Enum.system, ThemeMode.Enum.dark)).toBe(ThemeMode.Enum.dark)
      expect(resolveThemeMode(ThemeMode.Enum.system, ThemeMode.Enum.light)).toBe(ThemeMode.Enum.light)
    })

    it("treats null and undefined mode as system mode", () => {
      expect(resolveThemeMode(null, ThemeMode.Enum.dark)).toBe(ThemeMode.Enum.dark)
      expect(resolveThemeMode(undefined, ThemeMode.Enum.light)).toBe(ThemeMode.Enum.light)
    })
  })
})
