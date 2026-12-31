#!/usr/bin/env bun

/**
 * Process entrypoint of the practice service.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { BunRuntime } from "@effect/platform-bun"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Logger from "effect/Logger"
import * as Runtime from "effect/Runtime"

import { main } from "./Main.ts"

const program = main.pipe(
  Effect.tapCause((cause) =>
    Cause.hasInterruptsOnly(cause) || !Runtime.getErrorReported(Cause.squash(cause))
      ? Effect.void
      : Effect.logError(cause)
  ),
  Effect.provideService(Logger.LogToStderr, true)
)

BunRuntime.runMain(program, { disableErrorReporting: true })
