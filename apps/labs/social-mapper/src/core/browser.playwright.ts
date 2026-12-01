/**
 * The Chromium that backs `Browser`, driven through Playwright.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { chromium, Playwright } from "@beep/playwright";
import * as O from "@beep/utils/Option";
import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { constVoid } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as RcMap from "effect/RcMap";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { Browser, BrowserFailed } from "./browser.ts";
import { RetryWaitFromSeconds } from "./locator.ts";
import type { ResponseShape } from "@beep/playwright/Common";
import type { PlaywrightError } from "@beep/playwright/PlaywrightError";
import type { Exchange, Placement } from "./browser.ts";

const failed = ({ cause }: PlaywrightError): BrowserFailed =>
  BrowserFailed.make({ detail: P.isError(cause) ? cause.message : "the browser gave no reason" });

const waitOf = S.decodeUnknownOption(RetryWaitFromSeconds);

const exchange = (response: ResponseShape): O.Option<Exchange> => {
  const headers = response.headers();
  const status = response.status();
  const kind = O.getOrElse(R.get(headers, "content-type"), () => "");
  const read: O.Option<Effect.Effect<unknown, PlaywrightError>> =
    status >= 400
      ? O.some(Effect.void)
      : Str.includes("json")(kind)
        ? O.some(response.json)
        : Str.includes("html")(kind) && response.request().isNavigationRequest()
          ? O.some(response.text)
          : O.none();
  return O.map(
    O.filter(read, () => status < 300 || status >= 400),
    (body) => ({
      url: new URL(response.url()),
      status,
      retryAfter: O.flatMap(R.get(headers, "retry-after"), waitOf),
      body: Effect.mapError(body, failed),
    })
  );
};

interface Launch {
  readonly directory: string;
  readonly window: Placement;
}

const unusable = ({ message }: { readonly message: string }) => BrowserFailed.make({ detail: message });

const everyday = [
  "/usr/bin/brave",
  "/usr/bin/brave-browser",
  "/usr/bin/brave-browser-stable",
  "/opt/brave.com/brave/brave",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/google-chrome",
  "/opt/google/chrome/chrome",
];

const bundled = ["/usr/bin/chromium", "/usr/bin/chromium-browser"];

const advance =
  "(() => { const before = window.scrollY; window.scrollBy(0, window.innerHeight * 2); return window.scrollY !== before })()";

const drawn = (wayland: boolean) => ({
  screen: { headless: false, viewport: null, args: wayland ? ["--ozone-platform=wayland"] : [] },
  offscreen: {
    headless: false,
    viewport: null,
    args: ["--ozone-platform=x11", "--window-position=0,0", "--window-size=1600,1000"],
  },
  headless: { headless: true, args: [] },
});

/**
 * Drives the Chromium at the path given, or the one Playwright installed.
 *
 * **Details**
 *
 * Every window is a persistent context over the directory it is given, so
 * cookies and local storage written while a window is open are there the
 * next time the same directory is opened. Opens of one directory share its
 * window, each on a page of its own that closes with its scope, and the
 * window closes with its last page. An `offscreen` window is drawn
 * on the X display of the process; `wayland` says the user's own screen is
 * a Wayland one, so a `screen` window is sent there and not to that display.
 * Windows run inside Chromium's sandbox unless `sandbox` is false, which
 * only a host that cannot create the sandbox's user namespaces needs, such
 * as a CI runner reading a local stand-in site.
 *
 * **Example** (Drive the system Chromium)
 *
 * ```ts import.meta.vitest name="Drive the system Chromium"
 * import { layerWith } from "@/core/browser.playwright"
 * import * as O from "effect/Option"
 *
 * const browser = layerWith({ executable: O.some("/usr/bin/chromium") })
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const layerWith = ({
  executable,
  preferred = O.none(),
  wayland = false,
  sandbox = true,
}: {
  readonly executable: O.Option<string>;
  readonly preferred?: O.Option<string>;
  readonly wayland?: boolean;
  readonly sandbox?: boolean;
}): Layer.Layer<Browser, never, ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path> =>
  Layer.effect(
    Browser,
    Effect.gen(function* () {
      const playwright = yield* Playwright;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const present = (file: string) => Effect.orElseSucceed(fs.exists(file), () => false);
      const note = (directory: string) => path.join(directory, "social-mapper-browser");
      const remembered = (directory: string) =>
        fs
          .readFileString(note(directory))
          .pipe(Effect.map(Str.trim), Effect.option, Effect.map(O.filter(Str.isNonEmpty)));

      const chosen = Effect.fn("Browser.chosen")(function* (directory: string) {
        const kept = yield* remembered(directory);
        const used = yield* present(path.join(directory, "Local State"));
        const candidates = A.appendAll(
          O.toArray(kept),
          used
            ? A.appendAll(O.toArray(executable), bundled)
            : A.appendAll(O.toArray(preferred), A.appendAll(everyday, A.appendAll(O.toArray(executable), bundled)))
        );
        const found = yield* Effect.filter(candidates, present, { concurrency: 1 });
        const command = yield* Effect.mapError(Effect.fromOption(A.head(found)), () =>
          BrowserFailed.make({
            detail: "no Brave, Chrome or Chromium was found to sign in with; set SOCIAL_MAPPER_BROWSER to one",
          })
        );
        yield* Effect.mapError(fs.writeFileString(note(directory), command), unusable);
        return command;
      });

      const windows = yield* RcMap.make({
        lookup: Effect.fn("Browser.window")(function* ({ directory, window }: Launch) {
          const kept = yield* remembered(directory);
          return yield* playwright
            .launchPersistentContextScoped(chromium, directory, {
              ...drawn(wayland)[window],
              chromiumSandbox: sandbox,
              ...O.getSomesStruct({ executablePath: O.orElse(kept, () => executable) }),
            })
            .pipe(Effect.mapError(failed));
        }),
      });

      return {
        signIn: Effect.fn("Browser.signIn")(function* ({
          directory,
          entry,
        }: {
          readonly directory: string;
          readonly entry: URL;
        }): Effect.fn.Return<void, BrowserFailed> {
          const command = yield* chosen(directory);
          yield* Effect.logInfo("sign-in window", command);
          yield* spawner
            .spawn(
              ChildProcess.make(
                command,
                [
                  `--user-data-dir=${directory}`,
                  "--password-store=basic",
                  "--no-first-run",
                  "--no-default-browser-check",
                  ...(wayland ? ["--ozone-platform=wayland"] : []),
                  entry.href,
                ],
                { stdin: "ignore", stdout: "ignore", stderr: "ignore" }
              )
            )
            .pipe(
              Effect.flatMap((handle) => handle.exitCode),
              Effect.scoped,
              Effect.mapError(unusable)
            );
        }),
        open: Effect.fn("Browser.open")(function* ({
          directory,
          window,
        }: {
          readonly directory: string;
          readonly window: Placement;
        }) {
          const context = yield* RcMap.get(windows, { directory, window });
          const page = yield* Effect.acquireRelease(Effect.mapError(context.newPage, failed), (opened) =>
            Effect.ignore(opened.close)
          );
          const gone = yield* Deferred.make<void>();
          yield* Stream.merge(context.eventStream("close"), page.eventStream("close")).pipe(
            Stream.take(1),
            Stream.runDrain,
            Effect.andThen(Deferred.succeed(gone, undefined)),
            Effect.forkScoped
          );
          return {
            visit: (url: URL) =>
              page.eventStream("response").pipe(
                Stream.filterMap((response) => Result.fromOption(exchange(response), constVoid)),
                Stream.merge(
                  page
                    .goto(url.href, { waitUntil: "domcontentloaded" })
                    .pipe(Effect.mapError(failed), Stream.fromEffect, Stream.drain)
                )
              ),
            scroll: Effect.mapError(page.evaluate<boolean>(advance), failed),
            cookies: (origin: URL) =>
              context.cookies(origin.href).pipe(
                Effect.mapBoth({
                  onFailure: failed,
                  onSuccess: (cookies) => HashSet.fromIterable(A.map(cookies, ({ name }) => name)),
                })
              ),
            closed: Deferred.await(gone),
          };
        }),
      };
    })
  ).pipe(Layer.provide(Playwright.layer));

/**
 * Drives the Chromium named by `SOCIAL_MAPPER_CHROMIUM`, or the one Playwright
 * installed when the variable is unset. A set `WAYLAND_DISPLAY` sends the
 * windows the user must see to that screen.
 *
 * **Example** (Provide the browser to a program)
 *
 * ```ts import.meta.vitest name="Provide the browser to a program"
 * import type { Browser } from "@/core/browser"
 * import { layer } from "@/core/browser.playwright"
 * import type * as Layer from "effect/Layer"
 *
 * const browser: Layer.Layer<Browser, never, unknown> = layer
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const layer: Layer.Layer<
  Browser,
  never,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
> = Layer.unwrap(
  Config.all({
    executable: Config.option(Config.NonEmptyString("SOCIAL_MAPPER_CHROMIUM")),
    preferred: Config.option(Config.NonEmptyString("SOCIAL_MAPPER_BROWSER")),
    wayland: Config.option(Config.NonEmptyString("WAYLAND_DISPLAY")),
  }).pipe(
    Effect.orDie,
    Effect.map(({ executable, preferred, wayland }) => layerWith({ executable, preferred, wayland: O.isSome(wayland) }))
  )
);
