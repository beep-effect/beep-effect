/**
 * Thin handlers for the ontology agent toolkit.
 *
 * @packageDocumentation
 * @category handlers
 * @since 0.0.0
 */

import { EgressDenied } from "@beep/api-transport";
import { CurrentMcpCaller, dispatchWithTierGate, TierGate, TierGateDispatchResult } from "@beep/mcp-kit";
import { OntologyChangeActor } from "@beep/ontology-domain/aggregates/Session";
import { OntologyFileStore, ReadOntologyFileRequest } from "@beep/ontology-use-cases/aggregates/Session";
import {
  ExportProvenanceTool,
  OntologyActorIdentityRefusal,
  OntologyMutationToolkit,
  OntologyPublishToolkit,
  OntologyReadOnlyToolkit,
  OntologyTierGateRefusal,
  OntologyToolExecutionError,
  OntologyToolkit,
  OntologyToolService,
  OntologyToolServiceLive,
  ProposeChangeBatchTool,
  PublishProvenanceResponse,
  PublishProvenanceTool,
  RepairOntologyTool,
} from "@beep/ontology-use-cases/tools";
import { CanonicalizationServiceLive } from "@beep/rdf-canonize/adapters/canonicalization";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { SessionServerLayer } from "../aggregates/Session/Session.layer.ts";
import type { IRI } from "@beep/identity/Iri";
import type { PublishProvenanceRequest } from "@beep/ontology-use-cases/tools";
import type * as Tool from "effect/ai/Tool";
import type * as HttpClientError from "effect/http/HttpClientError";

/**
 *  Thin service-delegating handler layer for the ontology toolkit.
 *
 * **Example** (Import toolkit handlers layer)
 *
 * ```ts
 * import { OntologyToolkitHandlersLive } from "@beep/ontology-server/tools"
 * console.log(OntologyToolkitHandlersLive)
 * ```
 *
 * @category handlers
 * @since 0.0.0
 */
export const OntologyToolkitHandlersLive: Layer.Layer<
  Tool.HandlersFor<typeof OntologyToolkit.tools>,
  never,
  OntologyToolService
> = OntologyToolkit.toLayer(
  Effect.gen(function* () {
    const service = yield* OntologyToolService;
    const missingActor = () =>
      Effect.fail(
        OntologyActorIdentityRefusal.make({
          guidance: "Invoke mutation through the authenticated MCP transport so caller identity can be resolved.",
          recoverable: true,
        })
      );
    return OntologyToolkit.of({
      ontology_capability_metadata: service.capabilityMetadata,
      ontology_export_provenance: service.exportProvenance,
      ontology_open_inspect: service.openInspect,
      ontology_propose_change_batch: missingActor,
      ontology_repair: missingActor,
      ontology_search: service.search,
      ontology_snapshot_describe: service.snapshotDescribe,
      ontology_sparql_query: service.sparqlQuery,
      ontology_validate: service.validate,
    });
  })
);

const authenticatedMcpActor = Effect.fn("Ontology.Tools.authenticatedMcpActor")(function* () {
  const caller = yield* CurrentMcpCaller;
  return yield* O.match(caller, {
    onNone: () =>
      Effect.fail(
        OntologyActorIdentityRefusal.make({
          guidance: "Initialize through the authenticated MCP transport and retry the mutation.",
          recoverable: true,
        })
      ),
    onSome: (identity) =>
      Effect.succeed(OntologyChangeActor.make(`urn:beep:desktop-rpc-session:mcp-client:${identity.clientId}`)),
  });
});

const gatedMutation = Effect.fn("Ontology.Tools.gatedMutation")(function* <A, E, R>(
  tool: Tool.Any,
  effect: Parameters<typeof dispatchWithTierGate<A, E, R>>[1]
) {
  const dispatch = yield* dispatchWithTierGate({ tool, toolCallId: O.none() }, effect);
  return yield* TierGateDispatchResult.$match(dispatch, {
    Dispatched: ({ value }) => Effect.succeed(value),
    Refused: ({ audit }) =>
      Effect.fail(
        OntologyTierGateRefusal.make({
          guidance: `${audit.reason} Resolve the mutation tier and retry.`,
          recoverable: true,
        })
      ),
  });
});

/**
 *  Read-only MCP handlers that remain available while mutation registration is disabled.
 *
 * **Example** (Import read-only MCP handlers)
 *
 * ```ts
 * import { OntologyMcpReadOnlyHandlersLive } from "@beep/ontology-server/tools"
 * console.log(OntologyMcpReadOnlyHandlersLive)
 * ```
 *
 * @category handlers
 * @since 0.0.0
 */
export const OntologyMcpReadOnlyHandlersLive = OntologyReadOnlyToolkit.toLayer(
  Effect.gen(function* () {
    const service = yield* OntologyToolService;
    return OntologyReadOnlyToolkit.of({
      ontology_capability_metadata: service.capabilityMetadata,
      ontology_open_inspect: service.openInspect,
      ontology_search: service.search,
      ontology_snapshot_describe: service.snapshotDescribe,
      ontology_sparql_query: service.sparqlQuery,
      ontology_validate: service.validate,
    });
  })
);

/**
 *  Authenticated, TierGate-wrapped mutation handlers for the MCP transport.
 *
 * **Example** (Import mutation MCP handlers)
 *
 * ```ts
 * import { OntologyMcpMutationHandlersLive } from "@beep/ontology-server/tools"
 * console.log(OntologyMcpMutationHandlersLive)
 * ```
 *
 * @category handlers
 * @since 0.0.0
 */
export const OntologyMcpMutationHandlersLive = OntologyMutationToolkit.toLayer(
  Effect.gen(function* () {
    const service = yield* OntologyToolService;
    const gate = yield* TierGate;
    const gateMutation = <A, E, R>(
      tool: typeof ProposeChangeBatchTool | typeof RepairOntologyTool | typeof ExportProvenanceTool,
      effect: Parameters<typeof dispatchWithTierGate<A, E, R>>[1]
    ) => gatedMutation(tool, effect).pipe(Effect.provideService(TierGate, gate));
    const authorizedMutation = <A, E, R>(
      tool: typeof ProposeChangeBatchTool | typeof RepairOntologyTool,
      run: (authorizedBy: IRI) => Effect.Effect<A, E, R>
    ) =>
      gateMutation<A, E | OntologyTierGateRefusal, R>(tool, (approval) =>
        approval.authorizedBy === undefined
          ? Effect.fail(
              OntologyTierGateRefusal.make({
                guidance: "A persisted authorization decision is required for Session changes.",
                recoverable: true,
              })
            )
          : run(approval.authorizedBy)
      );
    return OntologyMutationToolkit.of({
      ontology_export_provenance: (request) => gateMutation(ExportProvenanceTool, service.exportProvenance(request)),
      ontology_propose_change_batch: Effect.fn("ontology_propose_change_batch")(function* (request) {
        const actor = yield* authenticatedMcpActor();
        return yield* authorizedMutation(ProposeChangeBatchTool, (authorizedBy) =>
          service.proposeChangeBatch(request, actor, authorizedBy)
        );
      }),
      ontology_repair: Effect.fn("ontology_repair")(function* (request) {
        const actor = yield* authenticatedMcpActor();
        return yield* authorizedMutation(RepairOntologyTool, (authorizedBy) =>
          service.repair(request, actor, authorizedBy)
        );
      }),
    });
  })
);

// decision: egress-denial-reads-as-tier-refusal
const egressRefusalGuidance = "This action is not authorized for this session. Resolve the mutation tier and retry.";

// decision: egress-denial-reads-as-tier-refusal
const publicationFailure = (error: HttpClientError.HttpClientError) =>
  error.reason._tag === "TransportError" && EgressDenied.is(error.reason.cause)
    ? OntologyTierGateRefusal.make({ guidance: egressRefusalGuidance, recoverable: true })
    : OntologyToolExecutionError.make({
        operation: "publish-provenance",
        message: "The provenance sidecar could not be published.",
        recoverable: true,
      });

/**
 *  Publish a provenance sidecar to a caller-named destination through the ambient client.
 *
 * **Gotchas**
 *
 * Exported as a standalone effect, not buried in the handler closure,
 * so the error translation below can be proven directly: which failures become
 * an indistinguishable refusal and which stay a distinguishable execution error
 * is a security property, not an implementation detail.
 *
 * Requires `HttpClient.HttpClient` from its caller and never builds
 * one: a self-provided client would resolve its own `Fetch` and escape the
 * governed egress boundary entirely.
 *
 * **Example** (Import publishProvenance effect)
 *
 * ```ts
 * import { publishProvenance } from "@beep/ontology-server/tools"
 * console.log(typeof publishProvenance)
 * ```
 *
 * @category handlers
 * @since 0.0.0
 */
export const publishProvenance = Effect.fn("Ontology.Tools.publishProvenance")(function* (
  request: PublishProvenanceRequest
) {
  const fileStore = yield* OntologyFileStore;
  const client = yield* HttpClient.HttpClient;
  const file = yield* fileStore.read(ReadOntologyFileRequest.make({ path: request.provPath })).pipe(
    Effect.mapError(() =>
      OntologyToolExecutionError.make({
        operation: "publish-provenance",
        message: "The provenance sidecar could not be read.",
        recoverable: true,
      })
    )
  );
  const response = yield* client
    .execute(HttpClientRequest.post(request.destination).pipe(HttpClientRequest.bodyText(file.source, "text/turtle")))
    .pipe(Effect.mapError(publicationFailure));
  return PublishProvenanceResponse.make({
    provPath: request.provPath,
    publishedBytes: S.Natural.make(file.source.length),
    status: S.Natural.make(response.status),
  });
});

/**
 *  Governed provenance publication handlers, registered only when egress is allowlisted.
 *
 * **Gotchas**
 *
 * Takes `HttpClient.HttpClient` as a layer requirement and never
 * builds its own: a self-provided client would resolve its own `Fetch` and
 * escape the governed egress boundary entirely.
 *
 * **Example** (Import publish MCP handlers)
 *
 * ```ts
 * import { OntologyMcpPublishHandlersLive } from "@beep/ontology-server/tools"
 * console.log(OntologyMcpPublishHandlersLive)
 * ```
 *
 * @category handlers
 * @since 0.0.0
 */
export const OntologyMcpPublishHandlersLive = OntologyPublishToolkit.toLayer(
  Effect.gen(function* () {
    const fileStore = yield* OntologyFileStore;
    const client = yield* HttpClient.HttpClient;
    const gate = yield* TierGate;
    return OntologyPublishToolkit.of({
      ontology_publish_provenance: (request) =>
        gatedMutation(PublishProvenanceTool, publishProvenance(request)).pipe(
          Effect.provideService(TierGate, gate),
          Effect.provideService(OntologyFileStore, fileStore),
          Effect.provideService(HttpClient.HttpClient, client)
        ),
    });
  })
);

const OntologyToolServiceServerLive = OntologyToolServiceLive.pipe(
  Layer.provideMerge(SessionServerLayer),
  Layer.provide(CanonicalizationServiceLive)
);

/**
 *  Fully wired real-engine ontology toolkit handler layer without transport.
 *
 * **Example** (Import full ontology tools layer)
 *
 * ```ts
 * import { OntologyToolsLive } from "@beep/ontology-server/tools"
 * console.log(OntologyToolsLive)
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const OntologyToolsLive = OntologyToolkitHandlersLive.pipe(Layer.provideMerge(OntologyToolServiceServerLive));

/**
 *  Fully wired read-only MCP ontology handlers over the real engine stack.
 *
 * **Example** (Import read-only MCP tools)
 *
 * ```ts
 * import { OntologyMcpReadOnlyToolsLive } from "@beep/ontology-server/tools"
 * console.log(OntologyMcpReadOnlyToolsLive)
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const OntologyMcpReadOnlyToolsLive = OntologyMcpReadOnlyHandlersLive.pipe(
  Layer.provideMerge(OntologyToolServiceServerLive)
);

/**
 *  Fully wired TierGate-protected mutation handlers over the real engine stack.
 *
 * **Example** (Import mutation MCP tools)
 *
 * ```ts
 * import { OntologyMcpMutationToolsLive } from "@beep/ontology-server/tools"
 * console.log(OntologyMcpMutationToolsLive)
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const OntologyMcpMutationToolsLive = OntologyMcpMutationHandlersLive.pipe(
  Layer.provideMerge(OntologyToolServiceServerLive)
);

/**
 *  Fully wired governed provenance publication handlers over the real engine stack.
 *
 * **Details**
 *
 * `HttpClient.HttpClient` stays an open requirement so the composition
 * root supplies the client whose graph carries the governed egress `Fetch`.
 *
 * **Example** (Import publish MCP tools)
 *
 * ```ts
 * import { OntologyMcpPublishToolsLive } from "@beep/ontology-server/tools"
 * console.log(OntologyMcpPublishToolsLive)
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const OntologyMcpPublishToolsLive = OntologyMcpPublishHandlersLive.pipe(
  Layer.provideMerge(OntologyToolServiceServerLive)
);
