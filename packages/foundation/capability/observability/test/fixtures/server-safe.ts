import { observeWorkflow } from "@beep/observability";
import {
  HttpApiTelemetryDescriptor,
  httpApiSuccessStatus,
  layerLocalLgtmServer,
  makeHttpApiMetrics,
  observeHttpApiHandler,
  ServerObservabilityConfig,
} from "@beep/observability/server";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as HttpApiSchema from "effect/http-api/HttpApiSchema";
import * as Metric from "effect/Metric";
import * as S from "effect/Schema";

const serverConfig = ServerObservabilityConfig.make({
  serviceName: "beep-server",
  serviceVersion: "0.0.0",
  environment: "test",
  minLogLevel: "Info",
  otlpBaseUrl: "http://localhost:4318",
  otlpEnabled: true,
  otlpResourceAttributes: {},
  devtoolsEnabled: false,
  devtoolsUrl: "ws://localhost:34437",
  prometheusPrefix: "beep",
});

const started = Metric.counter("fixture_started_total");
const httpMetrics = makeHttpApiMetrics("fixture_http_api");
const httpDescriptor = HttpApiTelemetryDescriptor.make({
  apiName: "fixture-api",
  groupName: "fixture-group",
  endpointName: "health",
  method: "GET",
  route: "/health",
  successStatus: httpApiSuccessStatus(S.String.pipe(HttpApiSchema.status(204))),
});

void layerLocalLgtmServer(serverConfig);
void observeWorkflow(
  {
    name: "fixture-workflow",
    started,
  },
  Effect.void
);
void observeHttpApiHandler(Effect.succeed("ok"), { descriptor: httpDescriptor, metrics: httpMetrics });
void Cause.pretty(Cause.fail(new Error("fixture")));
