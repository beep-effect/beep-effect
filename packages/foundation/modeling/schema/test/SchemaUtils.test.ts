import { describe, expect } from "@effect/vitest"
import { assertNone, deepStrictEqual } from "@effect/vitest/utils"
import * as Arbitrary from "effect/Arbitrary"
import * as Effect from "effect/Effect"
import * as O from "effect/Option"
import * as R from "effect/Record"
import * as S from "effect/Schema"
import * as Str from "effect/String"

import { $BeepId } from "@beep/identity/Root"
import * as SchemaUtils from "@beep/schema/SchemaUtils/index"
import { staticDescriptorInstaller } from "@beep/schema/SchemaUtils/internal/staticDescriptors"
import { optionalDefect } from "@beep/schema/SchemaUtils/optionalDefect"
import { alwaysEquivalent } from "@beep/schema/SchemaUtils/toEquivalence"
import { assertSchemaArbitraryDecodesToSelf, it } from "@beep/test-runner"

import manifest from "../package.json" with { type: "json" }

it("exposes only the public SchemaUtils leaves in source and published packages", () => {
  const leaves = [
    "collectAnnotationsAt",
    "defectDiagnostics",
    "index",
    "isCodecDataFirst",
    "optionalDefect",
    "toEquivalence",
    "withKeyDefaults",
    "withLiteralKitStatics",
    "withStatics"
  ]
  const expected = (root: string, extension: string) => ({
    "./SchemaUtils": `./${root}/SchemaUtils/index.${extension}`,
    ...R.fromIterableWith(leaves, (leaf) => [`./SchemaUtils/${leaf}`, `./${root}/SchemaUtils/${leaf}.${extension}`]),
    "./SchemaUtils/*": null
  })
  const utilities = (exports: Readonly<Record<string, string | null>>) =>
    R.filter(exports, (_, key) => key === "./SchemaUtils" || Str.startsWith("./SchemaUtils/")(key))
  expect(utilities(manifest.exports)).toStrictEqual(expected("src", "ts"))
  expect(utilities(manifest.publishConfig.exports)).toStrictEqual(expected("dist", "js"))
})

const BoolKeySettings = S.Struct({
  visible: SchemaUtils.BoolKeyDefaultFalse,
  enabled: SchemaUtils.BoolKeyDefaultTrue
})
const decodeBoolKeySettingsEffect = S.decodeUnknownEffect(BoolKeySettings)
const encodeBoolKeySettingsEffect = S.encodeEffect(BoolKeySettings)

describe("BoolKeyDefaultFalse and BoolKeyDefaultTrue", () => {
  it.effect.prop(
    "round-trips schema-derived boolean settings without changing explicit values",
    [Arbitrary.schema(BoolKeySettings)],
    Effect.fnUntraced(function* ([settings]) {
      const encoded = yield* encodeBoolKeySettingsEffect(settings)
      expect(encoded).toEqual(settings)
      const decoded = yield* decodeBoolKeySettingsEffect(encoded)
      expect(decoded).toEqual(settings)
      expect(BoolKeySettings.make(settings)).toEqual(settings)
    })
  )

  it.effect.prop(
    "defaults each omitted key while preserving the other schema-derived boolean",
    [Arbitrary.schema(BoolKeySettings)],
    Effect.fnUntraced(function* ([settings]) {
      const missingVisible = { enabled: settings.enabled }
      const expectedVisible = { visible: false, enabled: settings.enabled }
      expect(BoolKeySettings.make(missingVisible)).toEqual(expectedVisible)
      const decodedVisible = yield* decodeBoolKeySettingsEffect(missingVisible)
      expect(decodedVisible).toEqual(expectedVisible)
      const missingEnabled = { visible: settings.visible }
      const expectedEnabled = { visible: settings.visible, enabled: true }
      expect(BoolKeySettings.make(missingEnabled)).toEqual(expectedEnabled)
      const decodedEnabled = yield* decodeBoolKeySettingsEffect(missingEnabled)
      expect(decodedEnabled).toEqual(expectedEnabled)
    })
  )
  it("round-trips schema-derived arbitraries through decode and encode", () => {
    assertSchemaArbitraryDecodesToSelf(BoolKeySettings)
  })

  it("default omitted constructor input", () => {
    expect(BoolKeySettings.make({})).toEqual({ visible: false, enabled: true })
    expect(BoolKeySettings.make({ visible: true, enabled: false })).toEqual({ visible: true, enabled: false })
  })

  it.effect(
    "default missing keys on decode and encode the decoded booleans",
    Effect.fnUntraced(function* () {
      const decodedBoolKeySettingsEffect = yield* decodeBoolKeySettingsEffect({})
      expect(decodedBoolKeySettingsEffect).toEqual({ visible: false, enabled: true })
      const decodedBoolKeySettingsEffect1 = yield* decodeBoolKeySettingsEffect({ visible: true })
      expect(decodedBoolKeySettingsEffect1).toEqual({ visible: true, enabled: true })
      const encodedBoolKeySettingsEffect = yield* encodeBoolKeySettingsEffect({ visible: false, enabled: true })
      expect(encodedBoolKeySettingsEffect).toEqual({
        visible: false,
        enabled: true
      })
    })
  )

  it("decodes every schema-generated settings value back to itself", () => {
    assertSchemaArbitraryDecodesToSelf(BoolKeySettings)
  })
})

describe("alwaysEquivalent", () => {
  const Failure = S.Struct({
    url: S.String,
    cause: S.Defect({ includeStack: true }).pipe(S.overrideToEquivalence(SchemaUtils.alwaysEquivalent)),
    payload: S.Unknown.pipe(S.overrideToEquivalence(alwaysEquivalent))
  })
  const sameFailure = S.toEquivalence(Failure)

  it("is exported from the SchemaUtils barrel", () => {
    expect(SchemaUtils.alwaysEquivalent).toBe(alwaysEquivalent)
  })

  it("leaves opaque fields out of the owning schema's identity", () => {
    expect(
      sameFailure(
        { url: "https://example.com", cause: new Error("first"), payload: { id: 1 } },
        { url: "https://example.com", cause: new Error("second"), payload: "other" }
      )
    ).toBe(true)
  })

  it("keeps the declared fields in the owning schema's identity", () => {
    expect(
      sameFailure(
        { url: "https://example.com", cause: new Error("same"), payload: 1 },
        { url: "https://example.org", cause: new Error("same"), payload: 1 }
      )
    ).toBe(false)
  })
})

describe("optionalDefect", () => {
  const Failure = S.Struct({ code: S.String, cause: optionalDefect("Underlying driver defect.") })
  const decode = S.decodeUnknownEffect(Failure)
  const encode = S.encodeEffect(Failure)
  const same = S.toEquivalence(Failure)

  it.effect.prop(
    "round-trips schema-derived diagnostic identity and optional cause presence",
    [Arbitrary.schema(Failure)],
    Effect.fnUntraced(function* ([failure]) {
      const encoded = yield* encode(failure)
      const decoded = yield* decode(encoded)
      expect(same(decoded, failure)).toBe(true)
      deepStrictEqual(decoded.cause._tag, failure.cause._tag)
      expect(same(failure, Failure.make({ code: failure.code }))).toBe(true)
      const otherCause = O.map(failure.cause, () => new Error("different driver failure"))
      expect(same(failure, Failure.make({ code: failure.code, cause: otherCause }))).toBe(true)
      const withoutCause = yield* decode({ code: failure.code })
      assertNone(withoutCause.cause)
      const encodedWithoutCause = yield* encode(withoutCause)
      expect(encodedWithoutCause).toEqual({ code: failure.code })
      if (O.isNone(failure.cause)) expect(encoded).toEqual({ code: failure.code })
    })
  )

  it.effect("defaults an omitted cause and omits None from the encoded error", () =>
    Effect.gen(function* () {
      assertNone(Failure.make({ code: "unavailable" }).cause)
      const decoded = yield* decode({ code: "unavailable" })
      assertNone(decoded.cause)
      const encoded = yield* encode(decoded)
      expect(encoded).toEqual({ code: "unavailable" })
    })
  )

  it("excludes cause presence from identity while retaining the diagnostic code", () => {
    const withoutCause = Failure.make({ code: "unavailable" })
    const withCause = Failure.make({ code: "unavailable", cause: O.some(new Error("driver failure")) })
    const different = Failure.make({ code: "forbidden" })
    expect(same(withoutCause, withCause)).toBe(true)
    expect(same(withCause, withoutCause)).toBe(true)
    expect(same(withCause, different)).toBe(false)
  })

  it("excludes defect details from identity while retaining the diagnostic code", () => {
    const first = Failure.make({ code: "unavailable", cause: O.some(new Error("first driver failure")) })
    const second = Failure.make({ code: "unavailable", cause: O.some(new Error("different driver failure")) })
    const different = Failure.make({ code: "forbidden", cause: first.cause })
    expect(same(first, second)).toBe(true)
    expect(same(first, different)).toBe(false)
  })
})

describe("withStatics", () => {
  it("preserves statics when identity annotations run later in the pipeline", () => {
    const TenantName = S.String.pipe(
      SchemaUtils.withStatics(() => ({
        empty: "" as const
      })),
      $BeepId.create("schema").annoteSchema("TenantName", {
        description: "Tenant name with helper statics."
      })
    )

    expect(TenantName.empty).toBe("")
    expect(S.is(TenantName)("tenant")).toBe(true)
  })

  it("keeps an identical existing static and replaces a configurable one", () => {
    const shared = (): string => "shared"
    const target = { keep: shared, replace: "old" }
    const attached = SchemaUtils.withStatics(target, () => ({ keep: shared, replace: "new" }))

    expect(attached.keep).toBe(shared)
    expect(attached.replace).toBe("new")
  })

  it("skips an identical existing static when no owner preserves it", () => {
    const target = { same: 1 }
    Reflect.defineProperty(target, "same", { value: 1, configurable: false, enumerable: true })

    expect(staticDescriptorInstaller.install(target, { same: 1 }).same).toBe(1)
  })

  it("copies accessor statics as accessors", () => {
    const attached = SchemaUtils.withStatics({}, () => ({
      get computed(): number {
        return 2
      }
    }))

    expect(attached.computed).toBe(2)
    expect(Reflect.getOwnPropertyDescriptor(attached, "computed")?.get).toBeTypeOf("function")
  })

  it("rejects a conflicting non-configurable static", () => {
    const target = {}
    Reflect.defineProperty(target, "locked", { value: "old", configurable: false, enumerable: true })

    expect(() => SchemaUtils.withStatics(target, () => ({ locked: "new" }))).toThrow(
      expect.objectContaining({
        _tag: "StaticDescriptorRedefinitionError",
        key: "locked",
        message: "Cannot redefine non-configurable static 'locked'."
      })
    )
  })

  it("rejects a static on a non-extensible target", () => {
    const target = Object.preventExtensions({})

    expect(() => SchemaUtils.withStatics(target, () => ({ added: 1 }))).toThrow(
      expect.objectContaining({
        _tag: "StaticDescriptorRedefinitionError",
        key: "added",
        message: "Cannot define static 'added'."
      })
    )
  })
})
