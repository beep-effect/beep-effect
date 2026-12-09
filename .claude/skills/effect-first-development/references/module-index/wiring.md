# Effect module index: wiring & runtime (Layer, Context, Scope)

Generated from effect 4.2.1 by `bun run beep effect-idioms index --write`. Do not edit by hand.

| Module | Summary | Repo home |
| --- | --- | --- |
| `@effect/platform-browser` | Platform specific implementations for the browser |  |
| `@effect/platform-bun` | Platform specific implementations for the Bun runtime |  |
| `@effect/platform-node` | Platform specific implementations for the Node.js runtime |  |
| `@effect/platform-node-shared` | Unified interfaces for common platform-specific services |  |
| `effect/Context` | Stores Effect services in typed maps. |  |
| `effect/Effect` | Describes workflows that run only when executed by the Effect runtime. |  |
| `effect/Effectable` | Low-level helpers for making custom values behave like Effects. |  |
| `effect/Layer` | Builds and wires services for Effect applications. |  |
| `effect/LayerMap` | Caches scoped services selected by key and built from layers. |  |
| `effect/LayerRef` | Creates refreshable references to a single layer-built service context. |  |
| `effect/ManagedRuntime` | Runs many effects against services built once from a `Layer`. |  |
| `effect/RcMap` | Shares scoped resources by key and releases them when no one is using them. |  |
| `effect/RcRef` | Reference-counted handles for sharing one scoped resource across many scoped users. |  |
| `effect/References` | The `References` module exposes the built-in `Context.Reference` keys that the Effect runtime consults for execution settings and diagnostic metadata. |  |
| `effect/Runtime` | Helpers for turning an `Effect` program into a host application's main entry point. |  |
| `effect/Scope` | Controls how long resources stay open. |  |
| `effect/ScopedRef` | Stores a current value together with the scope that owns it. |  |
| `effect/ui/Feature` | Features are components a parent refers to by service instead of by value, so the implementation can be swapped with a Layer. |  |
