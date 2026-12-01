import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { expect, it } from "@effect/vitest";
import { assertTrue, strictEqual } from "@effect/vitest/utils";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import { Browser } from "@/core/browser";
import { Session, Sessions } from "@/core/session";

const session = Session.make({ platform: "onlyfans" });

const opened = Effect.fn("Browser.open")(() =>
  Effect.succeed({
    closed: Effect.never,
    cookies: () => Effect.succeed(HashSet.empty<string>()),
    scroll: Effect.succeed(false),
    visit: () => Stream.never,
  })
);

const windowLeftOpen = Layer.succeed(Browser, {
  signIn: Effect.fn("Browser.signIn")(() => Effect.never),
  open: opened,
});

const sessionsOver = <R>(browser: Layer.Layer<Browser, never, R>) =>
  Sessions.layer("/sessions").pipe(
    Layer.provide(browser),
    Layer.provide(Layer.merge(MemoryFileSystem.layer, Path.layer))
  );

const Signing = sessionsOver(windowLeftOpen);

const settle = Effect.yieldNow.pipe(Effect.repeat({ times: 20 }));

it.layer(Signing, { timeout: "10 seconds", buildPerTest: true })((it) => {
  it.effect("refuses a mapper while the sign-in window of its account is open, and serves it afterwards", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      const window = yield* Effect.forkScoped(sessions.signIn(session, new URL("https://onlyfans.com")));
      yield* Effect.yieldNow;
      const busy = yield* sessions.tab(session).pipe(Effect.scoped, Effect.flip);
      expect(busy.detail).toContain("still open");
      const again = yield* Effect.flip(sessions.signIn(session, new URL("https://onlyfans.com")));
      expect(again.detail).toContain("still open");
      yield* Fiber.interrupt(window);
      const served = yield* sessions.tab(session).pipe(Effect.scoped, Effect.exit);
      assertTrue(Exit.isSuccess(served));
    })
  );

  it.effect("opens a second tab of a session while the first is still held, as a run rereads its posts", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      const second = yield* Effect.scoped(
        Effect.gen(function* () {
          yield* sessions.tab(session);
          return yield* sessions.tab(session).pipe(Effect.scoped, Effect.exit);
        })
      );
      assertTrue(Exit.isSuccess(second));
    })
  );
});

class SignInsStarted extends Context.Service<SignInsStarted, Ref.Ref<number>>()(
  "@beep/social-mapper/test/session.test/SignInsStarted"
) {}

const Counting = sessionsOver(
  Layer.effect(
    Browser,
    Effect.gen(function* () {
      const started = yield* SignInsStarted;
      return {
        signIn: Effect.fn("Browser.signIn")(() =>
          Effect.andThen(
            Ref.update(started, (n) => n + 1),
            Effect.never
          )
        ),
        open: opened,
      };
    })
  )
).pipe(Layer.provideMerge(Layer.effect(SignInsStarted, Ref.make(0))));

it.layer(Counting, { timeout: "10 seconds" })((it) => {
  it.effect("holds a sign-in back until every tab of its session is closed, and refuses new tabs meanwhile", () =>
    Effect.gen(function* () {
      const sessions = yield* Sessions;
      const started = yield* SignInsStarted;
      const holding = yield* Scope.make();
      yield* Scope.provide(sessions.tab(session), holding);
      const signing = yield* Effect.forkScoped(sessions.signIn(session, new URL("https://onlyfans.com")));
      yield* settle;
      const waiting = yield* Ref.get(started);
      strictEqual(waiting, 0);
      const refused = yield* sessions.tab(session).pipe(Effect.scoped, Effect.flip);
      expect(refused.detail).toContain("still open");
      yield* Scope.close(holding, Exit.void);
      yield* settle;
      const begun = yield* Ref.get(started);
      strictEqual(begun, 1);
      yield* Fiber.interrupt(signing);
    })
  );
});
