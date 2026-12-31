import * as S from "effect/Schema"

import * as Domain from "@alchemy.run/domain"
import type { ReadRpcsOf } from "@alchemy.run/domain/ReadRpcs"

const lookup = Domain.Query("Lookup", { input: { id: S.String }, success: S.String })
const page = Domain.Query("Page", { input: { id: S.String }, paged: true, success: S.String })
const inferred = Domain.Query("Inferred", { input: { id: S.String } })

const stream = Domain.Stream("Changes", { key: S.String, entries: [] })
const view = Domain.View("Summary", { key: S.String, from: [] })

type StreamReads = ReadRpcsOf<typeof stream>
type ViewReads = ReadRpcsOf<typeof view>
type Payload<Rpc> = Rpc extends { payloadSchema: { Type: infer Input } } ? Input : never
type InvalidKeys<Reads> = {
  [Method in keyof Reads]: { key: string } extends Payload<Reads[Method]>
    ? {} extends Payload<Reads[Method]>
      ? Method
      : { key: number } extends Payload<Reads[Method]>
        ? Method
        : never
    : Method
}[keyof Reads]

type Lookup = typeof lookup.rpc.payloadSchema.Type
type Page = typeof page.rpc.payloadSchema.Type
type Inferred = typeof inferred.rpc.payloadSchema.Type
type Expect<Valid extends true> = Valid

/** Strict consumer assertions for query inputs, read keys and pagination. */
export type Checks = [
  Expect<"get" | "watch" | "events" | "list" extends keyof StreamReads ? true : false>,
  Expect<"get" | "watch" | "events" | "list" | "snapshot" extends keyof ViewReads ? true : false>,
  Expect<InvalidKeys<StreamReads> extends never ? true : false>,
  Expect<InvalidKeys<ViewReads> extends never ? true : false>,
  Expect<{ key: string; after: number } extends Payload<StreamReads["events"]> ? true : false>,
  Expect<{ key: string; after: string } extends Payload<ViewReads["list"]> ? false : true>,
  Expect<{ input: { id: string } } extends Lookup ? true : false>,
  Expect<{ input: { id: number } } extends Lookup ? false : true>,
  Expect<{ input: {} } extends Lookup ? false : true>,
  Expect<"after" extends keyof Page ? true : false>,
  Expect<"after" extends keyof Lookup ? false : true>,
  Expect<{ input: { id: string }; after: string; take: number } extends Page ? true : false>,
  Expect<{ input: { id: string }; after: number } extends Page ? false : true>,
  Expect<Inferred["input"]["id"] extends string ? true : false>
]
