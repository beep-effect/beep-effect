import * as Domain from "@alchemy.run/domain"
import * as S from "effect/Schema"

const lookup = Domain.Query("Lookup", { input: { id: S.String }, success: S.String })
const page = Domain.Query("Page", { input: { id: S.String }, paged: true, success: S.String })
const inferred = Domain.Query("Inferred", { input: { id: S.String } })

type Lookup = typeof lookup.rpc.payloadSchema.Type
type Page = typeof page.rpc.payloadSchema.Type
type Inferred = typeof inferred.rpc.payloadSchema.Type
type Expect<Valid extends true> = Valid

/** Strict consumer assertions for inferred query inputs and pagination. */
export type Checks = [
  Expect<{ input: { id: string } } extends Lookup ? true : false>,
  Expect<{ input: { id: number } } extends Lookup ? false : true>,
  Expect<{ input: {} } extends Lookup ? false : true>,
  Expect<"after" extends keyof Page ? true : false>,
  Expect<"after" extends keyof Lookup ? false : true>,
  Expect<{ input: { id: string }; after: string; take: number } extends Page ? true : false>,
  Expect<{ input: { id: string }; after: number } extends Page ? false : true>,
  Expect<Inferred["input"]["id"] extends string ? true : false>
]
