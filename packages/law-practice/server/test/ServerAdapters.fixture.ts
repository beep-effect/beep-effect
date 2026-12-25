import { M365, M365Error } from "@beep/m365";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem";
import * as BunPath from "@effect/platform-bun/BunPath";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import type { M365Shape } from "@beep/m365";
import type * as Scope from "effect/Scope";

/** Real filesystem, path, and digest services for a scoped temporary directory. */
export const Platform = Layer.mergeAll(BunFileSystem.layer, BunPath.layer, BunCrypto.layer);

const unused = () => Effect.fail(M365Error.fromReason("transport", { resource: "unscripted-graph-verb" }));

/**
 * The only constructor of an `M365` stub. Every verb fails unless a test
 * overrides it, so a verb the driver gains is one line here.
 */
export const makeM365Stub = (overrides: Partial<M365Shape>): Layer.Layer<M365> =>
  Layer.succeed(
    M365,
    M365.of({
      addMessageAttachment: unused,
      createDraftMessage: unused,
      createEvent: unused,
      createMasterCategory: unused,
      createResponseDraft: unused,
      deleteDraftMessage: unused,
      deleteEvent: unused,
      downloadMessageAttachment: unused,
      ensureMasterCategories: unused,
      findEventsByIdempotencyKey: unused,
      getEvent: unused,
      getMailFolder: unused,
      getMessage: unused,
      getMessageAuthoredText: unused,
      listMasterCategories: unused,
      listMessageAttachments: unused,
      listMessages: unused,
      sendDraftMessage: unused,
      updateDraftMessage: unused,
      updateEvent: unused,
      updateMessageCategories: unused,
      ...overrides,
    })
  );

/** Builds a layer in the current scope and answers the service it provides. */
export const serviceOf =
  <I, S>(tag: Context.Key<I, S>) =>
  <E, R>(layer: Layer.Layer<I, E, R>) =>
    Effect.map(Layer.build(layer), Context.get(tag));

/**
 * One run of the service: the scope an entry point builds the layers in and
 * closes when the run ends. A test that needs two runs opens two of these, so
 * a layer that reads a file at build time is built again for the second.
 */
export const oneRun = <A, E, R>(run: Effect.Effect<A, E, R>): Effect.Effect<A, E, Exclude<R, Scope.Scope>> =>
  Effect.scoped(run);

/** A fresh temporary directory that is removed when the test's scope closes. */
export const temporaryDirectory = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.makeTempDirectoryScoped({ prefix: "law-practice-server-" });
});
