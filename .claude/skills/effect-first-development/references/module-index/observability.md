# Effect module index: observability

Generated from effect 4.2.1 by `bun run beep effect-idioms index --write`. Do not edit by hand.

| Module | Summary | Repo home |
| --- | --- | --- |
| `@effect/opentelemetry` | OpenTelemetry integration for Effect | `@beep/observability` |
| `effect/Console` | Wraps console operations in Effect. |  |
| `effect/ErrorReporter` | Reports Effect failures to external code. |  |
| `effect/FiberDiagnostics` | Tracks live fibers, their parents and waits, lifecycle events, and defects from fibers that ended without an observed waiter. |  |
| `effect/Inspectable` | Controls how values appear in logs and debugging output. |  |
| `effect/LogLevel` | Log-level types and helpers used by Effect logging. |  |
| `effect/Logger` | Defines loggers and log-event data for Effect programs. |  |
| `effect/Metric` | Records and reads measurements from Effect programs. |  |
| `effect/Supervisor` | Observes the lifecycles of fibers: when each one starts, blocks, unblocks and ends, and what a blocked fiber waits on. |  |
| `effect/Tracer` | Defines the low-level tracing model used by Effect. |  |
| `effect/Version` | The `effect` package version used in telemetry headers, resources, and scopes. |  |
| `effect/ai/Telemetry` | Adds OpenTelemetry GenAI attributes to Effect AI spans. |  |
| `effect/cluster/ClusterMetrics` | Standard metric definitions used by the unstable cluster runtime. |  |
| `effect/devtools/DevTools` | High-level layers for connecting an Effect runtime to the unstable devtools tracer. |  |
| `effect/devtools/DevToolsClient` | Low-level devtools client and tracer wiring over the current `Socket`. |  |
| `effect/devtools/DevToolsSchema` | Defines the experimental wire schema used by the Effect devtools protocol. |  |
| `effect/devtools/DevToolsServer` | Runs the server side of the unstable Effect devtools socket protocol. |  |
| `effect/http/HttpTraceContext` | HTTP propagation helpers for trace context and W3C baggage. |  |
| `effect/observability/Otlp` | Configures OpenTelemetry Protocol (OTLP) HTTP export for Effect telemetry. |  |
| `effect/observability/OtlpExporter` | Shared batch exporter for OTLP/HTTP observability modules. |  |
| `effect/observability/OtlpLogger` | Exports Effect log entries over OTLP/HTTP. |  |
| `effect/observability/OtlpMetrics` | Exports Effect metrics over OTLP/HTTP. |  |
| `effect/observability/OtlpProxy` | Proxies OTLP HTTP exports from browsers through an application's own HTTP server to an OpenTelemetry Collector or vendor endpoint. |  |
| `effect/observability/OtlpResource` | Builds OTLP resource metadata shared by exported telemetry. |  |
| `effect/observability/OtlpSerialization` | Serializes OTLP payloads into HTTP request bodies. |  |
| `effect/observability/OtlpTracer` | Exports Effect tracing spans over OTLP/HTTP. |  |
| `effect/observability/PrometheusMetrics` | Formats Effect metrics for Prometheus. |  |
| `effect/ui/MessageLog` | The message log: a development and test hook the runtime calls once per `update` and at every lifecycle step of every instance. |  |
