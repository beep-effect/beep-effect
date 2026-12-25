import { Git } from "@beep/git/Git";
import { checkedOutBranch, originUrl } from "@beep/repo-cli/commands/Pr/Checkout";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";

const CHECKOUT = "/work/repo";
const OURS = "git@github.com:beep-effect/beep-effect.git";
const OTHER = "https://github.com/someone-else/beep-effect.git";

const branchOf = (current: O.Option<string>) =>
  checkedOutBranch(CHECKOUT).pipe(
    Effect.provideService(Git, Git.makeTest({ currentBranch: () => Effect.succeed(current) }))
  );

const originOf = (
  config: { readonly url: ReadonlyArray<string>; readonly pushurl: ReadonlyArray<string> },
  effective: O.Option<string>
) =>
  originUrl(CHECKOUT).pipe(
    Effect.provideService(
      Git,
      Git.makeTest({
        configGetAll: (_cwd, key) => Effect.succeed(key === "remote.origin.pushurl" ? config.pushurl : config.url),
        remoteUrl: (_cwd, options) => Effect.succeed(options?.push === true ? effective : O.none()),
      })
    )
  );

describe("the checked-out branch", () => {
  it.effect(
    "is named by its short name",
    Effect.fnUntraced(function* () {
      const branch = yield* branchOf(O.some("feat/x"));
      expect(branch).toBe("feat/x");
    })
  );

  it.effect(
    "is refused when HEAD is detached",
    Effect.fnUntraced(function* () {
      const refusal = yield* Effect.flip(branchOf(O.none()));
      expect(refusal._tag).toBe("PrError");
      expect(refusal.message).toContain("HEAD is detached");
    })
  );

  it.effect(
    "is refused when it is main",
    Effect.fnUntraced(function* () {
      const refusal = yield* Effect.flip(branchOf(O.some("main")));
      expect(refusal._tag).toBe("PrError");
      expect(refusal.message).toContain("main changes only through a pull request");
    })
  );
});

describe("the push URL of origin", () => {
  it.effect.each([
    OURS,
    "git@github.com:beep-effect/beep-effect",
    "ssh://git@github.com/beep-effect/beep-effect.git",
    "https://github.com/beep-effect/beep-effect",
    "https://github.com/beep-effect/beep-effect.git",
  ])("accepts %s", (url) =>
    Effect.gen(function* () {
      const read = yield* originOf({ url: [url], pushurl: [] }, O.some(url));
      expect(read).toBe(url);
    })
  );

  it.effect(
    "is the configured push URL, not the fetch URL",
    Effect.fnUntraced(function* () {
      const read = yield* originOf({ url: [OTHER, OTHER], pushurl: [OURS] }, O.some(OURS));
      expect(read).toBe(OURS);
    })
  );

  it.effect.each([
    { why: "there is none", url: [], effective: O.none() },
    { why: "git cannot name it", url: [OURS], effective: O.none() },
    { why: "there are two", url: [OURS, OURS], effective: O.some(OURS) },
    { why: "it is another owner's", url: [OTHER], effective: O.some(OTHER) },
    { why: "a rewrite sends it elsewhere", url: [OURS], effective: O.some(OTHER) },
    ...A.map(
      [
        "git@github.com:beep-effect/beep-effect-fork.git",
        "git@github.com.example.org:beep-effect/beep-effect.git",
        "https://someone@github.com/beep-effect/beep-effect.git",
        "/work/beep-effect/beep-effect.git",
      ],
      (url) => ({ why: `it is ${url}`, url: [url], effective: O.some(url) })
    ),
  ])("is refused when $why", ({ effective, url }) =>
    Effect.gen(function* () {
      const refusal = yield* Effect.flip(originOf({ url, pushurl: [] }, effective));
      expect(refusal._tag).toBe("PrError");
      expect(refusal.message).toContain("exactly one push URL");
    })
  );

  it.effect(
    "is refused when two push URLs are configured",
    Effect.fnUntraced(function* () {
      const refusal = yield* Effect.flip(originOf({ url: [OURS], pushurl: [OURS, OTHER] }, O.some(OURS)));
      expect(refusal.message).toContain("exactly one push URL");
    })
  );
});
