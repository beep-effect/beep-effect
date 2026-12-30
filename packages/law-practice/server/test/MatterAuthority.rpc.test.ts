import { expect } from "@effect/vitest"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as HashSet from "effect/HashSet"
import * as O from "effect/Option"
import { RpcClientDefect, RpcClientError } from "effect/rpc/RpcClientError"

import { vi } from "vitest"

import { PracticeKgFamilyKey } from "@beep/law-practice-domain/values/MatterScope"
import { EmptyMatterAuthorityConfig } from "@beep/law-practice-server/MatterAuthority"
import { MatterAuthority } from "@beep/law-practice-use-cases/MatterWall"
import type { MatterId } from "@beep/shared-domain/identity/LawPractice"
import { it } from "@beep/test-runner"

import { fixturePrincipal, provideMatterAuthority } from "./MatterWall.fixtures.ts"

const failure = RpcClientError.make({
  reason: RpcClientDefect.make({ message: "Unreadable authorization response", cause: "invalid response" })
})

vi.mock(import("@beep/matters-domain"), (original) =>
  Effect.promise(() => original()).pipe(
    Effect.map((domain) => ({
      ...domain,
      openMatterWall: () =>
        Effect.succeed({ authorize: () => Effect.fail(failure), staffedOn: HashSet.empty<MatterId> })
    })),
    Effect.runPromise
  )
)

it.effect("preserves a failed query as a defect on both paths without returning an access decision", () =>
  Effect.gen(function* () {
    const authority = yield* MatterAuthority
    const family = PracticeKgFamilyKey.make({ client: "acme", family: "F1" })
    const scopeRead = authority.authorize({
      principal: fixturePrincipal,
      scope: "matter:a",
      access: "source-retrieval"
    })
    const familyRead = authority.authorizeFamily({ principal: fixturePrincipal, family, access: "source-retrieval" })
    for (const read of [scopeRead, familyRead]) {
      const exit = yield* Effect.exit(read)
      expect(Exit.hasDies(exit)).toBe(true)
      expect(Cause.squash(O.getOrThrow(Exit.getCause(exit)))).toBe(failure)
    }
  }).pipe(provideMatterAuthority(EmptyMatterAuthorityConfig))
)
