import { CurrentMcpCaller, fromApprovedToolsPolicy, McpCallerIdentity, TierGate, TierGatePolicy } from "@beep/mcp-kit";
import { ChangeOperation } from "@beep/ontology-domain/aggregates/Session";
import { OntologyMcpMutationHandlersLive } from "@beep/ontology-server/tools";
import { OntologyFilePath } from "@beep/ontology-use-cases/aggregates/Session";
import {
  OntologyFingerprint,
  OntologyMutationToolkit,
  OntologyTierGateRefusal,
  OntologyToolService,
  ProposeChangeBatchRequest,
} from "@beep/ontology-use-cases/tools";
import { makeLiteral, makeNamedNode, makeQuad } from "@beep/rdf/Rdf";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

const unexpected = Effect.fn("OntologyMutationAuthority.unexpected")(() =>
  Effect.die("Session mutation must not run without a persisted decision")
);
const service = Layer.succeed(
  OntologyToolService,
  OntologyToolService.of({
    capabilityMetadata: unexpected,
    exportProvenance: unexpected,
    openInspect: unexpected,
    proposeChangeBatch: unexpected,
    repair: unexpected,
    search: unexpected,
    snapshotDescribe: unexpected,
    sparqlQuery: unexpected,
    validate: unexpected,
  })
);
const handlers = OntologyMcpMutationHandlersLive.pipe(
  Layer.provide(service),
  Layer.provide(
    Layer.succeed(
      TierGate,
      fromApprovedToolsPolicy(
        TierGatePolicy.make({
          approvedTools: ["ontology_propose_change_batch", "ontology_repair"],
        })
      )
    )
  )
);
const caller = McpCallerIdentity.make({ clientId: S.Natural.make(1) });
const common = {
  path: OntologyFilePath.make("ontology.ttl"),
  expectedFingerprint: OntologyFingerprint.make(Str.repeat(64)("0")),
};

describe("governed Session attribution", () => {
  it.layer(handlers, { timeout: "30 seconds" })((it) => {
    it.effect(
      "refuses proposal and repair when an approving gate has no persisted decision link",
      Effect.fnUntraced(function* () {
        const toolkit = yield* OntologyMutationToolkit;
        const proposalArguments = yield* S.encodeEffect(ProposeChangeBatchRequest)(
          ProposeChangeBatchRequest.make({
            ...common,
            operations: [
              ChangeOperation.make({
                kind: "addQuad",
                partition: "asserted",
                quad: makeQuad(
                  makeNamedNode("urn:beep:test:s"),
                  makeNamedNode("urn:beep:test:p"),
                  makeLiteral("value")
                ),
              }),
            ],
          })
        );
        const proposal = yield* toolkit
          .handle("ontology_propose_change_batch", proposalArguments)
          .pipe(
            Stream.unwrap,
            Stream.run(Sink.last()),
            Effect.flatMap(Effect.fromOption),
            Effect.provideService(CurrentMcpCaller, O.some(caller))
          );
        expect(proposal.isFailure).toBe(true);
        expect(S.is(OntologyTierGateRefusal)(proposal.result)).toBe(true);
        const repair = yield* toolkit
          .handle("ontology_repair", {
            ...common,
            proposalId: "proposal-1",
          })
          .pipe(
            Stream.unwrap,
            Stream.run(Sink.last()),
            Effect.flatMap(Effect.fromOption),
            Effect.provideService(CurrentMcpCaller, O.some(caller))
          );
        expect(repair.isFailure).toBe(true);
        expect(S.is(OntologyTierGateRefusal)(repair.result)).toBe(true);
      })
    );
  });
});
