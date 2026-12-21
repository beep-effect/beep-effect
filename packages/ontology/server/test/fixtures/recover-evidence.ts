import { OntologyFileStoreLayer } from "@beep/ontology-server/aggregates/Session";
import {
  OntologyFilePath,
  OntologyFileStore,
  ReadOntologyFileRequest,
  readCommittedOntologyEvidence,
} from "@beep/ontology-use-cases/aggregates/Session";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as S from "effect/Schema";

const program = Effect.gen(function* () {
  const history = yield* readCommittedOntologyEvidence(
    ReadOntologyFileRequest.make({ path: OntologyFilePath.make("ontology.ttl") })
  );
  const store = yield* OntologyFileStore;
  const journals = yield* Effect.forEach(
    history,
    Effect.fnUntraced(function* (evidence) {
      yield* store.read(ReadOntologyFileRequest.make({ path: evidence.datasetPath }));
      return (yield* store.read(ReadOntologyFileRequest.make({ path: evidence.provPath }))).source;
    }),
    { concurrency: 1 }
  );
  const encodeJournals = S.String.pipe(S.Array, S.fromJsonString, S.encodeEffect);
  const encoded = yield* encodeJournals(journals);
  yield* Console.log(encoded);
});

NodeRuntime.runMain(
  program.pipe(
    Effect.provide(
      OntologyFileStoreLayer.pipe(
        Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ ONTOLOGY_WORKSPACE_ROOT: process.argv[2] }))),
        Layer.provide(NodeServices.layer)
      )
    )
  )
);
