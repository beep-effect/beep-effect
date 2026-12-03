/**
 * Node SDK observability layer construction for server runtimes.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $ObservabilityId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as NodeSdk from "@effect/opentelemetry/NodeSdk";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-proto";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-proto";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import { BatchLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { dual } from "effect/Function";
import * as Layer from "effect/Layer";
import * as P from "effect/Predicate";
import * as S from "effect/Schema";
import { layerMinimumLogLevel } from "../Logging.ts";
import { ServerObservabilityConfig, toOtlpResource } from "./Config.ts";
import type * as OtelResource from "@effect/opentelemetry/Resource";
import type { LogRecordProcessor } from "@opentelemetry/sdk-logs";
import type { MetricReader } from "@opentelemetry/sdk-metrics";
import type { SpanProcessor } from "@opentelemetry/sdk-trace";

const $I = $ObservabilityId.create("server/NodeSdk");
const isOTelLogRecordProcessor = (value: unknown): value is LogRecordProcessor => P.isUnknown(value);
const isOTelMetricReader = (value: unknown): value is MetricReader => P.isUnknown(value);
const isOTelSpanProcessor = (value: unknown): value is SpanProcessor => P.isUnknown(value);

const OTelLogRecordProcessor = S.declare<LogRecordProcessor>(
  isOTelLogRecordProcessor,
  $I.annote("OTelLogRecordProcessor", {
    description: "OpenTelemetry log record processor supplied by a Node SDK caller.",
    expected: "LogRecordProcessor",
  })
);

const OTelMetricReader = S.declare<MetricReader>(
  isOTelMetricReader,
  $I.annote("OTelMetricReader", {
    description: "OpenTelemetry metric reader supplied by a Node SDK caller.",
    expected: "MetricReader",
  })
);

const OTelSpanProcessor = S.declare<SpanProcessor>(
  isOTelSpanProcessor,
  $I.annote("OTelSpanProcessor", {
    description: "OpenTelemetry span processor supplied by a Node SDK caller.",
    expected: "SpanProcessor",
  })
);

const NodeSdkLogRecordProcessorOption = S.Union([OTelLogRecordProcessor, S.Array(OTelLogRecordProcessor)]).pipe(
  $I.annoteSchema("NodeSdkLogRecordProcessorOption", {
    description: "One or more OpenTelemetry log record processors for the shared Node SDK layer.",
  })
);

const NodeSdkMetricReaderOption = S.Union([OTelMetricReader, S.Array(OTelMetricReader)]).pipe(
  $I.annoteSchema("NodeSdkMetricReaderOption", {
    description: "One or more OpenTelemetry metric readers for the shared Node SDK layer.",
  })
);

const NodeSdkSpanProcessorOption = S.Union([OTelSpanProcessor, S.Array(OTelSpanProcessor)]).pipe(
  $I.annoteSchema("NodeSdkSpanProcessorOption", {
    description: "One or more OpenTelemetry span processors for the shared Node SDK layer.",
  })
);

const NodeSdkMetricTemporality = LiteralKit(["cumulative", "delta"]).pipe(
  $I.annoteSchema("NodeSdkMetricTemporality", {
    description: "Metric temporality preference accepted by the Effect OpenTelemetry Node SDK.",
  })
);

const nodeSdkServerOptionsLoggerExportIntervalDefault = Duration.seconds(1);
const nodeSdkServerOptionsMetricsExportIntervalDefault = Duration.seconds(10);
const nodeSdkServerOptionsShutdownTimeoutDefault = Duration.seconds(3);
/**
 * **Example** (Make options with merge)
 *
 * ```typescript
 * import { NodeSdkServerOptions } from "@beep/observability/server"
 *
 * const options = NodeSdkServerOptions.make({
 *   loggerMergeWithExisting: true
 * })
 * console.log(options.loggerMergeWithExisting)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class NodeSdkServerOptions extends S.Opaque<NodeSdkServerOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    loggerExportInterval: S.Duration.pipe(
      S.withConstructorDefault(Effect.succeed(nodeSdkServerOptionsLoggerExportIntervalDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(nodeSdkServerOptionsLoggerExportIntervalDefault))
    ),
    loggerMergeWithExisting: S.Boolean.pipe(
      S.withConstructorDefault(Effect.succeed(true)),
      S.withDecodingDefaultTypeKey(Effect.succeed(true))
    ),
    logRecordProcessor: S.optionalKey(NodeSdkLogRecordProcessorOption),
    metricReader: S.optionalKey(NodeSdkMetricReaderOption),
    metricsExportInterval: S.Duration.pipe(
      S.withConstructorDefault(Effect.succeed(nodeSdkServerOptionsMetricsExportIntervalDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(nodeSdkServerOptionsMetricsExportIntervalDefault))
    ),
    metricTemporality: NodeSdkMetricTemporality.pipe(
      S.withConstructorDefault(Effect.succeed(NodeSdkMetricTemporality.Enum.cumulative)),
      S.withDecodingDefaultTypeKey(Effect.succeed(NodeSdkMetricTemporality.Enum.cumulative))
    ),
    shutdownTimeout: S.Duration.pipe(
      S.withConstructorDefault(Effect.succeed(nodeSdkServerOptionsShutdownTimeoutDefault)),
      S.withDecodingDefaultTypeKey(Effect.succeed(nodeSdkServerOptionsShutdownTimeoutDefault))
    ),
    spanProcessor: S.optionalKey(NodeSdkSpanProcessorOption),
  }).pipe(
    $I.annoteSchema("NodeSdkServerOptions", {
      description: "Additional controls for the shared OpenTelemetry Node SDK server layer.",
    })
  )
) {}

/**
 * Constructor input accepted by Node SDK layer builders before schema defaults are resolved.
 *
 * **Example** (Typed input before defaults)
 *
 * ```typescript
 * import { NodeSdkServerOptions } from "@beep/observability/server"
 * import type { NodeSdkServerOptionsInput } from "@beep/observability/server"
 *
 * const input: NodeSdkServerOptionsInput = { loggerMergeWithExisting: false }
 * const options = NodeSdkServerOptions.make(input)
 * console.log(options.loggerMergeWithExisting)
 * // false
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type NodeSdkServerOptionsInput = (typeof NodeSdkServerOptions)["~type.make.in"];

const endpointUrl = (baseUrl: string, path: string): string => new URL(path, `${baseUrl}/`).toString();

/**
 * Convert the shared server observability config into a Node SDK resource shape.
 *
 * **Example** (Config to resource shape)
 *
 * ```typescript
 * import { ServerObservabilityConfig, toNodeSdkResource } from "@beep/observability/server"
 *
 * const config = ServerObservabilityConfig.make({
 *   devtoolsEnabled: false,
 *   devtoolsUrl: "ws://localhost:34437",
 *   environment: "test",
 *   minLogLevel: "Info",
 *   otlpBaseUrl: "http://localhost:4318",
 *   otlpEnabled: false,
 *   otlpResourceAttributes: {},
 *   prometheusPrefix: "beep",
 *   serviceName: "beep",
 *   serviceVersion: "0.0.0"
 * })
 * const resource = toNodeSdkResource(config)
 * console.log(resource.serviceName)
 * ```
 *
 * @category observability
 * @since 0.0.0
 */
export const toNodeSdkResource = (config: ServerObservabilityConfig): NonNullable<NodeSdk.Configuration["resource"]> =>
  toOtlpResource(config);

/**
 * Build a Node SDK configuration with OTLP HTTP defaults for local LGTM.
 *
 * **Example** (OTLP HTTP local defaults)
 *
 * ```typescript
 * import { ServerObservabilityConfig, makeNodeSdkServerConfig } from "@beep/observability/server"
 *
 * const config = ServerObservabilityConfig.make({
 *   devtoolsEnabled: false,
 *   devtoolsUrl: "ws://localhost:34437",
 *   environment: "test",
 *   minLogLevel: "Info",
 *   otlpBaseUrl: "http://localhost:4318",
 *   otlpEnabled: false,
 *   otlpResourceAttributes: {},
 *   prometheusPrefix: "beep",
 *   serviceName: "beep",
 *   serviceVersion: "0.0.0"
 * })
 * const sdkConfig = makeNodeSdkServerConfig(config)
 * console.log(sdkConfig.resource)
 * ```
 *
 * @category observability
 * @since 0.0.0
 */
export const makeNodeSdkServerConfig: {
  (config: ServerObservabilityConfig, options?: NodeSdkServerOptionsInput | undefined): NodeSdk.Configuration;
  (options: NodeSdkServerOptionsInput | undefined): (config: ServerObservabilityConfig) => NodeSdk.Configuration;
} = dual(
  (args) => ServerObservabilityConfig.is(args[0]),
  (config: ServerObservabilityConfig, options?: NodeSdkServerOptionsInput | undefined): NodeSdk.Configuration => {
    const resolvedOptions = NodeSdkServerOptions.make(options ?? {});
    const loggerExportInterval = Duration.toMillis(resolvedOptions.loggerExportInterval);
    const metricsExportInterval = Duration.toMillis(resolvedOptions.metricsExportInterval);

    return {
      resource: toNodeSdkResource(config),
      spanProcessor:
        resolvedOptions.spanProcessor ??
        (config.otlpEnabled
          ? [
              new BatchSpanProcessor({
                exporter: new OTLPTraceExporter({
                  url: endpointUrl(config.otlpBaseUrl, "/v1/traces"),
                }),
              }),
            ]
          : undefined),
      metricReader:
        resolvedOptions.metricReader ??
        (config.otlpEnabled
          ? [
              new PeriodicExportingMetricReader({
                exporter: new OTLPMetricExporter({
                  url: endpointUrl(config.otlpBaseUrl, "/v1/metrics"),
                }),
                exportIntervalMillis: metricsExportInterval,
              }),
            ]
          : undefined),
      logRecordProcessor:
        resolvedOptions.logRecordProcessor ??
        (config.otlpEnabled
          ? [
              new BatchLogRecordProcessor({
                exporter: new OTLPLogExporter({
                  url: endpointUrl(config.otlpBaseUrl, "/v1/logs"),
                }),
                scheduledDelayMillis: loggerExportInterval,
              }),
            ]
          : undefined),
      loggerMergeWithExisting: resolvedOptions.loggerMergeWithExisting,
      metricTemporality: resolvedOptions.metricTemporality,
      shutdownTimeout: resolvedOptions.shutdownTimeout,
    };
  }
);

/**
 * Build a Node SDK configuration that exports traces only.
 *
 * **Example** (Traces-only SDK config)
 *
 * ```typescript
 * import { ServerObservabilityConfig, makeNodeSdkServerTraceConfig } from "@beep/observability/server"
 *
 * const config = ServerObservabilityConfig.make({
 *   devtoolsEnabled: false,
 *   devtoolsUrl: "ws://localhost:34437",
 *   environment: "test",
 *   minLogLevel: "Info",
 *   otlpBaseUrl: "http://localhost:4318",
 *   otlpEnabled: false,
 *   otlpResourceAttributes: {},
 *   prometheusPrefix: "beep",
 *   serviceName: "beep",
 *   serviceVersion: "0.0.0"
 * })
 * const sdkConfig = makeNodeSdkServerTraceConfig(config)
 * console.log(sdkConfig.resource)
 * ```
 *
 * @category observability
 * @since 0.0.0
 */
export const makeNodeSdkServerTraceConfig: {
  (config: ServerObservabilityConfig, options?: NodeSdkServerOptionsInput | undefined): NodeSdk.Configuration;
  (options: NodeSdkServerOptionsInput | undefined): (config: ServerObservabilityConfig) => NodeSdk.Configuration;
} = dual(
  (args) => ServerObservabilityConfig.is(args[0]),
  (config: ServerObservabilityConfig, options?: NodeSdkServerOptionsInput | undefined): NodeSdk.Configuration =>
    makeNodeSdkServerConfig(config, {
      ...options,
      logRecordProcessor: options?.logRecordProcessor ?? [],
      metricReader: options?.metricReader ?? [],
    })
);

type NodeSdkServerLayer = {
  (
    config: ServerObservabilityConfig,
    options?: NodeSdkServerOptionsInput | undefined
  ): Layer.Layer<OtelResource.Resource>;
  (
    options: NodeSdkServerOptionsInput | undefined
  ): (config: ServerObservabilityConfig) => Layer.Layer<OtelResource.Resource>;
};

const makeNodeSdkLayer = (
  config: ServerObservabilityConfig,
  makeConfig: () => NodeSdk.Configuration
): Layer.Layer<OtelResource.Resource> =>
  Layer.merge(NodeSdk.layer(makeConfig), layerMinimumLogLevel(config.minLogLevel));

/**
 * Build a shared Node SDK layer for server runtimes.
 *
 * **Example** (Shared server SDK layer)
 *
 * ```typescript
 * import { ServerObservabilityConfig, layerNodeSdkServer } from "@beep/observability/server"
 *
 * const config = ServerObservabilityConfig.make({
 *   devtoolsEnabled: false,
 *   devtoolsUrl: "ws://localhost:34437",
 *   environment: "test",
 *   minLogLevel: "Info",
 *   otlpBaseUrl: "http://localhost:4318",
 *   otlpEnabled: false,
 *   otlpResourceAttributes: {},
 *   prometheusPrefix: "beep",
 *   serviceName: "beep",
 *   serviceVersion: "0.0.0"
 * })
 * const NodeSdkLive = layerNodeSdkServer(config)
 * console.log(NodeSdkLive)
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const layerNodeSdkServer: NodeSdkServerLayer = dual(
  (args) => ServerObservabilityConfig.is(args[0]),
  (
    config: ServerObservabilityConfig,
    options?: NodeSdkServerOptionsInput | undefined
  ): Layer.Layer<OtelResource.Resource> => makeNodeSdkLayer(config, () => makeNodeSdkServerConfig(config, options))
);

/**
 * Build a shared trace-only Node SDK layer for server runtimes.
 *
 * **Example** (Trace-only server layer)
 *
 * ```typescript
 * import { ServerObservabilityConfig, layerNodeSdkServerTraces } from "@beep/observability/server"
 *
 * const config = ServerObservabilityConfig.make({
 *   devtoolsEnabled: false,
 *   devtoolsUrl: "ws://localhost:34437",
 *   environment: "test",
 *   minLogLevel: "Info",
 *   otlpBaseUrl: "http://localhost:4318",
 *   otlpEnabled: false,
 *   otlpResourceAttributes: {},
 *   prometheusPrefix: "beep",
 *   serviceName: "beep",
 *   serviceVersion: "0.0.0"
 * })
 * const NodeSdkLive = layerNodeSdkServerTraces(config)
 * console.log(NodeSdkLive)
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const layerNodeSdkServerTraces: NodeSdkServerLayer = dual(
  (args) => ServerObservabilityConfig.is(args[0]),
  (
    config: ServerObservabilityConfig,
    options?: NodeSdkServerOptionsInput | undefined
  ): Layer.Layer<OtelResource.Resource> => makeNodeSdkLayer(config, () => makeNodeSdkServerTraceConfig(config, options))
);
