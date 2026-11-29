/**
 * Effect service wrapper for Playwright browser contexts, including pages,
 * storage state, tracing, credentials, and event streams.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $PlaywrightId } from "@beep/identity/packages";
import * as Context from "effect/Context";
import * as Wrappers from "./internal/wrappers.ts";
import type * as Effect from "effect/Effect";
import type * as O from "effect/Option";
import type { BrowserContext as CoreBrowserContext } from "playwright";
import type { BrowserShape } from "./Browser.ts";
import type { ClockShape } from "./Clock.ts";
import type { CredentialsShape } from "./Credentials.ts";
import type { BrowserContextEventStream } from "./internal/wrappers.ts";
import type { PageShape } from "./Page.ts";
import type { PlaywrightError } from "./PlaywrightError.ts";
import type { PageFunction } from "./PlaywrightTypes.ts";
import type { TracingShape } from "./Tracing.ts";

const $I = $PlaywrightId.create("BrowserContext");

/**
 * Effect-friendly operations for an isolated Playwright browser context.
 *
 * **When to use**
 *
 * Use to isolate cookies, permissions, storage, pages, and tracing within one
 * browser. Contexts created by `Browser.newContext` are scoped and
 * close automatically when their scope ends.
 *
 * @category models
 * @since 0.0.0
 */
export interface BrowserContextShape {
  /**
   * Sets the cookies for the browser context.
   *
   * @see {@link CoreBrowserContext.addCookies} for the wrapped Playwright method.
   */
  readonly addCookies: (
    cookies: Parameters<CoreBrowserContext["addCookies"]>[0]
  ) => Effect.Effect<void, PlaywrightError>;
  /**
   * Adds a script which would be evaluated in one of the following scenarios:
   * - Whenever a page is created in the browser context or is navigated.
   * - Whenever a child frame is attached or navigated. In this case, the script is evaluated in the context of the newly attached frame.
   *
   * @see {@link CoreBrowserContext.addInitScript} for the wrapped Playwright method.
   */
  readonly addInitScript: <Arg>(
    script: PageFunction<Arg, unknown> | { path?: string; content?: string },
    arg?: Arg,
    options?: Parameters<CoreBrowserContext["addInitScript"]>[2]
  ) => Effect.Effect<void, PlaywrightError>;
  /**
   * Returns the browser that the context belongs to.
   *
   * @see {@link CoreBrowserContext.browser} for the wrapped Playwright method.
   */
  readonly browser: () => O.Option<BrowserShape>;
  /**
   * Clears the cookies from the browser context.
   *
   * @see {@link CoreBrowserContext.clearCookies} for the wrapped Playwright method.
   */
  readonly clearCookies: (options?: {
    name?: string | RegExp;
    domain?: string | RegExp;
    path?: string | RegExp;
  }) => Effect.Effect<void, PlaywrightError>;
  /**
   * Clears the permissions from the browser context.
   *
   * @see {@link CoreBrowserContext.clearPermissions} for the wrapped Playwright method.
   */
  readonly clearPermissions: Effect.Effect<void, PlaywrightError>;
  /**
   * Access the clock.
   *
   * @see {@link CoreBrowserContext.clock} for the wrapped Playwright property.
   */
  readonly clock: ClockShape;
  /**
   * Closes the browser context.
   *
   * @see {@link CoreBrowserContext.close} for the wrapped Playwright method.
   */
  readonly close: Effect.Effect<void, PlaywrightError>;
  /**
   * Returns the cookies for the browser context.
   *
   * @see {@link CoreBrowserContext.cookies} for the wrapped Playwright method.
   */
  readonly cookies: (
    urls?: string | string[]
  ) => Effect.Effect<Awaited<ReturnType<CoreBrowserContext["cookies"]>>, PlaywrightError>;
  /**
   * Access the virtual WebAuthn credentials manager.
   *
   * @see {@link CoreBrowserContext.credentials} for the wrapped Playwright property.
   */
  readonly credentials: CredentialsShape;
  /**
   * Streams browser-context events after adapting their payloads to wrapper
   * values.
   *
   * **Details**
   *
   * Event listeners are removed when stream consumption ends. The stream also
   * ends when the browser context closes.
   *
   * @see {@link CoreBrowserContext.on} for the wrapped Playwright method.
   */
  readonly eventStream: BrowserContextEventStream;
  /**
   * Grants permissions to the browser context.
   *
   * @see {@link CoreBrowserContext.grantPermissions} for the wrapped Playwright method.
   */
  readonly grantPermissions: (
    permissions: Parameters<CoreBrowserContext["grantPermissions"]>[0],
    options?: Parameters<CoreBrowserContext["grantPermissions"]>[1]
  ) => Effect.Effect<void, PlaywrightError>;
  /**
   * Indicates that the browser context is in the process of closing or has already been closed.
   *
   * @see {@link CoreBrowserContext.isClosed} for the wrapped Playwright method.
   */
  readonly isClosed: () => boolean;
  /**
   * Opens a new page in the browser context.
   *
   * @see {@link CoreBrowserContext.newPage} for the wrapped Playwright method.
   */
  readonly newPage: Effect.Effect<PageShape, PlaywrightError>;
  /**
   * Returns the list of all open pages in the browser context.
   *
   * @see {@link CoreBrowserContext.pages} for the wrapped Playwright method.
   */
  readonly pages: () => Array<PageShape>;
  /**
   * Sets the default navigation timeout for the browser context.
   *
   * @see {@link CoreBrowserContext.setDefaultNavigationTimeout} for the wrapped Playwright method.
   */
  readonly setDefaultNavigationTimeout: (timeout: number) => void;
  /**
   * Sets the default timeout for the browser context.
   *
   * @see {@link CoreBrowserContext.setDefaultTimeout} for the wrapped Playwright method.
   */
  readonly setDefaultTimeout: (timeout: number) => void;
  /**
   * Sets the extra HTTP headers for the browser context.
   *
   * @see {@link CoreBrowserContext.setExtraHTTPHeaders} for the wrapped Playwright method.
   */
  readonly setExtraHTTPHeaders: (
    headers: Parameters<CoreBrowserContext["setExtraHTTPHeaders"]>[0]
  ) => Effect.Effect<void, PlaywrightError>;
  /**
   * Sets the geolocation for the browser context.
   *
   * @see {@link CoreBrowserContext.setGeolocation} for the wrapped Playwright method.
   */
  readonly setGeolocation: (
    geolocation: Parameters<CoreBrowserContext["setGeolocation"]>[0]
  ) => Effect.Effect<void, PlaywrightError>;
  /**
   * Sets the offline state for the browser context.
   *
   * @see {@link CoreBrowserContext.setOffline} for the wrapped Playwright method.
   */
  readonly setOffline: (offline: boolean) => Effect.Effect<void, PlaywrightError>;
  /**
   * Sets the storage state for the browser context.
   *
   * @see {@link CoreBrowserContext.setStorageState} for the wrapped Playwright method.
   */
  readonly setStorageState: (
    options: Parameters<CoreBrowserContext["setStorageState"]>[0]
  ) => Effect.Effect<void, PlaywrightError>;
  /**
   * Returns storage state for this browser context, contains current cookies, local storage snapshot and IndexedDB
   * snapshot.
   *
   * @see {@link CoreBrowserContext.storageState} for the wrapped Playwright method.
   */
  readonly storageState: (
    options?: Parameters<CoreBrowserContext["storageState"]>[0]
  ) => Effect.Effect<Awaited<ReturnType<CoreBrowserContext["storageState"]>>, PlaywrightError>;
  /**
   * Access the tracing.
   *
   * @see {@link CoreBrowserContext.tracing} for the wrapped Playwright property.
   */
  readonly tracing: TracingShape;
}

/**
 * Service for the active {@link BrowserContextShape}.
 *
 * **Example** (Open a page in the provided context)
 *
 * ```ts
 * import { BrowserContext } from "@beep/playwright"
 * import * as Effect from "effect/Effect"
 *
 * const opened = Effect.gen(function* () {
 *   const context = yield* BrowserContext
 *   const page = yield* context.newPage
 *   yield* page.setContent("<h1>Effect</h1>")
 * })
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class BrowserContext extends Context.Service<BrowserContext, BrowserContextShape>()($I`BrowserContext`) {}

/**
 * Creates a `BrowserContext` from a Playwright `BrowserContext` instance.
 *
 * **Example** (Wrap a native browser context)
 *
 * ```ts
 * import { makeBrowserContext } from "@beep/playwright"
 * import type { BrowserContext } from "playwright"
 *
 * const openPage = (context: BrowserContext) => makeBrowserContext(context).newPage
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const makeBrowserContext: (context: CoreBrowserContext) => BrowserContextShape = Wrappers.makeBrowserContext;
