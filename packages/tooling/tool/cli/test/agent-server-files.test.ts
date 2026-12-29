import { Jsonc } from "@beep/jsonc/Jsonc";
import { StepExec } from "@beep/repo-cli/test/PackageScripts";
import { decodeTomlTextWith } from "@beep/repo-cli-kit/schema/TextCodec";
import { LiteralKit } from "@beep/schema";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow, pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as SemVer from "effect/SemVer";
import * as Str from "effect/String";
import { NodeTestLayer } from "./support/CommandTest.ts";

const Servers = S.Record(S.String, S.Unknown);
const McpServersFile = S.Struct({ mcpServers: Servers });
const CodexServersFile = S.Struct({ mcp_servers: Servers });
const OpenCodeServersFile = S.Struct({ mcp: S.Struct({ servers: Servers }) });

const mcpServersJson = (text: string) =>
  Jsonc.parse(text).pipe(
    Effect.flatMap(S.decodeUnknownEffect(McpServersFile)),
    Effect.map(({ mcpServers }) => mcpServers)
  );
const openCodeServersJson = (text: string) =>
  Jsonc.parse(text).pipe(
    Effect.flatMap(S.decodeUnknownEffect(OpenCodeServersFile)),
    Effect.map(({ mcp }) => mcp.servers)
  );
const codexServersToml = flow(
  decodeTomlTextWith(S.decodeUnknownEffect(CodexServersFile)),
  Effect.map(({ mcp_servers }) => mcp_servers)
);

const jsonServerFiles = {
  ".cursor/mcp.json": mcpServersJson,
  ".junie/mcp/mcp.json": mcpServersJson,
  ".mcp.json": mcpServersJson,
  "opencode.jsonc": openCodeServersJson,
};
const tomlServerFiles = {
  ".codex/config.toml": codexServersToml,
  ".grok/config.toml": codexServersToml,
};

const Strings = S.Record(S.String, S.String);
const LocalServer = S.Struct({
  type: S.optionalKey(S.Literals(["stdio", "local"])),
  command: S.Union([S.String, S.Array(S.String)]),
  args: S.optionalKey(S.Array(S.String)),
  env: S.optionalKey(Strings),
  environment: S.optionalKey(Strings),
  enabled: S.optionalKey(S.Boolean),
});
const RemoteServer = S.Struct({
  type: S.optionalKey(S.Literals(["http", "sse", "remote", "streamable-http"])),
  url: S.String,
  headers: S.optionalKey(Strings),
  http_headers: S.optionalKey(Strings),
  enabled: S.optionalKey(S.Boolean),
});
const decodeLocal = S.decodeUnknownOption(LocalServer, { onExcessProperty: "error" });
const decodeRemote = S.decodeUnknownOption(RemoteServer, { onExcessProperty: "error" });
const decodeUrl = S.decodeUnknownOption(S.URLFromString);
const encodeServer = S.encodeUnknownOption(S.fromJsonString(S.Unknown));

const ServerNeed = LiteralKit(["vault", "installed-worktree"]);
const ServerException = S.Struct({
  file: S.String,
  server: S.String,
  needs: S.NonEmptyArray(ServerNeed),
  reason: S.NonEmptyString,
});
const serverExceptions = [
  ServerException.make({
    file: ".mcp.json",
    server: "beep-m365-outbox",
    needs: ["vault", "installed-worktree"],
    reason: "It reads its credentials through 1Password references and runs repository code that imports dependencies.",
  }),
];

const forbiddenPath =
  /node_modules|(?:^|[\s"'=:])~(?:\/|["'\s]|$)|\$\{?(?:HOME|USERPROFILE)\b|\/(?:home|Users|root)\/|[A-Za-z]:\\+Users/u;
const ipLiteral = /^(?:\[.*\]|[\d.]+)$/u;
const privateHost = /(?:^|\.)(?:localhost|local|internal)\.?$/u;
const packageSpec = /^((?:@[\w.-]+\/)?[\w.-]+)@([^@]+)$/u;
const repositoryEntry = /^(?:\.\/)?(?:apps|packages|scripts|tools)\/\S+\.ts$/u;

const packageRunners = ["bunx", "npx"];
const valuelessRunnerFlags = ["--bun", "-y", "--yes"];
const packageFlags = ["--package", "-p"];

const isRemoteAddress = flow(
  decodeUrl,
  O.exists(
    ({ protocol, hostname }) =>
      protocol === "https:" && Str.includes(".")(hostname) && !ipLiteral.test(hostname) && !privateHost.test(hostname)
  )
);

const PinnedPackage = S.Struct({
  name: S.String,
  version: S.String.check(S.makeFilter(flow(SemVer.parse, Result.isSuccess))),
});
const decodePinnedPackage = S.decodeUnknownOption(PinnedPackage);
const pinnedPackage = (spec: string) =>
  pipe(
    Str.match(packageSpec)(spec),
    O.flatMap(([, name, version]) => decodePinnedPackage({ name, version }))
  );

const runnerPackages = (args: ReadonlyArray<string>): ReadonlyArray<string> => {
  const [head = "", spec = "", next = ""] = args;
  if (A.contains(valuelessRunnerFlags, head)) return runnerPackages(A.drop(args, 1));
  if (A.contains(packageFlags, head))
    return A.contains(packageFlags, next) ? [spec, ...runnerPackages(A.drop(args, 2))] : [spec];
  return [head];
};

const commandLine = ({ command, args = [] }: typeof LocalServer.Type): ReadonlyArray<string> =>
  A.appendAll(A.ensure(command), args);

const localCommandLine = flow(decodeLocal, O.map(commandLine));

const serverPackages = (server: unknown): ReadonlyArray<string> =>
  pipe(
    localCommandLine(server),
    O.filter(([command = ""]) => A.contains(packageRunners, command)),
    O.match({ onNone: A.empty<string>, onSome: (line) => runnerPackages(A.drop(line, 1)) })
  );

const runsPinnedPackage = (server: unknown): boolean => {
  const packages = serverPackages(server);
  return A.isReadonlyArrayNonEmpty(packages) && A.every(packages, flow(pinnedPackage, O.isSome));
};

const runsRepositoryCode = flow(
  localCommandLine,
  O.exists(([command, first = "", second = ""]) => {
    const entry = first === "run" ? second : first;
    return command === "bun" && repositoryEntry.test(entry) && !Str.includes("..")(entry);
  })
);

const hasRemoteAddress = flow(
  decodeRemote,
  O.exists(({ url }) => isRemoteAddress(url))
);

const startsAnywhere = (server: unknown): boolean =>
  hasRemoteAddress(server) || runsPinnedPackage(server) || runsRepositoryCode(server);

const namesForbiddenPath = (server: unknown): boolean =>
  !O.exists(encodeServer(server), (text) => !forbiddenPath.test(text));

const repositoryRoot = Effect.gen(function* () {
  const path = yield* Path.Path;
  return yield* path.fromFileUrl(new URL("../../../../../", import.meta.url));
});

const readRepoFile = Effect.fn("AgentServerFilesTest.readRepoFile")(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* repositoryRoot;
  return yield* fs.readFileString(path.join(root, file));
});

const committedServers = Effect.gen(function* () {
  const json = yield* Effect.forEach(
    R.toEntries(jsonServerFiles),
    ([file, decode]) =>
      readRepoFile(file).pipe(
        Effect.flatMap(decode),
        Effect.map((servers) => ({ file, servers }))
      ),
    { concurrency: 1 }
  );
  const toml = yield* Effect.forEach(
    R.toEntries(tomlServerFiles),
    ([file, decode]) =>
      readRepoFile(file).pipe(
        Effect.flatMap(decode),
        Effect.map((servers) => ({ file, servers }))
      ),
    { concurrency: 1 }
  );
  return A.flatMap(A.appendAll(json, toml), ({ file, servers }) =>
    A.map(R.toEntries(servers), ([server, entry]) => ({ file, server, entry }))
  );
});

const label = ({ file, server }: { readonly file: string; readonly server: string }): string => `${file} ${server}`;

const RootManifest = S.fromJsonString(S.Struct({ catalog: Strings }));
const ClaudeSettings = S.fromJsonString(
  S.Struct({ enabledMcpjsonServers: S.Array(S.String), disabledMcpjsonServers: S.Array(S.String) })
);

describe("committed agent server files", () => {
  it.layer(NodeTestLayer, { timeout: "30 seconds" })("repository", (it) => {
    it.effect("are all read by this test", () =>
      Effect.gen(function* () {
        const listing = yield* StepExec.runCaptured({
          command: "git",
          args: [
            "grep",
            "-lzE",
            '"(mcpServers|mcp|servers|context_servers)"[[:space:]]*:|^[[:space:]]*[[]mcp_servers',
            "--",
            "*.json",
            "*.jsonc",
            "*.toml",
            ":(exclude)packages/*/test/fixtures/*",
          ],
          cwd: yield* repositoryRoot,
          source: "stdout",
          extendEnv: true,
          env: { GIT_LITERAL_PATHSPECS: "0" },
        });
        expect(listing.exitCode, listing.output).toBe(0);
        const files = A.filter(Str.split("\0")(listing.output), Str.isNonEmpty);
        expect(files).toHaveLength(A.length(R.keys(jsonServerFiles)) + A.length(R.keys(tomlServerFiles)));
        expect(files).toEqual(expect.arrayContaining([...R.keys(jsonServerFiles), ...R.keys(tomlServerFiles)]));
      })
    );

    it.effect("start only servers that work in every checkout, or list what a server needs", () =>
      Effect.gen(function* () {
        const servers = yield* committedServers;
        const restricted = A.filter(servers, ({ entry }) => !startsAnywhere(entry));
        expect(
          A.map(restricted, label),
          "Use a remote https address, an exact bunx or npx version, or repository code through bun. Otherwise add a serverExceptions row, and remove a row no server needs."
        ).toEqual(A.map(serverExceptions, label));
      })
    );

    it.effect("never name node_modules or a home folder, listed or not", () =>
      Effect.gen(function* () {
        const servers = yield* committedServers;
        const offenders = A.filter(servers, ({ entry }) => namesForbiddenPath(entry));
        expect(A.map(offenders, label)).toEqual([]);
      })
    );

    it.effect("run catalog packages, fallow among them, at the catalog version", () =>
      Effect.gen(function* () {
        const servers = yield* committedServers;
        const manifest = yield* readRepoFile("package.json");
        const { catalog } = yield* S.decodeEffect(RootManifest)(manifest);
        const specs = A.flatMap(servers, ({ entry }) => serverPackages(entry));
        const cataloged = A.filter(A.getSomes(A.map(specs, pinnedPackage)), ({ name }) => R.has(catalog, name));
        expect(A.map(cataloged, ({ name }) => name)).toContain("fallow");
        expect(cataloged).toEqual(A.map(cataloged, ({ name }) => ({ name, version: catalog[name] })));
      })
    );

    it.effect("hold every server the Claude approval lists name", () =>
      Effect.gen(function* () {
        const settings = yield* readRepoFile(".claude/settings.json");
        const { disabledMcpjsonServers, enabledMcpjsonServers } = yield* S.decodeEffect(ClaudeSettings)(settings);
        const text = yield* readRepoFile(".mcp.json");
        const servers = yield* mcpServersJson(text);
        const named = A.appendAll(enabledMcpjsonServers, disabledMcpjsonServers);
        expect(A.filter(named, (name) => !R.has(servers, name))).toEqual([]);
      })
    );
  });

  it.each([
    { url: "https://example.com/mcp" },
    { command: "bunx", args: ["--bun", "tool@1.2.3", "mcp"] },
    { command: "npx", args: ["-y", "@scope/tool@1.2.3-rc.1"] },
    { command: "bunx", args: ["--package", "tool@1.2.3", "tool-mcp"] },
    { type: "local", command: ["bunx", "tool@1.2.3"] },
    { command: "bun", args: ["run", "./packages/a/src/bin.ts"] },
  ])("allows %j", (server) => {
    expect(startsAnywhere(server)).toBe(true);
    expect(namesForbiddenPath(server)).toBe(false);
  });

  it.each([
    { url: "http://example.com/mcp" },
    { url: "https://127.0.0.1/mcp" },
    { url: "https://2130706433/mcp" },
    { url: "https://[::1]/mcp" },
    { url: "https://localhost/mcp" },
    { url: "https://app.localhost/mcp" },
    { url: "http://127.0.0.1:8080/stream", enabled: false },
    { command: "bunx", args: ["tool"] },
    { command: "bunx", args: ["tool@latest"] },
    { command: "npx", args: ["tool@^1.2.3"] },
    { command: "bunx", args: ["-p", "tool@1.2.3", "-p", "other", "tool-mcp"] },
    { command: "bunx", args: ["--registry", "tool@1.2.3"] },
    { command: "bunx" },
    { command: "bun", args: ["run", "start"] },
    { command: "bun", args: ["./packages/../../outside.ts"] },
    { command: "local-tool", args: ["serve"] },
    { command: "bunx", args: ["tool@1.2.3"], unread: true },
  ])("rejects %j", (server) => {
    expect(startsAnywhere(server)).toBe(false);
  });

  it.each([
    { command: "./node_modules/.bin/tool" },
    { command: "bun", args: ["./packages/a/node_modules/b/bin.ts"] },
    { command: "bunx", args: ["tool@1.2.3", "~/notes"] },
    { command: "bunx", args: ["tool@1.2.3", "--root=~/notes"] },
    { command: "bunx", args: ["tool@1.2.3"], env: { ROOT: "$HOME/notes" } },
    { command: "bunx", args: ["tool@1.2.3"], env: { ROOT: "$" + "{HOME}/notes" } },
    { command: "/home/someone/bin/tool" },
    { command: "/Users/someone/bin/tool" },
    { command: "C:\\Users\\someone\\tool.exe" },
  ])("finds the forbidden path in %j", (server) => {
    expect(namesForbiddenPath(server)).toBe(true);
  });
});
