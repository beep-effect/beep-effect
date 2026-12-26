import { versionSyncCommand } from "@beep/repo-cli/commands/VersionSync";
import { Drift, rewrite } from "@beep/repo-cli/commands/VersionSync/VersionSync.places";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import * as A from "effect/Array";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as R from "effect/Record";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import {
  expectReportedExit,
  gitFixture,
  NodeCommandTestLayer,
  readProjectFile,
  temporaryWorkingDirectory,
  writeProjectFile,
} from "./support/CommandTest.ts";

const TestLayer = Layer.mergeAll(NodeCommandTestLayer, TestConsole.layer);

const versionSync = Command.runWith(versionSyncCommand, { version: "0.0.0" });

type Files = Readonly<Record<string, string>>;

const CHECKSUM = Str.repeat(64)("a");
const COMMIT = Str.repeat(40)("b");
const UPSTREAM = "node_modules/@effect/tsgo-linux-x64/lib/upstream.json";

const upstream = (latest: string, versions: ReadonlyArray<string>): string =>
  `{ "tags": { "tsrs": { "latest": "${latest}" } }, "components": { "tsrs": { ${A.join(
    A.map(versions, (version) => `"${version}": {}`),
    ", "
  )} } } }`;

const MANIFEST = `{
  "name": "@beep/root",
  "packageManager": "bun@1.5.0",
  "workspaces": ["packages/*"],
  "config": { "effectSource": { "version": "4.2.2", "commit": "${COMMIT}" } },
  "catalog": {
    "@biomejs/biome": "^2.5.0",
    "@effect/platform-bun": "4.2.2",
    "@effect/tsgo": "0.80.0",
    "effect": "4.2.2",
    "tsrs": "^7.1.0",
    "turbo": "^2.11.17"
  }
}
`;

const AGREEING: Files = {
  ".bun-version": "1.5.0\n",
  ".nvmrc": "24.22.1\n",
  ".bun-linux-x64.sha256": `${CHECKSUM}  bun-linux-x64.zip\n`,
  "bun.lock": '{\n  "packages": {\n    "@biomejs/biome": ["@biomejs/biome@2.5.6", "", {}],\n  }\n}\n',
  "package.json": MANIFEST,
  "biome.jsonc":
    '{\n  // "$schema": "https://biomejs.dev/schemas/1.0.0/schema.json"\n  "$schema": "https://biomejs.dev/schemas/2.5.6/schema.json"\n}\n',
  "turbo.json": '{ "$schema": "https://v2-11-17.turborepo.dev/schema.json" }\n',
  "apps/web/vercel.json": '{ "installCommand": "npx bun@1.5.0 install" }\n',
  "docker-compose.yml": "services:\n  cache:\n    image: redis:8.12.2\n",
  "scripts/cloud/bootstrap.sh": 'node="$(cat .nvmrc 2>/dev/null || echo 24.22.1)"\n',
  ".github/workflows/check.yml":
    "jobs:\n  lint:\n    steps:\n      # bun-version: 1.0.0\n      - with:\n          bun-version: 1.5.0\n          node-version: 24.22.1\n  coverage-regression:\n    steps:\n      - with:\n          node-version: 22.23.4\n",
};

const INSTALLED: Files = {
  "node_modules/@effect/tsgo-linux-x64/package.json": '{ "version": "0.80.0" }',
  [UPSTREAM]: upstream("7.1.0", ["7.1.0-rc.5", "7.1.0"]),
};

const RELEASES: Files = {
  "https://github.com/oven-sh/bun/releases/download/bun-v1.5.0/SHASUMS256.txt": `${CHECKSUM}  bun-linux-x64.zip\n`,
  "https://api.github.com/repos/Effect-TS/effect/commits/effect@4.2.2": `{ "sha": "${COMMIT}" }`,
  "https://raw.githubusercontent.com/Effect-TS/tsgo/%40effect%2Ftsgo%400.80.0/_packages/tsgo/upstream.json": upstream(
    "7.1.0",
    ["7.1.0"]
  ),
};

const [BUN_SUMS, EFFECT_RELEASE, TSGO_RELEASE] = R.keys(RELEASES);

const writeAll = (files: Files) =>
  Effect.forEach(R.toEntries(files), ([file, text]) => writeProjectFile(file, text), {
    concurrency: 1,
    discard: true,
  });

const repository = Effect.fnUntraced(function* (changed: Files = {}, installed: Files = INSTALLED) {
  const root = yield* temporaryWorkingDirectory;
  yield* writeAll({ ".gitignore": "node_modules/\n", ...AGREEING, ...changed });
  yield* gitFixture(root);
  yield* writeAll(installed);
});

const serving = (releases: Files) =>
  HttpClient.make((request) =>
    Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        O.match(R.get(releases, request.url), {
          onNone: () => new Response("", { status: 404 }),
          onSome: (body) => new Response(body),
        })
      )
    )
  );

const consoleLines = Effect.all({ failed: TestConsole.errorLines, logged: TestConsole.logLines }, { concurrency: 1 });

const run = Effect.fnUntraced(function* (flags: ReadonlyArray<string>, releases: Files = {}) {
  const before = yield* consoleLines;
  const exit = yield* versionSync(flags).pipe(
    Effect.provideService(HttpClient.HttpClient, serving(releases)),
    Effect.exit
  );
  const after = yield* consoleLines;
  const lines = [...A.drop(after.logged, A.length(before.logged)), ...A.drop(after.failed, A.length(before.failed))];
  return { exit, output: A.join(A.map(lines, String), "\n") };
});

const expectPass = Effect.fnUntraced(function* (flags: ReadonlyArray<string>, releases: Files = {}) {
  const { exit, output } = yield* run(flags, releases);
  expect(Exit.isSuccess(exit), output).toBe(true);
  return output;
});

const expectRefusal = Effect.fnUntraced(function* (flags: ReadonlyArray<string>, releases: Files = {}) {
  const { exit, output } = yield* run(flags, releases);
  expectReportedExit(exit);
  return output;
});

const expectFile = Effect.fnUntraced(function* (file: string, expected: string | undefined) {
  const text = yield* readProjectFile(file);
  expect(text).toBe(expected);
});

const manifestWith = (from: string, to: string): Files => ({ "package.json": Str.replace(from, to)(MANIFEST) });

const changedIn = (file: string, from: string, to: string): Files => ({
  [file]: Str.replace(from, to)(O.getOrElse(R.get(AGREEING, file), () => "")),
});

const WORKFLOW = ".github/workflows/check.yml";

const PLANTED = [
  {
    place: "the package manager",
    files: manifestWith("bun@1.5.0", "bun@1.4.9"),
    says: "package.json:3 packageManager, from .bun-version: found 1.4.9, expected 1.5.0",
  },
  {
    place: "a Vercel install command",
    files: changedIn("apps/web/vercel.json", "1.5.0", "1.4.9"),
    says: "apps/web/vercel.json:1 the Bun a Vercel build installs, from .bun-version: found 1.4.9, expected 1.5.0",
  },
  {
    place: "the Bun of a workflow",
    files: changedIn(".github/workflows/check.yml", "bun-version: 1.5.0", "bun-version: 1.4.9"),
    says: ".github/workflows/check.yml:6 bun-version, from .bun-version: found 1.4.9, expected 1.5.0",
  },
  {
    place: "the Node of a workflow",
    files: changedIn(".github/workflows/check.yml", "24.22.1", "20.0.0"),
    says: ".github/workflows/check.yml:7 node-version, from .nvmrc or coverageNodeVersion: found 20.0.0, expected 24.22.1",
  },
  {
    place: "the Node of a coverage job",
    files: changedIn(".github/workflows/check.yml", "22.23.4", "24.22.1"),
    says: ".github/workflows/check.yml:11 node-version, from .nvmrc or coverageNodeVersion: found 24.22.1, expected 22.23.4",
  },
  {
    place: "the fallback of the cloud bootstrap",
    files: changedIn("scripts/cloud/bootstrap.sh", "24.22.1", "20.0.0"),
    says: "scripts/cloud/bootstrap.sh:1 the fallback Node version, from .nvmrc: found 20.0.0, expected 24.22.1",
  },
  {
    place: "a Biome schema",
    files: changedIn("biome.jsonc", "2.5.6", "2.5.1"),
    says: "biome.jsonc:3 $schema, from the installed @biomejs/biome: found https://biomejs.dev/schemas/2.5.1/schema.json, expected https://biomejs.dev/schemas/2.5.6/schema.json",
  },
  {
    place: "a Turbo schema",
    files: changedIn("turbo.json", "2-11-17", "2-10-0"),
    says: "turbo.json:1 $schema, from the installed turbo: found https://v2-10-0.turborepo.dev/schema.json, expected https://v2-11-17.turborepo.dev/schema.json",
  },
  {
    place: "an Effect package",
    files: manifestWith('platform-bun": "4.2.2', 'platform-bun": "4.2.1'),
    says: "package.json:8 an Effect package of the catalog, from its effect: found 4.2.1, expected 4.2.2",
  },
  {
    place: "a tsrs the installed @effect/tsgo cannot patch",
    files: manifestWith("^7.1.0", "^7.2.0"),
    says: "package.json:11 tsrs, from the versions the catalog's @effect/tsgo patches: found ^7.2.0, expected ^7.1.0",
  },
] as const;

const UNWRITABLE = [
  {
    place: "the version of the Effect source",
    files: manifestWith('"version": "4.2.2"', '"version": "4.2.1"'),
    says: "found 4.2.1, expected 4.2.2",
  },
  {
    place: "a malformed Effect commit",
    files: manifestWith(COMMIT, "main"),
    says: "found main, expected 40 hexadecimal digits",
  },
  {
    place: "an absent Effect source",
    files: manifestWith("effectSource", "other"),
    says: "found nothing, expected a version",
  },
  {
    place: "a list with another Node version",
    files: changedIn(WORKFLOW, "node-version: 24.22.1", "node-version: [20, 22]"),
    says: "check.yml:7 node-version, from .nvmrc or coverageNodeVersion: found [20, 22], expected only 24.22.1 or 22.23.4 in the list",
  },
  {
    place: "a list with another Bun version",
    files: changedIn(WORKFLOW, "bun-version: 1.5.0", 'bun-version: ["1.5.0", "1.4.9"]'),
    says: 'check.yml:6 bun-version, from .bun-version: found ["1.5.0", "1.4.9"], expected only 1.5.0 in the list',
  },
  {
    place: "a Node version in a block scalar",
    files: changedIn(WORKFLOW, "node-version: 24.22.1", "node-version: >-\n            20.0.0"),
    says: "check.yml:7 node-version, from .nvmrc or coverageNodeVersion: found >-, expected 24.22.1",
  },
  {
    place: "a root Biome configuration without $schema",
    files: {
      "biome.jsonc": "{}\n",
      "packages/other/biome.jsonc": '{ "$schema": "https://biomejs.dev/schemas/2.5.6/schema.json" }\n',
    },
    says: "biome.jsonc:1 $schema, from the installed @biomejs/biome: found nothing, expected a version",
  },
  {
    place: "a malformed checksum",
    files: { ".bun-linux-x64.sha256": "none\n" },
    says: ".bun-linux-x64.sha256:1 the checksum of the pinned Bun: found none, expected 64 hexadecimal digits",
  },
  {
    place: "an image without a version",
    files: changedIn("docker-compose.yml", "redis:8.12.2", "redis:latest"),
    says: "docker-compose.yml:3 a container image: found redis:latest, expected an image with at least",
  },
  {
    place: "an image under a quoted key",
    files: changedIn("docker-compose.yml", "image: redis:8.12.2", '"image": redis:latest'),
    says: "docker-compose.yml:3 a container image: found redis:latest, expected an image with at least",
  },
  {
    place: "an image with only a major version",
    files: changedIn("docker-compose.yml", "redis:8.12.2", "redis:8"),
    says: "docker-compose.yml:3 a container image: found redis:8, expected an image with at least",
  },
] as const;

const BROKEN = [
  {
    source: ".bun-version",
    files: { ".bun-version": "latest\n" },
    says: ".bun-version does not hold one exact version",
  },
  {
    source: "effect in the catalog",
    files: manifestWith('"effect": "4.2.2",', ""),
    says: "effect not found in the root package.json catalog",
  },
  {
    source: "a catalog",
    files: { "package.json": '{ "name": "@beep/root" }' },
    says: "effect not found in the root package.json catalog",
  },
  {
    source: "a fixed version of effect",
    files: manifestWith('"effect": "4.2.2"', '"effect": "beta"'),
    says: "Unsupported effect catalog version specifier: beta",
  },
  {
    source: "@effect/tsgo in the catalog",
    files: manifestWith('"@effect/tsgo": "0.80.0",', ""),
    says: "@effect/tsgo is in neither bun.lock nor the catalog",
  },
] as const;

it.layer(TestLayer, { timeout: "120 seconds" })((it) => {
  describe("beep version-sync", () => {
    it.effect(
      "passes when every place agrees with its source",
      Effect.fnUntraced(function* () {
        yield* repository();
        const offline = yield* expectPass(["--skip-network"]);
        expect(offline).toBe("[version-sync] ok: 15 places agree with their source");
        const online = yield* expectPass([], RELEASES);
        expect(online).toBe(offline);
      })
    );

    it.effect.each(PLANTED)(
      "refuses and rewrites $place",
      Effect.fnUntraced(function* ({ files, says }) {
        yield* repository(files);
        const refused = yield* expectRefusal(["--skip-network"]);
        expect(refused).toBe(`[version-sync] ${says}\nversion-sync: Version drift detected: 1 item(s) need updating`);
        const listed = yield* expectPass(["--skip-network", "--dry-run", "--write"]);
        expect(listed).toBe(`[version-sync] ${says}`);
        const written = yield* expectPass(["--skip-network", "--write"]);
        expect(written).toContain("[version-sync] Applied 1 update(s).");
        yield* Effect.forEach(R.keys(files), (file) => expectFile(file, AGREEING[file]), { concurrency: 1 });
      })
    );

    it.effect.each(UNWRITABLE)(
      "refuses $place and leaves it to a person",
      Effect.fnUntraced(function* ({ files, says }) {
        yield* repository(files);
        const refused = yield* expectRefusal(["--skip-network", "--write"]);
        expect(refused).toContain(says);
        expect(refused).not.toContain("Applied");
      })
    );

    it.effect.each(BROKEN)(
      "fails without $source",
      Effect.fnUntraced(function* ({ files, says }) {
        yield* repository(files);
        const refused = yield* expectRefusal(["--skip-network"]);
        expect(refused).toContain(says);
      })
    );

    it.effect(
      "rewrites two places of one file at once",
      Effect.fnUntraced(function* () {
        yield* repository({
          "package.json": Str.replace("bun@1.5.0", "bun@1.4.10")(Str.replace("^7.1.0", "7.2.0")(MANIFEST)),
        });
        const written = yield* expectPass(["--skip-network", "--write"]);
        expect(written).toContain("Applied 2 update(s).");
        yield* expectFile("package.json", Str.replace("^7.1.0", "7.1.0")(MANIFEST));
      })
    );

    it.effect.each([
      { spelling: "after an emoji in a comment", from: "# bun-version: 1.0.0", to: "# \u{1F680}\u{1F680} fast" },
      { spelling: "under a quoted key", from: "node-version: 24.22.1", to: '"node-version": "24.22.1"' },
      {
        spelling: "on the line below its key",
        from: "node-version: 24.22.1",
        to: "node-version:\n            24.22.1",
      },
      {
        spelling: "in braces",
        from: "with:\n          bun-version: 1.5.0\n          node-version: 24.22.1",
        to: "with: { bun-version: 1.5.0, node-version: 24.22.1 }",
      },
    ])(
      "rewrites only the version $spelling",
      Effect.fnUntraced(function* ({ from, to }) {
        const agreeing = O.getOrElse(R.get(changedIn(WORKFLOW, from, to), WORKFLOW), () => "");
        yield* repository({ [WORKFLOW]: Str.replace("24.22.1", "20.0.0")(agreeing) });
        yield* expectPass(["--skip-network", "--write"]);
        yield* expectFile(WORKFLOW, agreeing);
      })
    );

    it.effect(
      "rewrites the Biome schema below a comment with an emoji",
      Effect.fnUntraced(function* () {
        const agreeing =
          '{\n  /* \u{1F680} */ // \u{1F680}\n  "$schema": "https://biomejs.dev/schemas/2.5.6/schema.json"\n}\n';
        yield* repository({ "biome.jsonc": Str.replace("2.5.6", "2.5.1")(agreeing) });
        yield* expectPass(["--skip-network", "--write"]);
        yield* expectFile("biome.jsonc", agreeing);
      })
    );

    it.effect(
      "falls back to the catalog versions without a bun.lock",
      Effect.fnUntraced(function* () {
        yield* repository();
        const fs = yield* FileSystem.FileSystem;
        yield* fs.remove("bun.lock");
        const refused = yield* expectRefusal(["--skip-network"]);
        expect(refused).toContain("expected https://biomejs.dev/schemas/2.5.0/schema.json");
      })
    );

    it.effect(
      "passes a list of pinned Node versions and a platform package of @effect/tsgo",
      Effect.fnUntraced(function* () {
        yield* repository({
          ...changedIn(WORKFLOW, "node-version: 24.22.1", "node-version: [22.23.4, '24.22.1']"),
          ...manifestWith('"effect": "4.2.2"', '"@effect/tsgo-linux-x64": "0.80.0",\n    "effect": "4.2.2"'),
        });
        const output = yield* expectPass(["--skip-network"]);
        expect(output).toBe("[version-sync] ok: 15 places agree with their source");
      })
    );

    it.effect(
      "refuses to rewrite a place that no longer holds what was found there",
      Effect.fnUntraced(function* () {
        const drift = Drift.make({
          file: ".nvmrc",
          line: 1,
          start: 1,
          what: "node",
          found: "20",
          expected: "24",
          writable: true,
        });
        const failure = yield* Effect.flip(rewrite({ file: ".nvmrc", text: "20\n", drifts: [drift] }));
        expect(failure.message).toBe(".nvmrc changed while it was checked");
      })
    );

    it.effect(
      "takes the checksum and the commit from the releases",
      Effect.fnUntraced(function* () {
        yield* repository({
          ".bun-linux-x64.sha256": `${Str.repeat(64)("c")}  bun-linux-x64.zip\n`,
          ...manifestWith(COMMIT, Str.repeat(40)("d")),
        });
        yield* expectPass(["--skip-network"]);
        yield* expectRefusal([], RELEASES);
        yield* expectPass(["--write"], RELEASES);
        yield* expectFile("package.json", MANIFEST);
        yield* expectFile(".bun-linux-x64.sha256", AGREEING[".bun-linux-x64.sha256"]);
      })
    );

    it.effect.each([
      { answer: "no Bun checksums", url: BUN_SUMS, body: O.none<string>(), says: "Cannot read https://github.com" },
      {
        answer: "no linux-x64 checksum",
        url: BUN_SUMS,
        body: O.some("other\n"),
        says: "Bun 1.5.0 publishes no checksum",
      },
      { answer: "no commit", url: EFFECT_RELEASE, body: O.some("{}"), says: "GitHub names no commit for effect@4.2.2" },
    ])(
      "fails when the network has $answer",
      Effect.fnUntraced(function* ({ url, body, says }) {
        yield* repository();
        const others = R.filter(RELEASES, (_, key) => key !== url);
        const answer = O.match(body, { onNone: () => ({}), onSome: (text) => ({ [`${url}`]: text }) });
        const refused = yield* expectRefusal([], { ...others, ...answer });
        expect(refused).toContain(says);
      })
    );

    it.effect(
      "asks GitHub which tsrs a release patches when another release is installed",
      Effect.fnUntraced(function* () {
        yield* repository(manifestWith("^7.1.0", "^7.2.0"), {
          ...INSTALLED,
          "node_modules/@effect/tsgo-linux-x64/package.json": '{ "version": "0.79.0" }',
        });
        const offline = yield* expectPass(["--skip-network"]);
        expect(offline).toContain("tsrs was not compared");
        const online = yield* expectRefusal([], RELEASES);
        expect(online).toContain("found ^7.2.0, expected ^7.1.0");
        const silent = yield* expectRefusal([], R.remove(RELEASES, `${TSGO_RELEASE}`));
        expect(silent).toContain("Cannot read https://raw.githubusercontent.com");
      })
    );

    it.effect.each([
      { what: "patches no tsrs", text: upstream("7.1.0", []), says: "@effect/tsgo 0.80.0 patches no tsrs version" },
      { what: "is malformed", text: "{}", says: "Cannot read upstream.json of @effect/tsgo 0.80.0" },
    ])(
      "fails when the installed @effect/tsgo $what",
      Effect.fnUntraced(function* ({ text, says }) {
        yield* repository({}, { ...INSTALLED, [UPSTREAM]: text });
        const refused = yield* expectRefusal(["--skip-network"]);
        expect(refused).toContain(says);
      })
    );

    it.effect(
      "moves tsrs to the last listed version when the preferred one has no patch",
      Effect.fnUntraced(function* () {
        yield* repository(manifestWith("^7.1.0", "7.2.0"), {
          ...INSTALLED,
          [UPSTREAM]: upstream("7.3.0", ["7.0.0", "7.1.0"]),
        });
        const refused = yield* expectRefusal(["--skip-network"]);
        expect(refused).toContain("found 7.2.0, expected 7.1.0");
      })
    );

    it.effect(
      "keeps every Effect package on one snapshot",
      Effect.fnUntraced(function* () {
        const url = (name: string, sha: string) => `https://pkg.pr.new/Effect-TS/effect/${name}@${sha}`;
        const snapshot = Str.replace('"effect": "4.2.2"', `"effect": "${url("effect", "abc1234")}"`)(MANIFEST);
        yield* repository({ "package.json": snapshot });
        const refused = yield* expectRefusal(["--skip-network"]);
        expect(refused).toContain(`found 4.2.2, expected ${url("@effect/platform-bun", "abc1234")}`);
        yield* expectPass(["--skip-network", "--write"]);
        const manifest = yield* readProjectFile("package.json");
        expect(manifest).toContain(`"@effect/platform-bun": "${url("@effect/platform-bun", "abc1234")}"`);
      })
    );

    it.effect(
      "refuses a repository without a place that must name a version",
      Effect.fnUntraced(function* () {
        yield* repository(changedIn("scripts/cloud/bootstrap.sh", "|| echo", "|| printf"));
        const refused = yield* expectRefusal(["--skip-network"]);
        expect(refused).toContain(
          "scripts/cloud/bootstrap.sh:1 the fallback Node version, from .nvmrc: found nothing, expected a version"
        );
      })
    );
  });
});
