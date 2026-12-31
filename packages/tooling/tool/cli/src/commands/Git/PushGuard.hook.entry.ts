#!/usr/bin/env bun
/**
 * Dedicated Bun entrypoint for the push guard's `PreToolUse` hook on Bash;
 * avoids loading the command tree so a Bash call that names `git` and `push`
 * stays cheap.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import { Git } from "@beep/git/Git"

import { pushGuardMain } from "./PushGuard.ts"

BunRuntime.runMain(pushGuardMain.pipe(Effect.provide(Git.layer.pipe(Layer.provideMerge(BunServices.layer)))), {
  disableErrorReporting: true
})
