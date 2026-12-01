// @vitest-environment jsdom

import { PartyId } from "@beep/shared-domain/identity/Party";
import { RegistryProvider } from "@effect/atom-react";
import { afterEach, describe, it } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import * as A from "effect/Array";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { constVoid } from "effect/Function";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import * as MutableRef from "effect/MutableRef";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as RpcServer from "effect/rpc/RpcServer";
import * as RpcTest from "effect/rpc/RpcTest";
import * as Schedule from "effect/Schedule";
import * as Stream from "effect/Stream";
import { App } from "@/App";
import { LabClient, Patience, transport } from "@/client/Client";
import { selected } from "@/client/Parties.atoms";
import { Parties } from "@/core/party";
import { LabRpcs, SessionRpcs } from "@/core/protocol";
import { PartyHandlers } from "@/core/protocol.layer";
import { MapMode } from "@/core/runs";
import * as Vsco from "@/core/sites/vsco";
import { Surface } from "@/core/surface";
import { SlotDownloads, SlotReport } from "@/core/surface.download";
import { SurfaceBusy, SurfaceRuns } from "@/core/surface.runs";
import { looks, png, TempStore } from "./store.layer.ts";
import type * as Sha256 from "@beep/schema/Sha256";
import type { SurfaceKey } from "@/core/surface";

const RunsStub = Layer.succeed(SurfaceRuns, {
  get: Effect.fn("SurfaceRuns.get")((key: SurfaceKey) => Effect.succeed(Surface.empty(key))),
  map: Effect.fn("SurfaceRuns.map")(function* (key: SurfaceKey, mode: MapMode) {
    return yield* MapMode.is.resume(mode) ? Effect.fail(SurfaceBusy.make({ key })) : Effect.succeed(Surface.empty(key));
  }),
  watch: (key) => Stream.make(Surface.empty(key)),
  stop: Effect.fn("SurfaceRuns.stop")((key: SurfaceKey) => Effect.succeed(Surface.empty(key))),
});

const DownloadsStub = Layer.succeed(SlotDownloads, {
  surface: Effect.fn("SlotDownloads.surface")((_: SurfaceKey) =>
    Effect.succeed(SlotReport.make({ saved: 0, held: 0 }))
  ),
});

const SessionsStub = SessionRpcs.toLayer({
  SessionList: () => Effect.succeed([]),
  SessionOpen: () => Effect.never,
  PlatformList: () => Effect.succeed([]),
});

const served = Layer.effect(LabClient, RpcTest.makeClient(LabRpcs, { flatten: true })).pipe(
  Layer.provide(Layer.merge(PartyHandlers, SessionsStub))
);

const stores = Layer.mergeAll(TempStore, RunsStub, DownloadsStub);

const InMemory = served.pipe(Layer.provide(stores));

const canonicalHeldUntil = (gate: Deferred.Deferred<void>) =>
  served.pipe(
    Layer.provide(
      Layer.effect(
        Parties,
        Effect.gen(function* () {
          const parties = yield* Parties;
          return {
            ...parties,
            setCanonical: Effect.fn("Parties.setCanonical")((party: PartyId, asset: Sha256.Sha256Hex) =>
              Effect.andThen(Deferred.await(gate), parties.setCanonical(party, asset))
            ),
          };
        })
      )
    ),
    Layer.provide(stores)
  );

const found = (text: string | RegExp) => Effect.promise(() => screen.findByText(text, {}, { timeout: 5_000 }));

const shown = Effect.fn("shown")(function* (client: typeof InMemory = InMemory) {
  render(
    <RegistryProvider initialValues={[[transport, client]]}>
      <App />
    </RegistryProvider>
  );
  return yield* found("No parties yet");
});

const picture = new File([Uint8Array.from(png(1, looks.flat))], "dana.png", { type: "image/png" });

const second = new File([Uint8Array.from(png(2, looks.near))], "dana-2.png", { type: "image/png" });

const unreadable = new File([Uint8Array.from(png(3, looks.broken))], "notes.png", { type: "image/png" });

const upload = Effect.fn("upload")(function* (file: File) {
  const chooser = yield* Effect.promise(() => screen.findByLabelText("Add another"));
  fireEvent.change(chooser, { target: { files: [file] } });
});

const linkAddress = Effect.fn("linkAddress")(function* (url: string) {
  const address = yield* Effect.promise(() => screen.findByLabelText("Profile address"));
  fireEvent.change(address, { target: { value: url } });
  fireEvent.click(screen.getByRole("button", { name: "Add account" }));
});

const describedBy = (control: HTMLElement) =>
  document.getElementById(control.getAttribute("aria-describedby") ?? "")?.textContent;

const addParty = Effect.fn("addParty")(function* (name: string) {
  const open = yield* Effect.promise(() => screen.findByRole("button", { name: "Add party" }));
  fireEvent.click(open);
  const dialog = yield* Effect.promise(() => screen.findByRole("dialog"));
  fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: name } });
  fireEvent.change(within(dialog).getByLabelText("Picture"), { target: { files: [picture] } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
  yield* Effect.promise(() => screen.findByRole("heading", { name }, { timeout: 5_000 }));
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("the party window", { concurrent: false }, () => {
  it.effect(
    "shows the empty state with its button when no party is kept",
    () =>
      Effect.gen(function* () {
        const empty = yield* shown();
        strictEqual(empty.textContent, "No parties yet");
        strictEqual(screen.getAllByRole("button", { name: "Add party" }).length, 1);
      }),
    10_000
  );

  it.effect(
    "adds a party from the dialog, lists it and opens it",
    () =>
      Effect.gen(function* () {
        yield* shown();
        yield* addParty("Dana");
        const listed = yield* Effect.promise(() =>
          screen.findByRole("button", { name: /Dana, canonical reference/ }, { timeout: 5_000 })
        );
        strictEqual(within(listed).getByText("Person").textContent, "Person");
        strictEqual(screen.queryByText("No parties yet"), null);
        strictEqual(screen.queryByRole("dialog"), null);
      }),
    10_000
  );

  it.effect(
    "refuses a party with no name in plain words inside the dialog",
    () =>
      Effect.gen(function* () {
        yield* shown();
        const open = yield* Effect.promise(() => screen.findByRole("button", { name: "Add party" }));
        fireEvent.click(open);
        const dialog = yield* Effect.promise(() => screen.findByRole("dialog"));
        fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
        const alert = yield* Effect.promise(() => within(dialog).findByRole("alert"));
        strictEqual(alert.textContent, "Type a name for the party.");
      }),
    10_000
  );

  it.effect(
    "links an account typed as an address and lists it with its basis",
    () =>
      Effect.gen(function* () {
        yield* shown();
        yield* addParty("Dana");
        const address = yield* Effect.promise(() => screen.findByLabelText("Profile address"));
        fireEvent.change(address, {
          target: { value: "https://www.instagram.com/dana" },
        });
        fireEvent.click(screen.getByRole("button", { name: "Add account" }));
        const handle = yield* found("@dana");
        const row = handle.closest("li");
        strictEqual(row === null ? "" : within(row).getByText("Declared").textContent, "Declared");
        yield* found("instagram @dana");
        strictEqual(screen.getAllByText("Not mapped").length, 4);
      }),
    10_000
  );

  it.effect(
    "keeps the canonical image's Remove disabled and says why",
    () =>
      Effect.gen(function* () {
        yield* shown();
        yield* addParty("Dana");
        yield* found("Canonical");
        const remove = screen.getByRole("button", { name: "Remove" });
        strictEqual(remove.hasAttribute("disabled"), true);
        const why = document.getElementById(remove.getAttribute("aria-describedby") ?? "");
        strictEqual(why?.textContent, "Make another image canonical to remove this one.");
      }),
    10_000
  );

  it.effect(
    "shows a refused image change under the images only until the next change succeeds",
    () =>
      Effect.gen(function* () {
        yield* shown();
        yield* addParty("Dana");
        yield* upload(second);
        yield* Effect.promise(() => screen.findByRole("button", { name: "Make canonical" }));
        yield* upload(unreadable);
        const alert = yield* found("That file is not a picture the lab can keep (unreadable picture).");
        strictEqual(alert.closest("li"), null);
        strictEqual(alert.closest("ul"), null);
        fireEvent.click(screen.getByRole("button", { name: "Make canonical" }));
        yield* Effect.promise(() =>
          waitFor(() => strictEqual(screen.queryByText(/not a picture the lab can keep/), null), { timeout: 5_000 })
        );
        strictEqual(screen.getAllByRole("button", { name: "Make canonical" }).length, 1);
      }),
    10_000
  );

  it.effect(
    "empties the file chooser after each upload, so the same file can be chosen again",
    () =>
      Effect.gen(function* () {
        yield* shown();
        yield* addParty("Dana");
        const before = screen.getByLabelText("Add another");
        yield* upload(second);
        yield* Effect.promise(() =>
          waitFor(() => strictEqual(screen.getByLabelText("Add another") === before, false), { timeout: 5_000 })
        );
        const after = screen.getByLabelText<HTMLInputElement>("Add another");
        strictEqual(after.files?.length ?? 0, 0);
        strictEqual(after.value, "");
      }),
    10_000
  );

  it.effect(
    "starts the account form over when another party opens",
    () =>
      Effect.gen(function* () {
        yield* shown();
        yield* addParty("Dana");
        const by = yield* Effect.promise(() => screen.findByLabelText("Add by"));
        fireEvent.change(by, { target: { value: "handle" } });
        fireEvent.change(screen.getByLabelText("Site"), { target: { value: "tiktok" } });
        fireEvent.change(screen.getByLabelText("Handle"), { target: { value: "@" } });
        fireEvent.click(screen.getByRole("button", { name: "Add account" }));
        yield* Effect.promise(() => screen.findByRole("alert"));
        yield* addParty("Lee");
        const fresh = screen.getByLabelText<HTMLSelectElement>("Add by");
        strictEqual(fresh.value, "url");
        strictEqual(screen.getByLabelText<HTMLInputElement>("Profile address").value, "");
        strictEqual(screen.queryAllByRole("alert").length, 0);
        fireEvent.click(screen.getByRole("button", { name: /Dana, canonical reference/ }));
        yield* Effect.promise(() => screen.findByRole("heading", { name: "Dana" }, { timeout: 5_000 }));
        strictEqual(screen.getByLabelText<HTMLSelectElement>("Add by").value, "url");
        strictEqual(screen.queryAllByRole("alert").length, 0);
      }),
    10_000
  );

  it.effect(
    "puts each refusal under its own field and clears it once that field changes",
    () =>
      Effect.gen(function* () {
        yield* shown();
        const open = yield* Effect.promise(() => screen.findByRole("button", { name: "Add party" }));
        fireEvent.click(open);
        const dialog = yield* Effect.promise(() => screen.findByRole("dialog"));
        const name = within(dialog).getByLabelText("Name");
        const chooser = within(dialog).getByLabelText("Picture");
        const scrim = document.querySelector("[data-slot=party-dialog-scrim]");
        strictEqual(scrim === null ? 0 : scrim.compareDocumentPosition(dialog) & Node.DOCUMENT_POSITION_FOLLOWING, 4);
        fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
        const nameAlert = yield* Effect.promise(() => within(dialog).findByRole("alert"));
        strictEqual(nameAlert.closest("[data-slot=field]")?.contains(name), true);
        strictEqual(nameAlert.closest("[data-slot=field]")?.contains(chooser), false);
        strictEqual(name.getAttribute("aria-invalid"), "true");
        strictEqual(describedBy(name), "Type a name for the party.");
        strictEqual(chooser.hasAttribute("aria-invalid"), false);
        fireEvent.change(name, { target: { value: "Dana" } });
        strictEqual(within(dialog).queryByRole("alert"), null);
        strictEqual(name.hasAttribute("aria-invalid"), false);
        fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
        const pictureAlert = yield* Effect.promise(() => within(dialog).findByRole("alert"));
        strictEqual(pictureAlert.closest("[data-slot=field]")?.contains(chooser), true);
        strictEqual(chooser.getAttribute("aria-invalid"), "true");
        strictEqual(describedBy(chooser), "Choose a picture of the party.");
        strictEqual(name.hasAttribute("aria-invalid"), false);
        fireEvent.change(chooser, { target: { files: [picture] } });
        strictEqual(within(dialog).queryByRole("alert"), null);
        strictEqual(chooser.hasAttribute("aria-invalid"), false);
      }),
    10_000
  );

  it.effect(
    "ties the account refusal to the address and clears it once the address changes",
    () =>
      Effect.gen(function* () {
        yield* shown();
        yield* addParty("Dana");
        const address = yield* Effect.promise(() => screen.findByLabelText("Profile address"));
        fireEvent.change(address, { target: { value: "not a url" } });
        fireEvent.click(screen.getByRole("button", { name: "Add account" }));
        const alert = yield* Effect.promise(() => screen.findByRole("alert"));
        strictEqual(address.getAttribute("aria-invalid"), "true");
        strictEqual(describedBy(address), alert.textContent);
        fireEvent.change(address, { target: { value: "https://www.instagram.com/dana" } });
        strictEqual(screen.queryByRole("alert"), null);
        strictEqual(address.hasAttribute("aria-invalid"), false);
        strictEqual(address.hasAttribute("aria-describedby"), false);
      }),
    10_000
  );

  it.effect(
    "names the party that holds a claimed account and opens it",
    () =>
      Effect.gen(function* () {
        yield* shown();
        yield* addParty("Dana");
        yield* linkAddress("https://www.instagram.com/dana");
        yield* found("@dana");
        yield* addParty("Lee");
        yield* linkAddress("https://www.instagram.com/dana");
        const alert = yield* Effect.promise(() => screen.findByRole("alert", {}, { timeout: 5_000 }));
        strictEqual(alert.textContent, "That account is already linked to Dana. Remove it there first.");
        fireEvent.click(within(alert).getByRole("link", { name: "Dana" }));
        yield* Effect.promise(() => screen.findByRole("heading", { name: "Dana" }, { timeout: 5_000 }));
      }),
    10_000
  );

  it.effect(
    "keeps the images in place when another one is made canonical, with a fresh disabled Remove under it",
    () =>
      Effect.gen(function* () {
        yield* shown();
        yield* addParty("Dana");
        yield* upload(second);
        const promote = yield* Effect.promise(() => screen.findByRole("button", { name: "Make canonical" }));
        const before = A.map(screen.getAllByAltText("Reference"), (image) => image.getAttribute("src"));
        const removeOf = (slot: number) => screen.getAllByRole("button", { name: "Remove" })[slot];
        const enabledRemove = removeOf(1);
        fireEvent.click(promote);
        yield* Effect.promise(() =>
          waitFor(
            () =>
              strictEqual(
                screen.getByText("Make another image canonical to remove this one.").closest("li"),
                screen.getAllByAltText("Reference")[1]?.closest("li")
              ),
            { timeout: 5_000 }
          )
        );
        const after = A.map(screen.getAllByAltText("Reference"), (image) => image.getAttribute("src"));
        deepStrictEqual(after, before);
        const keptRemove = removeOf(1);
        strictEqual(keptRemove === enabledRemove, false);
        strictEqual(keptRemove?.hasAttribute("disabled"), true);
      }),
    10_000
  );

  it.effect(
    "keeps the open party in the address and reopens it from there",
    () =>
      Effect.gen(function* () {
        yield* shown();
        yield* addParty("Dana");
        strictEqual(new URLSearchParams(window.location.search).get("party"), "1");
        window.history.replaceState(null, "", "/?party=7");
        const reopened = AtomRegistry.make().get(selected);
        deepStrictEqual(reopened, PartyId.makeOption(7));
      }),
    10_000
  );

  it.effect(
    "focuses and selects the name on Rename, and gives focus back to Rename on Escape, Cancel and Save",
    () =>
      Effect.gen(function* () {
        yield* shown();
        yield* addParty("Dana");
        const rename = () => screen.getByRole("button", { name: /Rename/ });
        fireEvent.click(rename());
        const name = screen.getByLabelText<HTMLInputElement>("New name");
        strictEqual(document.activeElement, name);
        deepStrictEqual([name.selectionStart, name.selectionEnd], [0, 4]);
        fireEvent.keyDown(name, { key: "Escape" });
        strictEqual(document.activeElement, rename());
        fireEvent.click(rename());
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        strictEqual(document.activeElement, rename());
        fireEvent.click(rename());
        fireEvent.change(screen.getByLabelText("New name"), { target: { value: "Dana E." } });
        fireEvent.click(screen.getByRole("button", { name: "Save" }));
        yield* Effect.promise(() => screen.findByRole("heading", { name: "Dana E." }, { timeout: 5_000 }));
        strictEqual(document.activeElement, rename());
      }),
    10_000
  );

  it.effect(
    "holds a tile busy while its change is pending, then changes the tiles and the list thumbnail together",
    () =>
      Effect.gen(function* () {
        const gate = yield* Deferred.make<void>();
        const held = canonicalHeldUntil(gate);
        yield* shown(held);
        yield* addParty("Dana");
        yield* upload(second);
        const promote = yield* Effect.promise(() => screen.findByRole("button", { name: "Make canonical" }));
        fireEvent.click(promote);
        strictEqual(promote.closest("li")?.getAttribute("aria-busy"), "true");
        strictEqual(promote.hasAttribute("disabled"), true);
        yield* Deferred.succeed(gate, undefined);
        yield* Effect.promise(() =>
          waitFor(
            () =>
              strictEqual(
                screen.getByText("Make another image canonical to remove this one.").closest("li"),
                screen.getAllByAltText("Reference")[1]?.closest("li")
              ),
            { timeout: 5_000 }
          )
        );
        const thumbnail = screen.getByAltText("Dana, canonical reference");
        strictEqual(thumbnail.getAttribute("src"), screen.getAllByAltText("Reference")[1]?.getAttribute("src"));
        strictEqual(screen.getAllByAltText("Reference")[1]?.closest("li")?.hasAttribute("aria-busy"), false);
      }),
    10_000
  );
});

const ServedOverHttp = RpcServer.layer(LabRpcs).pipe(
  Layer.provide(
    Layer.merge(
      PartyHandlers,
      SessionRpcs.toLayer({
        SessionList: () => Effect.succeed([]),
        SessionOpen: () => Effect.never,
        PlatformList: () => Effect.succeed([Vsco.installed()]),
      })
    )
  ),
  Layer.provide(stores),
  Layer.provide(RpcServer.layerProtocolHttp({ path: "/rpc" })),
  Layer.provide(RpcSerialization.layerNdjson)
);

const listening = Effect.acquireRelease(
  Effect.sync(() => HttpRouter.toWebHandler(ServedOverHttp, { disableLogger: true })),
  ({ dispose }) => Effect.promise(dispose)
);

const behindProxy = (
  server: (request: Request) => Promise<Response>,
  refusals: MutableRef.MutableRef<number>
): typeof globalThis.fetch =>
  Object.assign(
    (input: RequestInfo | URL, init?: RequestInit) =>
      MutableRef.getAndDecrement(refusals) > 0
        ? Promise.resolve(new Response(null, { status: 502, statusText: "Bad Gateway" }))
        : server(new Request(input, init)),
    { preconnect: constVoid }
  );

const reaching = (server: (request: Request) => Promise<Response>, refusals: MutableRef.MutableRef<number>) =>
  Layer.merge(
    LabClient.http.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch, behindProxy(server, refusals)))),
    Layer.succeed(Patience, Schedule.spaced(Duration.millis(100)).pipe(Schedule.upTo({ times: 3 })))
  );

const startedEarly = Effect.fn("startedEarly")(function* (refusals: MutableRef.MutableRef<number>) {
  const { handler } = yield* listening;
  render(
    <RegistryProvider initialValues={[[transport, reaching(handler, refusals)]]}>
      <App />
    </RegistryProvider>
  );
});

describe("the window opened before the library server listens", { concurrent: false }, () => {
  it.effect(
    "waits quietly for the server, then lists the parties and the platforms without a reload",
    () =>
      Effect.gen(function* () {
        yield* startedEarly(MutableRef.make(2));
        const waiting = yield* Effect.promise(() =>
          screen.findAllByText("Waiting for the library server", {}, { timeout: 5_000 })
        );
        strictEqual(waiting[0]?.getAttribute("role"), "status");
        yield* found("No parties yet");
        yield* found("vsco");
        strictEqual(screen.queryAllByText("Waiting for the library server").length, 0);
        strictEqual(screen.queryAllByRole("alert").length, 0);
      }).pipe(Effect.scoped),
    10_000
  );

  it.effect(
    "says the server did not answer once it stops waiting, and tries again on request",
    () =>
      Effect.gen(function* () {
        const refusals = MutableRef.make(Number.POSITIVE_INFINITY);
        yield* startedEarly(refusals);
        const again = yield* Effect.promise(() =>
          waitFor(
            () => {
              const offered = screen.getAllByRole("button", { name: "Try again" });
              strictEqual(offered.length, 2);
              return offered;
            },
            { timeout: 5_000 }
          )
        );
        strictEqual(screen.getAllByText("The library server did not answer.").length, 2);
        strictEqual(screen.queryAllByText("Waiting for the library server").length, 0);
        strictEqual(screen.queryByText("No parties yet"), null);
        MutableRef.set(refusals, 0);
        A.map(A.take(again, 1), (button) => fireEvent.click(button));
        yield* found("No parties yet");
        yield* found("vsco");
        strictEqual(screen.queryAllByRole("button", { name: "Try again" }).length, 0);
      }).pipe(Effect.scoped),
    10_000
  );
});
