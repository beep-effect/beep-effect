import { describe, expect, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as Layer from "effect/Layer"
import * as O from "effect/Option"
import * as R from "effect/Record"
import * as Redacted from "effect/Redacted"
import * as Str from "effect/String"
import * as HttpClient from "effect/http/HttpClient"
import type * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"

import { AWSEnvironment } from "@alchemy.run/aws/Environment"
import type * as AwsIam from "@alchemy.run/aws/IAM"
import * as AwsCredentials from "@distilled.cloud/aws/Credentials"
import * as ProviderModule from "alchemy/Provider"
import { Stack } from "alchemy/Stack"
import { Stage } from "alchemy/Stage"

type RoleModule = Pick<typeof AwsIam, "Role" | "RoleProvider">

const packageMarker = "/@alchemy.run/aws/"
const packageRoot = `${pipe(import.meta.resolve("@alchemy.run/aws/IAM"), Str.split(packageMarker), A.headNonEmpty)}${packageMarker}`
const srcRole: RoleModule = await import(/* @vite-ignore */ `${packageRoot}src/IAM/Role.ts`)
const libRole: RoleModule = await import(/* @vite-ignore */ `${packageRoot}lib/IAM/Role.js`)
const roleCopies = [
  ["src", srcRole],
  ["lib", libRole]
] as const

const roleName = "beep-fleet-prod-runner"
const region = "us-east-1"
const xmlns = "https://iam.amazonaws.com/doc/2010-05-08/"
const decoder = new TextDecoder()

const succeeded = (action: string, result: string) => ({
  status: 200,
  body: `<${action}Response xmlns="${xmlns}">${result}<ResponseMetadata><RequestId>r</RequestId></ResponseMetadata></${action}Response>`
})

const noSuchEntity = {
  status: 404,
  body: `<ErrorResponse xmlns="${xmlns}"><Error><Type>Sender</Type><Code>NoSuchEntity</Code><Message>The role with name ${roleName} cannot be found.</Message></Error><RequestId>r</RequestId></ErrorResponse>`
}

const emptyRoleAnswers = R.fromEntries([
  [
    "ListRolePolicies",
    succeeded(
      "ListRolePolicies",
      "<ListRolePoliciesResult><IsTruncated>false</IsTruncated><PolicyNames/></ListRolePoliciesResult>"
    )
  ],
  [
    "ListAttachedRolePolicies",
    succeeded(
      "ListAttachedRolePolicies",
      "<ListAttachedRolePoliciesResult><IsTruncated>false</IsTruncated><AttachedPolicies/></ListAttachedRolePoliciesResult>"
    )
  ],
  ["DeleteRolePermissionsBoundary", succeeded("DeleteRolePermissionsBoundary", "")],
  ["DeleteRole", succeeded("DeleteRole", "")],
  ["GetRole", noSuchEntity]
])

const actionOf = (request: HttpClientRequest.HttpClientRequest) =>
  new URLSearchParams(request.body._tag === "Uint8Array" ? decoder.decode(request.body.body) : "").get("Action") ?? ""

const fakeIamHttpClient = (calls: Array<string>): HttpClient.HttpClient =>
  HttpClient.make((request) =>
    Effect.sync(() => {
      const action = actionOf(request)
      calls.push(action)
      const answer = O.getOrElse(R.get(emptyRoleAnswers, action), () => noSuchEntity)
      return HttpClientResponse.fromWeb(
        request,
        new Response(answer.body, { status: answer.status, headers: { "content-type": "text/xml" } })
      )
    })
  )

const scratchStack = Layer.mergeAll(
  Layer.succeed(Stage, "test"),
  Layer.succeed(Stack, { name: "role-delete", stage: "test", resources: {}, bindings: {}, actions: {} }),
  Layer.succeed(
    AWSEnvironment,
    Effect.succeed({
      accountId: "111111111111",
      region,
      credentials: Effect.succeed({
        accessKeyId: Redacted.make("test"),
        secretAccessKey: Redacted.make("test"),
        sessionToken: undefined,
        region
      })
    })
  )
)

const roleProviderOverFakeIam = (module: RoleModule, calls: Array<string>) =>
  module
    .RoleProvider()
    .pipe(
      Layer.provideMerge(
        Layer.mergeAll(
          Layer.succeed(HttpClient.HttpClient, fakeIamHttpClient(calls)),
          AwsCredentials.mock,
          scratchStack
        )
      )
    )

describe.each(roleCopies)("the %s copy of the patched IAM Role provider", (_copy, module) => {
  const calls: Array<string> = []
  it.layer(roleProviderOverFakeIam(module, calls))((it) => {
    it.effect("deletes a role and leaves its permissions boundary for DeleteRole to remove", () =>
      Effect.gen(function* () {
        const role = yield* ProviderModule.Provider<AwsIam.Role>(module.Role.Type)
        yield* role.delete({ id: "RunnerRole", instanceId: "i", output: { roleName } } as never)
        expect(calls).toEqual(["ListRolePolicies", "ListAttachedRolePolicies", "DeleteRole", "GetRole"])
      })
    )
  })
})
