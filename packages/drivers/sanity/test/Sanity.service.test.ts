import { describe, expect } from "@effect/vitest"
import { assertFailure, assertInstanceOf, assertSome } from "@effect/vitest/utils"
import * as Arbitrary from "effect/Arbitrary"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Ref from "effect/Ref"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientError from "effect/http/HttpClientError"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"

import {
  SANITY_API_VERSION,
  Sanity,
  SanityConfigInput,
  SanityError,
  SanityErrorOptions,
  SanityErrorReason,
  SanityQueryParamValue,
  SanityQueryRequest,
  SanityQueryResponse
} from "@beep/sanity"
import { it } from "@beep/test-runner"
import { fcRuns } from "@beep/test-runner/FastCheckRuns"
import { A, thunkTrue } from "@beep/utils"
import * as O from "@beep/utils/Option"

const decodeSanityErrorResult = S.decodeResult(SanityError)
const decodeSanityQueryResponseResult = S.decodeResult(SanityQueryResponse)

type CapturedRequest = {
  readonly bodyText: O.Option<string>
  readonly headers: Readonly<Record<string, string>>
  readonly method: string
  readonly url: string
}

type TestRespond = (
  request: HttpClientRequest.HttpClientRequest
) => Effect.Effect<Response, HttpClientError.HttpClientError>

type SanityTestHttpShape = {
  readonly captures: Effect.Effect<ReadonlyArray<CapturedRequest>>
  readonly handle: TestRespond
  readonly respondWith: (respond: TestRespond) => Effect.Effect<void>
}

class SanityTestHttp extends Context.Service<SanityTestHttp, SanityTestHttpShape>()(
  "@beep/sanity/test/Sanity.service.test/SanityTestHttp"
) {}

const CapturedSanityRequestBody = S.Struct({
  params: S.Record(S.String, SanityQueryParamValue),
  query: S.String
})
const CapturedSanityRequestBodyJson = S.fromJsonString(CapturedSanityRequestBody)
const ConfigInputArbitrary = Arbitrary.schema(SanityConfigInput).pipe(
  Arbitrary.filter((config) => config.apiToken === undefined)
)
const TokenConfigInputArbitrary = Arbitrary.all([ConfigInputArbitrary, Arbitrary.schema(S.String)]).pipe(
  Arbitrary.map(([config, token]) => SanityConfigInput.make({ ...config, apiToken: Redacted.make(token) }))
)
const QueryParamValueArbitrary = Arbitrary.schema(SanityQueryParamValue)
const QueryRequestArbitrary = Arbitrary.schema(SanityQueryRequest)
const QueryResponseArbitrary = Arbitrary.schema(SanityQueryResponse)
const ErrorReasonArbitrary = Arbitrary.schema(SanityErrorReason)
const ErrorOptionsArbitrary = Arbitrary.schema(SanityErrorOptions).pipe(
  Arbitrary.map((options) =>
    SanityErrorOptions.make(
      O.getSomesStruct({
        status: O.fromUndefinedOr(options.status),
        url: O.fromUndefinedOr(options.url)
      })
    )
  )
)
const ErrorArbitrary = Arbitrary.all([ErrorReasonArbitrary, ErrorOptionsArbitrary]).pipe(
  Arbitrary.map(([reason, options]) => SanityError.fromReason(reason, options))
)

const encode = <Codec extends S.Codec<unknown, unknown>>(schema: Codec, value: Codec["Type"]): Codec["Encoded"] =>
  Result.getOrThrow(S.encodeResult(schema)(value))

const decode = <Codec extends S.Codec<unknown, unknown>>(schema: Codec, value: Codec["Encoded"]): Codec["Type"] =>
  Result.getOrThrow(S.decodeUnknownResult(schema)(value))

const expectRoundTrip = <Codec extends S.Codec<unknown, unknown>>(schema: Codec, value: Codec["Type"]): void => {
  const encoded = encode(schema, value)
  const decoded = decode(schema, encoded)

  expect(S.toEquivalence(schema)(decoded, value)).toBe(true)
  expect(encode(schema, decoded)).toEqual(encoded)
}

const bodyTextFor = (request: HttpClientRequest.HttpClientRequest): O.Option<string> =>
  request.body._tag === "Uint8Array" ? O.some(new TextDecoder().decode(request.body.body)) : O.none()

const makeJsonResponse = (body: unknown, status = 200) =>
  Response.json(body, {
    headers: {
      "content-type": "application/json"
    },
    status
  })

const defaultRespond: TestRespond = () => Effect.succeed(makeJsonResponse({ result: { ok: true }, ms: 3 }))

const SanityTestHttpLayer = Layer.effect(
  SanityTestHttp,
  Effect.gen(function* () {
    const capturesRef = yield* Ref.make<ReadonlyArray<CapturedRequest>>([])
    const respondRef = yield* Ref.make<TestRespond>(defaultRespond)

    return SanityTestHttp.of({
      captures: Ref.get(capturesRef),
      handle: Effect.fn("SanityTestHttp.handle")(function* (request) {
        const url = HttpClientRequest.toUrl(request).pipe(
          O.map((value) => value.toString()),
          O.getOrElse(() => request.url)
        )

        yield* Ref.update(
          capturesRef,
          A.append({
            headers: request.headers,
            method: request.method,
            url,
            bodyText: bodyTextFor(request)
          })
        )

        const respond = yield* Ref.get(respondRef)
        return yield* respond(request)
      }),
      respondWith: Effect.fn("SanityTestHttp.respondWith")(function* (respond) {
        yield* Ref.set(respondRef, respond)
      })
    })
  })
)

const TestHttpClientLayer = Layer.effect(
  HttpClient.HttpClient,
  Effect.gen(function* () {
    const testHttp = yield* SanityTestHttp

    return HttpClient.make((request) =>
      Effect.gen(function* () {
        const response = yield* testHttp.handle(request)
        return HttpClientResponse.fromWeb(request, response)
      })
    )
  })
)

const TestLayer = Sanity.makeLayer(
  SanityConfigInput.make({
    apiToken: Redacted.make("sanity-token"),
    dataset: "production",
    projectId: "oip"
  })
).pipe(Layer.provide(TestHttpClientLayer), Layer.provideMerge(SanityTestHttpLayer))

describe("@beep/sanity", () => {
  it("keeps encoded Sanity schema wire shapes byte-identical", () => {
    const decodedConfig = decode(SanityConfigInput, {
      apiHost: "https://api.sanity.io///",
      dataset: "production",
      projectId: "oip"
    })
    const request = SanityQueryRequest.make({
      query: "*[_type == 'oipSiteContent'][0]"
    })
    const response = decode(SanityQueryResponse, {
      ms: 7,
      result: { title: "Home" }
    })
    const errorOptions = SanityErrorOptions.make({
      status: 500,
      url: "https://api.sanity.io/v2025-05-14/data/query/production"
    })
    const error = SanityError.fromReason("response status", errorOptions)

    expect(decodedConfig.apiHost).toBe("https://api.sanity.io")
    expect(encode(SanityConfigInput, decodedConfig)).toEqual({
      apiHost: "https://api.sanity.io",
      apiVersion: SANITY_API_VERSION,
      dataset: "production",
      headers: {},
      projectId: "oip"
    })
    expect(encode(SanityQueryRequest, request)).toEqual({
      params: {},
      query: "*[_type == 'oipSiteContent'][0]"
    })
    expect(encode(SanityQueryResponse, response)).toEqual({
      ms: 7,
      result: { title: "Home" }
    })
    expect(encode(SanityErrorOptions, errorOptions)).toEqual({
      status: 500,
      url: "https://api.sanity.io/v2025-05-14/data/query/production"
    })
    expect(encode(SanityError, error)).toEqual({
      _tag: "SanityError",
      reason: "response status",
      status: 500,
      url: "https://api.sanity.io/v2025-05-14/data/query/production"
    })
    assertFailure(Result.mapError(decodeSanityQueryResponseResult({ ms: -1, result: null }), thunkTrue), true)
    assertFailure(
      Result.mapError(
        decodeSanityErrorResult({ _tag: "SanityError", reason: "response status", status: 99 }),
        thunkTrue
      ),
      true
    )
  })

  it.prop(
    "round-trips schema-derived Sanity payloads through encoded form",
    [
      ConfigInputArbitrary,
      QueryParamValueArbitrary,
      QueryRequestArbitrary,
      QueryResponseArbitrary,
      ErrorReasonArbitrary,
      ErrorOptionsArbitrary,
      ErrorArbitrary
    ],
    ([config, queryParamValue, queryRequest, queryResponse, errorReason, errorOptions, error]) => {
      const normalizedConfig = decode(SanityConfigInput, encode(SanityConfigInput, config))

      expectRoundTrip(SanityConfigInput, normalizedConfig)
      expectRoundTrip(SanityQueryParamValue, queryParamValue)
      expectRoundTrip(SanityQueryRequest, queryRequest)
      expectRoundTrip(SanityQueryResponse, queryResponse)
      expectRoundTrip(SanityErrorReason, errorReason)
      expectRoundTrip(SanityErrorOptions, errorOptions)
      expectRoundTrip(SanityError, error)
    },
    { arbitrary: fcRuns(50) }
  )

  it.prop(
    "round-trips schema-derived Sanity configs with synthetic API tokens",
    [TokenConfigInputArbitrary],
    ([config]) => {
      const normalizedConfig = decode(SanityConfigInput, encode(SanityConfigInput, config))
      expectRoundTrip(SanityConfigInput, normalizedConfig)
    },
    { arbitrary: fcRuns(50) }
  )

  it.layer(TestLayer, { timeout: "5 seconds" })((it) => {
    it.effect(
      "submits a GROQ query and decodes the result envelope",
      Effect.fnUntraced(function* () {
        const sanity = yield* Sanity
        const response = yield* sanity.fetch(SanityQueryRequest.make({ query: "*[_type == 'oipSiteContent'][0]" }))
        const testHttp = yield* SanityTestHttp
        const captures = yield* testHttp.captures

        expect(response.result).toEqual({ ok: true })
        assertSome(response.ms, 3)
        expect(captures[0]?.method).toBe("POST")
        expect(captures[0]?.url).toBe("https://oip.api.sanity.io/v2025-05-14/data/query/production")
        expect(captures[0]?.headers.authorization).toBe("Bearer sanity-token")
        expect(decode(CapturedSanityRequestBodyJson, O.getOrThrow(captures[0]?.bodyText ?? O.none()))).toEqual({
          params: {},
          query: "*[_type == 'oipSiteContent'][0]"
        })
      })
    )
  })

  it.layer(TestLayer, { timeout: "5 seconds" })((it) => {
    it.effect(
      "redacts the transport cause while preserving its reason",
      Effect.fnUntraced(function* () {
        const testHttp = yield* SanityTestHttp
        yield* testHttp.respondWith((request) =>
          Effect.fail(
            new HttpClientError.HttpClientError({
              reason: new HttpClientError.TransportError({ request, cause: new Error("private transport detail") })
            })
          )
        )
        const sanity = yield* Sanity
        const failure = yield* sanity.fetch(SanityQueryRequest.make({ query: "*[]" })).pipe(Effect.flip)
        expect(failure.reason).toBe("transport")
        expect(failure.cause).toBe("HttpClientError:TransportError")
      })
    )
  })

  it.layer(TestLayer, { timeout: "5 seconds" })((it) => {
    it.effect(
      "maps non-success responses to typed driver errors",
      Effect.fnUntraced(function* () {
        const testHttp = yield* SanityTestHttp
        yield* testHttp.respondWith(() => Effect.succeed(makeJsonResponse({ message: "nope" }, 500)))

        const sanity = yield* Sanity
        const exit = yield* Effect.exit(sanity.fetch(SanityQueryRequest.make({ query: "*[]" })))

        const error = Exit.match(exit, { onFailure: Cause.findErrorOption, onSuccess: O.none })
        assertSome(
          O.map(error, (error) => {
            assertInstanceOf(error, SanityError)
            return { reason: error.reason, status: error.status }
          }),
          { reason: "response status", status: 500 }
        )
      })
    )
  })
})
