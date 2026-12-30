import { assert, describe, it } from "@effect/vitest"
import * as SchemaAST from "effect/SchemaAST"

import * as Links from "@beep/cli-kit/CliLinks"
import * as Log from "@beep/cli-kit/CliLog"
import * as Logger from "@beep/cli-kit/CliLogger"
import * as Theme from "@beep/cli-kit/CliTheme"
import * as Formatting from "@beep/cli-kit/Fmt"

describe("CLI Kit public leaf exports", () => {
  it("preserves the logger options schema identifier", () => {
    assert.strictEqual(
      SchemaAST.resolveIdentifier(Logger.CliLoggerOptions.ast),
      "@beep/cli-kit/CliLogger/CliLoggerOptions"
    )
  })

  it("exposes formatting through Fmt and keeps runtime construction private", () => {
    assert.isFunction(Formatting.Fmt.sanitize)
    assert.isFunction(Formatting.Fmt.stripControls)
    assert.notProperty(Formatting, "sanitize")
    assert.notProperty(Formatting, "stripControls")
    assert.notProperty(Links, "ambientLinksLayer")
    assert.notProperty(Log, "envBuildLogLayer")
    assert.notProperty(Log, "platformLogLayer")
    assert.notProperty(Logger, "makeCliLogger")
    assert.notProperty(Theme, "streamThemeAt")
  })
})
