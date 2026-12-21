// The test side of the checkout-subject rule (goals/prunable-product-leaves, seam 1): a test that
// reads a real repository file skips, naming what is missing, only when the checkout pruned the
// packet or workspace the file belongs to: a declared product leaf whose directory is gone. Any
// other absent subject, a typo or a renamed package included, leaves the test running, so its
// assertions fail exactly as before.

import {
  checkoutSubjectOfPath,
  isCheckoutPathPruned,
  loadCheckoutInventory,
  prunedCheckoutSubjects,
  prunedCheckoutSubjectsNote,
} from "@beep/repo-cli-kit/CheckoutSubject";
import { productLeaves } from "@beep/repo-cli-kit/ProductLeaves";
import { findRepoRoot } from "@beep/repo-utils/Root";
import { NodeServices } from "@effect/platform-node";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Str from "effect/String";
import type { CheckoutInventory, CheckoutSubject } from "@beep/repo-cli-kit/CheckoutSubject";
import type * as PlatformError from "effect/PlatformError";

/** The part of a Vitest test context that marks the running test skipped. */
type Skippable = { readonly skip: (note?: string) => void };

/** The current checkout's packets, workspaces and pruned product leaves, read through the ambient file system. */
export const currentCheckoutInventory = Effect.gen(function* () {
  const root = yield* findRepoRoot();
  return yield* loadCheckoutInventory(root, productLeaves);
});

/** The real checkout's inventory, for tests whose ambient file system is an in-memory one. */
export class CurrentCheckout extends Context.Service<CurrentCheckout, CheckoutInventory>()(
  "@beep/repo-cli/test/support/CheckoutSkip/CurrentCheckout"
) {}

/** Reads {@link CurrentCheckout} once from the real file system. */
export const CurrentCheckoutLive = Layer.effect(CurrentCheckout, currentCheckoutInventory).pipe(
  Layer.provide(NodeServices.layer)
);

/**
 * Skip the running test when `pruned` names any subject, with a note naming each one. Vitest's
 * skip throws, so the test stops here; with nothing pruned it returns and the test runs on.
 */
export const skipWhenPruned: {
  (pruned: ReadonlyArray<CheckoutSubject>): (ctx: Skippable) => void;
  (ctx: Skippable, pruned: ReadonlyArray<CheckoutSubject>): void;
} = dual(2, (ctx: Skippable, pruned: ReadonlyArray<CheckoutSubject>): void => {
  if (A.isReadonlyArrayNonEmpty(pruned)) {
    ctx.skip(prunedCheckoutSubjectsNote(pruned));
  }
});

/** Skip the running test when the checkout pruned one of `subjects`. */
export const skipWhenCheckoutPruned: {
  (inventory: CheckoutInventory, subjects: ReadonlyArray<CheckoutSubject>): (ctx: Skippable) => void;
  (ctx: Skippable, inventory: CheckoutInventory, subjects: ReadonlyArray<CheckoutSubject>): void;
} = dual(3, (ctx: Skippable, inventory: CheckoutInventory, subjects: ReadonlyArray<CheckoutSubject>): void =>
  skipWhenPruned(ctx, prunedCheckoutSubjects(inventory, subjects))
);

/**
 * Skip a file reader only when every input belongs to a pruned subject outside every keep carve-out.
 *
 * **Example** (Check a repository fixture)
 * ```ts
 * import { CheckoutInventory, packetRootsOf } from "@beep/repo-cli-kit/CheckoutSubject"
 * import * as HashMap from "effect/HashMap"
 * import { skipWhenCheckoutPathsPruned } from "./CheckoutSkip.ts"
 *
 * const inventory = CheckoutInventory.make({
 *   packets: packetRootsOf([]), workspaces: HashMap.empty(),
 *   prunedPackets: packetRootsOf([]), prunedWorkspaces: HashMap.empty()
 * })
 * skipWhenCheckoutPathsPruned({ skip: () => undefined }, inventory, ["renovate.json"])
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const skipWhenCheckoutPathsPruned: {
  (inventory: CheckoutInventory, paths: ReadonlyArray<string>): (ctx: Skippable) => void;
  (ctx: Skippable, inventory: CheckoutInventory, paths: ReadonlyArray<string>): void;
} = dual(3, (ctx: Skippable, inventory: CheckoutInventory, paths: ReadonlyArray<string>): void => {
  if (!A.every(paths, (path) => isCheckoutPathPruned(inventory, path))) return;
  skipWhenPruned(
    ctx,
    A.flatMap(paths, (path) => A.fromOption(checkoutSubjectOfPath(inventory, path)))
  );
});

/**
 * Keep directory-wide assertions strict when any existing descendant or literal kept input survives pruning.
 *
 * **Example** (Guard a directory fixture)
 * ```ts
 * import { CheckoutInventory, packetRootsOf } from "@beep/repo-cli-kit/CheckoutSubject"
 * import * as HashMap from "effect/HashMap"
 * import { skipWhenCheckoutDirectoryPruned } from "./CheckoutSkip.ts"
 *
 * const inventory = CheckoutInventory.make({
 *   packets: packetRootsOf([]), workspaces: HashMap.empty(),
 *   prunedPackets: packetRootsOf([]), prunedWorkspaces: HashMap.empty()
 * })
 * const guard = skipWhenCheckoutDirectoryPruned(
 *   { skip: () => undefined }, inventory, "/repo", "goals/demo", ["goals/demo/README.md"]
 * )
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const skipWhenCheckoutDirectoryPruned: {
  (
    inventory: CheckoutInventory,
    repoRoot: string,
    directory: string,
    requiredPaths: ReadonlyArray<string>
  ): (ctx: Skippable) => Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path>;
  (
    ctx: Skippable,
    inventory: CheckoutInventory,
    repoRoot: string,
    directory: string,
    requiredPaths: ReadonlyArray<string>
  ): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path>;
} = dual(
  5,
  Effect.fnUntraced(function* (
    ctx: Skippable,
    inventory: CheckoutInventory,
    repoRoot: string,
    directory: string,
    requiredPaths: ReadonlyArray<string>
  ) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const absoluteDirectory = path.join(repoRoot, directory);
    const exists = yield* fs.exists(absoluteDirectory);
    const info = exists ? yield* fs.stat(absoluteDirectory) : undefined;
    const entries = info?.type === "Directory" ? yield* fs.readDirectory(absoluteDirectory, { recursive: true }) : [];
    const keptPaths = A.map(
      A.filter(inventory.declaration.keep, (entry) => entry.isLiteral && Str.startsWith(`${directory}/`)(entry.path)),
      (entry) => entry.path
    );
    skipWhenCheckoutPathsPruned(ctx, inventory, [
      directory,
      ...requiredPaths,
      ...A.map(entries, (entry) => `${directory}/${entry}`),
      ...keptPaths,
    ]);
  })
);
