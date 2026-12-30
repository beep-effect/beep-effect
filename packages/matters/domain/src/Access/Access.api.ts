import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import * as Domain from "@alchemy.run/domain"

import { Authorize } from "./Authorize.query.ts"
import type { WallPolicy } from "./MatterWall.rules.ts"
import { matterWall } from "./MatterWall.rules.ts"
import { Matters } from "./Matters.model.ts"

class AccessApi extends Domain.Api("AccessApi", {
  model: Matters,
  commands: [],
  queries: ["Authorize"],
  streams: [],
  views: []
}) {}

/** Bind single-key reads and bulk scope selection to the same staffing snapshot.
 * @category services
 */
export const openMatterWall = Effect.fn("Matters.openMatterWall")(function* (policy: WallPolicy) {
  const wall = matterWall(policy)
  const live = Authorize.toLayer(
    Effect.succeed(({ principal, target }) => Effect.succeed(wall.authorize(principal, target)))
  )
  const model = yield* Layer.build(Matters.layer(live).pipe(Layer.provide(Domain.InMemory)))
  const client = yield* Effect.provide(AccessApi.clientInProcess, model)
  return { authorize: client.Authorize, staffedOn: wall.staffedOn }
})
