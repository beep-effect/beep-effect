import { Git } from "@beep/git/Git";
import {
  buildExplorationProjection,
  checkExplorationAtlas,
  explorationProjectionDriftPaths,
  writeExplorationAtlas,
} from "@beep/repo-cli/commands/Explore";
import {
  PacketCreatedBody,
  PacketEvent,
  PacketEventStoreLive,
  packetEventDigest,
  packetEventFileName,
  renderPacketEventFile,
  StageEnteredBody,
  StatusSetBody,
} from "@beep/repo-cli/test/Goals";
import { it } from "@beep/test-runner";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect } from "@effect/vitest";
import { assertTrue, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { constant, flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { permutedDirectoryReadsFileSystem } from "./support/CommandTest.ts";

const encodeJson = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow);
const testLayer = Layer.mergeAll(
  NodeServices.layer,
  NodeCrypto.layer,
  PacketEventStoreLive.pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
  Git.layer.pipe(Layer.provide(NodeServices.layer)),
  TestConsole.layer
);
const PROJECTION_REPEAT_RUNS = 20;

const manifest = (slug: string, title: string, status: string, stage: string) => ({
  schemaVersion: "exploration-manifest/v1",
  exploration: { slug, title, status, stage, updated: "2026-08-27" },
});

const readme = (title: string, stage: string, status: string, statusSuffix = "") => `# ${title}

## Status

Stage: \`${stage}\`
Status: \`${status}\`${statusSuffix}

Status context stays authored.

## Next Open Question

Which question survives projection?

## Trail

- 2026-08-27: authored trail survives projection.
`;

const errorLines = Effect.fnUntraced(function* () {
  const errorLines1 = yield* TestConsole.errorLines;
  return A.filter(errorLines1, P.isString);
});

const writePacket = Effect.fnUntraced(function* (root: string, slug: string, document: unknown, readmeContent: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const packet = path.join(root, "explorations", slug);
  yield* fs.makeDirectory(path.join(packet, "ops"), { recursive: true });
  yield* fs.writeFileString(path.join(packet, "ops", "manifest.json"), encodeJson(document));
  yield* fs.writeFileString(path.join(packet, "README.md"), readmeContent);
});

const writeStream = Effect.fnUntraced(function* (
  root: string,
  slug: string,
  specs: ReadonlyArray<{ readonly body: PacketEvent["body"]; readonly at: string }>
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = path.join(root, "explorations", slug, "ops", "events");
  yield* fs.makeDirectory(directory, { recursive: true });
  let parent = O.none<string>();
  let seq = 0;
  for (const spec of specs) {
    seq += 1;
    const event = PacketEvent.make({
      schemaVersion: "packet-event/v1",
      packet: slug,
      root: "explorations",
      seq,
      ...(O.isSome(parent) ? { parent: parent.value } : {}),
      expectedRevision: seq - 1,
      at: spec.at,
      actor: "test",
      body: spec.body,
    });
    const id = yield* packetEventDigest(event);
    const content = yield* renderPacketEventFile(event);
    yield* fs.writeFileString(path.join(directory, packetEventFileName(event, id)), content);
    parent = O.some(id);
  }
});

const runGit = Effect.fnUntraced(function* (root: string, args: ReadonlyArray<string>) {
  const child = yield* ChildProcess.make("git", args, {
    cwd: root,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  });
  const exitCode = yield* child.exitCode;
  strictEqual(exitCode, 0);
});

const writeExplorationFile = Effect.fnUntraced(function* (root: string, relativePath: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(root, "explorations", relativePath);
  yield* fs.makeDirectory(path.dirname(file), { recursive: true });
  yield* fs.writeFileString(file, "content\n");
});

const packetWithIgnoredLeftovers = Effect.fnUntraced(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-exploration-atlas-ignored-" });
  yield* fs.writeFileString(path.join(root, ".gitignore"), "vendor/\n");
  yield* writePacket(
    root,
    "alpha",
    manifest("alpha", "Alpha", "active", "research"),
    readme("Alpha", "research", "active")
  );
  yield* writeExplorationFile(root, "leftover/assets/vendor/ontology.ttl");
  return root;
});

const issueSummaries = (projection: {
  readonly issues: ReadonlyArray<{ readonly slug: string; readonly detail: string }>;
}) => A.map(projection.issues, (issue) => `${issue.slug}: ${issue.detail}`);

describe("exploration projections", () => {
  it.layer(testLayer, { concurrent: false, timeout: "30 seconds" })((it) => {
    it.effect("releases a fixture directory when the test body fails", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        let root = "";
        const failure = yield* Effect.scoped(
          Effect.gen(function* () {
            root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-exploration-atlas-failure-" });
            yield* writePacket(
              root,
              "alpha",
              manifest("alpha", "Alpha", "active", "research"),
              readme("Alpha", "research", "active")
            );
            return yield* Effect.fail("intentional fixture failure");
          })
        ).pipe(Effect.flip);

        expect(failure).toBe("intentional fixture failure");
        const exists2 = yield* fs.exists(root);
        expect(exists2).toBe(false);
      })
    );

    it.effect("preserves metadata when projected README bytes are already current", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-exploration-atlas-metadata-" });
        yield* writePacket(
          root,
          "alpha",
          manifest("alpha", "Alpha", "active", "research"),
          readme("Alpha", "research", "active")
        );
        yield* writeExplorationAtlas(root);

        const readmePath = path.join(root, "explorations", "alpha", "README.md");
        yield* fs.chmod(readmePath, 0o744);
        const before = yield* fs.readFileString(readmePath);
        yield* writeExplorationAtlas(root);
        const after = yield* fs.stat(readmePath);

        const readFileString3 = yield* fs.readFileString(readmePath);
        expect(readFileString3).toBe(before);
        expect(after.mode & 0o777).toBe(0o744);
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("renders adoption-derived D3 state and preserves authored README sections", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-exploration-atlas-" });
        yield* writePacket(
          root,
          "zeta",
          manifest("zeta", "Zeta", "active", "shape"),
          readme("Zeta", "shape", "active")
        );
        yield* writePacket(
          root,
          "alpha",
          manifest("alpha", "Alpha", "active", "research"),
          readme("Alpha", "research", "active", " — `authored` status detail survives projection.")
        );
        yield* writePacket(
          root,
          "done",
          manifest("done", "Done", "graduated", "graduate"),
          readme("Done", "graduate", "graduated")
        );
        yield* writePacket(
          root,
          "rejected",
          manifest("rejected", "Rejected", "killed", "align"),
          readme("Rejected", "align", "killed")
        );
        yield* fs.makeDirectory(path.join(root, "explorations", "broken"), { recursive: true });
        yield* fs.makeDirectory(path.join(root, "explorations", "_internal"), { recursive: true });

        const projection = yield* buildExplorationProjection(root);
        const repeated = yield* Effect.forEach(
          A.makeBy(PROJECTION_REPEAT_RUNS, (index) => index),
          (index) =>
            buildExplorationProjection(root).pipe(
              Effect.provideService(FileSystem.FileSystem, permutedDirectoryReadsFileSystem(fs, index))
            ),
          { concurrency: 1 }
        );

        expect(projection.atlasContent).toContain("5 exploration packets.");
        expect(projection.atlasContent).toContain("## Active (2)");
        expect(projection.atlasContent).toContain("## Graduated (1)");
        expect(projection.atlasContent).toContain("## Killed (1)");
        expect(projection.atlasContent).toContain("## Underivable packets (1)");
        expect(projection.atlasContent).toContain("manifest-adoption");
        expect(O.getOrElse(constant(-1))(Str.indexOf("[Alpha]")(projection.atlasContent))).toBeLessThan(
          O.getOrElse(constant(-1))(Str.indexOf("[Zeta]")(projection.atlasContent))
        );
        expect(A.every(repeated, (next) => next.atlasContent === projection.atlasContent)).toBe(true);
        expect(
          A.every(
            repeated,
            (next) =>
              A.length(next.readmes) === A.length(projection.readmes) &&
              A.every(
                A.zip(next.readmes, projection.readmes),
                ([nextReadme, firstReadme]) =>
                  nextReadme.path === firstReadme.path && nextReadme.projected === firstReadme.projected
              )
          )
        ).toBe(true);
        expect(projection.issues).toHaveLength(1);
        expect(projection.issues[0]?.detail).toContain("manifest is missing or invalid");

        const alpha = A.findFirst(projection.readmes, (item) => Str.endsWith("/alpha/README.md")(item.path));
        alpha.pipe(O.isSome, assertTrue);
        if (O.isSome(alpha)) {
          expect(alpha.value.projected).toContain("<!-- BEGIN GENERATED: EXPLORATION STATUS -->");
          expect(alpha.value.projected).toContain("Which question survives projection?");
          expect(alpha.value.projected).toContain("authored trail survives projection");
          expect(alpha.value.projected).toContain("Status context stays authored.");
          expect(alpha.value.projected).toContain("Status note: `authored` status detail survives projection.");
        }
        expect(explorationProjectionDriftPaths(projection, O.none())).toHaveLength(4);
        expect(
          explorationProjectionDriftPaths(projection, O.some(`${projection.atlasContent}authored doctrine`))
        ).toContain("explorations/ATLAS.md");
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("writes the Atlas past a directory that holds only git-ignored files", () =>
      Effect.gen(function* () {
        const root = yield* packetWithIgnoredLeftovers();
        yield* runGit(root, ["init", "--quiet"]);

        const projection = yield* buildExplorationProjection(root);
        const written = yield* writeExplorationAtlas(root);

        expect(projection.issues).toEqual([]);
        expect(written).toContain("1 exploration packet");
        expect(written).toContain("[Alpha]");
        expect(written).not.toContain("leftover");
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("reports a missing manifest for one tracked file and for one untracked file git does not ignore", () =>
      Effect.gen(function* () {
        const root = yield* packetWithIgnoredLeftovers();
        yield* runGit(root, ["init", "--quiet"]);
        yield* writeExplorationFile(root, "tracked/vendor/forced.md");
        yield* runGit(root, ["add", "--force", "explorations/tracked/vendor/forced.md"]);
        yield* writeExplorationFile(root, "untracked/notes.md");

        const projection = yield* buildExplorationProjection(root);

        expect(issueSummaries(projection)).toEqual([
          "tracked: manifest is missing or invalid",
          "untracked: manifest is missing or invalid",
        ]);
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("counts every directory as a packet when the root is not a git repository", () =>
      Effect.gen(function* () {
        const root = yield* packetWithIgnoredLeftovers();

        const projection = yield* buildExplorationProjection(root);

        expect(issueSummaries(projection)).toEqual(["leftover: manifest is missing or invalid"]);
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("uses the event fold after opt-in and exposes furthest versus resume stage", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-exploration-atlas-stream-" });
        yield* writePacket(
          root,
          "looped",
          manifest("looped", "Looped", "parked", "research"),
          readme("Looped", "research", "parked")
        );
        yield* writeStream(root, "looped", [
          {
            body: PacketCreatedBody.make({ type: "packet-created", status: "active", stage: "shape", ordinal: 3 }),
            at: "2026-08-27T00:00:00.000Z",
          },
          {
            body: StageEnteredBody.make({ type: "stage-entered", stage: "research", ordinal: 1 }),
            at: "2026-08-27T00:01:00.000Z",
          },
          {
            body: StatusSetBody.make({ type: "status-set", status: "parked", previous: "active" }),
            at: "2026-08-27T00:02:00.000Z",
          },
        ]);

        const projection = yield* buildExplorationProjection(root);

        expect(projection.issues).toEqual([]);
        expect(projection.atlasContent).toContain(
          "| [Looped](./looped/README.md) | research | shape | event-stream | 2026-08-27 |"
        );
        expect(projection.readmes[0]?.projected).toContain("Stage: `research`");
        expect(projection.readmes[0]?.projected).toContain("Status: `parked`");
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("fails closed instead of falling back when an opted-in stream is underivable", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-exploration-atlas-invalid-stream-" });
        yield* writePacket(
          root,
          "invalid-stream",
          manifest("invalid-stream", "Invalid stream", "active", "capture"),
          readme("Invalid stream", "capture", "active")
        );
        const events = path.join(root, "explorations", "invalid-stream", "ops", "events");
        yield* fs.makeDirectory(events, { recursive: true });
        yield* fs.writeFileString(path.join(events, "not-a-cas-event.json"), "{}\n");

        const projection = yield* buildExplorationProjection(root);

        expect(projection.atlasContent).toContain("## Underivable packets (1)");
        expect(A.some(projection.issues, (issue) => Str.includes("unreadable or invalid")(issue.detail))).toBe(true);
        expect(projection.atlasContent).not.toContain("manifest-adoption");
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("rejects malformed generated README markers", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-exploration-atlas-markers-" });
        yield* writePacket(
          root,
          "malformed",
          manifest("malformed", "Malformed", "active", "capture"),
          `# Malformed

## Status

<!-- END GENERATED: EXPLORATION STATUS -->
Status: \`active\`
<!-- BEGIN GENERATED: EXPLORATION STATUS -->

## Next Open Question

Does this fail closed?
`
        );

        const projection = yield* buildExplorationProjection(root);

        expect(projection.issues[0]?.detail).toContain("malformed generated markers");
        expect(projection.readmes).toEqual([]);
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect("prints every underivable input on stderr before the silent reported exit", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-exploration-atlas-refusal-" });
        yield* writePacket(
          root,
          "alpha",
          manifest("alpha", "Alpha", "active", "research"),
          readme("Alpha", "research", "active")
        );
        yield* writePacket(
          root,
          "renamed",
          manifest("moved", "Moved", "active", "capture"),
          readme("Moved", "capture", "active")
        );
        const manifestPath = path.join(root, "explorations", "renamed", "ops", "manifest.json");
        const refusal = [
          "[explore:atlas] 1 underivable projection input(s); repair the packet inputs, never explorations/ATLAS.md:",
          `- ${manifestPath}: manifest slug is moved, not directory renamed`,
        ];

        const checkError = yield* checkExplorationAtlas(root).pipe(Effect.flip);
        const writeError = yield* writeExplorationAtlas(root).pipe(Effect.flip);

        const sentinel = {
          _tag: "CliReportedExit",
          exitCode: 1,
          message:
            "explore atlas: 1 underivable projection input(s); repair the packet inputs, never explorations/ATLAS.md.",
        };
        expect(checkError).toMatchObject(sentinel);
        expect(writeError).toMatchObject(sentinel);
        const errorLines4 = yield* errorLines();
        expect(errorLines4).toEqual([...refusal, ...refusal]);
        const exists5 = yield* fs.exists(path.join(root, "explorations", "ATLAS.md"));
        expect(exists5).toBe(false);
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    it.effect(
      "refuses README drift, names a stale git-ignored Atlas beside it, and refreshes a stale Atlas alone",
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-exploration-atlas-drift-" });
          yield* writePacket(
            root,
            "alpha",
            manifest("alpha", "Alpha", "active", "research"),
            readme("Alpha", "research", "active")
          );
          const readmePath = path.join(root, "explorations", "alpha", "README.md");
          const atlasPath = path.join(root, "explorations", "ATLAS.md");
          const driftHeader =
            "[explore:atlas] 1 generated projection(s) drift; run `bun run beep explore atlas --write`:";

          const authoredReadme = yield* fs.readFileString(readmePath);
          const readmeDrift = yield* checkExplorationAtlas(root).pipe(Effect.flip);
          const projected = yield* writeExplorationAtlas(root);
          const staleAtlas = `${projected}authored doctrine\n`;
          yield* fs.writeFileString(atlasPath, staleAtlas);
          // A stale or authored-into Atlas alone is git-ignored workstation state that may carry no
          // doctrine: the check rewrites it from the projection instead of failing.
          yield* checkExplorationAtlas(root);
          const readFileString6 = yield* fs.readFileString(atlasPath);
          strictEqual(readFileString6, projected);
          // README drift still refuses; a stale Atlas beside it is named, not rewritten.
          yield* fs.writeFileString(readmePath, authoredReadme);
          yield* fs.writeFileString(atlasPath, staleAtlas);
          const bothDrift = yield* checkExplorationAtlas(root).pipe(Effect.flip);
          const readFileString7 = yield* fs.readFileString(atlasPath);
          strictEqual(readFileString7, staleAtlas);
          yield* writeExplorationAtlas(root);
          yield* checkExplorationAtlas(root);

          const sentinel = (count: number) => ({
            _tag: "CliReportedExit",
            exitCode: 1,
            message: `explore atlas: ${count} generated projection(s) drift; run \`bun run beep explore atlas --write\`.`,
          });
          expect(readmeDrift).toMatchObject(sentinel(1));
          expect(bothDrift).toMatchObject(sentinel(2));
          const errorLines8 = yield* errorLines();
          expect(errorLines8).toEqual([
            driftHeader,
            `- ${readmePath}`,
            "[explore:atlas] 2 generated projection(s) drift; run `bun run beep explore atlas --write`:",
            `- ${readmePath}`,
            "- explorations/ATLAS.md",
            "[explore:atlas] explorations/ATLAS.md is a git-ignored local projection: it is rewritten with the README regions and never appears in git diff.",
          ]);
          const logLines9 = yield* TestConsole.logLines;
          expect(A.filter(logLines9, P.isString)).toEqual([
            "[explore:atlas] refreshed stale git-ignored explorations/ATLAS.md from the D3 projection.",
            "[explore:atlas] OK: D3 Atlas and README projections are current.",
          ]);
        }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );
  });
});
