/**
 * Field builder shared by the outbox tool and audit schemas.
 *
 * @internal
 * @since 0.0.0
 */
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as S from "effect/Schema"

const listField = <Sch extends S.Top>(schema: Sch, description: string) =>
  S.Array(schema).pipe(
    S.withConstructorDefault(Effect.succeed([])),
    S.annotateKey({ description }),
    S.withDecodingDefaultTypeKey(Effect.succeed([]))
  )

const replacementField = <Sch extends S.Top>(schema: Sch, description: string) =>
  S.OptionFromOptionalKey(schema).pipe(S.withConstructorDefault(Effect.succeedNone)).annotateKey({ description })

/**
 * A field that is absent unless the caller replaces the stored value.
 *
 * @internal
 */
export const replacedWhenPresent: {
  (description: string): <Sch extends S.Top>(schema: Sch) => ReturnType<typeof replacementField<Sch>>
  <Sch extends S.Top>(schema: Sch, description: string): ReturnType<typeof replacementField<Sch>>
} = dual(2, replacementField)

/**
 * An array field that is empty when its key is missing.
 *
 * @internal
 */
export const emptyByDefault: {
  (description: string): <Sch extends S.Top>(schema: Sch) => ReturnType<typeof listField<Sch>>
  <Sch extends S.Top>(schema: Sch, description: string): ReturnType<typeof listField<Sch>>
} = dual(2, listField)
