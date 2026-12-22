# XState and @xstate/effect statecharts

## Purpose

How statecharts are written, tested, inspected, and visualised in this repo. The reference
implementation is document intake in `apps/professional-desktop/src/intake`; the shared wiring is
the `@beep/xstate` driver in `packages/drivers/xstate`.

## Versions

| Package | Pin | Note |
| --- | --- | --- |
| `xstate` | `6.0.0-beta.1` | v6 beta (core API stable): inline transition functions, `schemas`, state contracts. `snapshotSchema(machine)` / `eventSchema(machine)` are standalone functions. |
| `@xstate/effect` | `1.0.0-beta.0` | Peers `effect ^4.0.0` and `xstate ^6.0.0-beta.0`. npm `latest` still points at an alpha, so pin the beta explicitly. |
| `@xstate/test` | `2.0.0-beta.0` | Model-based testing. Declares Vitest 3 or 4 as an optional peer. |
| `@statelyai/sdk` | `0.46.0` | Inspector client. `@statelyai/inspect` peers xstate v5 and is not used. |
| `statelyai` | `0.21.2` | CLI, root dev dependency. |

All five are catalog entries in the root `package.json`. Keep this table in sync when updating the catalog.

## File roles

| File | Role |
| --- | --- |
| `*.models.ts` | Schemas first: input, context, per-state context, state input, events, emitted events. |
| `*.machine.ts` | One `setupEffect(...).createMachine(...)` per file, plus pure snapshot projections. |
| `*.atoms.ts` | `createActorAtoms(runtime, machine, { input })` and the UI-facing surface atom. |
| `*.inspection.ts` | Opt-in inspector attachment for one actor. |

A machine file must import something from `"xstate"` (a type import is enough). The Stately CLI
only recognises `setupEffect(...).createMachine` in files that do.

## The reference statechart

`documentIntakeMachine` is a parallel machine with two regions. `intakeBatchMachine` is spawned
once per drop, so overlapping drops each get their own actor.

```mermaid
stateDiagram-v2
  state intake {
    state vault {
      [*] --> watching
      state watching {
        [*] --> loading
        loading --> unconfigured: VAULT_CONFIG_RESOLVED (no root)
        loading --> configured: VAULT_CONFIG_RESOLVED (root)
        unconfigured --> configured: VAULT_CONFIG_RESOLVED (root)
        configured --> unconfigured: VAULT_CONFIG_RESOLVED (no root)
        state unconfigured {
          state "idle" as onboardingIdle
          [*] --> onboardingIdle
          onboardingIdle --> picker: CHOOSE_VAULT
          picker --> awaitingConfig: saved
          picker --> failed: failed
          picker --> manual: manual
          picker --> onboardingIdle: cancelled
          manual --> awaitingConfig: saved
          manual --> onboardingIdle: cancelled
          failed --> picker: CHOOSE_VAULT
        }
        state configured {
          state "idle" as intakeIdle
          [*] --> intakeIdle
          intakeIdle --> dragging: DRAG_ENTER
          dragging --> intakeIdle: DRAG_LEAVE / DROP
        }
      }
      watching --> loadFailed: feed error
      loadFailed --> watching: after configRetry / RETRY_CONFIG
    }
    --
    state batches {
      state "idle" as batchesIdle
      [*] --> batchesIdle
      batchesIdle --> busy: BATCH_REQUESTED
      busy --> batchesIdle: BATCH_SETTLED (last batch)
    }
  }
```

`picker` and `manual` are compound states with final children; their `output` decides the parent
transition. `picker` starts in a `choice` state that routes to the Tauri dialog or the sidecar RPC.

Features in use, by location:

| Feature | Where |
| --- | --- |
| Parallel regions, compound states, `choice`, final states with `output` | `DocumentIntake.machine.ts` |
| State contracts (`setup({ states })`), per-state context, state input | both machines |
| `fromEffectStream` + `onSnapshot` (reactive feed) | `vaultConfigFeed` |
| `fromEffect` tasks with schema-typed input | pickers, `persistVaultRoot`, `readFile`, `submitFile` |
| Named guards, named delay with backoff, `after` | `hasVaultRoot`, `configRetry`, `loadFailed` |
| Internal events and `enq.raise` | `VAULT_CONFIG_RESOLVED`, `BATCH_REQUESTED` |
| `enq.spawn`, `enq.listen`, `enq.subscribeTo` | `batches` region |
| Emitted events | `vault.outcome`, `batch.settled`, `file.result` |
| Effect actions | `logIntakeCause` |
| `createActorAtoms` | `Intake.atoms.ts` |

## Tests

```bash
cd apps/professional-desktop && bun run test
```

- `intake-machine.test.ts`: the actor under `createEffectActor`, with `TestClock` for the retry
  backoff. Emitted events are asserted through a queue because listeners run after the snapshot
  that produced them.
- `intake-batch.test.ts`: the batch machine alone.
- `intake-model.test.ts`: `@xstate/test`. Shortest paths and random sequences check invariants on
  the pure model; a third run drives the Effect-hosted actor through `effectActorSut` and asserts
  it agrees with the pure model.
- `intake-atoms.test.ts`: the surface atom through an `AtomRegistry`.

`@beep/xstate/test` supplies `arbitraryFromSchema`, `eventsFromSchemas`, and `effectActorSut`.

Suites that share a process global (the Tauri `invoke` mock, `import.meta.env`, spies) need
`describe(name, { concurrent: false }, ...)`: the repo runs test cases concurrently.

Two gate notes for new statechart tests:

- `vi.mock` and `vi.hoisted` only work with `import { vi } from "vitest"`; the `@effect/vitest`
  re-export fails with "problems in resolving the mocks API". The `lint:effect-vitest` gate accepts a
  `vi`-only `vitest` import that the file uses for `vi.mock` or `vi.hoisted`; take every other `vi`
  use (`vi.fn`, `vi.stubGlobal`, ...) from `@effect/vitest`, or EV011 reports the import.
- A test that advances `TestClock` must own its clock: run it outside a shared `it.layer` block and
  provide the services it needs per test (`Reactivity.make` + `Effect.provideService`), as
  `startIntakeIsolated` does in the intake test harness.

## Inspector

In the desktop app, opt in per dev session:

```bash
cd apps/professional-desktop && VITE_STATELY_INSPECT=1 bun run dev
```

The intake actor then streams to the Stately inspector and logs the inspector URL. It is off in
production builds and when the variable is unset.

Outside the browser, `StatelyInspector.layer` reads `STATELY_INSPECT`, `STATELY_INSPECT_LAUNCH`
(`none` or `browser`), `STATELY_INSPECT_URL`, and `STATELY_INSPECT_NAME`; `inspectActor(actor)`
attaches an actor for the lifetime of the current scope.

Two things to know before enabling it:

- The desktop attaches the actor at once and then waits for `inspector.ready`, so transitions
  made while the relay registration is pending still reach the timeline. When the relay rejects
  this producer's registration, the attachment is released, the rejection is logged redacted and
  no URL is reported, so an "attached" log line always means a working session.
- The inspector forwards snapshot status/value and event type only to the relay,
  which is the hosted Stately relay unless you name another:
  `VITE_STATELY_INSPECT_URL` in the desktop app or `STATELY_INSPECT_URL` outside
  the browser. Event payloads, including invoked actor outputs that may contain
  document bytes, are omitted. State names and machine configuration can still
  reveal workflow metadata. Point the variable at a local relay when that
  metadata must stay on the machine; an invalid URL keeps inspection off and
  logs a warning instead of falling back to the hosted relay.

## CLI

```bash
bunx statelyai scan
```

```bash
bunx statelyai open apps/professional-desktop/src/intake/DocumentIntake.machine.ts
```

`scan` and `status` need no account. `statelyai.json` at the repo root sets the discovery globs
(`packages/**/src/**/*.machine.ts` and `apps/**/src/**/*.machine.ts`) and
`defaultXStateVersion: 6`. `open` starts a local visual editor;
`push`, `pull`, and Studio links need `statelyai login`. `toMachineJsonText(machine)` from
`@beep/xstate` produces the same serialised definition in code.

## MCP

The hosted Stately server is opt-in. It needs a personal Stately sign-in on each host, so a shared
`.mcp.json` entry shows up as "needs a sign-in" for everyone who does not use it. To use it in your
own sessions, add it at local scope, then sign in with `/mcp`:

```bash
claude mcp add --transport http --scope local stately https://mcp.stately.ai/mcp
```

## Alpha behaviours to know

These were found while building the reference machine. Re-check them on each alpha bump.

1. `@xstate/effect` 1.0.0-alpha.10 needs no patch. Alpha.9 needed a declaration-only patch that
   replaced the private `effectActionBrand` unique-symbol key with the string key
   `"~xstate/effect/action"`; alpha.10 ships that public key, so the patch was retired with the
   2026-10-31 bump. Two alpha.10 behaviour changes matter to callers: a failed actor now rejects
   with an `EffectFailure` error whose `message` is `Cause.pretty(cause)` (rendered as
   `<identifier>: <message>`) and whose `cause` holds the full `Cause`; read the domain error
   through `Cause.squash(failure.cause)` (the desktop `failureMessageOr` helper does this). And
   the hosted actor now rejects externally sent events that the machine declares in
   `internalEvents` as `EventRejectedError` (`internalEvent`); drive it with public events only.
2. `@xstate/test/effect-schema` calls `Schema.toArbitrary`, which Effect 4.0.0 does not have.
   Use `eventsFromSchemas` from `@beep/xstate/test`, built on `effect/Arbitrary`.
3. An event that crosses an actor boundary cannot be an internal event. That covers events from
   `fromEffectEventStream` and events mapped by `enq.listen` or `enq.subscribeTo`: they are dropped
   as `internalEvent` dead letters. Raise the internal event from the parent (`onSnapshot` +
   `enq.raise`), or declare the relayed event in `schemas.events`.
4. In the pinned beta, `EffectActor.send` checks internal events at runtime. For an active
   state-machine actor, the delivery guard emits an `internalEvent` dead letter for an external
   send of an internal event and returns before adding it to the mailbox. The `void`-returning
   call reports rejection through the actor system.
5. With nested state contracts, transition targets must be declared siblings or descendants. `#id`
   targets are not expressible, so shape the chart with compound states and final-state outputs.
6. `@xstate/test` rejects a machine that declares `schemas.emitted` at the type level. Assign it to
   `AnyStateMachine` first.
7. `testPaths` synthesises an invoked actor's done event without its output. Stop traversal with
   `stopWhen` before states whose `onDone` reads `event.output`, and pass `serializeState` when
   context grows without bound.
8. The SDK's own `inspector.inspect` hook reports duplicate session ids under `@xstate/effect`.
   `StatelyInspector.attach` forwards the v6 inspection events by hand instead.
9. `join(actor)` types its failure as `unknown`. Wait for `snapshot.status === "done"` and read
   `snapshot.output` where the repo's lint forbids an untyped error channel.
10. In alpha.9, Effect actions used an unexported unique-symbol brand, causing TS4023 during
    declaration emit for exported machines with `actions`. The historical declaration-only patch
    replaced that key at both declaration sites. Alpha.10 ships the public key as described in
    item 1, so that retired patch is not a current installation step.
    The declaration guard in
    [DeclarationEmit.test.ts](../../packages/drivers/xstate/test/DeclarationEmit.test.ts) checks an
    exported machine with Effect actions without adding an annotation that hides its inferred type.

## Maintaining the declaration patch

On each `@xstate/effect` update, check whether the unpatched release passes the declaration guard.
If it still fails with TS4023, migrate the patch to the exact new version and update both the
`patchedDependencies` key and path in the root `package.json`. Patch both declaration sites so
Effect service requirements continue to flow from actions into actors. Regenerate `bun.lock` with
`bun install --ignore-scripts`, then confirm the lockfile and patch agree:

```bash
bun install --frozen-lockfile --ignore-scripts
(cd packages/drivers/xstate && bun run beep:test)
bun run beep quality package-verify @beep/xstate
(cd packages/drivers/xstate && bun run beep:check)
```

Remove the old version's patch once active references have migrated. When upstream fixes the
declaration issue, remove the patch and its manifest entry together, regenerate the lockfile, and
keep the declaration guard to catch regressions.

## Adding a machine

1. Write the schemas in `<Name>.models.ts`: input, context, event payload record, emitted events.
2. Write `<Name>.machine.ts` with `setupEffect`. Keep Effects in named actors and actions; keep
   transition functions pure.
3. Export pure projections from snapshot to view model next to the machine.
4. Test the actor with `createEffectActor`, then add a model-based test.
5. Run `bunx statelyai scan` and confirm the machine is listed.
