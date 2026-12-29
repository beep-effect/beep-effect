---
name: effect-first-development
description: >
  Canonical Effect-first development guide for this repo. Trigger on: new features,
  refactors, bug fixes, API boundaries, typed errors, Option usage, schema decoding,
  service wiring, and test authoring.
metadata:
  version: "0.1.0"
  status: active
---

# Implement or review an Effect operation

Read the [Effect standard](../../../docs/standards/effect.md) and
[import rules](../../../docs/standards/effect-imports.md). Find the owning
package and check its decisions before changing a service.

## Trace one call

1. Locate the public caller, the port and the Layer providing it. List the
   inputs, possible absence, expected errors and required services.
2. Check the [module index](references/module-index/README.md) or run
   `bun run beep effect-idioms lookup <need>` before writing a general helper.
   Verify signatures against the installed version.
3. Keep pure work in values, `Option` or `Result`. Lift a result with
   `Effect.fromResult` where the effectful workflow starts. Decode external
   inputs following the [schema workflow](../schema-first-development/SKILL.md).
4. Define the service in consumer terms. Write the adapter and supply it at
   the app boundary. Keep Layer sharing intentional. Use `Effect.fn` for
   reusable operations and a scope for acquired resources.
5. Check [recovery](../../../docs/standards/errors.md), timeouts, cancellation
   and fan-out limits. Make the safety of every retry explicit. Inspect
   [logs and spans](../../../docs/standards/config-and-logs.md) on failure.
6. Exercise the success and failure paths with [focused tests](../../../docs/standards/testing.md).
   Check that interrupted work releases resources and cannot start a second write.

## Review and upgrades

Use the [reader checklist](references/effect-reader.md) and
[recent changes](references/recent-changes.md) for review. The generated
index and change list are owned by the CLI. After an Effect upgrade use
`bun run beep effect-idioms index --write` and
`bun run beep effect-idioms changes --write --from <unpacked-earlier-release>`.

Check the public examples and the package. Report the commands run and
which paths still need an integration environment.
