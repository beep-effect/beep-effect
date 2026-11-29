import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { flow, identity } from "effect/Function";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import { makeClock } from "../Clock.ts";
import { makeCredentials } from "../Credentials.ts";
import { makeKeyboard } from "../Keyboard.ts";
import { makeMouse } from "../Mouse.ts";
import { wrapError } from "../PlaywrightError.ts";
import { makeScreencast } from "../Screencast.ts";
import { makeTouchscreen } from "../Touchscreen.ts";
import { makeTracing } from "../Tracing.ts";
import { makeWebMCP } from "../WebMCP.ts";
import { makeWebStorage } from "../WebStorage.ts";
import { useHelper } from "./use.ts";
import type { LazyArg } from "effect/Function";
import type {
  ConsoleMessage,
  Browser as CoreBrowser,
  BrowserContext as CoreBrowserContext,
  Dialog as CoreDialog,
  Download as CoreDownload,
  FileChooser as CoreFileChooser,
  Frame as CoreFrame,
  FrameLocator as CoreFrameLocator,
  Locator as CoreLocator,
  Page as CorePage,
  Request as CoreRequest,
  Response as CoreResponse,
  Worker as CoreWorker,
  JSHandle,
  WebError,
  WebSocket,
} from "playwright";
import type { BrowserShape } from "../Browser.ts";
import type { BrowserContextShape } from "../BrowserContext.ts";
import type {
  DialogShape,
  DownloadShape,
  FileChooserShape,
  RequestShape,
  ResponseShape,
  WorkerShape,
} from "../Common.ts";
import type { FrameShape } from "../Frame.ts";
import type { FrameLocatorShape } from "../FrameLocator.ts";
import type { LocatorShape } from "../Locator.ts";
import type { PageEventMap, PageShape } from "../Page.ts";
import type { PlaywrightError } from "../PlaywrightError.ts";
import type { PageFunction, Unboxed } from "../PlaywrightTypes.ts";
import type { PatchedEvents } from "./events.ts";

type Subscription = readonly [subscribe: LazyArg<unknown>, unsubscribe: LazyArg<unknown>];

type EventListeners<Events> = {
  readonly [K in keyof Events]: (listener: (value: Events[K]) => void) => Subscription;
};

type EventMappings<Events, Values extends { readonly [K in keyof Events]: unknown }> = {
  readonly [K in keyof Events]: (value: Events[K]) => Values[K];
};

interface BrowserEvents {
  readonly context: CoreBrowserContext;
  readonly disconnected: CoreBrowser;
}

interface BrowserEventValues {
  readonly context: BrowserContextShape;
  readonly disconnected: BrowserShape;
}

/** @internal */
export type BrowserEventStream = <K extends keyof BrowserEvents>(event: K) => Stream.Stream<BrowserEventValues[K]>;

interface SharedEvents {
  readonly console: ConsoleMessage;
  readonly dialog: CoreDialog;
  readonly dialogclosed: CoreDialog;
  readonly download: CoreDownload;
  readonly frameattached: CoreFrame;
  readonly framedetached: CoreFrame;
  readonly framenavigated: CoreFrame;
  readonly request: CoreRequest;
  readonly requestfailed: CoreRequest;
  readonly requestfinished: CoreRequest;
  readonly response: CoreResponse;
}

interface SharedEventValues {
  readonly console: ConsoleMessage;
  readonly dialog: DialogShape;
  readonly dialogclosed: DialogShape;
  readonly download: DownloadShape;
  readonly frameattached: FrameShape;
  readonly framedetached: FrameShape;
  readonly framenavigated: FrameShape;
  readonly request: RequestShape;
  readonly requestfailed: RequestShape;
  readonly requestfinished: RequestShape;
  readonly response: ResponseShape;
}

interface BrowserContextEvents extends SharedEvents {
  readonly backgroundpage: CorePage;
  readonly close: CoreBrowserContext;
  readonly page: CorePage;
  readonly pageclose: CorePage;
  readonly pageload: CorePage;
  readonly serviceworker: CoreWorker;
  readonly weberror: WebError;
}

interface BrowserContextEventValues extends SharedEventValues {
  readonly backgroundpage: PageShape;
  readonly close: BrowserContextShape;
  readonly page: PageShape;
  readonly pageclose: PageShape;
  readonly pageload: PageShape;
  readonly serviceworker: WorkerShape;
  readonly weberror: WebError;
}

/** @internal */
export type BrowserContextEventStream = <K extends keyof BrowserContextEvents>(
  event: K
) => Stream.Stream<BrowserContextEventValues[K]>;

interface CorePageEventMap extends SharedEvents {
  readonly close: CorePage;
  readonly crash: CorePage;
  readonly domcontentloaded: CorePage;
  readonly filechooser: CoreFileChooser;
  readonly load: CorePage;
  readonly pageerror: Error;
  readonly popup: CorePage;
  readonly websocket: WebSocket;
  readonly worker: CoreWorker;
}

type PageWithPatchedEvents = PatchedEvents<CorePage, CorePageEventMap>;

const closingEventStream = <A>(
  listen: (listener: (value: A) => void) => Subscription,
  onClose: (end: LazyArg<void>) => Subscription
): Stream.Stream<A> =>
  Stream.callback<A>((queue) => {
    const [subscribe, unsubscribe] = listen((value) => {
      Queue.offerUnsafe(queue, value);
    });
    const [watchClose, unwatchClose] = onClose(() => {
      Queue.endUnsafe(queue);
    });
    return Effect.acquireRelease(
      Effect.sync(() => {
        subscribe();
        watchClose();
      }),
      () =>
        Effect.sync(() => {
          unsubscribe();
          unwatchClose();
        })
    );
  });

const unwrapLocator = <Native extends string | CoreLocator>(value: Native | LocatorShape): Native | CoreLocator =>
  P.hasProperty(value, "_raw") ? value._raw : value;

const browserEventListeners = (browser: CoreBrowser): EventListeners<BrowserEvents> => ({
  disconnected: (listener) => [() => browser.on("disconnected", listener), () => browser.off("disconnected", listener)],
  context: (listener) => [() => browser.on("context", listener), () => browser.off("context", listener)],
});

/** @internal */
export const makeBrowser = (browser: CoreBrowser): BrowserShape => {
  const use = useHelper(browser);
  const listeners = browserEventListeners(browser);

  return {
    newPage: Effect.fn("Browser.newPage")((options) => use((b) => b.newPage(options).then(makePage))),
    close: use((b) => b.close()),
    contexts: () => A.map(browser.contexts(), makeBrowserContext),
    newContext: Effect.fn("Browser.newContext")((options) =>
      Effect.acquireRelease(
        use((b) => b.newContext(options).then(makeBrowserContext)),
        (context) => context.close.pipe(Effect.ignore({ log: true }))
      )
    ),
    browserType: () => browser.browserType(),
    version: () => browser.version(),
    isConnected: () => browser.isConnected(),
    bind: Effect.fn("Browser.bind")((title, options) => use((b) => b.bind(title, options))),
    unbind: use((b) => b.unbind()),
    eventStream: <K extends keyof BrowserEvents>(event: K) =>
      closingEventStream(listeners[event], (end) => [
        () => browser.once("disconnected", end),
        () => browser.off("disconnected", end),
      ]).pipe(Stream.map((value) => browserEventMappings[event](value))),
    use,
  };
};

const contextEventListeners = (context: CoreBrowserContext): EventListeners<BrowserContextEvents> => ({
  backgroundpage: (listener) => [
    () => context.on("backgroundpage", listener),
    () => context.off("backgroundpage", listener),
  ],
  close: (listener) => [() => context.on("close", listener), () => context.off("close", listener)],
  console: (listener) => [() => context.on("console", listener), () => context.off("console", listener)],
  dialog: (listener) => [() => context.on("dialog", listener), () => context.off("dialog", listener)],
  dialogclosed: (listener) => [() => context.on("dialogclosed", listener), () => context.off("dialogclosed", listener)],
  download: (listener) => [() => context.on("download", listener), () => context.off("download", listener)],
  frameattached: (listener) => [
    () => context.on("frameattached", listener),
    () => context.off("frameattached", listener),
  ],
  framedetached: (listener) => [
    () => context.on("framedetached", listener),
    () => context.off("framedetached", listener),
  ],
  framenavigated: (listener) => [
    () => context.on("framenavigated", listener),
    () => context.off("framenavigated", listener),
  ],
  page: (listener) => [() => context.on("page", listener), () => context.off("page", listener)],
  pageclose: (listener) => [() => context.on("pageclose", listener), () => context.off("pageclose", listener)],
  pageload: (listener) => [() => context.on("pageload", listener), () => context.off("pageload", listener)],
  request: (listener) => [() => context.on("request", listener), () => context.off("request", listener)],
  requestfailed: (listener) => [
    () => context.on("requestfailed", listener),
    () => context.off("requestfailed", listener),
  ],
  requestfinished: (listener) => [
    () => context.on("requestfinished", listener),
    () => context.off("requestfinished", listener),
  ],
  response: (listener) => [() => context.on("response", listener), () => context.off("response", listener)],
  serviceworker: (listener) => [
    () => context.on("serviceworker", listener),
    () => context.off("serviceworker", listener),
  ],
  weberror: (listener) => [() => context.on("weberror", listener), () => context.off("weberror", listener)],
});

/** @internal */
export const makeBrowserContext = (context: CoreBrowserContext): BrowserContextShape => {
  const use = useHelper(context);
  const listeners = contextEventListeners(context);

  return {
    clock: makeClock(context.clock),
    credentials: makeCredentials(context.credentials),
    tracing: makeTracing(context.tracing),
    pages: () => A.map(context.pages(), makePage),
    newPage: use((c) => c.newPage().then(makePage)),
    close: use((c) => c.close()),
    isClosed: () => context.isClosed(),
    addInitScript: Effect.fn("BrowserContext.addInitScript")(
      <Arg>(
        script: PageFunction<Arg, unknown> | { path?: string; content?: string },
        arg?: Arg,
        options?: Parameters<CoreBrowserContext["addInitScript"]>[2]
      ) =>
        use((c) => c.addInitScript<Arg>(script as Parameters<typeof c.addInitScript<Arg>>[0], arg, options)).pipe(
          Effect.asVoid
        )
    ),
    browser: () => O.map(O.fromNullishOr(context.browser()), makeBrowser),
    clearCookies: Effect.fn("BrowserContext.clearCookies")((options) => use((c) => c.clearCookies(options))),
    clearPermissions: use((c) => c.clearPermissions()),
    cookies: Effect.fn("BrowserContext.cookies")((urls) => use((c) => c.cookies(urls))),
    addCookies: Effect.fn("BrowserContext.addCookies")((cookies) => use((c) => c.addCookies(cookies))),
    grantPermissions: Effect.fn("BrowserContext.grantPermissions")((permissions, options) =>
      use((c) => c.grantPermissions(permissions, options))
    ),
    setExtraHTTPHeaders: Effect.fn("BrowserContext.setExtraHTTPHeaders")((headers) =>
      use((c) => c.setExtraHTTPHeaders(headers))
    ),
    setGeolocation: Effect.fn("BrowserContext.setGeolocation")((geolocation) =>
      use((c) => c.setGeolocation(geolocation))
    ),
    setOffline: Effect.fn("BrowserContext.setOffline")((offline) => use((c) => c.setOffline(offline))),
    setDefaultNavigationTimeout: (timeout) => context.setDefaultNavigationTimeout(timeout),
    setDefaultTimeout: (timeout) => context.setDefaultTimeout(timeout),
    storageState: Effect.fn("BrowserContext.storageState")((options) => use((c) => c.storageState(options))),
    setStorageState: Effect.fn("BrowserContext.setStorageState")((options) => use((c) => c.setStorageState(options))),
    eventStream: <K extends keyof BrowserContextEvents>(event: K) =>
      closingEventStream(listeners[event], (end) => [
        () => context.once("close", end),
        () => context.off("close", end),
      ]).pipe(Stream.map((value) => contextEventMappings[event](value))),
  };
};

/** @internal */
export const makeRequest = (request: CoreRequest): RequestShape => {
  const use = useHelper(request);

  return {
    allHeaders: use((r) => r.allHeaders()),
    existingResponse: () => O.fromNullishOr(request.existingResponse()).pipe(O.map(makeResponse)),
    failure: () => O.fromNullishOr(request.failure()),
    frame: Effect.try({ try: () => makeFrame(request.frame()), catch: wrapError }),
    headerValue: Effect.fn("Request.headerValue")((name) =>
      use((r) => r.headerValue(name)).pipe(Effect.map(O.fromNullishOr))
    ),
    headers: () => request.headers(),
    headersArray: use((r) => r.headersArray()),
    isNavigationRequest: () => request.isNavigationRequest(),
    method: () => request.method(),
    postData: () => O.fromNullishOr(request.postData()),
    postDataBuffer: () => O.fromNullishOr(request.postDataBuffer()),
    postDataJSON: Effect.try({ try: () => request.postDataJSON(), catch: wrapError }).pipe(Effect.map(O.fromNullishOr)),
    redirectedFrom: () => O.fromNullishOr(request.redirectedFrom()).pipe(O.map(makeRequest)),
    redirectedTo: () => O.fromNullishOr(request.redirectedTo()).pipe(O.map(makeRequest)),
    resourceType: () => request.resourceType(),
    response: use((r) => r.response()).pipe(Effect.map(O.fromNullishOr), Effect.map(O.map(makeResponse))),
    serviceWorker: () => O.fromNullishOr(request.serviceWorker()).pipe(O.map(makeWorker)),
    sizes: use((r) => r.sizes()),
    timing: () => request.timing(),
    url: () => request.url(),
  };
};

/** @internal */
export const makeResponse = (response: CoreResponse): ResponseShape => {
  const use = useHelper(response);

  return {
    allHeaders: use((r) => r.allHeaders()),
    body: use((r) => r.body()),
    finished: use((r) => r.finished()),
    frame: Effect.try({ try: () => makeFrame(response.frame()), catch: wrapError }),
    fromServiceWorker: () => response.fromServiceWorker(),
    headers: () => response.headers(),
    headersArray: use((r) => r.headersArray()),
    headerValue: Effect.fn("Response.headerValue")((name) =>
      use((r) => r.headerValue(name)).pipe(Effect.map(O.fromNullishOr))
    ),
    headerValues: Effect.fn("Response.headerValues")((name) => use((r) => r.headerValues(name))),
    httpVersion: use((r) => r.httpVersion()),
    json: use((r) => r.json()),
    ok: () => response.ok(),
    request: () => makeRequest(response.request()),
    securityDetails: use((r) => r.securityDetails()).pipe(Effect.map(O.fromNullishOr)),
    serverAddr: use((r) => r.serverAddr()).pipe(Effect.map(O.fromNullishOr)),
    status: () => response.status(),
    statusText: () => response.statusText(),
    text: use((r) => r.text()),
    url: () => response.url(),
  };
};

/** @internal */
export const makeWorker = (worker: CoreWorker): WorkerShape => {
  const use = useHelper(worker);

  return {
    evaluate: Effect.fn("Worker.evaluate")(<R, Arg>(pageFunction: PageFunction<Arg, R>, arg?: Arg) =>
      use((w) =>
        w.evaluate<R, Arg | undefined>(
          pageFunction as unknown as Parameters<typeof w.evaluate<R, Arg | undefined>>[0],
          arg
        )
      )
    ),
    url: () => worker.url(),
  };
};

/** @internal */
export const makeDialog = (dialog: CoreDialog): DialogShape => {
  const use = useHelper(dialog);

  return {
    accept: Effect.fn("Dialog.accept")((promptText) => use((d) => d.accept(promptText))),
    defaultValue: () => dialog.defaultValue(),
    dismiss: use((d) => d.dismiss()),
    message: () => dialog.message(),
    page: () => O.fromNullishOr(dialog.page()).pipe(O.map(makePage)),
    type: () => dialog.type(),
  };
};

/** @internal */
export const makeFileChooser = (fileChooser: CoreFileChooser): FileChooserShape => {
  const use = useHelper(fileChooser);

  return {
    element: () => fileChooser.element(),
    isMultiple: () => fileChooser.isMultiple(),
    page: () => makePage(fileChooser.page()),
    setFiles: Effect.fn("FileChooser.setFiles")((files, options) => use((f) => f.setFiles(files, options))),
  };
};

/** @internal */
export const makeDownload = (download: CoreDownload): DownloadShape => {
  const use = useHelper(download);

  return {
    cancel: use((d) => d.cancel()),
    stream: use((d) => d.createReadStream()).pipe(
      Effect.map((readable) => Stream.fromAsyncIterable<Uint8Array, PlaywrightError>(readable, wrapError)),
      Stream.unwrap
    ),
    delete: use((d) => d.delete()),
    failure: use((d) => d.failure()).pipe(Effect.map(O.fromNullishOr)),
    page: () => makePage(download.page()),
    path: use((d) => d.path()).pipe(Effect.map(O.fromNullishOr)),
    saveAs: Effect.fn("Download.saveAs")((path) => use((d) => d.saveAs(path))),
    suggestedFilename: () => download.suggestedFilename(),
    url: () => download.url(),
    use,
  };
};

/** @internal */
export const makeFrame = (frame: CoreFrame): FrameShape => {
  const use = useHelper(frame);

  return {
    goto: Effect.fn("Frame.goto")((url, options) =>
      use((f) => f.goto(url, options)).pipe(Effect.map(O.fromNullishOr), Effect.map(O.map(makeResponse)))
    ),
    waitForURL: Effect.fn("Frame.waitForURL")((url, options) => use((f) => f.waitForURL(url, options))),
    waitForLoadState: Effect.fn("Frame.waitForLoadState")((state, options) =>
      use((f) => f.waitForLoadState(state, options))
    ),
    evaluate: Effect.fn("Frame.evaluate")(
      <R, Arg = void>(
        pageFunction: PageFunction<Arg, R>,
        arg?: Arg,
        options?: Parameters<CoreFrame["evaluate"]>[2]
      ): Effect.Effect<R, PlaywrightError> =>
        use((f) =>
          f.evaluate<R, Arg | undefined>(
            pageFunction as unknown as Parameters<typeof f.evaluate<R, Arg | undefined>>[0],
            arg,
            options
          )
        )
    ),
    title: use((f) => f.title()),
    use,
    locator: (selector, options) => makeLocator(frame.locator(selector, options)),
    frameLocator: (selector) => makeFrameLocator(frame.frameLocator(selector)),
    getByRole: (role, options) => makeLocator(frame.getByRole(role, options)),
    getByText: (text, options) => makeLocator(frame.getByText(text, options)),
    getByLabel: (label, options) => makeLocator(frame.getByLabel(label, options)),
    getByTestId: (testId) => makeLocator(frame.getByTestId(testId)),
    getByPlaceholder: (text, options) => makeLocator(frame.getByPlaceholder(text, options)),
    getByAltText: (text, options) => makeLocator(frame.getByAltText(text, options)),
    getByTitle: (text, options) => makeLocator(frame.getByTitle(text, options)),
    page: () => makePage(frame.page()),
    parentFrame: () => O.fromNullishOr(frame.parentFrame()).pipe(O.map(makeFrame)),
    childFrames: () => A.map(frame.childFrames(), makeFrame),
    isDetached: () => frame.isDetached(),
    waitForTimeout: Effect.fn("Frame.waitForTimeout")((timeout) => use((f) => f.waitForTimeout(timeout))),
    setContent: Effect.fn("Frame.setContent")((html, options) => use((f) => f.setContent(html, options))),
    url: () => frame.url(),
    content: Effect.fn("Frame.content")((options) => use((f) => f.content(options))),
    webmcp: makeWebMCP(frame.webmcp),
    frameElement: use((f) => f.frameElement()),
    name: () => frame.name(),
    click: Effect.fn("Frame.click")((selector, options) => use((f) => f.click(selector, options))),
  };
};

/** @internal */
export const makeFrameLocator = (frameLocator: CoreFrameLocator): FrameLocatorShape => ({
  _raw: frameLocator,
  first: () => makeFrameLocator(frameLocator.first()),
  frameLocator: (selector) => makeFrameLocator(frameLocator.frameLocator(selector)),
  last: () => makeFrameLocator(frameLocator.last()),
  nth: (index) => makeFrameLocator(frameLocator.nth(index)),
  owner: () => makeLocator(frameLocator.owner()),
  locator: (selectorOrLocator, options) => makeLocator(frameLocator.locator(unwrapLocator(selectorOrLocator), options)),
  getByRole: (role, options) => makeLocator(frameLocator.getByRole(role, options)),
  getByText: (text, options) => makeLocator(frameLocator.getByText(text, options)),
  getByLabel: (text, options) => makeLocator(frameLocator.getByLabel(text, options)),
  getByPlaceholder: (text, options) => makeLocator(frameLocator.getByPlaceholder(text, options)),
  getByAltText: (text, options) => makeLocator(frameLocator.getByAltText(text, options)),
  getByTitle: (text, options) => makeLocator(frameLocator.getByTitle(text, options)),
  getByTestId: (testId) => makeLocator(frameLocator.getByTestId(testId)),
});

/** @internal */
export const makeLocator = (locator: CoreLocator): LocatorShape => {
  const use = useHelper(locator);
  const unwrap = unwrapLocator<CoreLocator>;

  return {
    _raw: locator,
    click: Effect.fn("Locator.click")((options) => use((l) => l.click(options))),
    check: Effect.fn("Locator.check")((options) => use((l) => l.check(options))),
    fill: Effect.fn("Locator.fill")((value, options) => use((l) => l.fill(value, options))),
    getAttribute: Effect.fn("Locator.getAttribute")((name, options) => use((l) => l.getAttribute(name, options))),
    innerText: Effect.fn("Locator.innerText")((options) => use((l) => l.innerText(options))),
    innerHTML: Effect.fn("Locator.innerHTML")((options) => use((l) => l.innerHTML(options))),
    inputValue: Effect.fn("Locator.inputValue")((options) => use((l) => l.inputValue(options))),
    textContent: Effect.fn("Locator.textContent")((options) => use((l) => l.textContent(options))),
    allInnerTexts: use((l) => l.allInnerTexts()),
    allTextContents: use((l) => l.allTextContents()),
    ariaSnapshot: Effect.fn("Locator.ariaSnapshot")((options) => use((l) => l.ariaSnapshot(options))),
    ariaSnapshotJSON: Effect.fn("Locator.ariaSnapshotJSON")((options) => use((l) => l.ariaSnapshotJSON(options))),
    boundingBox: Effect.fn("Locator.boundingBox")((options) =>
      use((l) => l.boundingBox(options)).pipe(Effect.map(O.fromNullishOr))
    ),
    describe: (description) => makeLocator(locator.describe(description)),
    description: () => O.fromNullishOr(locator.description()),
    count: use((l) => l.count()),
    first: () => makeLocator(locator.first()),
    last: () => makeLocator(locator.last()),
    nth: (index) => makeLocator(locator.nth(index)),
    all: use((l) => l.all()).pipe(Effect.map(A.map(makeLocator))),
    and: (locatorOrService) => makeLocator(locator.and(unwrap(locatorOrService))),
    contentFrame: () => makeFrameLocator(locator.contentFrame()),
    filter: (options) => makeLocator(locator.filter(options)),
    frameLocator: (selector) => makeFrameLocator(locator.frameLocator(selector)),
    or: (locatorOrService) => makeLocator(locator.or(unwrap(locatorOrService))),
    within: (locatorOrService) => makeLocator(locator.within(unwrap(locatorOrService))),
    page: () => makePage(locator.page()),
    locator: (selectorOrLocator, options) =>
      makeLocator(
        P.isString(selectorOrLocator)
          ? locator.locator(selectorOrLocator, options)
          : locator.locator(unwrap(selectorOrLocator), options)
      ),
    getByRole: (role, options) => makeLocator(locator.getByRole(role, options)),
    getByText: (text, options) => makeLocator(locator.getByText(text, options)),
    getByLabel: (text, options) => makeLocator(locator.getByLabel(text, options)),
    getByPlaceholder: (text, options) => makeLocator(locator.getByPlaceholder(text, options)),
    getByAltText: (text, options) => makeLocator(locator.getByAltText(text, options)),
    getByTitle: (text, options) => makeLocator(locator.getByTitle(text, options)),
    getByTestId: (testId) => makeLocator(locator.getByTestId(testId)),
    isChecked: Effect.fn("Locator.isChecked")((options) => use((l) => l.isChecked(options))),
    isDisabled: Effect.fn("Locator.isDisabled")((options) => use((l) => l.isDisabled(options))),
    isEditable: Effect.fn("Locator.isEditable")((options) => use((l) => l.isEditable(options))),
    isEnabled: Effect.fn("Locator.isEnabled")((options) => use((l) => l.isEnabled(options))),
    isHidden: Effect.fn("Locator.isHidden")((options) => use((l) => l.isHidden(options))),
    isVisible: Effect.fn("Locator.isVisible")((options) => use((l) => l.isVisible(options))),
    visible: () => makeLocator(locator.visible()),
    waitFor: Effect.fn("Locator.waitFor")((options) => use((l) => l.waitFor(options))),
    waitForFunction: Effect.fn("Locator.waitForFunction")(
      <R, Arg = void, E extends SVGElement | HTMLElement = SVGElement | HTMLElement>(
        pageFunction: (element: E, arg: Unboxed<Arg>) => R | Promise<R>,
        arg?: Arg,
        options?: Parameters<CoreLocator["waitForFunction"]>[2]
      ) =>
        use((l) =>
          l.waitForFunction<Arg, E>(
            pageFunction as unknown as Parameters<typeof l.waitForFunction<Arg, E>>[0],
            arg,
            options
          )
        )
    ),
    evaluate: Effect.fn("Locator.evaluate")(
      <R, Arg = void, E extends SVGElement | HTMLElement = SVGElement | HTMLElement>(
        pageFunction: (element: E, arg: Unboxed<Arg>) => R | Promise<R>,
        arg?: Arg,
        options?: Parameters<CoreLocator["evaluate"]>[2]
      ) =>
        use((l) =>
          l.evaluate<R, Arg, E>(pageFunction as unknown as Parameters<typeof l.evaluate<R, Arg, E>>[0], arg, options)
        )
    ),
    evaluateAll: Effect.fn("Locator.evaluateAll")(
      <R, Arg = void, E extends SVGElement | HTMLElement = SVGElement | HTMLElement>(
        pageFunction: (elements: E[], arg: Unboxed<Arg>) => R | Promise<R>,
        arg?: Arg
      ) =>
        use((l) =>
          l.evaluateAll<R, Arg, E>(pageFunction as unknown as Parameters<typeof l.evaluateAll<R, Arg, E>>[0], arg)
        )
    ),
    evaluateHandle: Effect.fn("Locator.evaluateHandle")(
      <R, Arg = void, E extends SVGElement | HTMLElement = SVGElement | HTMLElement>(
        pageFunction: (element: E, arg: Unboxed<Arg>) => R | Promise<R>,
        arg?: Arg,
        options?: Parameters<CoreLocator["evaluateHandle"]>[2]
      ): Effect.Effect<JSHandle<R>, PlaywrightError> =>
        use((l) =>
          l.evaluateHandle<R, Arg, E>(
            pageFunction as unknown as Parameters<typeof l.evaluateHandle<R, Arg, E>>[0],
            arg,
            options
          )
        )
    ),
    elementHandle: Effect.fn("Locator.elementHandle")((options) =>
      use((l) => l.elementHandle(options)).pipe(Effect.map(O.fromNullishOr))
    ),
    elementHandles: use((l) => l.elementHandles()),
    highlight: Effect.fn("Locator.highlight")((options) => use((l) => l.highlight(options))),
    hideHighlight: use((l) => l.hideHighlight()),
    drop: Effect.fn("Locator.drop")((data, options) => use((l) => l.drop(data, options))),
    normalize: use((l) => l.normalize()).pipe(Effect.map(makeLocator)),
    screenshot: Effect.fn("Locator.screenshot")((options) => use((l) => l.screenshot(options))),
    blur: Effect.fn("Locator.blur")((options) => use((l) => l.blur(options))),
    clear: Effect.fn("Locator.clear")((options) => use((l) => l.clear(options))),
    dblclick: Effect.fn("Locator.dblclick")((options) => use((l) => l.dblclick(options))),
    dispatchEvent: Effect.fn("Locator.dispatchEvent")((type, eventInit, options) =>
      use((l) => l.dispatchEvent(type, eventInit, options))
    ),
    dragTo: Effect.fn("Locator.dragTo")((target, options) => use((l) => l.dragTo(unwrap(target), options))),
    focus: Effect.fn("Locator.focus")((options) => use((l) => l.focus(options))),
    hover: Effect.fn("Locator.hover")((options) => use((l) => l.hover(options))),
    press: Effect.fn("Locator.press")((key, options) => use((l) => l.press(key, options))),
    pressSequentially: Effect.fn("Locator.pressSequentially")((text, options) =>
      use((l) => l.pressSequentially(text, options))
    ),
    scrollIntoViewIfNeeded: Effect.fn("Locator.scrollIntoViewIfNeeded")((options) =>
      use((l) => l.scrollIntoViewIfNeeded(options))
    ),
    selectOption: Effect.fn("Locator.selectOption")((values, options) => use((l) => l.selectOption(values, options))),
    selectText: Effect.fn("Locator.selectText")((options) => use((l) => l.selectText(options))),
    setChecked: Effect.fn("Locator.setChecked")((checked, options) => use((l) => l.setChecked(checked, options))),
    setInputFiles: Effect.fn("Locator.setInputFiles")((files, options) => use((l) => l.setInputFiles(files, options))),
    tap: Effect.fn("Locator.tap")((options) => use((l) => l.tap(options))),
    uncheck: Effect.fn("Locator.uncheck")((options) => use((l) => l.uncheck(options))),
    toString: () => locator.toString(),
    use,
  };
};

/** @internal */
export const makePage = (page: CorePage): PageShape => {
  const events = page as PageWithPatchedEvents;
  const use = useHelper(page);
  const optionalResponse = Effect.map(flow(O.fromNullishOr<CoreResponse | null>, O.map(makeResponse)));
  const expose = Effect.fnUntraced(function* <A, E, R, Args extends unknown[]>(
    name: string,
    effectFn: (...args: Args) => Effect.Effect<A, E, R>
  ): Effect.fn.Return<void, PlaywrightError, R> {
    const context = yield* Effect.context<R>();
    const runPromise = Effect.runPromiseWith(context);
    yield* use((p) => p.exposeFunction(name, (...args: Args) => runPromise(effectFn(...args))));
  });

  return {
    clock: makeClock(page.clock),
    localStorage: makeWebStorage(page.localStorage),
    keyboard: makeKeyboard(page.keyboard),
    mouse: makeMouse(page.mouse),
    touchscreen: makeTouchscreen(page.touchscreen),
    screencast: makeScreencast(page.screencast),
    sessionStorage: makeWebStorage(page.sessionStorage),
    webmcp: makeWebMCP(page.webmcp),
    goto: Effect.fn("Page.goto")((url, options) => use((p) => p.goto(url, options)), optionalResponse),
    setContent: Effect.fn("Page.setContent")((html, options) => use((p) => p.setContent(html, options))),
    waitForTimeout: Effect.fn("Page.waitForTimeout")((timeout) => use((p) => p.waitForTimeout(timeout))),
    setDefaultNavigationTimeout: (timeout) => page.setDefaultNavigationTimeout(timeout),
    setDefaultTimeout: (timeout) => page.setDefaultTimeout(timeout),
    setExtraHTTPHeaders: Effect.fn("Page.setExtraHTTPHeaders")((headers) => use((p) => p.setExtraHTTPHeaders(headers))),
    setViewportSize: Effect.fn("Page.setViewportSize")((viewportSize) => use((p) => p.setViewportSize(viewportSize))),
    viewportSize: () => O.fromNullishOr(page.viewportSize()),
    waitForURL: Effect.fn("Page.waitForURL")((url, options) => use((p) => p.waitForURL(url, options))),
    waitForLoadState: Effect.fn("Page.waitForLoadState")((state, options) =>
      use((p) => p.waitForLoadState(state, options))
    ),
    title: use((p) => p.title()),
    content: Effect.fn("Page.content")((options) => use((p) => p.content(options))),
    evaluate: Effect.fn("Page.evaluate")(function* <R, Arg = void>(
      pageFunction: PageFunction<Arg, R>,
      arg?: Arg,
      options?: Parameters<CorePage["evaluate"]>[2]
    ): Effect.fn.Return<R, PlaywrightError> {
      return yield* use((p) =>
        p.evaluate<R, Arg | undefined>(
          pageFunction as unknown as Parameters<typeof p.evaluate<R, Arg | undefined>>[0],
          arg,
          options
        )
      );
    }),
    addInitScript: Effect.fn("Page.addInitScript")(function* <Arg>(
      script: PageFunction<Arg, unknown> | { path?: string; content?: string },
      arg?: Arg,
      options?: Parameters<CorePage["addInitScript"]>[2]
    ): Effect.fn.Return<void, PlaywrightError> {
      yield* use((p) =>
        p.addInitScript<Arg>(script as unknown as Parameters<typeof p.addInitScript<Arg>>[0], arg, options)
      );
    }),
    addScriptTag: Effect.fn("Page.addScriptTag")((options) => use((p) => p.addScriptTag(options))),
    addStyleTag: Effect.fn("Page.addStyleTag")((options) => use((p) => p.addStyleTag(options))),
    exposeFunction: Effect.fn("Page.exposeFunction")(expose),
    exposeEffect: Effect.fn("Page.exposeEffect")(<A, E, R>(name: string, effect: Effect.Effect<A, E, R>) =>
      expose(name, () => effect)
    ),
    locator: (selector, options) => makeLocator(page.locator(selector, options)),
    frameLocator: (selector) => makeFrameLocator(page.frameLocator(selector)),
    getByRole: (role, options) => makeLocator(page.getByRole(role, options)),
    getByText: (text, options) => makeLocator(page.getByText(text, options)),
    getByLabel: (label, options) => makeLocator(page.getByLabel(label, options)),
    getByTestId: (testId) => makeLocator(page.getByTestId(testId)),
    getByRef: (ref) => makeLocator(page.getByRef(ref)),
    getByAltText: (text, options) => makeLocator(page.getByAltText(text, options)),
    getByPlaceholder: (text, options) => makeLocator(page.getByPlaceholder(text, options)),
    getByTitle: (text, options) => makeLocator(page.getByTitle(text, options)),
    url: () => page.url(),
    hideHighlight: use((p) => p.hideHighlight()),
    clearConsoleMessages: use((p) => p.clearConsoleMessages()),
    clearPageErrors: use((p) => p.clearPageErrors()),
    consoleMessages: Effect.fn("Page.consoleMessages")((options) => use((p) => p.consoleMessages(options))),
    pageErrors: Effect.fn("Page.pageErrors")((options) => use((p) => p.pageErrors(options))),
    requests: use((p) => p.requests()).pipe(Effect.map(A.map(makeRequest))),
    pickLocator: use((p) => p.pickLocator().then(makeLocator)),
    cancelPickLocator: use((p) => p.cancelPickLocator()),
    ariaSnapshot: Effect.fn("Page.ariaSnapshot")((options) => use((p) => p.ariaSnapshot(options))),
    ariaSnapshotJSON: Effect.fn("Page.ariaSnapshotJSON")((options) => use((p) => p.ariaSnapshotJSON(options))),
    context: () => makeBrowserContext(page.context()),
    opener: use((p) => p.opener()).pipe(Effect.map(flow(O.fromNullishOr, O.map(makePage)))),
    workers: () => A.map(page.workers(), makeWorker),
    frame: (frameSelector) => O.map(O.fromNullishOr(page.frame(frameSelector)), makeFrame),
    frames: use((p) => Promise.resolve(A.map(p.frames(), makeFrame))),
    mainFrame: () => makeFrame(page.mainFrame()),
    reload: Effect.fn("Page.reload")((options) => use((p) => p.reload(options)), optionalResponse),
    goBack: Effect.fn("Page.goBack")((options) => use((p) => p.goBack(options)), optionalResponse),
    goForward: Effect.fn("Page.goForward")((options) => use((p) => p.goForward(options)), optionalResponse),
    requestGC: use((p) => p.requestGC()),
    bringToFront: use((p) => p.bringToFront()),
    pause: use((p) => p.pause()),
    close: use((p) => p.close()),
    isClosed: () => page.isClosed(),
    screenshot: Effect.fn("Page.screenshot")((options) => use((p) => p.screenshot(options))),
    pdf: Effect.fn("Page.pdf")((options) => use((p) => p.pdf(options))),
    dragAndDrop: Effect.fn("Page.dragAndDrop")((source, target, options) =>
      use((p) => p.dragAndDrop(source, target, options))
    ),
    click: Effect.fn("Page.click")((selector, options) => use((p) => p.click(selector, options))),
    emulateMedia: Effect.fn("Page.emulateMedia")((options) => use((p) => p.emulateMedia(options))),
    eventStream: <K extends keyof CorePageEventMap>(event: K) =>
      closingEventStream<CorePageEventMap[K]>(
        (listener) => [() => events.on(event, listener), () => events.off(event, listener)],
        (end) => [() => events.once("close", end), () => events.off("close", end)]
      ).pipe(Stream.map(pageEventMappings[event])),
    use,
  };
};

const browserEventMappings: EventMappings<BrowserEvents, BrowserEventValues> = {
  disconnected: makeBrowser,
  context: makeBrowserContext,
};

const sharedEventMappings: EventMappings<SharedEvents, SharedEventValues> = {
  console: identity,
  dialog: makeDialog,
  dialogclosed: makeDialog,
  download: makeDownload,
  frameattached: makeFrame,
  framedetached: makeFrame,
  framenavigated: makeFrame,
  request: makeRequest,
  requestfailed: makeRequest,
  requestfinished: makeRequest,
  response: makeResponse,
};

const contextEventMappings: EventMappings<BrowserContextEvents, BrowserContextEventValues> = {
  ...sharedEventMappings,
  backgroundpage: makePage,
  close: makeBrowserContext,
  page: makePage,
  pageclose: makePage,
  pageload: makePage,
  serviceworker: makeWorker,
  weberror: identity,
};

const pageEventMappings: EventMappings<CorePageEventMap, PageEventMap> = {
  ...sharedEventMappings,
  close: makePage,
  crash: makePage,
  domcontentloaded: makePage,
  filechooser: makeFileChooser,
  load: makePage,
  pageerror: identity,
  popup: makePage,
  websocket: identity,
  worker: makeWorker,
};
