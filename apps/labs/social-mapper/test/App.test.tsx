// @vitest-environment jsdom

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
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as Ref from "effect/Ref";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as RpcServer from "effect/rpc/RpcServer";
import * as RpcTest from "effect/rpc/RpcTest";
import * as Schedule from "effect/Schedule";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { StrictMode } from "react";
import { App } from "@/App";
import { LabClient, Patience, transport } from "@/client/Client";
import { pageSize } from "@/client/Review.atoms";
import { Accounts } from "@/core/account";
import { AssetOrigin, Assets } from "@/core/asset";
import { Account as Seen } from "@/core/content";
import { Depictions } from "@/core/depiction";
import { Duplicates } from "@/core/duplicate";
import { Links } from "@/core/link";
import { Parties, PartyDraft, PartyProfile } from "@/core/party";
import { PostId, Posts, SlotNotFound } from "@/core/post";
import { LabRpcs, SessionRpcs } from "@/core/protocol";
import { PartyHandlers } from "@/core/protocol.layer";
import { MapMode } from "@/core/runs";
import * as Vsco from "@/core/sites/vsco";
import { StorageFailed } from "@/core/storage";
import { Surface, SurfaceKey } from "@/core/surface";
import { FetchFailed, SlotDownloads, SlotFailure, SlotReport } from "@/core/surface.download";
import { SurfaceBusy, SurfaceRuns } from "@/core/surface.runs";
import { grid, looks, mp4, png, readPost, TempStore } from "./store.layer.ts";
import type * as Sha256 from "@beep/schema/Sha256";
import type { PartyId } from "@beep/shared-domain/identity/Party";
import type { Depiction, ReviewWindow } from "@/core/depiction";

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

const PartlySaved = served.pipe(
  Layer.provide(
    Layer.mergeAll(
      TempStore,
      RunsStub,
      Layer.succeed(SlotDownloads, {
        surface: Effect.fn("SlotDownloads.surface")((_: SurfaceKey) =>
          Effect.succeed(
            SlotReport.make({
              saved: 1,
              held: 2,
              failures: [
                SlotFailure.make({
                  post: PostId.make("post:1"),
                  ordinal: 0,
                  problem: FetchFailed.make({ detail: "404 Not Found" }),
                }),
                SlotFailure.make({
                  post: PostId.make("post:2"),
                  ordinal: 1,
                  problem: SlotNotFound.make({ post: PostId.make("post:2"), ordinal: 1 }),
                }),
              ],
            })
          )
        ),
      })
    )
  )
);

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

const tileSaying = (text: string) => {
  const tile = screen.getByText(text).closest("li");
  return A.findFirstIndex(screen.getAllByAltText("Reference"), (image) => image.closest("li") === tile);
};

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
        strictEqual(screen.queryAllByText("No parties yet").length, 0);
        strictEqual(screen.queryAllByRole("dialog").length, 0);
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
          waitFor(() => strictEqual(screen.queryAllByText(/not a picture the lab can keep/).length, 0), {
            timeout: 5_000,
          })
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
        strictEqual(within(dialog).queryAllByRole("alert").length, 0);
        strictEqual(name.hasAttribute("aria-invalid"), false);
        fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
        const pictureAlert = yield* Effect.promise(() => within(dialog).findByRole("alert"));
        strictEqual(pictureAlert.closest("[data-slot=field]")?.contains(chooser), true);
        strictEqual(chooser.getAttribute("aria-invalid"), "true");
        strictEqual(describedBy(chooser), "Choose a picture of the party.");
        strictEqual(name.hasAttribute("aria-invalid"), false);
        fireEvent.change(chooser, { target: { files: [picture] } });
        strictEqual(within(dialog).queryAllByRole("alert").length, 0);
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
        strictEqual(screen.queryAllByRole("alert").length, 0);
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
        strictEqual(alert.textContent, "Dana already has that account linked. Remove it there first.");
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
        const promoted = promote.closest("li");
        promote.focus();
        fireEvent.click(promote);
        strictEqual(document.activeElement, promoted);
        yield* Effect.promise(() =>
          waitFor(() => deepStrictEqual(tileSaying("Make another image canonical to remove this one."), O.some(1)), {
            timeout: 5_000,
          })
        );
        const after = A.map(screen.getAllByAltText("Reference"), (image) => image.getAttribute("src"));
        deepStrictEqual(after, before);
        const keptRemove = removeOf(1);
        strictEqual(keptRemove === enabledRemove, false);
        strictEqual(keptRemove?.hasAttribute("disabled"), true);
        strictEqual(document.activeElement, promoted);
        const freed = removeOf(0);
        freed?.focus();
        fireEvent.click(freed ?? document.body);
        yield* Effect.promise(() =>
          waitFor(() => strictEqual(screen.getAllByAltText("Reference").length, 1), { timeout: 5_000 })
        );
        strictEqual(document.activeElement, screen.getByRole("list", { name: "Reference images" }));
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
          waitFor(() => deepStrictEqual(tileSaying("Make another image canonical to remove this one."), O.some(1)), {
            timeout: 5_000,
          })
        );
        const thumbnail = screen.getByAltText("Dana, canonical reference");
        strictEqual(thumbnail.getAttribute("src"), screen.getAllByAltText("Reference")[1]?.getAttribute("src"));
        strictEqual(screen.getAllByAltText("Reference")[1]?.closest("li")?.hasAttribute("aria-busy"), false);
      }),
    10_000
  );

  it.effect(
    "keeps the rename and the account form when the open party is chosen again",
    () =>
      Effect.gen(function* () {
        yield* shown();
        yield* addParty("Dana");
        fireEvent.click(screen.getByRole("button", { name: /Rename/ }));
        const name = yield* Effect.promise(() => screen.findByLabelText("New name"));
        fireEvent.change(name, { target: { value: "Dana Reyes" } });
        fireEvent.change(screen.getByLabelText("Profile address"), { target: { value: "https://vsco.co/dana" } });
        fireEvent.click(screen.getByRole("button", { name: /Dana, canonical reference/ }));
        strictEqual(screen.getByLabelText("New name") === screen.getByDisplayValue("Dana Reyes"), true);
        strictEqual(
          screen.getByLabelText("Profile address") === screen.getByDisplayValue("https://vsco.co/dana"),
          true
        );
      }),
    10_000
  );

  it.effect(
    "says how many files a download saved and why each of the others was not",
    () =>
      Effect.gen(function* () {
        yield* shown(PartlySaved);
        yield* addParty("Dana");
        yield* linkAddress("https://www.instagram.com/dana");
        const save = yield* Effect.promise(() =>
          screen.findAllByRole("button", { name: "Download" }, { timeout: 5_000 })
        );
        A.map(A.take(save, 1), (button) => fireEvent.click(button));
        const summary = yield* found("Saved 1 new file, 2 already held, 2 not saved.");
        strictEqual(summary.parentElement?.getAttribute("role"), "status");
        yield* found("post:1, file 1: the file could not be fetched (404 Not Found)");
        yield* found("post:2, file 2: the post no longer holds it");
        strictEqual(screen.getAllByRole("button", { name: "Download" }).length, save.length);
      }),
    10_000
  );
});

const ownHandle = { by: "id", id: "1", handle: "dana" } as const;

const reviewWorld = Effect.fn("reviewWorld")(function* (videos: number) {
  const parties = yield* Parties;
  const accounts = yield* Accounts;
  const links = yield* Links;
  const posts = yield* Posts;
  const assets = yield* Assets;
  const slot = (post: PostId, ordinal: number, bytes: Uint8Array) =>
    assets.ingest(bytes, AssetOrigin.cases.slot.make({ post, ordinal }));
  const reference = yield* assets.ingest(png(1, looks.flat), AssetOrigin.cases.upload.make({}));
  const created = yield* parties.create(PartyDraft.cases.Person.make({ label: "Dana" }), reference.asset.id);
  const party = PartyProfile.id(created);
  const own = yield* accounts.observe("instagram", Seen.cases.id.make({ id: "1", handle: O.some("dana") }));
  yield* links.declare(party, own.id);
  const tagged = SurfaceKey.make({ account: own.id, listing: grid("tagged") });
  const mine = SurfaceKey.make({ account: own.id, listing: grid("posts") });
  const gallery = yield* posts.record(
    tagged,
    readPost({
      source: "https://www.instagram.com/p/CxYz_12-aa",
      author: { by: "id", id: "2", handle: "poster" },
      media: [{ kind: "image" }, { kind: "image", tags: [{ account: ownHandle }] }, { kind: "video" }],
      publishedAt: 1_000,
    })
  );
  const ownPost = yield* posts.record(
    mine,
    readPost({
      source: "https://www.instagram.com/p/CxYz_12-cc",
      author: ownHandle,
      media: [
        { kind: "image" },
        { kind: "image" },
        ...A.map(A.take(A.range(0, videos), videos), () => ({ kind: "video" })),
      ],
    })
  );
  yield* slot(gallery.id, 0, png(12, looks.far));
  yield* slot(gallery.id, 1, png(13, looks.near));
  yield* slot(gallery.id, 2, mp4(14));
  yield* slot(ownPost.id, 0, png(13, looks.near));
  yield* slot(ownPost.id, 1, png(15, looks.far));
  yield* Effect.forEach(A.take(A.range(0, videos), videos), (at) => slot(ownPost.id, 2 + at, mp4(100 + at)), {
    concurrency: 1,
    discard: true,
  });
});

const seededStores = (videos: number) =>
  Layer.effectDiscard(reviewWorld(videos).pipe(Effect.orDie)).pipe(Layer.provideMerge(stores));

const Reviewing = served.pipe(Layer.provide(seededStores(0)));

const bareWorld = Effect.gen(function* () {
  const parties = yield* Parties;
  const assets = yield* Assets;
  const reference = yield* assets.ingest(png(1, looks.flat), AssetOrigin.cases.upload.make({}));
  yield* parties.create(PartyDraft.cases.Person.make({ label: "Dana" }), reference.asset.id);
});

const Unreviewed = served.pipe(
  Layer.provide(Layer.effectDiscard(bareWorld.pipe(Effect.orDie)).pipe(Layer.provideMerge(stores)))
);

const reviewHeldUntil = (gate: Deferred.Deferred<void>) =>
  served.pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.effect(
          Depictions,
          Effect.gen(function* () {
            const depictions = yield* Depictions;
            return {
              ...depictions,
              queue: Effect.fn("Depictions.queue")(function* () {
                yield* Deferred.await(gate);
                return yield* StorageFailed.make({ detail: "disk full" });
              }),
            };
          })
        ),
        Layer.effect(
          Duplicates,
          Effect.succeed({
            groups: Effect.fn("Duplicates.groups")(function* () {
              yield* Deferred.await(gate);
              return yield* StorageFailed.make({ detail: "disk full" });
            }),
          })
        )
      )
    ),
    Layer.provide(seededStores(0))
  );

const laterPagesHeldUntil = (gate: Deferred.Deferred<void>) =>
  served.pipe(
    Layer.provide(
      Layer.effect(
        Depictions,
        Effect.gen(function* () {
          const depictions = yield* Depictions;
          return {
            ...depictions,
            queue: Effect.fn("Depictions.queue")(function* (party: PartyId, window: ReviewWindow) {
              yield* Effect.when(Deferred.await(gate), Effect.succeed(window.limit > pageSize));
              return yield* depictions.queue(party, window);
            }),
          };
        })
      )
    ),
    Layer.provide(seededStores(50))
  );

const countingTallies = (tallies: MutableRef.MutableRef<number>) =>
  served.pipe(
    Layer.provide(
      Layer.effect(
        Depictions,
        Effect.gen(function* () {
          const depictions = yield* Depictions;
          return {
            ...depictions,
            tally: Effect.fn("Depictions.tally")(function* (party: PartyId) {
              MutableRef.update(tallies, (count) => count + 1);
              return yield* depictions.tally(party);
            }),
          };
        })
      )
    ),
    Layer.provide(seededStores(0))
  );

const countingWrites = (
  written: MutableRef.MutableRef<ReadonlyArray<string>>,
  hold: Effect.Effect<void> = Effect.void
) =>
  served.pipe(
    Layer.provide(
      Layer.effect(
        Depictions,
        Effect.gen(function* () {
          const depictions = yield* Depictions;
          const note = (entry: string) => Effect.sync(() => MutableRef.update(written, A.append(entry)));
          return {
            ...depictions,
            judge: Effect.fn("Depictions.judge")(function* (depiction: Depiction) {
              yield* note(`${depiction.asset}:${depiction.judgement.verdict}`);
              yield* hold;
              return yield* depictions.judge(depiction);
            }),
            clear: Effect.fn("Depictions.clear")(function* (party: PartyId, asset: Sha256.Sha256Hex) {
              yield* note(`${asset}:clear`);
              return yield* depictions.clear(party, asset);
            }),
          };
        })
      )
    ),
    Layer.provide(seededStores(0))
  );

const judgingOnce = (grouped: MutableRef.MutableRef<number>) =>
  served.pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.effect(
          Depictions,
          Effect.gen(function* () {
            const depictions = yield* Depictions;
            const judged = yield* Ref.make(0);
            return {
              ...depictions,
              judge: Effect.fn("Depictions.judge")(function* (depiction: Depiction) {
                const before = yield* Ref.getAndUpdate(judged, Num.increment);
                yield* Effect.when(
                  Effect.fail(StorageFailed.make({ detail: "disk full" })),
                  Effect.succeed(before > 0)
                );
                return yield* depictions.judge(depiction);
              }),
            };
          })
        ),
        Layer.effect(
          Duplicates,
          Effect.gen(function* () {
            const duplicates = yield* Duplicates;
            return {
              groups: Effect.fn("Duplicates.groups")(function* (party: PartyId) {
                MutableRef.increment(grouped);
                return yield* duplicates.groups(party);
              }),
            };
          })
        )
      )
    ),
    Layer.provide(seededStores(0))
  );

const openDana = Effect.fn("openDana")(function* (client: typeof InMemory) {
  render(
    <StrictMode>
      <RegistryProvider initialValues={[[transport, client]]}>
        <App />
      </RegistryProvider>
    </StrictMode>
  );
  const listed = yield* Effect.promise(() =>
    screen.findByRole("button", { name: /Dana, canonical reference/ }, { timeout: 5_000 })
  );
  fireEvent.click(listed);
  return yield* Effect.promise(() => screen.findByRole("region", { name: "Tagged review" }, { timeout: 5_000 }));
});

const pictures = (region: HTMLElement) =>
  Effect.promise(() => within(region).findAllByRole("listitem", { name: /^Picture / }, { timeout: 5_000 }));

const labelOf = (element: Element | null) => element?.getAttribute("aria-label") ?? "";

const labelsOf = (region: HTMLElement) =>
  A.map(within(region).getAllByRole("listitem", { name: /^Picture / }), labelOf);

const settle = (check: () => void) => Effect.promise(() => waitFor(check, { timeout: 5_000 }));

describe("a party's tagged review", { concurrent: false }, () => {
  it.effect(
    "lists each picture once with where it came from, a tag on the picture first",
    () =>
      Effect.gen(function* () {
        const region = yield* openDana(Reviewing);
        const tiles = yield* pictures(region);
        strictEqual(tiles.length, 4);
        const [first] = tiles;
        const lead = first === undefined ? region : first;
        strictEqual(within(lead).getByText("Tagged here").textContent, "Tagged here");
        strictEqual(within(lead).getByText("+1 more").textContent, "+1 more");
        strictEqual(within(lead).getByText("@poster").textContent, "@poster");
        strictEqual(within(lead).getByText(/found on tagged/).textContent, "1970-01-01 · found on tagged");
        strictEqual(
          within(lead).getByRole("link", { name: "Post" }).getAttribute("href"),
          "https://www.instagram.com/p/CxYz_12-aa"
        );
        const filter = within(region).getByRole("group", { name: "Review filter" });
        yield* settle(() =>
          strictEqual(within(filter).getByRole("button", { name: "Unjudged 4" }).getAttribute("aria-pressed"), "true")
        );
        strictEqual(within(region).getAllByRole("button", { name: "Use as reference image" }).length, 3);
        strictEqual(within(region).getAllByText(/^Undated/).length, 1);
        deepStrictEqual(labelsOf(region), [
          "Picture 1, Unjudged",
          "Picture 2, Unjudged",
          "Picture 3, Unjudged",
          "Picture 4, Unjudged",
        ]);
      }),
    15_000
  );

  it.effect(
    "judges a picture in place with its buttons and the keys, and counts each state",
    () =>
      Effect.gen(function* () {
        const region = yield* openDana(Reviewing);
        const tiles = yield* pictures(region);
        const sources = A.map(tiles, (tile) => tile.querySelector("img, video")?.getAttribute("src"));
        const at = (index: number) => within(region).getAllByRole("listitem", { name: /^Picture / })[index] ?? region;
        fireEvent.click(within(at(0)).getByRole("button", { name: "Depicted" }));
        yield* settle(() => strictEqual(labelOf(at(0)), "Picture 1, Depicted"));
        strictEqual(within(at(0)).getByRole("button", { name: "Depicted" }).getAttribute("aria-pressed"), "true");
        yield* settle(() => within(region).getByRole("button", { name: "Depicted 1" }));
        fireEvent.click(within(at(0)).getByRole("button", { name: "Depicted" }));
        fireEvent.keyDown(at(1), { key: "x" });
        yield* settle(() => strictEqual(labelOf(at(1)), "Picture 2, Absent"));
        yield* settle(() => within(region).getByRole("button", { name: "Absent 1" }));
        within(region).getByRole("button", { name: "Unjudged 2" });
        at(1).focus();
        fireEvent.keyDown(at(1), { key: "ArrowRight" });
        strictEqual(labelOf(document.activeElement), "Picture 3, Unjudged");
        strictEqual(at(2).getAttribute("tabindex"), "0");
        fireEvent.keyDown(at(2), { key: "End" });
        strictEqual(labelOf(document.activeElement), "Picture 4, Unjudged");
        fireEvent.keyDown(at(3), { key: "ArrowDown" });
        strictEqual(labelOf(document.activeElement), "Picture 4, Unjudged");
        fireEvent.keyDown(at(3), { key: "Home" });
        strictEqual(labelOf(document.activeElement), "Picture 1, Depicted");
        fireEvent.keyDown(at(0), { key: "ArrowUp" });
        fireEvent.keyDown(at(0), { key: "ArrowLeft" });
        strictEqual(labelOf(document.activeElement), "Picture 1, Depicted");
        fireEvent.keyDown(at(0), { key: "k", ctrlKey: true });
        fireEvent.keyDown(at(0), { key: "q" });
        fireEvent.keyDown(at(0), { key: "c" });
        yield* settle(() => strictEqual(labelOf(at(0)), "Picture 1, Unjudged"));
        yield* settle(() => within(region).getByRole("button", { name: "Unjudged 3" }));
        fireEvent.keyDown(at(2), { key: "K" });
        yield* settle(() => strictEqual(labelOf(at(2)), "Picture 3, Depicted"));
        fireEvent.keyDown(at(2), { key: "X" });
        yield* settle(() => strictEqual(labelOf(at(2)), "Picture 3, Absent"));
        fireEvent.keyDown(at(2), { key: "C" });
        yield* settle(() => strictEqual(labelOf(at(2)), "Picture 3, Unjudged"));
        fireEvent.click(within(at(1)).getByRole("button", { name: "Clear judgement" }));
        yield* settle(() => strictEqual(labelOf(at(1)), "Picture 2, Unjudged"));
        deepStrictEqual(
          A.map(within(region).getAllByRole("listitem", { name: /^Picture / }), (tile) =>
            tile.querySelector("img, video")?.getAttribute("src")
          ),
          sources
        );
      }),
    15_000
  );

  it.effect(
    "shows one state at a time and keeps a picture judged away in place until the state changes",
    () =>
      Effect.gen(function* () {
        const region = yield* openDana(Reviewing);
        const tiles = yield* pictures(region);
        const dimmed = A.map(tiles, (tile) => tile.firstElementChild?.classList.contains("opacity-60"));
        fireEvent.click(within(tiles[0] ?? region).getByRole("button", { name: "Absent" }));
        yield* settle(() => within(region).getByRole("button", { name: "Absent 1" }));
        within(region).getByText("1 judged here stays until you change the filter.");
        deepStrictEqual(dimmed, [false, false, false, false]);
        deepStrictEqual(
          A.map(tiles, (tile) => tile.firstElementChild?.classList.contains("opacity-60")),
          [true, false, false, false]
        );
        fireEvent.click(within(tiles[1] ?? region).getByRole("button", { name: "Absent" }));
        yield* settle(() => within(region).getByRole("button", { name: "Absent 2" }));
        within(region).getByText("2 judged here stay until you change the filter.");
        strictEqual(labelsOf(region).length, 4);
        fireEvent.click(within(region).getByRole("button", { name: "Absent 2" }));
        yield* settle(() => deepStrictEqual(labelsOf(region), ["Picture 1, Absent", "Picture 2, Absent"]));
        strictEqual(within(region).queryAllByText(/judged here/).length, 0);
        fireEvent.click(within(region).getByRole("button", { name: "Absent 2" }));
        strictEqual(within(region).getByRole("button", { name: "Absent 2" }).getAttribute("aria-pressed"), "true");
        fireEvent.click(within(region).getByRole("button", { name: "Depicted 0" }));
        yield* Effect.promise(() => within(region).findByText("No depicted pictures.", {}, { timeout: 5_000 }));
        fireEvent.click(within(region).getByRole("button", { name: "Unjudged 2" }));
        yield* settle(() => strictEqual(labelsOf(region).length, 2));
      }),
    15_000
  );

  it.effect(
    "reads a further page only when asked",
    () =>
      Effect.gen(function* () {
        const gate = yield* Deferred.make<void>();
        const region = yield* gate.pipe(laterPagesHeldUntil, openDana);
        yield* settle(() => strictEqual(labelsOf(region).length, 48));
        fireEvent.click(within(region).getByRole("button", { name: "Load more" }));
        yield* Effect.promise(() => within(region).findByRole("button", { name: "Loading" }));
        yield* Deferred.succeed(gate, undefined);
        yield* settle(() => strictEqual(labelsOf(region).length, 54));
        strictEqual(within(region).queryAllByRole("button", { name: "Load more" }).length, 0);
      }),
    20_000
  );

  it.effect(
    "adds a reviewed picture to the reference images",
    () =>
      Effect.gen(function* () {
        const region = yield* openDana(Reviewing);
        const [first] = yield* pictures(region);
        const tile = first ?? region;
        strictEqual(screen.getAllByAltText("Reference").length, 1);
        const promote = within(tile).getByRole("button", { name: "Use as reference image" });
        promote.focus();
        fireEvent.click(promote);
        yield* settle(() => strictEqual(screen.getAllByAltText("Reference").length, 2));
        yield* settle(() => strictEqual(within(tile).getAllByText("Reference").length, 1));
        strictEqual(document.activeElement, tile);
        strictEqual(within(region).getAllByRole("button", { name: "Use as reference image" }).length, 2);
      }),
    15_000
  );

  it.effect(
    "holds a picture judged absent back from the reference images and says why",
    () =>
      Effect.gen(function* () {
        const region = yield* openDana(Reviewing);
        const [first] = yield* pictures(region);
        const tile = first ?? region;
        fireEvent.click(within(tile).getByRole("button", { name: "Absent" }));
        yield* settle(() => strictEqual(tile.getAttribute("data-state"), "absent"));
        yield* settle(() => strictEqual(tile.getAttribute("aria-busy"), null));
        const held = within(tile).getByRole("button", { name: "Use as reference image" });
        strictEqual(held.getAttribute("aria-disabled"), "true");
        strictEqual(describedBy(held), "Judged absent. Clear the judgement to use it.");
        fireEvent.click(held);
        fireEvent.click(within(tile).getByRole("button", { name: "Clear judgement" }));
        yield* settle(() => strictEqual(tile.getAttribute("data-state"), "unjudged"));
        yield* settle(() => strictEqual(tile.getAttribute("aria-busy"), null));
        const offered = within(tile).getByRole("button", { name: "Use as reference image" });
        strictEqual(offered.getAttribute("aria-disabled"), null);
        strictEqual(offered.getAttribute("aria-describedby"), null);
        strictEqual(screen.getAllByAltText("Reference").length, 1);
      }),
    15_000
  );

  it.effect(
    "shows a picture saving and holds its buttons and keys, keeping the keyboard, until the verdict is written",
    () =>
      Effect.gen(function* () {
        const gate = yield* Deferred.make<void>();
        const written = MutableRef.make<ReadonlyArray<string>>([]);
        const region = yield* openDana(countingWrites(written, Deferred.await(gate)));
        const [first] = yield* pictures(region);
        const tile = first ?? region;
        const saving = within(tile).getByText("Saving");
        strictEqual(saving.classList.contains("invisible"), true);
        const depicted = within(tile).getByRole("button", { name: "Depicted" });
        depicted.focus();
        fireEvent.click(depicted);
        yield* settle(() => strictEqual(tile.getAttribute("aria-busy"), "true"));
        strictEqual(saving.classList.contains("invisible"), false);
        strictEqual(depicted.getAttribute("aria-disabled"), "true");
        strictEqual(depicted.hasAttribute("disabled"), false);
        strictEqual(document.activeElement, depicted);
        fireEvent.keyDown(tile, { key: "x" });
        fireEvent.click(within(tile).getByRole("button", { name: "Absent" }));
        yield* Deferred.succeed(gate, undefined);
        yield* settle(() => strictEqual(tile.getAttribute("aria-busy"), null));
        strictEqual(tile.getAttribute("data-state"), "depicted");
        strictEqual(saving.classList.contains("invisible"), true);
        strictEqual(depicted.getAttribute("aria-disabled"), null);
        strictEqual(document.activeElement, depicted);
        deepStrictEqual(A.map(MutableRef.get(written), Str.slice(64)), [":depicted"]);
      }),
    15_000
  );

  it.effect(
    "holds the review's height when the state changes, until the page scrolls",
    () =>
      Effect.gen(function* () {
        const region = yield* openDana(Reviewing);
        yield* pictures(region);
        const filter = within(region).getByRole("group", { name: "Review filter" });
        const card = filter.parentElement?.parentElement ?? region;
        card.getBoundingClientRect = () => new DOMRect(0, 0, 0, 640);
        fireEvent.click(within(filter).getByRole("button", { name: "Absent 0" }));
        yield* Effect.promise(() => within(region).findByText("No absent pictures.", {}, { timeout: 5_000 }));
        strictEqual(card.style.minHeight, "640px");
        fireEvent.scroll(window);
        strictEqual(card.style.minHeight, "");
      }),
    15_000
  );

  it.effect(
    "says in one line that a party has no pictures to review yet",
    () =>
      Effect.gen(function* () {
        const region = yield* openDana(Unreviewed);
        yield* Effect.promise(() =>
          within(region).findByText(
            "No pictures to review yet. Map and download a listing to find some.",
            {},
            {
              timeout: 5_000,
            }
          )
        );
        strictEqual(within(region).queryAllByRole("group", { name: "Review filter" }).length, 0);
        strictEqual(region.querySelectorAll("kbd").length, 0);
      }),
    15_000
  );

  it.effect(
    "counts the review again when the party's reference images change",
    () =>
      Effect.gen(function* () {
        const tallies = MutableRef.make(0);
        const region = yield* tallies.pipe(countingTallies, openDana);
        const [first] = yield* pictures(region);
        const before = MutableRef.get(tallies);
        fireEvent.click(within(first ?? region).getByRole("button", { name: "Use as reference image" }));
        yield* settle(() => strictEqual(MutableRef.get(tallies) > before, true));
      }),
    15_000
  );

  it.effect(
    "leaves a video's own keys to the video",
    () =>
      Effect.gen(function* () {
        const written = MutableRef.make<ReadonlyArray<string>>([]);
        const region = yield* written.pipe(countingWrites, openDana);
        const [first] = yield* pictures(region);
        const tile = first ?? region;
        const video = document.createElement("video");
        tile.append(video);
        fireEvent.keyDown(video, { key: "k" });
        fireEvent.keyDown(video, { key: "ArrowRight" });
        strictEqual(tile.getAttribute("aria-busy"), null);
        deepStrictEqual(MutableRef.get(written), []);
        video.remove();
      }),
    15_000
  );

  it.effect(
    "keeps a copy's fresh verdict when the group's verdict reaches it afterwards",
    () =>
      Effect.gen(function* () {
        const gate = yield* Deferred.make<void>();
        const hold = MutableRef.make<Effect.Effect<void>>(Effect.void);
        const written = MutableRef.make<ReadonlyArray<string>>([]);
        const review = yield* openDana(
          countingWrites(
            written,
            Effect.suspend(() => MutableRef.get(hold))
          )
        );
        const copies = yield* Effect.promise(() => screen.findByRole("region", { name: "Duplicates" }));
        const tiles = yield* pictures(review);
        const groups = yield* Effect.promise(() =>
          within(copies).findAllByRole("listitem", { name: /^Group of / }, { timeout: 5_000 })
        );
        const shownIn = (group: HTMLElement) => {
          const held = A.map(A.fromIterable(group.querySelectorAll("img")), (image) => image.getAttribute("src"));
          return A.filter(tiles, (each) => A.contains(held, each.querySelector("img")?.getAttribute("src")));
        };
        const [first, tile] = O.getOrThrow(
          A.findFirst(A.map(groups, shownIn), (both): both is [HTMLElement, HTMLElement] => both.length === 2)
        );
        fireEvent.click(within(first).getByRole("button", { name: "Depicted" }));
        const apply = yield* Effect.promise(() =>
          within(copies).findByRole("button", { name: "Apply to group" }, { timeout: 5_000 })
        );
        yield* settle(() => strictEqual(first.getAttribute("aria-busy"), null));
        MutableRef.set(hold, Deferred.await(gate));
        fireEvent.click(within(tile).getByRole("button", { name: "Absent" }));
        yield* settle(() => strictEqual(tile.getAttribute("aria-busy"), "true"));
        fireEvent.click(apply);
        yield* Deferred.succeed(gate, undefined);
        yield* settle(() => strictEqual(tile.getAttribute("data-state"), "absent"));
        yield* settle(() => strictEqual(within(copies).queryAllByRole("button", { name: "Apply to group" }).length, 0));
        yield* settle(() => strictEqual(tile.getAttribute("aria-busy"), null));
        strictEqual(tile.getAttribute("data-state"), "absent");
        deepStrictEqual(A.map(MutableRef.get(written), Str.slice(64)), [":depicted", ":absent"]);
      }),
    15_000
  );

  it.effect(
    "groups near-identical copies and carries an agreed verdict to the rest only when asked",
    () =>
      Effect.gen(function* () {
        const review = yield* openDana(Reviewing);
        const copies = yield* Effect.promise(() => screen.findByRole("region", { name: "Duplicates" }));
        const groups = yield* Effect.promise(() =>
          within(copies).findAllByRole("listitem", { name: /^Group of / }, { timeout: 5_000 })
        );
        deepStrictEqual(A.map(groups, labelOf), ["Group of 2 copies", "Group of 2 copies"]);
        strictEqual(within(copies).getAllByText("2 posts").length, 1);
        strictEqual(within(copies).getAllByText("Uploaded").length, 1);
        strictEqual(within(copies).queryAllByRole("button", { name: "Apply to group" }).length, 0);
        const [first] = yield* pictures(review);
        fireEvent.click(within(first ?? review).getByRole("button", { name: "Depicted" }));
        const apply = yield* Effect.promise(() =>
          within(copies).findByRole("button", { name: "Apply to group" }, { timeout: 5_000 })
        );
        strictEqual(describedBy(apply), "Marks 1 unjudged copy depicted.");
        apply.focus();
        fireEvent.click(apply);
        yield* settle(() => strictEqual(within(copies).queryAllByRole("button", { name: "Apply to group" }).length, 0));
        yield* settle(() => strictEqual(within(copies).getAllByText("Depicted").length, 2));
        strictEqual(within(copies).getByRole("status").textContent, "Applied to 1 copy");
        strictEqual(
          A.some(groups, (group) => group === document.activeElement),
          true
        );
      }),
    15_000
  );

  it.effect(
    "sends each judgement once, without sending earlier pictures' judgements again",
    () =>
      Effect.gen(function* () {
        const written = MutableRef.make<ReadonlyArray<string>>([]);
        const region = yield* written.pipe(countingWrites, openDana);
        const at = (index: number) => within(region).getAllByRole("listitem", { name: /^Picture / })[index] ?? region;
        yield* pictures(region);
        fireEvent.click(within(at(0)).getByRole("button", { name: "Depicted" }));
        yield* settle(() => strictEqual(at(0).getAttribute("aria-busy"), null));
        fireEvent.click(within(at(1)).getByRole("button", { name: "Absent" }));
        yield* settle(() => strictEqual(at(1).getAttribute("data-state"), "absent"));
        yield* settle(() => strictEqual(at(1).getAttribute("aria-busy"), null));
        fireEvent.click(within(at(1)).getByRole("button", { name: "Clear judgement" }));
        yield* settle(() => strictEqual(at(1).getAttribute("data-state"), "unjudged"));
        yield* settle(() => strictEqual(at(1).getAttribute("aria-busy"), null));
        deepStrictEqual(A.map(MutableRef.get(written), Str.slice(64)), [":depicted", ":absent", ":clear"]);
      }),
    15_000
  );

  it.effect(
    "keeps a group's offer when its verdict could not be carried to the rest",
    () =>
      Effect.gen(function* () {
        const grouped = MutableRef.make(0);
        const review = yield* grouped.pipe(judgingOnce, openDana);
        const copies = yield* Effect.promise(() => screen.findByRole("region", { name: "Duplicates" }));
        const [first] = yield* pictures(review);
        fireEvent.click(within(first ?? review).getByRole("button", { name: "Depicted" }));
        const apply = yield* Effect.promise(() =>
          within(copies).findByRole("button", { name: "Apply to group" }, { timeout: 5_000 })
        );
        const before = MutableRef.get(grouped);
        fireEvent.click(apply);
        yield* Effect.promise(() => within(copies).findByText("The library could not be written: disk full"));
        yield* settle(() => strictEqual(MutableRef.get(grouped), before + 1));
        yield* settle(() => strictEqual(within(copies).getAllByRole("button", { name: "Apply to group" }).length, 1));
      }),
    15_000
  );

  it.effect(
    "says the review and the duplicates are being read, then why they could not be",
    () =>
      Effect.gen(function* () {
        const gate = yield* Deferred.make<void>();
        const region = yield* gate.pipe(reviewHeldUntil, openDana);
        yield* Effect.promise(() => within(region).findByText("Reading the review"));
        const copies = screen.getByRole("region", { name: "Duplicates" });
        yield* Effect.promise(() => within(copies).findByText("Reading the duplicates"));
        yield* Deferred.succeed(gate, undefined);
        yield* Effect.promise(() => within(region).findByText("The library could not be written: disk full"));
        yield* Effect.promise(() => within(copies).findByText("The library could not be written: disk full"));
        strictEqual(within(region).queryAllByText("Reading the review").length, 0);
        strictEqual(within(copies).queryAllByText("Reading the duplicates").length, 0);
      }),
    15_000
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
  refuses: (body: string) => Promise<boolean>
): typeof globalThis.fetch =>
  Object.assign(
    (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      return request
        .clone()
        .text()
        .then(refuses)
        .then((refused) =>
          refused ? new Response(null, { status: 502, statusText: "Bad Gateway" }) : server(request)
        );
    },
    { preconnect: constVoid }
  );

const opened = (
  server: (request: Request) => Promise<Response>,
  refuses: (body: string) => Promise<boolean>,
  times = 3
) =>
  render(
    <RegistryProvider
      initialValues={[
        [
          transport,
          Layer.merge(
            LabClient.http.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch, behindProxy(server, refuses)))),
            Layer.succeed(Patience, Schedule.spaced(Duration.millis(100)).pipe(Schedule.upTo({ times })))
          ),
        ],
      ]}
    >
      <App />
    </RegistryProvider>
  );

const whileDown = (down: MutableRef.MutableRef<boolean>) => () => Promise.resolve(MutableRef.get(down));

const answering = () => Promise.resolve(false);

const asking = (tag: string) => (body: string) => Str.includes(`"tag":"${tag}"`)(body);

const sentTimes = (sent: MutableRef.MutableRef<ReadonlyArray<string>>, tag: string) =>
  sent.pipe(MutableRef.get, A.filter(asking(tag)), A.length);

describe("the window over the library server's HTTP route", { concurrent: false }, () => {
  it.effect(
    "waits quietly for a server that is not listening yet, then lists the parties and the platforms without a reload",
    () =>
      Effect.gen(function* () {
        const { handler } = yield* listening;
        const down = MutableRef.make(true);
        opened(handler, whileDown(down), 50);
        const waiting = yield* Effect.promise(() =>
          screen.findAllByText("Waiting for the library server", {}, { timeout: 5_000 })
        );
        strictEqual(waiting[0]?.getAttribute("role"), "status");
        MutableRef.set(down, false);
        yield* found("No parties yet");
        yield* found("vsco");
        strictEqual(screen.queryAllByText("Waiting for the library server").length, 0);
        strictEqual(screen.queryAllByRole("alert").length, 0);
      }),
    10_000
  );

  it.effect(
    "says the server did not answer once it stops waiting, and tries again on request",
    () =>
      Effect.gen(function* () {
        const { handler } = yield* listening;
        const down = MutableRef.make(true);
        opened(handler, whileDown(down));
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
        strictEqual(screen.queryAllByText("No parties yet").length, 0);
        MutableRef.set(down, false);
        A.map(A.take(again, 1), (button) => fireEvent.click(button));
        yield* found("No parties yet");
        yield* found("vsco");
        strictEqual(screen.queryAllByRole("button", { name: "Try again" }).length, 0);
      }),
    10_000
  );

  it.effect(
    "reopens the party kept in the address when the window is opened again",
    () =>
      Effect.gen(function* () {
        const { handler } = yield* listening;
        opened(handler, answering);
        yield* found("No parties yet");
        yield* addParty("Dana");
        strictEqual(new URLSearchParams(window.location.search).get("party"), "1");
        cleanup();
        opened(handler, answering);
        const heading = yield* Effect.promise(() => screen.findByRole("heading", { name: "Dana" }, { timeout: 5_000 }));
        strictEqual(heading.textContent, "Dana");
      }),
    10_000
  );

  it.effect(
    "closes the dialog once the party is made, even when the list cannot be read again, so it is made once",
    () =>
      Effect.gen(function* () {
        const { handler } = yield* listening;
        const down = MutableRef.make(false);
        const sent = MutableRef.make<ReadonlyArray<string>>([]);
        opened(handler, (body) => {
          MutableRef.update(sent, A.append(body));
          return Promise.resolve(MutableRef.get(down) && asking("PartyList")(body));
        });
        yield* found("No parties yet");
        MutableRef.set(down, true);
        fireEvent.click(screen.getByRole("button", { name: "Add party" }));
        const dialog = yield* Effect.promise(() => screen.findByRole("dialog"));
        fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Dana" } });
        fireEvent.change(within(dialog).getByLabelText("Picture"), { target: { files: [picture] } });
        fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
        const again = yield* Effect.promise(() =>
          screen.findAllByRole("button", { name: "Try again" }, { timeout: 5_000 })
        );
        strictEqual(screen.queryAllByRole("dialog").length, 0);
        strictEqual(screen.queryAllByRole("button", { name: "Add" }).length, 0);
        strictEqual(sentTimes(sent, "PartyCreate"), 1);
        MutableRef.set(down, false);
        A.map(A.take(again, 1), (button) => fireEvent.click(button));
        yield* Effect.promise(() => screen.findByRole("heading", { name: "Dana" }, { timeout: 5_000 }));
        strictEqual(screen.getAllByRole("button", { name: /Dana, canonical reference/ }).length, 1);
        strictEqual(sentTimes(sent, "PartyCreate"), 1);
      }),
    10_000
  );

  it.effect(
    "keeps an address typed while the previous one is being added",
    () =>
      Effect.gen(function* () {
        const { handler } = yield* listening;
        const declared = yield* Deferred.make<void>();
        const context = yield* Effect.context<never>();
        const held = Effect.runPromiseWith(context);
        opened(handler, (body) =>
          asking("LinkDeclare")(body) ? declared.pipe(Deferred.await, held).then(() => false) : Promise.resolve(false)
        );
        yield* found("No parties yet");
        yield* addParty("Dana");
        yield* linkAddress("https://www.instagram.com/first");
        fireEvent.change(screen.getByLabelText("Profile address"), {
          target: { value: "https://www.instagram.com/second" },
        });
        yield* Deferred.succeed(declared, undefined);
        yield* found("@first");
        strictEqual(
          screen.getByLabelText("Profile address"),
          screen.getByDisplayValue("https://www.instagram.com/second")
        );
      }),
    10_000
  );
});
