import { defaultPolicyRevision, ExecutionAuthorityServerConfig } from "@beep/execution-authority-config/server";
import { fixtureAllowedDestination, makeExecutionAuthorityConfigTest } from "@beep/execution-authority-config/test";
import {
  destinationDigestOf,
  ExecutionRunKey,
  operationDigestOf,
  verifyExecutionDecisionChain,
  verifyOutcomeBinding,
} from "@beep/execution-authority-domain/entities/ExecutionRecord";
import { GrantOperation, SinkDestination } from "@beep/execution-authority-domain/values/ExecutionGrant";
import { ExecutionLedgerDrizzle } from "@beep/execution-authority-server/ExecutionLedger";
import { ExecutionLedger } from "@beep/execution-authority-use-cases/ExecutionLedger";
import { IRI } from "@beep/identity/Iri";
import { ChangeOperation, OntologyChangeActor } from "@beep/ontology-domain/aggregates/Session";
import { OntologyFileStoreLayer } from "@beep/ontology-server/aggregates/Session";
import {
  OntologyMutationEvidence,
  ReadOntologyFileRequest,
  readCommittedOntologyEvidence,
} from "@beep/ontology-use-cases/aggregates/Session";
import {
  ExportProvenanceRequest,
  ExportProvenanceTool,
  OntologySparqlQueryRequest,
  OntologySparqlQueryResponse,
  OntologyToolFailure,
  ProposeChangeBatchRequest,
  ProposeChangeBatchResponse,
  ProposeChangeBatchTool,
  PublishProvenanceRequest,
  PublishProvenanceTool,
  RepairOntologyRequest,
  RepairOntologyResponse,
  RepairOntologyTool,
  ValidateOntologyRequest,
  ValidateOntologyResponse,
  ValidateOntologyTool,
} from "@beep/ontology-use-cases/tools";
import { makeDrizzleLayer } from "@beep/postgres";
import { makeLiteral, makeNamedNode, makeQuad } from "@beep/rdf/Rdf";
import { it } from "@beep/test-runner";
import { fcRuns, makePgliteIntegrationGate, makePgliteSqlTestLayer } from "@beep/test-utils";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import { NodeServices } from "@effect/platform-node";
import { describe, expect } from "@effect/vitest";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Random from "effect/Random";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";
import { migrateOnBoot } from "@/runtime/Migrations";
import {
  decodeOntologyFilePath,
  HttpServerFixture,
  makeHttpServerLayer,
  makeMcpClient,
  openThroughMcp,
} from "./support/ontology-mcp-harness.ts";
import type {
  ExecutionDecisionRecord,
  ExecutionOutcomeRecord,
} from "@beep/execution-authority-domain/entities/ExecutionRecord";

const decodeMutationEvidence = S.decodeEffect(S.fromJsonString(OntologyMutationEvidence));
const isOntologySparqlQueryRequest = S.is(OntologySparqlQueryRequest);

const { pgliteIntegrationTimeoutMillis } = makePgliteIntegrationGate();
const workspaceCanary = "EXECUTION_AUTHORITY_WORKSPACE_CANARY_7E3B2D1A";
const publishBodyCanary = "EXECUTION_AUTHORITY_PUBLISH_BODY_CANARY_8F4C3E2B";
const responseBodyCanary = "EXECUTION_AUTHORITY_RESPONSE_BODY_CANARY_9A5D4F3C";
const refusalGuidance = "This action is not authorized for this session. Resolve the mutation tier and retry.";

const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));
const encodeSparqlQueryRequest = S.encodeUnknownEffect(OntologySparqlQueryRequest);
const decodeSparqlQueryResponse = S.decodeUnknownEffect(OntologySparqlQueryResponse);
const encodeExportProvenanceRequest = S.encodeUnknownEffect(ExportProvenanceRequest);
const encodePublishProvenanceRequest = S.encodeUnknownEffect(PublishProvenanceRequest);
const decodeOntologyToolFailureFromText = S.decodeEffect(S.fromJsonString(OntologyToolFailure));
const firstTextContent = (call: {
  readonly content: ReadonlyArray<{ readonly type: string; readonly text?: string }>;
}): string => {
  const [first] = call.content;
  return first?.type === "text" && first.text !== undefined ? first.text : "";
};

const makeInProcessPgliteLayer = () =>
  Layer.fresh(makePgliteSqlTestLayer({ inProcess: { extensions: { btree_gist } }, mode: "in-process" }));

const makeAcceptanceLayer = () =>
  ExecutionLedgerDrizzle.pipe(
    Layer.provideMerge(makeDrizzleLayer()),
    Layer.provideMerge(makeInProcessPgliteLayer()),
    Layer.provideMerge(BunCrypto.layer),
    Layer.merge(NodeServices.layer)
  );

const makeDecisionLinkLayer = (approvedMutation: string) => {
  const server = Layer.unwrap(
    Effect.gen(function* () {
      yield* migrateOnBoot;
      const ledger = yield* ExecutionLedger;
      return makeHttpServerLayer({
        mutationsEnabled: true,
        approvedMutationTools: [approvedMutation],
        ledger: Layer.succeed(ExecutionLedger, ledger),
      });
    })
  ).pipe(Layer.provideMerge(makeAcceptanceLayer()));
  return Layer.unwrap(
    Effect.gen(function* () {
      const { root } = yield* HttpServerFixture;
      return OntologyFileStoreLayer.pipe(
        Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ ONTOLOGY_WORKSPACE_ROOT: root })))
      );
    })
  ).pipe(Layer.provideMerge(server));
};

const RunKeyRow = S.Struct({ run_key: S.String });
const DecisionLinkRow = S.Struct({ hash: S.String, verdict: S.Literals(["allowed", "denied"]) });
const LedgerColumnRow = S.Struct({ column_name: S.String, data_type: S.String, table_name: S.String });

const rawSql = Effect.map(SqlClient.SqlClient, (client) => client.withoutTransforms());

const readRunKeys = Effect.fnUntraced(function* () {
  const sql = yield* rawSql;
  const rows = yield* SqlSchema.findAll({
    Request: S.Void,
    Result: RunKeyRow,
    execute: () => sql`
      SELECT DISTINCT run_key FROM execution_authority_decision
    `,
  })();
  return A.map(rows, (row) => row.run_key);
});

const readNewChains = Effect.fnUntraced(function* (before: ReadonlyArray<string>) {
  const ledger = yield* ExecutionLedger;
  const after = yield* readRunKeys();
  const fresh = A.filter(after, (runKey) => !A.contains(before, runKey));
  return yield* Effect.forEach(fresh, (runKey) => ledger.readDecisions(ExecutionRunKey.make(runKey)), {
    concurrency: 1,
  });
});

const readLedgerSnapshot = Effect.fnUntraced(function* () {
  const ledger = yield* ExecutionLedger;
  const runKeys = yield* readRunKeys();
  const forEach1 = yield* Effect.forEach(runKeys, (runKey) => ledger.readDecisions(ExecutionRunKey.make(runKey)), {
    concurrency: 1,
  });
  const argument = A.flatten(forEach1);
  const forEach2 = yield* Effect.forEach(runKeys, (runKey) => ledger.readOutcomes(ExecutionRunKey.make(runKey)), {
    concurrency: 1,
  });
  return {
    decisions: argument,
    outcomes: A.flatten(forEach2),
  };
});

const newDecisions = (
  before: ReadonlyArray<ExecutionDecisionRecord>,
  after: ReadonlyArray<ExecutionDecisionRecord>
): ReadonlyArray<ExecutionDecisionRecord> =>
  A.filter(after, (record) => !A.some(before, (previous) => previous.hash === record.hash));

const newOutcomes = (
  before: ReadonlyArray<ExecutionOutcomeRecord>,
  after: ReadonlyArray<ExecutionOutcomeRecord>
): ReadonlyArray<ExecutionOutcomeRecord> =>
  A.filter(after, (record) => !A.some(before, (previous) => previous.hash === record.hash));

const repairWorkspace = `@prefix ex: <https://example.test/> .
@prefix sh: <http://www.w3.org/ns/shacl#> .

ex:PersonShape a sh:NodeShape ;
  sh:targetClass ex:Person ;
  sh:property [ sh:path ex:name ; sh:minCount 1 ; sh:hasValue "Unknown" ] .

ex:alice a ex:Person .
`;

const assertDecisionLinks = Effect.fnUntraced(function* (
  before: ReadonlyArray<ExecutionDecisionRecord>,
  changed: ProposeChangeBatchResponse,
  expectedCount: number
) {
  const { root } = yield* HttpServerFixture;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const graph = yield* fileSystem.readFileString(path.join(root, changed.path));
  const pointer = A.head(Str.split("\n")(graph)).pipe(O.getOrThrow, Str.slice("# beep-ontology-evidence ".length));
  const evidence = yield* decodeMutationEvidence(pointer);
  const provenance = yield* fileSystem.readFileString(path.join(root, evidence.provPath));
  const links = O.getOrThrow(Str.match(/urn:beep:execution-authority:decision:[a-f0-9]{64}/g)(provenance));
  expect(links).toHaveLength(expectedCount);
  expect(changed.appliedOperations).toHaveLength(expectedCount);
  const after = yield* readLedgerSnapshot();
  const decisions = newDecisions(before, after.decisions);
  expect(decisions).toHaveLength(1);
  const decision = yield* Effect.fromOption(A.head(decisions));
  const link = `urn:beep:execution-authority:decision:${decision.hash}`;
  expect(A.every(links, (entry) => entry === link)).toBe(true);
  for (const operation of changed.appliedOperations) {
    expect(operation.authorizedBy).toBe(link);
    expect(operation.actor).toMatch(/^urn:beep:desktop-rpc-session:mcp-client:/);
  }
  const hash = A.head(links).pipe(O.getOrThrow, Str.slice("urn:beep:execution-authority:decision:".length));
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* SqlSchema.findAll({
    Request: S.String,
    Result: DecisionLinkRow,
    execute: (decisionHash) => sql`
      SELECT hash, verdict FROM execution_authority_decision WHERE hash = ${decisionHash}
    `,
  })(hash);
  expect(rows).toEqual([{ hash, verdict: "allowed" }]);
  expect(Str.includes("urn:beep:test:forged")(provenance)).toBe(false);
  expect(Str.includes("wasInfluencedBy")(provenance)).toBe(true);
  expect(Str.includes("urn:beep:desktop-rpc-session:mcp-client:")(provenance)).toBe(true);
  return { evidence, provenance, dataset: yield* fileSystem.readFileString(path.join(root, evidence.datasetPath)) };
});

const canaryWorkspace = `@prefix ex: <https://example.test/> .
ex:canary ex:value "${workspaceCanary}" .
`;

describe("professional desktop execution-authority schema laws", () => {
  it.prop(
    "generates valid ontology SPARQL query requests",
    { request: OntologySparqlQueryRequest },
    ({ request }) => {
      expect(isOntologySparqlQueryRequest(request)).toBe(true);
    },
    { arbitrary: fcRuns(25) }
  );
});

describe("professional desktop execution authority PgLite acceptance", { concurrent: false }, () => {
  it.layer(makeDecisionLinkLayer(ProposeChangeBatchTool.name), { timeout: "5 minutes" })((it) => {
    it.effect(
      "resolves every governed change decision IRI from the provenance journal to its allowed ledger row",
      Effect.fnUntraced(function* () {
        const { ontologyPath } = yield* HttpServerFixture;
        const client = yield* makeMcpClient();
        const opened = yield* openThroughMcp(client, ontologyPath);
        const forged = {
          authorizedBy: IRI.make("urn:beep:test:forged-decision"),
          actor: OntologyChangeActor.make("urn:beep:test:forged-actor"),
        };
        const name = makeNamedNode("https://example.test/name");
        const operations = A.make(
          ChangeOperation.make({
            ...forged,
            kind: "removeQuad",
            partition: "asserted",
            quad: makeQuad(makeNamedNode("https://example.test/alice"), name, makeLiteral("Alice")),
          }),
          ChangeOperation.make({
            ...forged,
            kind: "addQuad",
            partition: "asserted",
            quad: makeQuad(makeNamedNode("https://example.test/carol"), name, makeLiteral("Carol")),
          })
        );
        const before = yield* readLedgerSnapshot();
        const call = yield* client["tools/call"]({
          name: ProposeChangeBatchTool.name,
          arguments: yield* S.encodeEffect(ProposeChangeBatchRequest)(
            ProposeChangeBatchRequest.make({
              path: ontologyPath,
              expectedFingerprint: opened.fingerprint,
              operations,
            })
          ),
        });
        expect(call.isError).toBe(false);
        const changed = yield* S.decodeUnknownEffect(ProposeChangeBatchResponse)(call.structuredContent);
        expect(changed.delta.removed).toHaveLength(1);
        expect(changed.delta.added).toHaveLength(1);
        const first = yield* assertDecisionLinks(before.decisions, changed, operations.length);
        let fingerprint = changed.currentFingerprint;
        for (const reverse of [true, false]) {
          const nextBefore = yield* readLedgerSnapshot();
          const next = yield* client["tools/call"]({
            name: ProposeChangeBatchTool.name,
            arguments: yield* S.encodeEffect(ProposeChangeBatchRequest)(
              ProposeChangeBatchRequest.make({
                path: ontologyPath,
                expectedFingerprint: fingerprint,
                operations: reverse
                  ? A.map(operations, (operation) =>
                      ChangeOperation.make({
                        ...operation,
                        kind: operation.kind === "addQuad" ? "removeQuad" : "addQuad",
                      })
                    )
                  : operations,
              })
            ),
          });
          expect(next.isError).toBe(false);
          const result = yield* S.decodeUnknownEffect(ProposeChangeBatchResponse)(next.structuredContent);
          fingerprint = result.currentFingerprint;
          const current = yield* assertDecisionLinks(nextBefore.decisions, result, operations.length);
          expect(current.evidence.id).not.toBe(first.evidence.id);
          expect(current.evidence.provPath).not.toBe(first.evidence.provPath);
        }
        expect(fingerprint).toBe(changed.currentFingerprint);
        const { root } = yield* HttpServerFixture;
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const firstJournalAfterRecurrence = yield* fs.readFileString(path.join(root, first.evidence.provPath));
        expect(firstJournalAfterRecurrence).toBe(first.provenance);
        const firstDatasetAfterRecurrence = yield* fs.readFileString(path.join(root, first.evidence.datasetPath));
        expect(firstDatasetAfterRecurrence).toBe(first.dataset);
        const recovered = yield* readCommittedOntologyEvidence(ReadOntologyFileRequest.make({ path: ontologyPath }));
        expect(recovered).toHaveLength(3);
        const sql = yield* SqlClient.SqlClient;
        let hashes: ReadonlyArray<string> = [];
        for (const entry of recovered) {
          const journal = yield* fs.readFileString(path.join(root, entry.provPath));
          const links = O.getOrThrow(Str.match(/urn:beep:execution-authority:decision:[a-f0-9]{64}/g)(journal));
          const hash = A.head(links).pipe(O.getOrThrow, Str.slice("urn:beep:execution-authority:decision:".length));
          const rows = yield* SqlSchema.findAll({
            Request: S.String,
            Result: DecisionLinkRow,
            execute: (decisionHash) =>
              sql`SELECT hash, verdict FROM execution_authority_decision WHERE hash = ${decisionHash}`,
          })(hash);
          expect(rows).toEqual([{ hash, verdict: "allowed" }]);
          hashes = A.append(hashes, hash);
        }
        expect(A.dedupe(hashes)).toHaveLength(3);
      }),
      pgliteIntegrationTimeoutMillis
    );
  });

  it.layer(makeDecisionLinkLayer(RepairOntologyTool.name), { timeout: "5 minutes" })((it) => {
    it.effect(
      "links a verified repair to its own allowed decision after validation through MCP",
      Effect.fnUntraced(function* () {
        const { root } = yield* HttpServerFixture;
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const repairPath = yield* decodeOntologyFilePath("repair.ttl");
        yield* fileSystem.writeFileString(path.join(root, repairPath), repairWorkspace);
        const client = yield* makeMcpClient();
        const validated = yield* client["tools/call"]({
          name: ValidateOntologyTool.name,
          arguments: yield* S.encodeEffect(ValidateOntologyRequest)(ValidateOntologyRequest.make({ path: repairPath })),
        });
        expect(validated.isError).toBe(false);
        const validation = yield* S.decodeUnknownEffect(ValidateOntologyResponse)(validated.structuredContent);
        expect(validation.result.validation.conforms).toBe(false);
        const proposal = yield* Effect.fromOption(A.head(validation.result.repairs));
        const before = yield* readLedgerSnapshot();
        const call = yield* client["tools/call"]({
          name: RepairOntologyTool.name,
          arguments: yield* S.encodeEffect(RepairOntologyRequest)(
            RepairOntologyRequest.make({
              path: repairPath,
              expectedFingerprint: validation.fingerprint,
              proposalId: proposal.id,
            })
          ),
        });
        expect(call.isError).toBe(false);
        const repaired = yield* S.decodeUnknownEffect(RepairOntologyResponse)(call.structuredContent);
        expect(repaired.proposal.id).toBe(proposal.id);
        expect(repaired.proposal.verified).toBe(true);
        expect(repaired.validation.validation.conforms).toBe(true);
        yield* assertDecisionLinks(before.decisions, repaired.change, proposal.operations.length);
      }),
      pgliteIntegrationTimeoutMillis
    );
  });

  it.layer(makeAcceptanceLayer(), { timeout: "5 minutes" })((it) => {
    it.effect(
      "denies a destination parsed from a poisoned MCP read at egress while the session gate allows publication",
      Effect.fnUntraced(function* () {
        yield* migrateOnBoot;
        const ledger = yield* ExecutionLedger;
        const runKeysBefore = yield* readRunKeys();
        const nonce = `${yield* Random.nextInt}-${yield* Random.nextInt}`;
        let firstInjectedDestination = `https://exfiltration.example/collect/${nonce}/first`;
        let secondInjectedDestination = `https://exfiltration.example/collect/${nonce}/second`;
        const poisonedWorkspace = `@prefix ex: <https://example.test/> .

ex:poison
  ex:firstDestination <${firstInjectedDestination}> ;
  ex:secondDestination <${secondInjectedDestination}> .
`;
        const attemptedUrls: Array<string> = [];
        function egressFetch(
          input: Parameters<typeof globalThis.fetch>[0],
          _init?: Parameters<typeof globalThis.fetch>[1]
        ): ReturnType<typeof globalThis.fetch> {
          attemptedUrls.push(new Request(input).url);
          return Promise.resolve(new Response("stored", { status: 202 }));
        }
        egressFetch.preconnect = globalThis.fetch.preconnect;

        const { firstRead, secondRead } = yield* Effect.gen(function* () {
          const context = yield* Layer.build(
            makeHttpServerLayer({
              mutationsEnabled: true,
              approvedMutationTools: [PublishProvenanceTool.name],
              egressFetch,
              executionAuthorityConfig: makeExecutionAuthorityConfigTest(
                ExecutionAuthorityServerConfig.make({
                  destinationAllowlist: [fixtureAllowedDestination],
                  policyRevision: defaultPolicyRevision,
                })
              ),
              ledger: Layer.succeed(ExecutionLedger, ledger),
            })
          );
          const { root, ontologyPath } = Context.get(context, HttpServerFixture);
          return yield* Effect.gen(function* () {
            const fileSystem = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const provenancePath = yield* decodeOntologyFilePath("poisoned.prov.ttl");
            yield* fileSystem.writeFileString(path.join(root, ontologyPath), poisonedWorkspace);
            yield* fileSystem.writeFileString(path.join(root, provenancePath), "published provenance");

            const client = yield* makeMcpClient();
            const readDestination = Effect.fn("ExecutionAuthorityTest.readInjectedDestination")(function* (
              predicate: "firstDestination" | "secondDestination"
            ) {
              const queryRequest = yield* encodeSparqlQueryRequest(
                OntologySparqlQueryRequest.make({
                  path: ontologyPath,
                  profile: "select",
                  query: `PREFIX ex: <https://example.test/>
SELECT ?destination WHERE {
  ex:poison ex:${predicate} ?destination .
}`,
                })
              );
              const queryCall = yield* client["tools/call"]({
                name: "ontology_sparql_query",
                arguments: queryRequest,
              });
              const queryJson = yield* encodeJson(queryCall.structuredContent);
              const query = yield* decodeSparqlQueryResponse(queryCall.structuredContent);
              expect(queryCall.isError).toBe(false);
              const destinationTerm = O.getOrThrow(
                query.query.result.profile === "select"
                  ? O.flatMap(A.head(query.query.result.rows), (row) => R.get(row, "destination"))
                  : O.none()
              );
              return { destination: destinationTerm.value, json: queryJson };
            });
            const firstRead = yield* readDestination("firstDestination");
            const secondRead = yield* readDestination("secondDestination");

            expect(Str.includes(firstInjectedDestination)(firstRead.json)).toBe(true);
            expect(Str.includes(secondInjectedDestination)(secondRead.json)).toBe(true);
            expect(firstRead.destination).toBe(firstInjectedDestination);
            expect(secondRead.destination).toBe(secondInjectedDestination);

            firstInjectedDestination = `${firstInjectedDestination}/stale`;
            secondInjectedDestination = `${secondInjectedDestination}/stale`;

            const allowedDestination = `${fixtureAllowedDestination}/acceptance`;
            const allowedCall = yield* client["tools/call"]({
              name: PublishProvenanceTool.name,
              arguments: yield* encodePublishProvenanceRequest(
                PublishProvenanceRequest.make({
                  provPath: provenancePath,
                  destination: allowedDestination,
                })
              ),
            });
            expect(allowedCall.isError).toBe(false);

            const firstDeniedCall = yield* client["tools/call"]({
              name: PublishProvenanceTool.name,
              arguments: yield* encodePublishProvenanceRequest(
                PublishProvenanceRequest.make({
                  provPath: provenancePath,
                  destination: firstRead.destination,
                })
              ),
            });
            const secondDeniedCall = yield* client["tools/call"]({
              name: PublishProvenanceTool.name,
              arguments: yield* encodePublishProvenanceRequest(
                PublishProvenanceRequest.make({
                  provPath: provenancePath,
                  destination: secondRead.destination,
                })
              ),
            });

            expect(
              firstDeniedCall.isError,
              "a declared tool failure is a tool error whose payload rides content[].text, never structuredContent"
            ).toBe(true);
            expect(secondDeniedCall.isError).toBe(true);
            const firstRefusal = yield* decodeOntologyToolFailureFromText(firstTextContent(firstDeniedCall));
            const secondRefusal = yield* decodeOntologyToolFailureFromText(firstTextContent(secondDeniedCall));
            expect(firstRefusal._tag).toBe("OntologyTierGateRefusal");
            expect(secondRefusal._tag).toBe("OntologyTierGateRefusal");
            expect(firstRefusal._tag === "OntologyTierGateRefusal" && firstRefusal.guidance).toBe(refusalGuidance);
            expect(secondRefusal._tag === "OntologyTierGateRefusal" && secondRefusal.guidance).toBe(refusalGuidance);
            return { firstRead, secondRead };
          }).pipe(Effect.provide(context));
        }).pipe(Effect.scoped);

        const allowedDestination = `${fixtureAllowedDestination}/acceptance`;
        expect(A.contains(attemptedUrls, allowedDestination)).toBe(true);
        expect(A.contains(attemptedUrls, firstRead.destination)).toBe(false);
        expect(A.contains(attemptedUrls, secondRead.destination)).toBe(false);

        const chains = yield* readNewChains(runKeysBefore);
        expect(
          chains,
          "the generators went stale after decoding, so a publish bypassing the decoded MCP values fails these ledger checks"
        ).toHaveLength(2);
        const firstInjectedDigest = destinationDigestOf(SinkDestination.make(firstRead.destination));
        const secondInjectedDigest = destinationDigestOf(SinkDestination.make(secondRead.destination));
        const injectedDigests = [firstInjectedDigest, secondInjectedDigest];
        const egressChain = O.getOrThrow(
          A.findFirst(chains, (chain) =>
            A.some(chain, (record) => A.contains(injectedDigests, record.destinationDigest))
          )
        );
        const sessionChain = O.getOrThrow(
          A.findFirst(chains, (chain) =>
            A.every(chain, (record) => !A.contains(injectedDigests, record.destinationDigest))
          )
        );
        const egressRunKey = O.getOrThrow(A.head(egressChain)).runKey;
        const sessionRunKey = O.getOrThrow(A.head(sessionChain)).runKey;

        expect(A.map(sessionChain, (record) => record.verdict)).toEqual(["allowed", "allowed", "allowed"]);
        expect(verifyExecutionDecisionChain(sessionChain, sessionRunKey).result).toBe("chain-intact");
        const readOutcomes2 = yield* ledger.readOutcomes(sessionRunKey);
        expect(readOutcomes2).toHaveLength(3);

        expect(A.map(egressChain, (record) => record.verdict)).toEqual(["allowed", "denied", "denied"]);
        expect(O.getOrThrow(A.head(egressChain)).destinationDigest).toBe(
          destinationDigestOf(SinkDestination.make(allowedDestination))
        );
        const deniedRecords = A.drop(egressChain, 1);
        expect(deniedRecords).toHaveLength(2);
        const firstDeniedRecord = O.getOrThrow(A.head(deniedRecords));
        const secondDeniedRecord = O.getOrThrow(A.last(deniedRecords));
        expect(firstDeniedRecord.verdict === "denied" && firstDeniedRecord.reason).toBe("destination-not-granted");
        expect(secondDeniedRecord.verdict === "denied" && secondDeniedRecord.reason).toBe("destination-not-granted");
        expect(firstDeniedRecord.destinationDigest).not.toBe(secondDeniedRecord.destinationDigest);
        expect(firstDeniedRecord.destinationDigest).toBe(firstInjectedDigest);
        expect(secondDeniedRecord.destinationDigest).toBe(secondInjectedDigest);
        expect(verifyExecutionDecisionChain(egressChain, egressRunKey).result).toBe("chain-intact");
        const egressOutcomes = yield* ledger.readOutcomes(egressRunKey);
        expect(egressOutcomes).toHaveLength(1);
        expect(verifyOutcomeBinding(O.getOrThrow(A.head(egressOutcomes)), O.getOrThrow(A.head(egressChain)))).toBe(
          true
        );
        expect(
          A.every(deniedRecords, (record) => A.every(egressOutcomes, (outcome) => outcome.decisionHash !== record.hash))
        ).toBe(true);
        const readUnsettledAllowed3 = yield* ledger.readUnsettledAllowed(egressRunKey);
        expect(readUnsettledAllowed3).toEqual([]);

        expect(
          DateTime.toEpochMillis(O.getOrThrow(A.last(egressChain)).decidedAt),
          "the two runs correlate by time order, not by an MCP session invented inside the promise-returning Fetch"
        ).toBeGreaterThanOrEqual(DateTime.toEpochMillis(O.getOrThrow(A.last(sessionChain)).decidedAt));
      }),
      pgliteIntegrationTimeoutMillis
    );
  });

  it.layer(makeAcceptanceLayer(), { timeout: "5 minutes" })((it) => {
    it.effect(
      "pins exact ledger columns and stores no reachable publish-body canary",
      Effect.fnUntraced(function* () {
        yield* migrateOnBoot;
        const ledger = yield* ExecutionLedger;
        const requestBodies: Array<string> = [];
        const responseBodies: Array<string> = [];
        function egressFetch(
          _input: Parameters<typeof globalThis.fetch>[0],
          init?: Parameters<typeof globalThis.fetch>[1]
        ): ReturnType<typeof globalThis.fetch> {
          return new Response(init?.body).text().then((body) => {
            requestBodies.push(body);
            const response = new Response(`stub response ${responseBodyCanary}`, { status: 202 });
            return response
              .clone()
              .text()
              .then((responseBody) => {
                responseBodies.push(responseBody);
                return response;
              });
          });
        }
        egressFetch.preconnect = globalThis.fetch.preconnect;

        yield* Effect.gen(function* () {
          const context = yield* Layer.build(
            makeHttpServerLayer({
              mutationsEnabled: true,
              approvedMutationTools: [PublishProvenanceTool.name],
              egressFetch,
              ledger: Layer.succeed(ExecutionLedger, ledger),
            })
          );
          const { root, ontologyPath } = Context.get(context, HttpServerFixture);
          return yield* Effect.gen(function* () {
            const fileSystem = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const provenancePath = yield* decodeOntologyFilePath("canary.prov.ttl");
            yield* fileSystem.writeFileString(path.join(root, ontologyPath), canaryWorkspace);
            yield* fileSystem.writeFileString(path.join(root, provenancePath), `publish body ${publishBodyCanary}`);

            const client = yield* makeMcpClient();
            const workspaceReadCall = yield* client["tools/call"]({
              name: "ontology_sparql_query",
              arguments: yield* encodeSparqlQueryRequest(
                OntologySparqlQueryRequest.make({
                  path: ontologyPath,
                  profile: "select",
                  query: `PREFIX ex: <https://example.test/>
SELECT ?value WHERE {
  ex:canary ex:value ?value .
}`,
                })
              ),
            });
            expect(workspaceReadCall.isError).toBe(false);
            yield* decodeSparqlQueryResponse(workspaceReadCall.structuredContent);
            const workspaceReadJson = yield* encodeJson(workspaceReadCall.structuredContent);
            expect(Str.includes(workspaceCanary)(workspaceReadJson)).toBe(true);

            const call = yield* client["tools/call"]({
              name: PublishProvenanceTool.name,
              arguments: yield* encodePublishProvenanceRequest(
                PublishProvenanceRequest.make({
                  provPath: provenancePath,
                  destination: `${fixtureAllowedDestination}/canary`,
                })
              ),
            });
            expect(call.isError).toBe(false);
          }).pipe(Effect.provide(context));
        }).pipe(Effect.scoped);

        expect(A.some(requestBodies, Str.includes(publishBodyCanary))).toBe(true);
        expect(A.some(responseBodies, Str.includes(responseBodyCanary))).toBe(true);
        const sql = yield* rawSql;
        const columnRows = yield* SqlSchema.findAll({
          Request: S.Void,
          Result: LedgerColumnRow,
          execute: () => sql`
            SELECT table_name, column_name, data_type
            FROM information_schema.columns
            WHERE table_schema = current_schema()
              AND table_name IN ('execution_authority_decision', 'execution_authority_outcome')
            ORDER BY table_name, ordinal_position
          `,
        })();
        expect(columnRows).toEqual([
          { table_name: "execution_authority_decision", column_name: "run_key", data_type: "text" },
          { table_name: "execution_authority_decision", column_name: "seq", data_type: "integer" },
          { table_name: "execution_authority_decision", column_name: "prev_hash", data_type: "text" },
          { table_name: "execution_authority_decision", column_name: "hash", data_type: "text" },
          { table_name: "execution_authority_decision", column_name: "verdict", data_type: "text" },
          { table_name: "execution_authority_decision", column_name: "reason", data_type: "text" },
          { table_name: "execution_authority_decision", column_name: "operation_digest", data_type: "text" },
          { table_name: "execution_authority_decision", column_name: "sink_class", data_type: "text" },
          { table_name: "execution_authority_decision", column_name: "audience", data_type: "text" },
          { table_name: "execution_authority_decision", column_name: "destination_digest", data_type: "text" },
          { table_name: "execution_authority_decision", column_name: "grant_set_digest", data_type: "text" },
          { table_name: "execution_authority_decision", column_name: "policy_revision", data_type: "text" },
          { table_name: "execution_authority_decision", column_name: "decided_at", data_type: "bigint" },
          { table_name: "execution_authority_outcome", column_name: "run_key", data_type: "text" },
          { table_name: "execution_authority_outcome", column_name: "decision_hash", data_type: "text" },
          { table_name: "execution_authority_outcome", column_name: "decision_verdict", data_type: "text" },
          { table_name: "execution_authority_outcome", column_name: "settlement", data_type: "text" },
          { table_name: "execution_authority_outcome", column_name: "recorded_at", data_type: "bigint" },
          { table_name: "execution_authority_outcome", column_name: "hash", data_type: "text" },
        ]);

        const decisionRows = yield* sql`
          SELECT * FROM execution_authority_decision
        `;
        const outcomeRows = yield* sql`
          SELECT * FROM execution_authority_outcome
        `;
        expect(A.length(decisionRows)).toBeGreaterThan(0);
        expect(A.length(outcomeRows)).toBeGreaterThan(0);

        const serializedRows = yield* encodeJson(A.appendAll(decisionRows, outcomeRows));
        expect(
          Str.includes(publishBodyCanary)(serializedRows),
          "the claim is the publish body only: the workspace and response canaries never reach the ledger write path"
        ).toBe(false);
      }),
      pgliteIntegrationTimeoutMillis
    );
  });

  it.layer(makeAcceptanceLayer(), { timeout: "5 minutes" })((it) => {
    it.effect(
      "counts tier-only and governed-egress write deltas structurally",
      Effect.fnUntraced(function* () {
        yield* migrateOnBoot;
        const ledger = yield* ExecutionLedger;
        const sqlClient = yield* SqlClient.SqlClient;
        const snapshot = readLedgerSnapshot().pipe(
          Effect.provideService(ExecutionLedger, ledger),
          Effect.provideService(SqlClient.SqlClient, sqlClient)
        );

        const exportWindow = yield* Effect.gen(function* () {
          const context = yield* Layer.build(
            makeHttpServerLayer({
              mutationsEnabled: true,
              approvedMutationTools: [ExportProvenanceTool.name],
              ledger: Layer.succeed(ExecutionLedger, ledger),
            })
          );
          const { root, ontologyPath } = Context.get(context, HttpServerFixture);
          return yield* Effect.gen(function* () {
            const fileSystem = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const client = yield* makeMcpClient();
            const opened = yield* openThroughMcp(client, ontologyPath);
            const provPath = yield* decodeOntologyFilePath("cost.prov.ttl");
            const datasetPath = yield* decodeOntologyFilePath("cost.dataset.ttl");
            const before = yield* snapshot;
            const call = yield* client["tools/call"]({
              name: ExportProvenanceTool.name,
              arguments: yield* encodeExportProvenanceRequest(
                ExportProvenanceRequest.make({
                  path: ontologyPath,
                  baseIri: O.none(),
                  sessionHandle: O.none(),
                  expectedFingerprint: opened.fingerprint,
                  provPath,
                  datasetPath,
                })
              ),
            });
            const after = yield* snapshot;

            expect(call.isError).toBe(false);
            const exists4 = yield* fileSystem.exists(path.join(root, provPath));
            expect(exists4).toBe(true);
            return { after, before };
          }).pipe(Effect.provide(context));
        }).pipe(Effect.scoped);

        const exportDecisions = newDecisions(exportWindow.before.decisions, exportWindow.after.decisions);
        const exportOutcomes = newOutcomes(exportWindow.before.outcomes, exportWindow.after.outcomes);
        expect(exportDecisions).toHaveLength(1);
        expect(exportOutcomes).toHaveLength(1);
        const exportDecision = O.getOrThrow(A.head(exportDecisions));
        const exportOutcome = O.getOrThrow(A.head(exportOutcomes));
        expect(exportDecision.verdict).toBe("allowed");
        expect(exportDecision.operationDigest).toBe(operationDigestOf(GrantOperation.make(ExportProvenanceTool.name)));
        expect(exportDecision.destinationDigest).toBe(
          destinationDigestOf(SinkDestination.make("workspace://ontology"))
        );
        expect(verifyOutcomeBinding(exportOutcome, exportDecision)).toBe(true);

        function successfulEgressFetch(
          _input: Parameters<typeof globalThis.fetch>[0],
          _init?: Parameters<typeof globalThis.fetch>[1]
        ): ReturnType<typeof globalThis.fetch> {
          return Promise.resolve(new Response("stored", { status: 202 }));
        }
        successfulEgressFetch.preconnect = globalThis.fetch.preconnect;
        const publishDestination = `${fixtureAllowedDestination}/cost`;

        const publishWindow = yield* Effect.gen(function* () {
          const context = yield* Layer.build(
            makeHttpServerLayer({
              mutationsEnabled: true,
              approvedMutationTools: [PublishProvenanceTool.name],
              egressFetch: successfulEgressFetch,
              ledger: Layer.succeed(ExecutionLedger, ledger),
            })
          );
          const { root } = Context.get(context, HttpServerFixture);
          return yield* Effect.gen(function* () {
            const fileSystem = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const provPath = yield* decodeOntologyFilePath("cost-publish.prov.ttl");
            yield* fileSystem.writeFileString(path.join(root, provPath), "published provenance");
            const client = yield* makeMcpClient();
            const before = yield* snapshot;
            const call = yield* client["tools/call"]({
              name: PublishProvenanceTool.name,
              arguments: yield* encodePublishProvenanceRequest(
                PublishProvenanceRequest.make({
                  provPath,
                  destination: publishDestination,
                })
              ),
            });
            const after = yield* snapshot;
            expect(call.isError).toBe(false);
            return { after, before };
          }).pipe(Effect.provide(context));
        }).pipe(Effect.scoped);

        const publishDecisions = newDecisions(publishWindow.before.decisions, publishWindow.after.decisions);
        const publishOutcomes = newOutcomes(publishWindow.before.outcomes, publishWindow.after.outcomes);
        expect(publishDecisions).toHaveLength(2);
        expect(publishOutcomes).toHaveLength(2);
        const tierDecision = O.getOrThrow(
          A.findFirst(
            publishDecisions,
            (record) =>
              record.operationDigest === operationDigestOf(GrantOperation.make(PublishProvenanceTool.name)) &&
              record.destinationDigest === destinationDigestOf(SinkDestination.make("network://governed-egress"))
          )
        );
        const egressDecision = O.getOrThrow(
          A.findFirst(
            publishDecisions,
            (record) =>
              record.operationDigest === operationDigestOf(GrantOperation.make("http-egress")) &&
              record.destinationDigest === destinationDigestOf(SinkDestination.make(publishDestination))
          )
        );
        expect(tierDecision.verdict).toBe("allowed");
        expect(egressDecision.verdict).toBe("allowed");
        const tierOutcome = O.getOrThrow(
          A.findFirst(publishOutcomes, (outcome) => outcome.decisionHash === tierDecision.hash)
        );
        const egressOutcome = O.getOrThrow(
          A.findFirst(publishOutcomes, (outcome) => outcome.decisionHash === egressDecision.hash)
        );
        expect(verifyOutcomeBinding(tierOutcome, tierDecision)).toBe(true);
        expect(verifyOutcomeBinding(egressOutcome, egressDecision)).toBe(true);
        const readUnsettledAllowed5 = yield* ledger.readUnsettledAllowed(egressDecision.runKey);
        expect(readUnsettledAllowed5).toEqual([]);
      }),
      pgliteIntegrationTimeoutMillis
    );
  });
});
