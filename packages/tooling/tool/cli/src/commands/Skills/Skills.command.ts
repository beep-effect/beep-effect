/**
 * Repo-local agent skill synchronization command.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import {
  decodeSkillsLockDocumentJson,
  LocalSkillLockEntry,
  SkillsLockDocument,
} from "@beep/ai-sync/SkillsLock.schemas";
import { $RepoCliId } from "@beep/identity/packages";
import { asArrayBufferView, concatBytes } from "@beep/repo-cli-kit/cli/Bytes";
import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { formatJsonValue } from "@beep/repo-cli-kit/cli/Json";
import { decodeTomlTextWith } from "@beep/repo-cli-kit/schema/TextCodec";
import { findRepoRoot } from "@beep/repo-utils";
import { LiteralKit } from "@beep/schema";
import { A, O, Str } from "@beep/utils";
import * as Console from "effect/Console";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import * as FileSystem from "effect/FileSystem";
import { dual, pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import { expectPlanDigestFlag } from "./internal/PlanFlags.ts";
import { checkInstalledSkills } from "./internal/SkillFrontmatterCheck.ts";
import {
  SkillFrontmatterError,
  SkillPublicationError,
  SkillsCommandError,
  SkillsDriftError,
  SkillVendoredRefetchError,
} from "./Skills.errors.ts";
import { SkillPatchOwnerSourceLive } from "./Skills.patches.ts";
import {
  renderSkillMaterializeSummary,
  renderSkillProvenanceJson,
  renderSkillProvenanceSummary,
  renderSkillRecoveryReport,
  renderSkillsLockMigrationPlanJson,
  renderSkillsLockMigrationPlanSummary,
  renderSkillsLockWriteReceiptJson,
} from "./Skills.render.ts";
import {
  computeInstalledTreeHash,
  computeLocalSkillLockEntry,
  listInstalledSkillNames,
  planSkillsLockMigration,
  runSkillProvenance,
  SkillProvenanceServiceLive,
  SkillUpstreamContentSourceLive,
} from "./Skills.service.ts";
import { renderSkillsLockDocumentText, writeSkillsLockMigration } from "./SkillsLock.write.ts";
import { SkillMaterializer, SkillMaterializerLive } from "./SkillsMaterialize.service.ts";
import { SkillPublicationFile } from "./SkillsPublication.schemas.ts";
import { SkillPublisher, skillPublisherOrLive } from "./SkillsPublication.service.ts";
import {
  renderSkillRelockReceiptJson,
  renderSkillReplayJson,
  renderSkillReplayMarkdown,
  renderSkillReplaySummary,
  renderSkillTrainBatchIssue,
} from "./SkillsRelock.render.ts";
import { SkillTrainPullRequests } from "./SkillsRelock.schemas.ts";
import { isSkillReplayClean, SkillUpdateTrain, SkillUpdateTrainLive } from "./SkillsRelock.service.ts";
import { skillsPatchCommand, skillsReviewCommand } from "./SkillsReview.command.ts";
import type { SkillsLockEntry, VendoredSkillLockEntry } from "@beep/ai-sync/SkillsLock.schemas";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type { SkillFrontmatterReport } from "./SkillFrontmatter.schemas.ts";
import type { SkillProvenanceService } from "./Skills.service.ts";

const $I = $RepoCliId.create("commands/Skills/Skills.command");

const CLAUDE_SKILLS_DIR = ".claude/skills";
const AGENTS_SKILLS_DIR = ".agents/skills";
const CODEX_CONFIG_PATH = ".codex/config.toml";
const SKILLS_LOCK_PATH = "skills-lock.json";

const textDecoder = new TextDecoder();
const textEncoder = new TextEncoder();
const encodeUnknownJsonResult = S.encodeUnknownResult(S.fromJsonString(S.Unknown));

type SkillsRunMode = "write" | "check" | "dry-run";

type SkillFile = {
  readonly path: string;
  readonly bytes: Uint8Array;
};

type SkillSnapshot = {
  readonly files: ReadonlyArray<SkillFile>;
  readonly hash: string;
};

type SkillDrift =
  | {
      readonly _tag: "RemoteSkillDrift";
      readonly name: string;
    }
  | {
      readonly _tag: "LockDrift";
    }
  | {
      readonly _tag: "CodexConfigDrift";
    }
  | {
      readonly _tag: "AgentsMirrorDrift";
    }
  | {
      readonly _tag: "HandEditedVendoredOutput";
      readonly name: string;
    };

type SkillDriftByTag<Tag extends SkillDrift["_tag"]> = Extract<SkillDrift, { readonly _tag: Tag }>;
type SkillDriftLineFormatter<Tag extends SkillDrift["_tag"]> = (drift: SkillDriftByTag<Tag>) => string;

/**
 * GitHub-backed skill source tracked by this checkout.
 *
 * **Example** (Describe one mirrored skill folder)
 *
 * ```ts
 * import { RemoteSkillSource } from "@beep/repo-cli/commands/Skills"
 *
 * const source = RemoteSkillSource.make({
 *   name: "grill-me",
 *   source: "UditAkhourii/grill-me",
 *   sourceType: "github",
 *   ref: "main",
 *   skillPath: "skills/grill-me",
 * })
 *
 * console.log(source.name) // "grill-me"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class RemoteSkillSource extends S.Opaque<RemoteSkillSource, { readonly brand: unique symbol }>()(
  S.Struct({
    name: S.String,
    source: S.String,
    sourceType: S.tag("github"),
    ref: S.String,
    skillPath: S.String,
  }).pipe(
    $I.annoteSchema("RemoteSkillSource", {
      title: "Remote Skill Source",
      description: "A repo-local skill folder mirrored from a GitHub repository path.",
    })
  )
) {}

/**
 * One deterministic entry in skills-lock.json.
 *
 * **Example** (Validate a skill lock entry)
 *
 * ```ts
 * import { SkillLockEntry } from "@beep/repo-cli/commands/Skills"
 * import * as S from "effect/Schema"
 *
 * const candidate = { name: "jsdoc-annotation-specialist", source: "repo", version: "0.2.0" }
 * console.log(S.is(SkillLockEntry)(candidate)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SkillLockEntry extends S.Opaque<SkillLockEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    source: S.String,
    sourceType: LiteralKit(["github", "local"]),
    computedHash: S.String,
    ref: S.optionalKey(S.String),
    skillPath: S.optionalKey(S.String),
  }).pipe(
    $I.annoteSchema("SkillLockEntry", {
      title: "Skill Lock Entry",
      description: "Resolved source metadata and content hash for one repo-local skill.",
    })
  )
) {}

/**
 * Deterministic project skill lockfile.
 *
 * **Example** (Validate an empty skill lockfile)
 *
 * ```ts
 * import { SkillLockFile } from "@beep/repo-cli/commands/Skills"
 * import * as S from "effect/Schema"
 *
 * const candidate = { skills: [] }
 * console.log(S.is(SkillLockFile)(candidate)) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SkillLockFile extends S.Opaque<SkillLockFile, { readonly brand: unique symbol }>()(
  S.Struct({
    version: S.tag(1),
    skills: S.Record(S.String, SkillLockEntry),
  }).pipe(
    $I.annoteSchema("SkillLockFile", {
      title: "Skill Lock File",
      description: "Repo-local skill lockfile written by bun run skills:update.",
    })
  )
) {}

const SuspendSkillLockFile = S.suspend(() => SkillLockFile);

class GitHubTreeEntry extends S.Opaque<GitHubTreeEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    path: S.String,
    type: LiteralKit(["blob", "tree", "commit"]),
    sha: S.String,
    size: S.optionalKey(S.Finite),
    url: S.optionalKey(S.String),
  }).pipe(
    $I.annoteSchema("GitHubTreeEntry", {
      title: "GitHub Tree Entry",
      description: "One entry from the GitHub git tree API.",
    })
  )
) {}

class GitHubTree extends S.Opaque<GitHubTree, { readonly brand: unique symbol }>()(
  S.Struct({
    tree: S.Array(GitHubTreeEntry),
    truncated: S.Boolean,
  }).pipe(
    $I.annoteSchema("GitHubTree", {
      title: "GitHub Tree",
      description: "GitHub recursive tree API response.",
    })
  )
) {}

const SuspendGitHubTree = S.suspend(() => GitHubTree);

class CodexSkillEntry extends S.Opaque<CodexSkillEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    name: S.String,
    enabled: S.Boolean,
  }).pipe(
    $I.annoteSchema("CodexSkillEntry", {
      title: "Codex Skill Entry",
      description: "Minimal Codex skill entry used by the skills updater.",
    })
  )
) {}

class CodexSkillsSection extends S.Opaque<CodexSkillsSection, { readonly brand: unique symbol }>()(
  S.Struct({
    include_instructions: S.Boolean,
    config: S.Array(CodexSkillEntry),
  }).pipe(
    $I.annoteSchema("CodexSkillsSection", {
      title: "Codex Skills Section",
      description: "The .codex/config.toml skills table managed by the skills updater.",
    })
  )
) {}

class CodexSkillsConfig extends S.Opaque<CodexSkillsConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    skills: CodexSkillsSection,
  }).pipe(
    $I.annoteSchema("CodexSkillsConfig", {
      title: "Codex Skills Config",
      description: "Minimal .codex/config.toml shape required by the skills updater.",
    })
  )
) {}

const SuspendCodexSkillsConfig = S.suspend(() => CodexSkillsConfig);

const decodeLockText = S.decodeUnknownEffect(S.fromJsonString(SuspendSkillLockFile));
const decodeGitHubTree = S.decodeUnknownEffect(S.fromJsonString(SuspendGitHubTree));
const decodeCodexSkillsConfig = decodeTomlTextWith(S.decodeUnknownEffect(SuspendCodexSkillsConfig));

const skillSource = (source: {
  readonly name: string;
  readonly source: string;
  readonly ref: string;
  readonly skillPath: string;
}): RemoteSkillSource =>
  RemoteSkillSource.make({
    ...source,
    sourceType: "github",
  });

/**
 * GitHub-backed skills that this repo can update automatically.
 *
 * **Example** (Find a configured remote skill)
 *
 * ```ts
 * import { remoteSkillSources } from "@beep/repo-cli/commands/Skills"
 *
 * console.log(remoteSkillSources.some((source) => source.name === "grill-me")) // true
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const remoteSkillSources: ReadonlyArray<RemoteSkillSource> = [
  skillSource({
    name: "adhd",
    source: "UditAkhourii/adhd",
    ref: "main",
    skillPath: "skills/adhd/SKILL.md",
  }),
  skillSource({
    name: "grill-me",
    source: "mattpocock/skills",
    ref: "main",
    skillPath: "skills/productivity/grill-me/SKILL.md",
  }),
  skillSource({
    name: "teach",
    source: "mattpocock/skills",
    ref: "main",
    skillPath: "skills/productivity/teach/SKILL.md",
  }),
  skillSource({
    name: "portless",
    source: "vercel-labs/portless",
    ref: "main",
    skillPath: "skills/portless/SKILL.md",
  }),
  skillSource({
    name: "shadcn",
    source: "shadcn-ui/ui",
    ref: "main",
    skillPath: "skills/shadcn/SKILL.md",
  }),
  skillSource({
    name: "turborepo",
    source: "vercel/turborepo",
    ref: "main",
    skillPath: "skills/turborepo/SKILL.md",
  }),
  skillSource({
    name: "better-ui",
    source: "jakubkrehel/skills",
    ref: "main",
    skillPath: "skills/better-ui/SKILL.md",
  }),
  skillSource({
    name: "extract-taste",
    source: "ibelick/skills",
    ref: "main",
    skillPath: "skills/extract-taste/SKILL.md",
  }),
  skillSource({
    name: "improve",
    source: "shadcn/improve",
    ref: "main",
    skillPath: "skills/improve/SKILL.md",
  }),
  skillSource({
    name: "interface-design",
    source: "Dammyjay93/interface-design",
    ref: "main",
    skillPath: ".claude/skills/interface-design/SKILL.md",
  }),
  skillSource({
    name: "ui-sdk",
    source: "vercel-labs/ui",
    ref: "main",
    skillPath: "packages/core/skills/ui-sdk/SKILL.md",
  }),
];

const remoteSkillSourcesByName: Readonly<Record<string, RemoteSkillSource>> = pipe(
  remoteSkillSources,
  A.map((source) => [source.name, source] as const),
  R.fromEntries
);

const checkFlag = Flag.Boolean("check").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Report skill drift without writing files and exit non-zero when changes are needed")
);
const offlineFlag = Flag.Boolean("offline").pipe(
  Flag.withDefault(false),
  Flag.withDescription(
    "With --check: fetch no floating upstream skill and judge only tracked files (lock, installed trees, .agents mirror, Codex configuration, frontmatter)"
  )
);
const dryRunFlag = Flag.Boolean("dry-run").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Preview skill updates without writing files or failing on drift")
);
const skillFlag = Flag.String("skill").pipe(
  Flag.withDescription("Update or check one known GitHub-backed skill"),
  Flag.optional
);
const provenanceSkillArgument = Argument.String("skill").pipe(
  Argument.withDescription(
    "Installed skill to resolve: a vendored skills-lock.json entry, or one with a ratified resolution seed"
  )
);
const provenanceJsonFlag = Flag.Boolean("json").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Render the would-be skills-lock/v2 entry as JSON")
);

const normalizeSlashes = (value: string): string => Str.replaceAll("\\", "/")(value);

const isSafeRelativeSkillFilePath = (filePath: string): boolean => {
  const normalized = normalizeSlashes(filePath);
  return (
    Str.isNonEmpty(normalized) &&
    !Str.includes("\0")(normalized) &&
    !Str.startsWith("/")(normalized) &&
    normalized !== "." &&
    normalized !== ".." &&
    !Str.startsWith("../")(normalized) &&
    !Str.includes("/../")(normalized)
  );
};

const validateSkillFilePath = Effect.fn("Skills.validateSkillFilePath")(function* (
  filePath: string,
  skill: string
): Effect.fn.Return<string, SkillsCommandError> {
  const normalized = normalizeSlashes(filePath);
  if (!isSafeRelativeSkillFilePath(normalized)) {
    return yield* SkillsCommandError.make({
      message: `Remote skill "${skill}" contains an unsafe file path: ${filePath}`,
      file: filePath,
      skill,
    });
  }
  return normalized;
});

const toSortedRecord = <A>(entries: ReadonlyArray<readonly [string, A]>): Record<string, A> => {
  const sortedEntries = A.sortWith(entries, ([key]) => key, Order.String);
  const record: Record<string, A> = {};
  for (const [key, value] of sortedEntries) {
    record[key] = value;
  }
  return record;
};

const sha256Hex = Effect.fn("Skills.sha256Hex")(function* (
  bytes: Uint8Array,
  file: string
): Effect.fn.Return<string, SkillsCommandError, Digest.Digest> {
  const crypto = yield* Digest.Digest;
  const digest = yield* crypto
    .digest(Digest.sha256, asArrayBufferView(bytes))
    .pipe(SkillsCommandError.mapError(`Failed to compute SHA-256 digest for ${file}.`, file));
  return Hex.encode(digest);
});

const hashSkillFiles = Effect.fn("Skills.hashSkillFiles")(function* (
  files: ReadonlyArray<SkillFile>,
  label: string
): Effect.fn.Return<string, SkillsCommandError, Digest.Digest> {
  const sortedFiles = A.sortWith(files, (file) => file.path, Order.String);
  const chunks: Array<Uint8Array> = [];

  for (const file of sortedFiles) {
    chunks.push(textEncoder.encode(file.path));
    chunks.push(textEncoder.encode("\0"));
    chunks.push(textEncoder.encode(String(file.bytes.byteLength)));
    chunks.push(textEncoder.encode("\0"));
    chunks.push(file.bytes);
    chunks.push(textEncoder.encode("\0"));
  }

  return yield* sha256Hex(concatBytes(chunks), label);
});

const readExistingFile = Effect.fn("Skills.readExistingFile")(function* (
  absolutePath: string
): Effect.fn.Return<O.Option<string>, SkillsCommandError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const exists = yield* fs
    .exists(absolutePath)
    .pipe(SkillsCommandError.mapError(`Failed to check whether ${absolutePath} exists.`, absolutePath));

  if (!exists) {
    return O.none();
  }

  return yield* fs
    .readFileString(absolutePath)
    .pipe(Effect.asSome, SkillsCommandError.mapError(`Failed to read ${absolutePath}.`, absolutePath));
});

const makeParentDirectory = Effect.fn("Skills.makeParentDirectory")(function* (
  absolutePath: string
): Effect.fn.Return<void, SkillsCommandError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs
    .makeDirectory(path.dirname(absolutePath), { recursive: true })
    .pipe(SkillsCommandError.mapError(`Failed to create parent directory for ${absolutePath}.`, absolutePath));
});

// Resolve existing targets and every existing parent before creating backups or
// stages. Missing ordinary paths are allowed; dangling links and escapes are not.
const resolveSkillDestination = Effect.fn("Skills.resolveDestination")(function* (
  repoRoot: string,
  destination: string
): Effect.fn.Return<string, SkillsCommandError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.realPath(repoRoot).pipe(SkillsCommandError.mapError("Cannot resolve skill root."));
  let ancestor = path.resolve(destination);
  let suffix = "";
  while (!(yield* fs.exists(ancestor).pipe(SkillsCommandError.mapError("Cannot inspect skill destination.")))) {
    const pipe1 = yield* fs.readLink(ancestor).pipe(Effect.option);
    if (O.isSome(pipe1)) {
      return yield* SkillsCommandError.make({
        message: "Refusing dangling skill destination link.",
        file: destination,
      });
    }
    suffix = path.join(path.basename(ancestor), suffix);
    const parent = path.dirname(ancestor);
    if (parent === ancestor) {
      return yield* SkillsCommandError.make({
        message: "Cannot resolve skill destination ancestor.",
        file: destination,
      });
    }
    ancestor = parent;
  }
  const pipe2 = yield* fs.realPath(ancestor).pipe(SkillsCommandError.mapError("Cannot resolve skill destination."));
  const canonical = path.resolve(pipe2, suffix);
  const relative = path.relative(root, canonical);
  if (relative === ".." || Str.startsWith(`..${path.sep}`)(relative) || path.isAbsolute(relative)) {
    return yield* SkillsCommandError.make({
      message: "Refusing skill destination outside repository root.",
      file: destination,
    });
  }
  return canonical;
});

// Every projection file goes through the journaled, exchange-qualified writer.
const writeStringFile = Effect.fn("Skills.writeStringFile")(function* (
  absolutePath: string,
  content: string
): Effect.fn.Return<
  void,
  SkillsCommandError | SkillPublicationError,
  FileSystem.FileSystem | Path.Path | SkillPublisher
> {
  const repoRoot = yield* findRepoRoot().pipe(SkillsCommandError.mapError("Cannot locate skill backup root."));
  const target = yield* resolveSkillDestination(repoRoot, absolutePath);
  yield* makeParentDirectory(target);
  const publisher = yield* SkillPublisher;
  yield* publisher.publishFile(repoRoot, target, content);
});

const readSkillFiles = Effect.fn("Skills.readSkillFiles")(function* (
  absoluteSkillDir: string
): Effect.fn.Return<ReadonlyArray<SkillFile>, SkillsCommandError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const exists = yield* fs
    .exists(absoluteSkillDir)
    .pipe(SkillsCommandError.mapError(`Failed to check whether ${absoluteSkillDir} exists.`, absoluteSkillDir));

  if (!exists) {
    return A.empty<SkillFile>();
  }

  const walk = Effect.fn("Skills.readSkillFiles.walk")(function* (
    currentDir: string
  ): Effect.fn.Return<ReadonlyArray<SkillFile>, SkillsCommandError, FileSystem.FileSystem | Path.Path> {
    const entries = yield* fs
      .readDirectory(currentDir)
      .pipe(SkillsCommandError.mapError(`Failed to read directory ${currentDir}.`, currentDir));
    let files = A.empty<SkillFile>();

    for (const entry of A.sort(entries, Order.String)) {
      const absoluteEntry = path.join(currentDir, entry);
      const stat = yield* fs
        .stat(absoluteEntry)
        .pipe(SkillsCommandError.mapError(`Failed to stat ${absoluteEntry}.`, absoluteEntry));

      if (stat.type === "Directory") {
        const walk3 = yield* walk(absoluteEntry);
        files = A.appendAll(files, walk3);
        continue;
      }

      if (stat.type !== "File") {
        continue;
      }

      const bytes = yield* fs
        .readFile(absoluteEntry)
        .pipe(SkillsCommandError.mapError(`Failed to read ${absoluteEntry}.`, absoluteEntry));
      files = A.append(files, {
        path: normalizeSlashes(path.relative(absoluteSkillDir, absoluteEntry)),
        bytes,
      });
    }

    return files;
  });

  return yield* walk(absoluteSkillDir);
});

const hashSkillDirectory = Effect.fn("Skills.hashSkillDirectory")(function* (
  absoluteSkillDir: string,
  name: string
): Effect.fn.Return<O.Option<string>, SkillsCommandError, FileSystem.FileSystem | Path.Path | Digest.Digest> {
  const files = yield* readSkillFiles(absoluteSkillDir);
  if (files.length === 0) {
    return O.none();
  }
  const hashSkillFiles4 = yield* hashSkillFiles(files, name);
  return O.some(hashSkillFiles4);
});

const fetchResponseBytes = Effect.fn("Skills.fetchResponseBytes")(function* (
  url: string
): Effect.fn.Return<Uint8Array, SkillsCommandError, HttpClient.HttpClient> {
  const response = yield* HttpClient.get(url).pipe(
    SkillsCommandError.mapError(`Failed to fetch ${url}.`, url),
    Effect.flatMap((response) => HttpClientResponse.filterStatusOk(response)),
    SkillsCommandError.mapError(`Received a non-2xx response from ${url}.`, url)
  );
  const buffer = yield* response.arrayBuffer.pipe(
    SkillsCommandError.mapError(`Failed to read response body from ${url}.`, url)
  );
  return new Uint8Array(buffer);
});

const fetchGitHubTree = Effect.fn("Skills.fetchGitHubTree")(function* (
  source: RemoteSkillSource
): Effect.fn.Return<GitHubTree, SkillsCommandError, HttpClient.HttpClient> {
  const url = `https://api.github.com/repos/${source.source}/git/trees/${source.ref}?recursive=1`;
  const bytes = yield* fetchResponseBytes(url);
  return yield* decodeGitHubTree(textDecoder.decode(bytes)).pipe(
    SkillsCommandError.mapError(`Failed to parse GitHub tree response for ${source.name}.`, url, source.name)
  );
});

const fetchRemoteSkillSnapshot = Effect.fn("Skills.fetchRemoteSkillSnapshot")(function* (
  source: RemoteSkillSource
): Effect.fn.Return<
  readonly [RemoteSkillSource, SkillSnapshot],
  SkillsCommandError,
  HttpClient.HttpClient | Digest.Digest
> {
  const tree = yield* fetchGitHubTree(source);
  if (tree.truncated) {
    return yield* SkillsCommandError.make({
      message: `GitHub tree response for ${source.source}@${source.ref} was truncated.`,
      skill: source.name,
    });
  }

  const skillRoot = Str.slice(0, source.skillPath.length - "/SKILL.md".length)(source.skillPath);
  const blobEntries = pipe(
    tree.tree,
    A.filter(
      (entry) => entry.type === "blob" && (entry.path === skillRoot || Str.startsWith(`${skillRoot}/`)(entry.path))
    ),
    A.sortWith((entry) => entry.path, Order.String)
  );

  if (blobEntries.length === 0) {
    return yield* SkillsCommandError.make({
      message: `No files found for ${source.name} at ${source.source}:${skillRoot}.`,
      skill: source.name,
    });
  }

  const files = yield* Effect.forEach(
    blobEntries,
    Effect.fnUntraced(function* (entry): Effect.fn.Return<
      SkillFile,
      SkillsCommandError,
      HttpClient.HttpClient | Digest.Digest
    > {
      const url = `https://raw.githubusercontent.com/${source.source}/${source.ref}/${entry.path}`;
      const bytes = yield* fetchResponseBytes(url);
      const relativePath = yield* validateSkillFilePath(Str.slice(skillRoot.length + 1)(entry.path), source.name);
      return {
        path: relativePath,
        bytes,
      };
    }),
    { concurrency: 6 }
  );

  return [source, { files, hash: yield* hashSkillFiles(files, source.name) }] as const;
});

const resolveSourcesToFetch = (
  selectedSkill: O.Option<string>
): Effect.Effect<ReadonlyArray<RemoteSkillSource>, SkillsCommandError> => {
  if (O.isNone(selectedSkill)) {
    return Effect.succeed(remoteSkillSources);
  }

  const source = remoteSkillSourcesByName[selectedSkill.value];
  if (source === undefined) {
    return Effect.fail(
      SkillsCommandError.make({
        message: `Unknown remote-backed skill "${selectedSkill.value}". Known remote skills: ${A.join(
          A.map(remoteSkillSources, (candidate) => candidate.name),
          ", "
        )}`,
        skill: selectedSkill.value,
      })
    );
  }

  return Effect.succeed([source]);
};

// A remote skill directory is published as one tree through the journaled
// writer; its backup is kept under .beep/skills-backups.
const writeRemoteSkill = Effect.fn("Skills.writeRemoteSkill")(function* (
  repoRoot: string,
  source: RemoteSkillSource,
  snapshot: SkillSnapshot
): Effect.fn.Return<
  void,
  SkillsCommandError | SkillPublicationError,
  FileSystem.FileSystem | Path.Path | SkillPublisher
> {
  const path = yield* Path.Path;
  const skillDir = yield* resolveSkillDestination(repoRoot, path.resolve(repoRoot, CLAUDE_SKILLS_DIR, source.name));
  const files = yield* Effect.forEach(
    snapshot.files,
    Effect.fnUntraced(function* (file) {
      const relativePath = yield* validateSkillFilePath(file.path, source.name);
      return SkillPublicationFile.make({ path: relativePath, bytes: file.bytes });
    }),
    { concurrency: 1 }
  );
  const publisher = yield* SkillPublisher;
  yield* publisher.publishDirectory(repoRoot, skillDir, files);
});

const readLockFile = Effect.fn("Skills.readLockFile")(function* (
  repoRoot: string
): Effect.fn.Return<O.Option<SkillLockFile>, SkillsCommandError, FileSystem.FileSystem | Path.Path> {
  const path = yield* Path.Path;
  const lockPath = path.join(repoRoot, SKILLS_LOCK_PATH);
  const content = yield* readExistingFile(lockPath);
  if (O.isNone(content)) {
    return O.none();
  }
  return yield* decodeLockText(content.value).pipe(
    Effect.asSome,
    SkillsCommandError.mapError(`Failed to parse ${SKILLS_LOCK_PATH}.`, lockPath)
  );
});

const makeLockEntry = (computedHash: string, source: O.Option<RemoteSkillSource>): SkillLockEntry => {
  if (O.isSome(source)) {
    return SkillLockEntry.make({
      source: source.value.source,
      sourceType: "github",
      ref: source.value.ref,
      skillPath: source.value.skillPath,
      computedHash,
    });
  }

  return SkillLockEntry.make({
    source: "repo-local",
    sourceType: "local",
    computedHash,
  });
};

const buildDesiredLock = Effect.fn("Skills.buildDesiredLock")(function* (
  repoRoot: string,
  snapshotsByName: Readonly<Record<string, SkillSnapshot>>
): Effect.fn.Return<SkillLockFile, SkillsCommandError, FileSystem.FileSystem | Path.Path | Digest.Digest> {
  const path = yield* Path.Path;
  const names = yield* listInstalledSkillNames(repoRoot);
  const entries: Array<readonly [string, SkillLockEntry]> = [];

  for (const name of names) {
    const source = O.fromUndefinedOr(remoteSkillSourcesByName[name]);
    const hash = snapshotsByName[name]?.hash;
    const computedHash =
      hash ??
      (yield* hashSkillDirectory(path.join(repoRoot, CLAUDE_SKILLS_DIR, name), name).pipe(
        Effect.flatMap(
          O.match({
            onNone: () =>
              Effect.fail(
                SkillsCommandError.make({
                  message: `Installed skill "${name}" does not contain hashable files.`,
                  skill: name,
                })
              ),
            onSome: Effect.succeed,
          })
        )
      ));
    entries.push([name, makeLockEntry(computedHash, source)]);
  }

  return SkillLockFile.make({
    version: 1,
    skills: toSortedRecord(entries),
  });
});

const renderLockFile = (lock: SkillLockFile): string => formatJsonValue(lock);

const tomlString = (value: string): string => Result.getOrThrow(encodeUnknownJsonResult(value));

const renderSkillsBlock = (names: ReadonlyArray<string>): string =>
  A.join(
    [
      "[skills]",
      "  include_instructions = true",
      ...A.flatMap(names, (name) => ["  [[skills.config]]", `    name = ${tomlString(name)}`, "    enabled = true"]),
      "",
    ],
    "\n"
  );

const renderEnabledSkillRow = (row: ReadonlyArray<string>): ReadonlyArray<string> => {
  const rendered = A.map(row, Str.replace(/^(\s*enabled\s*=\s*)(?:true|false)/, "$1true"));
  return A.some(row, (entry) => /^\s*enabled\s*=/.test(entry)) ? rendered : A.append(rendered, "    enabled = true");
};

/**
 * Render `.codex/config.toml` with skills sourced from `.claude/skills`.
 *
 * **Example** (Render managed Codex skills configuration)
 *
 * ```ts
 * import { renderCodexConfigWithSkills } from "@beep/repo-cli/commands/Skills"
 *
 * const rendered = renderCodexConfigWithSkills("", ["grill-me"])
 * console.log(rendered.includes("[skills]")) // true
 * ```
 *
 * @param configText - Existing Codex config text.
 * @param names - Skill names to render into the managed skills table.
 * @returns Codex config text with the managed skills table replaced or appended.
 * @category commands
 * @since 0.0.0
 */
export const renderCodexConfigWithSkills: {
  (configText: string, names: ReadonlyArray<string>): string;
  (names: ReadonlyArray<string>): (configText: string) => string;
} = dual(2, (configText: string, names: ReadonlyArray<string>): string => {
  const lines = Str.split(configText, "\n");
  const start = A.findFirstIndex(lines, (line) => /^\s*\[skills\]\s*$/.test(line));
  const skillsBlock = renderSkillsBlock(names);

  if (O.isNone(start)) {
    const trimmed = Str.trimEnd(configText);
    return `${trimmed}\n\n${skillsBlock}`;
  }

  // Own include_instructions and the generated config rows. Preserve other
  // parent keys and subtables verbatim instead of replacing the whole [skills] tree.
  const parentEndRelative = A.findFirstIndex(A.drop(lines, start.value + 1), (line) => /^\s*\[/.test(line));
  const parentEnd = O.match(parentEndRelative, {
    onNone: () => lines.length,
    onSome: (index) => start.value + 1 + index,
  });
  const parentLines = A.filter(
    A.slice(lines, { start: start.value + 1, end: parentEnd }),
    (line) => !/^\s*include_instructions\s*=/.test(line)
  );
  const remainder = A.drop(lines, parentEnd);
  let kept: ReadonlyArray<string> = [];
  let seen = HashSet.empty<string>();
  let cursor = 0;
  let inManagedBlock = true;
  while (cursor < remainder.length) {
    const line = O.getOrElse(A.get(remainder, cursor), () => "");
    if (!/^\s*\[\[skills\.config\]\]\s*$/.test(line)) {
      if (/^\s*\[/.test(line)) inManagedBlock = false;
      kept = A.append(kept, line);
      cursor += 1;
      continue;
    }
    const next = A.findFirstIndex(A.drop(remainder, cursor + 1), (entry) => /^\s*\[/.test(entry));
    const end = O.match(next, { onNone: () => remainder.length, onSome: (index) => cursor + 1 + index });
    const row = A.slice(remainder, { start: cursor, end });
    const name = O.flatMap(
      A.findFirst(row, (entry) => /^\s*name\s*=/.test(entry)),
      (entry) =>
        O.flatMap(O.fromNullishOr(/^\s*name\s*=\s*["']([^"']*)["']/.exec(entry)), (match) =>
          O.fromUndefinedOr(match[1])
        )
    );
    const unknown = A.some(A.drop(row, 1), (entry) => !/^\s*(?:(?:name|enabled)\s*=|#|$)/.test(entry));
    const nextHeader = O.getOrElse(A.get(remainder, end), () => "");
    const hasNested = /^\s*\[skills\.config\./.test(nextHeader);
    const managed = O.filter(name, (value) => A.contains(names, value));
    const rendered = O.match(managed, {
      onSome: (value) => {
        seen = HashSet.add(seen, value);
        return renderEnabledSkillRow(row);
      },
      // Unknown native fields keep their owner until an explicit lifecycle decision.
      onNone: () => (!inManagedBlock || unknown || hasNested || O.isNone(name) ? row : []),
    });
    kept = A.appendAll(kept, rendered);
    cursor = end;
  }
  const missing = A.filter(names, (name) => !HashSet.has(seen, name));
  return A.join(
    [
      ...A.take(lines, start.value),
      "[skills]",
      "  include_instructions = true",
      ...parentLines,
      ...(A.isReadonlyArrayEmpty(missing) ? [] : A.drop(Str.split(renderSkillsBlock(missing), "\n"), 2)),
      ...kept,
    ],
    "\n"
  );
});

const renderDesiredCodexConfig = Effect.fn("Skills.renderDesiredCodexConfig")(function* (
  repoRoot: string
): Effect.fn.Return<string, SkillsCommandError, FileSystem.FileSystem | Path.Path> {
  const path = yield* Path.Path;
  const configPath = path.join(repoRoot, CODEX_CONFIG_PATH);
  const existing = yield* readExistingFile(configPath).pipe(
    Effect.flatMap(
      O.match({
        onNone: () =>
          Effect.fail(
            SkillsCommandError.make({
              message: `Missing ${CODEX_CONFIG_PATH}.`,
              file: configPath,
            })
          ),
        onSome: Effect.succeed,
      })
    )
  );
  const names = yield* listInstalledSkillNames(repoRoot);
  const rendered = renderCodexConfigWithSkills(existing, names);
  yield* decodeCodexSkillsConfig(rendered).pipe(
    SkillsCommandError.mapError(`Rendered ${CODEX_CONFIG_PATH} is invalid TOML.`, configPath)
  );
  return rendered;
});

const agentsMirrorIsCurrent = Effect.fn("Skills.agentsMirrorIsCurrent")(function* (
  repoRoot: string
): Effect.fn.Return<boolean, SkillsCommandError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const agentsSkillsDir = path.join(repoRoot, AGENTS_SKILLS_DIR);
  const claudeSkillsDir = path.join(repoRoot, CLAUDE_SKILLS_DIR);
  const exists = yield* fs
    .exists(agentsSkillsDir)
    .pipe(SkillsCommandError.mapError(`Failed to check whether ${agentsSkillsDir} exists.`, agentsSkillsDir));

  if (!exists) {
    return false;
  }

  const agentsRealPath = yield* fs.realPath(agentsSkillsDir).pipe(
    SkillsCommandError.mapError(`Failed to resolve ${agentsSkillsDir}.`, agentsSkillsDir),
    Effect.orElseSucceed(() => "")
  );
  const claudeRealPath = yield* fs
    .realPath(claudeSkillsDir)
    .pipe(SkillsCommandError.mapError(`Failed to resolve ${claudeSkillsDir}.`, claudeSkillsDir));
  return agentsRealPath === claudeRealPath;
});

const writeAgentsMirror = Effect.fn("Skills.writeAgentsMirror")(function* (
  repoRoot: string
): Effect.fn.Return<void, SkillsCommandError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const agentsSkillsDir = path.join(repoRoot, AGENTS_SKILLS_DIR);
  yield* fs
    .makeDirectory(path.dirname(agentsSkillsDir), { recursive: true })
    .pipe(SkillsCommandError.mapError(`Failed to create ${path.dirname(agentsSkillsDir)}.`, agentsSkillsDir));
  yield* fs
    .remove(agentsSkillsDir, { recursive: true, force: true })
    .pipe(SkillsCommandError.mapError(`Failed to remove ${agentsSkillsDir}.`, agentsSkillsDir));
  yield* fs
    .symlink("../.claude/skills", agentsSkillsDir)
    .pipe(SkillsCommandError.mapError(`Failed to link ${agentsSkillsDir} to .claude/skills.`, agentsSkillsDir));
});

const driftLineFormatters = {
  RemoteSkillDrift: (drift): string => `- remote skill ${drift.name}`,
  LockDrift: (): string => `- ${SKILLS_LOCK_PATH}`,
  CodexConfigDrift: (): string => `- ${CODEX_CONFIG_PATH}`,
  AgentsMirrorDrift: (): string => `- ${AGENTS_SKILLS_DIR}`,
  HandEditedVendoredOutput: (drift): string =>
    `- hand-edited-vendored-output: ${drift.name} no longer matches its effective tree; revert it with beep skills materialize --skill ${drift.name}, or keep it as a patch with beep skills patch add --skill ${drift.name} (plan, then --expect <planDigest>)`,
} satisfies { readonly [Tag in SkillDrift["_tag"]]: SkillDriftLineFormatter<Tag> };

const driftLine = (drift: SkillDrift): string => {
  const formatter = driftLineFormatters[drift._tag] as (value: SkillDrift) => string;
  return formatter(drift);
};

const printDriftReport = Effect.fn("Skills.printDriftReport")(function* (
  mode: SkillsRunMode,
  drift: ReadonlyArray<SkillDrift>
) {
  if (drift.length === 0) {
    yield* Console.log("skills:update: current");
    return;
  }

  const label = mode === "dry-run" ? "would update" : "drift";
  yield* Console.log(`skills:update: ${label} (${drift.length})`);
  for (const line of A.map(drift, driftLine)) {
    yield* Console.log(line);
  }
});

const frontmatterIssueLine = (skill: string, message: string): string =>
  `- ${skill}: ${Str.replace(/\n\s*/g, " ")(message)}`;

const printFrontmatterReport = Effect.fn("Skills.printFrontmatterReport")(function* (report: SkillFrontmatterReport) {
  for (const advisory of report.advisories) {
    yield* Console.log(
      `skills:update: advisory ${advisory.skill}/SKILL.md has ${advisory.lines} lines; the Agent Skills format recommends at most ${advisory.limit}. Move detail into references/.`
    );
  }
  for (const issue of report.upstreamIssues) {
    yield* Console.log(
      `skills:update: advisory upstream skill ${Str.slice(2)(frontmatterIssueLine(issue.skill, issue.message))}; fix it upstream or patch it through skills-lock, never by editing the mirror.`
    );
  }
  if (report.issues.length === 0) {
    return;
  }
  yield* Console.log(`skills:update: frontmatter issues (${report.issues.length})`);
  for (const issue of report.issues) {
    yield* Console.log(frontmatterIssueLine(issue.skill, issue.message));
  }
  yield* Console.log(
    "Agent Skills frontmatter allows name, description, license, compatibility, metadata, and allowed-tools, plus Claude Code's native keys; put repo extras such as version and status under metadata."
  );
});

const resolveMode = (
  check: boolean,
  dryRun: boolean,
  offline: boolean
): Effect.Effect<SkillsRunMode, SkillsCommandError> => {
  if (check && dryRun) {
    return Effect.fail(
      SkillsCommandError.make({
        message: "The --check and --dry-run flags are mutually exclusive.",
      })
    );
  }
  // A write that skipped the refetch would record a lock no upstream snapshot backs.
  if (offline && !check) {
    return Effect.fail(
      SkillsCommandError.make({
        message: "The --offline flag is only valid with --check.",
      })
    );
  }

  return Effect.succeed(check ? "check" : dryRun ? "dry-run" : "write");
};

const evaluateRemoteSkillDrift = Effect.fnUntraced(function* (
  repoRoot: string,
  fetchedSnapshots: ReadonlyArray<readonly [RemoteSkillSource, SkillSnapshot]>,
  mode: SkillsRunMode
) {
  const path = yield* Path.Path;
  const drift: Array<SkillDrift> = [];
  for (const [source, snapshot] of fetchedSnapshots) {
    const localHash = yield* hashSkillDirectory(path.join(repoRoot, CLAUDE_SKILLS_DIR, source.name), source.name);
    if (O.isNone(localHash) || localHash.value !== snapshot.hash) {
      drift.push({ _tag: "RemoteSkillDrift", name: source.name });
      if (mode === "write") {
        yield* writeRemoteSkill(repoRoot, source, snapshot);
      }
    }
  }
  return drift;
});

const evaluateLockDrift = Effect.fnUntraced(function* (
  repoRoot: string,
  snapshotsByName: Readonly<Record<string, SkillSnapshot>>,
  mode: SkillsRunMode
) {
  const path = yield* Path.Path;
  const desiredLock = yield* buildDesiredLock(repoRoot, snapshotsByName);
  const desiredLockText = renderLockFile(desiredLock);
  const lockPath = path.join(repoRoot, SKILLS_LOCK_PATH);
  yield* readLockFile(repoRoot).pipe(Effect.ignore);
  const currentLockText = yield* readExistingFile(lockPath);
  if (O.isSome(currentLockText) && currentLockText.value === desiredLockText) {
    return O.none<SkillDrift>();
  }
  if (mode === "write") {
    yield* writeStringFile(lockPath, desiredLockText);
  }
  return O.some<SkillDrift>({ _tag: "LockDrift" });
});

const evaluateCodexConfigDrift = Effect.fnUntraced(function* (repoRoot: string, mode: SkillsRunMode) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const desiredCodexConfig = yield* renderDesiredCodexConfig(repoRoot);
  const configPath = path.join(repoRoot, CODEX_CONFIG_PATH);
  const currentCodexConfig = yield* fs
    .readFileString(configPath)
    .pipe(SkillsCommandError.mapError(`Failed to read ${CODEX_CONFIG_PATH}.`, configPath));
  if (currentCodexConfig === desiredCodexConfig) {
    return O.none<SkillDrift>();
  }
  if (mode === "write") {
    yield* writeStringFile(configPath, desiredCodexConfig);
  }
  return O.some<SkillDrift>({ _tag: "CodexConfigDrift" });
});

const evaluateAgentsMirrorDrift = Effect.fnUntraced(function* (repoRoot: string, mode: SkillsRunMode) {
  if (yield* agentsMirrorIsCurrent(repoRoot)) {
    return O.none<SkillDrift>();
  }
  if (mode === "write") {
    yield* writeAgentsMirror(repoRoot);
  }
  return O.some<SkillDrift>({ _tag: "AgentsMirrorDrift" });
});

const readLockV2 = Effect.fn("Skills.readLockV2")(function* (
  repoRoot: string
): Effect.fn.Return<O.Option<SkillsLockDocument>, SkillsCommandError, FileSystem.FileSystem | Path.Path> {
  const path = yield* Path.Path;
  const content = yield* readExistingFile(path.join(repoRoot, SKILLS_LOCK_PATH));
  if (O.isNone(content)) {
    return O.none();
  }
  // Fail closed: only a lock that declares version 1 is read as "no v2 lock"; any
  // other decode failure is an error, so refuseVendoredRefetch cannot be bypassed.
  return yield* decodeSkillsLockDocumentJson(content.value).pipe(
    Effect.asSome,
    Effect.catchTag("SchemaError", (error) =>
      decodeLegacyLockVersion(content.value).pipe(
        Effect.as(O.none<SkillsLockDocument>()),
        Effect.catchTag("SchemaError", () =>
          SkillsCommandError.make({
            message: `${SKILLS_LOCK_PATH} is neither a valid v2 lock nor a v1 lock: ${error.message}`,
            file: SKILLS_LOCK_PATH,
          })
        )
      )
    )
  );
});

// The legacy lock is recognized by its declared version alone.
const decodeLegacyLockVersion = S.decodeUnknownEffect(S.fromJsonString(S.Struct({ version: S.tag(1) })));

const vendoredEntryOf = (lock: O.Option<SkillsLockDocument>, name: string): O.Option<VendoredSkillLockEntry> =>
  O.flatMap(lock, (document) =>
    O.filter(R.get(document.skills, name), (entry): entry is VendoredSkillLockEntry => entry._tag === "vendored")
  );

// Contract 7: a vendored entry moves only through a pinned bump, never a floating refetch.
const refuseVendoredRefetch = (
  lock: O.Option<SkillsLockDocument>,
  selectedSkill: O.Option<string>
): Effect.Effect<void, SkillVendoredRefetchError> =>
  O.match(
    O.flatMap(selectedSkill, (name) => O.map(vendoredEntryOf(lock, name), (entry) => [name, entry] as const)),
    {
      onNone: () => Effect.void,
      onSome: ([name, entry]) =>
        Effect.fail(
          SkillVendoredRefetchError.make({
            skill: name,
            sourceRevision: entry.upstream.sourceRevision,
            message: `${name} is vendored at ${entry.upstream.sourceRevision}; skills update never refetches it at its floating ref ${entry.upstream.trackingRef}. Move it through a pinned bump: change upstream.sourceRevision (Renovate, B3), replay its .agents/skill-patches/${name} series, then run beep skills lock-plan --json and --write --expect <planDigest>.`,
          })
        ),
    }
  );

const floatingSources = Effect.fn("Skills.floatingSources")(function* (
  lock: O.Option<SkillsLockDocument>,
  sources: ReadonlyArray<RemoteSkillSource>
) {
  const isVendored = (source: RemoteSkillSource): boolean => O.isSome(vendoredEntryOf(lock, source.name));
  for (const source of A.filter(sources, isVendored)) {
    yield* Console.log(`skills:update: ${source.name} is vendored; skipping its floating refetch`);
  }
  return A.filter(sources, (source) => !isVendored(source));
});

const desiredLockEntry = Effect.fn("Skills.desiredLockEntry")(function* (
  repoRoot: string,
  current: SkillsLockDocument,
  name: string
): Effect.fn.Return<
  readonly [string, SkillsLockEntry],
  SkillsCommandError,
  FileSystem.FileSystem | Path.Path | Digest.Digest
> {
  const vendored = vendoredEntryOf(O.some(current), name);
  if (O.isSome(vendored)) {
    return [name, vendored.value] as const;
  }
  const entry = yield* computeLocalSkillLockEntry(repoRoot, name);
  if (O.isNone(O.fromUndefinedOr(remoteSkillSourcesByName[name]))) {
    return [name, entry] as const;
  }
  // A floating upstream's fetched tree is the one thing git alone cannot vouch for offline.
  const installedTreeHash = yield* computeInstalledTreeHash(repoRoot, name);
  return [name, LocalSkillLockEntry.make({ installedTargets: entry.installedTargets, installedTreeHash })] as const;
});

const skillsLockDocumentEquivalence = S.toEquivalence(SkillsLockDocument);

// Over a v2 lock, vendored entries are kept verbatim and local entries are recomputed from the
// installed trees: both targets must exist and hash alike. A repo-authored entry records the
// targets only, so editing that skill never moves the lock; one refetched from a floating
// upstream also records the fetched tree's hash. A repo-authored entry that still carries a
// legacy `installedTreeHash` differs from the desired one and is rewritten. Drift is judged on the
// decoded document, so a lock whose bytes were only reformatted (key order, wrapping) is not
// drift and write mode leaves it alone.
const evaluateLockDriftV2 = Effect.fnUntraced(function* (
  repoRoot: string,
  current: SkillsLockDocument,
  mode: SkillsRunMode
) {
  const path = yield* Path.Path;
  const names = yield* listInstalledSkillNames(repoRoot);
  const entries = yield* Effect.forEach(names, (name) => desiredLockEntry(repoRoot, current, name), { concurrency: 1 });
  const desired = SkillsLockDocument.make({ version: 2, skills: toSortedRecord(entries) });
  if (skillsLockDocumentEquivalence(current, desired)) {
    return O.none<SkillDrift>();
  }
  if (mode === "write") {
    const argument = path.join(repoRoot, SKILLS_LOCK_PATH);
    const renderSkillsLockDocumentText1 = yield* renderSkillsLockDocumentText(desired);
    yield* writeStringFile(argument, renderSkillsLockDocumentText1);
  }
  return O.some<SkillDrift>({ _tag: "LockDrift" });
});

// A vendored skill whose installed tree moved away from its effective tree was hand-edited
// (contract 3). It is reported in every mode and never rewritten here: the remedies are a
// patch that records the edit, or `skills materialize`, which rebuilds the verified tree.
const evaluateVendoredTreeDrift = Effect.fnUntraced(function* (repoRoot: string, current: SkillsLockDocument) {
  const vendored = A.flatMap(R.toEntries(current.skills), ([name, entry]) =>
    entry._tag === "vendored" ? [[name, entry] as const] : []
  );
  const drift = yield* Effect.forEach(
    vendored,
    Effect.fnUntraced(function* ([name, entry]) {
      const installedTreeHash = yield* computeInstalledTreeHash(repoRoot, name);
      return installedTreeHash === entry.effective.installedTreeHash
        ? A.empty<SkillDrift>()
        : A.of<SkillDrift>({ _tag: "HandEditedVendoredOutput", name });
    }),
    { concurrency: 1 }
  );
  return A.flatten(drift);
});

const evaluateLockState = Effect.fnUntraced(function* (
  repoRoot: string,
  lock: O.Option<SkillsLockDocument>,
  snapshotsByName: Readonly<Record<string, SkillSnapshot>>,
  mode: SkillsRunMode
) {
  if (O.isNone(lock)) {
    return A.getSomes([yield* evaluateLockDrift(repoRoot, snapshotsByName, mode)]);
  }
  const vendoredDrift = yield* evaluateVendoredTreeDrift(repoRoot, lock.value);
  const lockDrift = yield* evaluateLockDriftV2(repoRoot, lock.value, mode);
  return A.appendAll(vendoredDrift, A.getSomes([lockDrift]));
});

/**
 * Run the skills update workflow.
 *
 * **Details**
 *
 * Over a v1 lock (or none) every known remote skill is refetched at its
 * floating ref and the v1 lock is rewritten. Over a `skills-lock/v2` lock the
 * vendored entries are pinned: naming one with `skill` refuses with
 * {@link SkillVendoredRefetchError}, a bulk run skips them, their entries are
 * kept verbatim, and an installed tree that moved away from its effective
 * tree is reported as `hand-edited-vendored-output`, naming both remedies: a
 * patch that keeps the edit, or `skills materialize`, which reverts it. Local
 * entries are recomputed from the installed trees: the two installed targets
 * are hashed on the fly and must agree, and only a skill refetched from a
 * floating upstream keeps a content hash in the lock.
 *
 * **Example** (Create the skills update workflow)
 *
 * ```ts
 * import { runSkillsUpdate } from "@beep/repo-cli/commands/Skills"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const program = runSkillsUpdate({ mode: "check", skill: O.none() })
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const runSkillsUpdate = Effect.fn("Skills.runSkillsUpdate")(function* (options: {
  readonly mode: SkillsRunMode;
  readonly offline?: boolean;
  readonly skill: O.Option<string>;
}): Effect.fn.Return<
  ReadonlyArray<SkillDrift>,
  SkillsCommandError | SkillsDriftError | SkillFrontmatterError | SkillVendoredRefetchError | SkillPublicationError,
  FileSystem.FileSystem | Path.Path | HttpClient.HttpClient | ChildProcessSpawner.ChildProcessSpawner | Digest.Digest
> {
  const publisher = yield* skillPublisherOrLive;
  return yield* updateSkills(options).pipe(Effect.provideService(SkillPublisher, publisher));
});

// Automatic recovery: reconcile interrupted publications before planning a
// write. A refusal keeps its artifacts and does not block the update.
const recoverBeforeWrite = Effect.fn("Skills.recoverBeforeWrite")(function* (repoRoot: string) {
  const publisher = yield* SkillPublisher;
  const reports = yield* publisher.recover(repoRoot, "pending");
  for (const report of reports) {
    yield* Console.log(`skills:update: recovery ${renderSkillRecoveryReport(report)}`);
  }
});

const updateSkills = Effect.fn("Skills.updateSkills")(function* (options: {
  readonly mode: SkillsRunMode;
  readonly offline?: boolean;
  readonly skill: O.Option<string>;
}) {
  const path = yield* Path.Path;
  const repoRoot = yield* findRepoRoot().pipe(SkillsCommandError.mapError("Failed to locate repository root."));
  // Preflight all destinations before any update writes a backup or projection.
  yield* resolveSkillDestination(repoRoot, path.join(repoRoot, CODEX_CONFIG_PATH));
  yield* resolveSkillDestination(repoRoot, path.join(repoRoot, SKILLS_LOCK_PATH));
  if (options.mode === "write") {
    yield* recoverBeforeWrite(repoRoot);
  }
  const lock = yield* readLockV2(repoRoot);
  yield* refuseVendoredRefetch(lock, options.skill);
  const resolvedSourcesToFetch = yield* resolveSourcesToFetch(options.skill);
  // An offline check fetches nothing: it judges the lock, the installed trees, the .agents mirror,
  // the Codex configuration and the frontmatter, all tracked files. Whether a floating source has
  // moved upstream is the online check's question.
  const sources =
    options.offline === true ? A.empty<RemoteSkillSource>() : yield* floatingSources(lock, resolvedSourcesToFetch);
  yield* Effect.forEach(
    sources,
    (source) => resolveSkillDestination(repoRoot, path.join(repoRoot, CLAUDE_SKILLS_DIR, source.name)),
    { concurrency: 1 }
  );
  const fetchedSnapshots = yield* Effect.forEach(sources, fetchRemoteSkillSnapshot, {
    concurrency: 3,
  });
  const snapshotsByName: Readonly<Record<string, SkillSnapshot>> = pipe(
    fetchedSnapshots,
    A.map(([source, snapshot]) => [source.name, snapshot] as const),
    R.fromEntries
  );
  const remoteDrift = yield* evaluateRemoteSkillDrift(repoRoot, fetchedSnapshots, options.mode);
  const argument1 = path.join(repoRoot, CLAUDE_SKILLS_DIR);
  const listInstalledSkillNames2 = yield* listInstalledSkillNames(repoRoot);
  const frontmatterReport = yield* checkInstalledSkills(
    argument1,
    listInstalledSkillNames2,
    HashSet.fromIterable(A.map(remoteSkillSources, (source) => source.name))
  );
  const lockDrift = yield* evaluateLockState(repoRoot, lock, snapshotsByName, options.mode);
  const configDrift = yield* evaluateCodexConfigDrift(repoRoot, options.mode);
  const mirrorDrift = yield* evaluateAgentsMirrorDrift(repoRoot, options.mode);
  const drift = A.appendAll(A.appendAll(remoteDrift, lockDrift), A.getSomes([configDrift, mirrorDrift]));

  yield* printDriftReport(options.mode, drift);
  yield* printFrontmatterReport(frontmatterReport);

  if (frontmatterReport.issues.length > 0) {
    return yield* SkillFrontmatterError.new(frontmatterReport.issues);
  }

  if (options.mode === "check" && drift.length > 0) {
    return yield* SkillsDriftError.new(drift.length, "Repo-local skills are stale.");
  }

  return drift;
});

const skillsUpdateCommand = Command.make(
  "update",
  {
    check: checkFlag,
    dryRun: dryRunFlag,
    offline: offlineFlag,
    skill: skillFlag,
  },
  Effect.fn(function* ({ check, dryRun, offline, skill }) {
    const mode = yield* resolveMode(check, dryRun, offline);
    yield* runSkillsUpdate({ mode, offline, skill }).pipe(
      Effect.catchTags({
        SkillFrontmatterError: Effect.fn(function* (error) {
          yield* Console.error(`skills:update: ${error.message}`);
          return yield* failWithReportedExit(`skills:update: ${error.message}`);
        }),
        SkillsDriftError: Effect.fn(function* (error) {
          yield* Console.error(`skills:update: ${error.message}`);
          return yield* failWithReportedExit(`skills:update: ${error.message}`);
        }),
        SkillVendoredRefetchError: Effect.fn(function* (error) {
          yield* Console.error(`skills:update: ${error.message}`);
          return yield* failWithReportedExit(`skills:update: ${error.message}`);
        }),
        SkillsCommandError: Effect.fn(function* (error) {
          yield* Console.error(`skills:update: ${error.message}`);
          return yield* failWithReportedExit(`skills:update: ${error.message}`);
        }),
        SkillPublicationError: Effect.fn(function* (error) {
          yield* Console.error(`skills:update: ${error.message}`);
          return yield* failWithReportedExit(`skills:update: ${error.message}`);
        }),
      })
    );
  })
).pipe(Command.withDescription("Update repo-local Claude/Codex skill mirrors from known upstream sources"));

/**
 * Reconcile interrupted skill publications and report each decision.
 *
 * **Details**
 *
 * This is the explicit entry point of the recovery path `skills update` runs
 * before it writes. It also retries publications an earlier recovery refused.
 * It fails after printing every decision when any publication is refused, so
 * a competing writer is never silently left in place.
 *
 * **Example** (Create the recovery workflow)
 *
 * ```ts
 * import { runSkillsRecover } from "@beep/repo-cli/commands/Skills"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(runSkillsRecover())) // true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const runSkillsRecover = Effect.fn("Skills.runSkillsRecover")(function* () {
  const repoRoot = yield* findRepoRoot().pipe(
    SkillsCommandError.mapError("Failed to locate repository root for skills recover.")
  );
  const publisher = yield* skillPublisherOrLive;
  const reports = yield* publisher.recover(repoRoot, "retry");
  yield* Console.log(`skills:recover: ${A.length(reports)} journal(s) reconciled`);
  for (const report of reports) {
    yield* Console.log(`- ${renderSkillRecoveryReport(report)}`);
  }
  const refused = A.filter(reports, (report) => report.result._tag === "refused");
  if (A.isReadonlyArrayNonEmpty(refused)) {
    return yield* SkillPublicationError.make({
      message: `${A.length(refused)} skill publication(s) refused recovery; every artifact is kept.`,
    });
  }
  return reports;
});

const reportRecoverError = Effect.fn("Skills.reportRecoverError")(function* (error: { readonly message: string }) {
  const message = `skills:recover: ${error.message}`;
  yield* Console.error(message);
  return yield* failWithReportedExit(message);
});

const skillsRecoverCommand = Command.make(
  "recover",
  {},
  Effect.fn("Skills.recoverCommand")(function* () {
    yield* runSkillsRecover().pipe(
      Effect.catchTags({ SkillsCommandError: reportRecoverError, SkillPublicationError: reportRecoverError })
    );
  })
).pipe(
  Command.withDescription(
    "Reconcile interrupted skill publications from .beep/skills-backups/journals; never overwrites a competing writer"
  )
);

const runSkillsProvenanceCommand = Effect.fn("Skills.runSkillsProvenanceCommand")(function* (options: {
  readonly json: boolean;
  readonly skill: string;
}): Effect.fn.Return<void, SkillsCommandError, FileSystem.FileSystem | Path.Path | SkillProvenanceService> {
  const repoRoot = yield* findRepoRoot().pipe(
    SkillsCommandError.mapError("Failed to locate repository root for skill provenance.")
  );
  const report = yield* runSkillProvenance(options.skill, repoRoot);
  yield* Console.log(
    options.json ? Str.trimEnd(renderSkillProvenanceJson(report)) : renderSkillProvenanceSummary(report)
  );
});

const skillsProvenanceCommand = Command.make(
  "provenance",
  {
    skill: provenanceSkillArgument,
    json: provenanceJsonFlag,
  },
  Effect.fn("Skills.provenanceCommand")(function* (options) {
    yield* runSkillsProvenanceCommand(options).pipe(
      Effect.catchTag(
        "SkillsCommandError",
        Effect.fn("Skills.provenanceCommand.reportError")(function* (error) {
          const message = `skills:provenance: ${error.message}`;
          yield* Console.error(message);
          return yield* failWithReportedExit(message);
        })
      )
    );
  })
).pipe(
  Command.withDescription("Report a would-be skills-lock/v2 entry without writing repository state"),
  Command.provide(SkillProvenanceServiceLive)
);

const runSkillsLockPlanCommand = Effect.fn("Skills.runSkillsLockPlanCommand")(function* (options: {
  readonly json: boolean;
  readonly write: boolean;
  readonly expect: O.Option<string>;
}) {
  const repoRoot = yield* findRepoRoot().pipe(
    SkillsCommandError.mapError("Failed to locate repository root for the skills lock plan.")
  );
  if (options.write) {
    const receipt = yield* writeSkillsLockMigration(repoRoot, options.expect);
    return yield* Console.log(Str.trimEnd(renderSkillsLockWriteReceiptJson(receipt)));
  }
  if (O.isSome(options.expect)) {
    return yield* SkillsCommandError.make({ message: "--expect only applies with --write." });
  }
  const plan = yield* planSkillsLockMigration(repoRoot);
  yield* Console.log(
    options.json ? Str.trimEnd(renderSkillsLockMigrationPlanJson(plan)) : renderSkillsLockMigrationPlanSummary(plan)
  );
});

const reportLockPlanError = Effect.fn("Skills.lockPlanCommand.reportError")(function* (error: {
  readonly message: string;
}) {
  const message = `skills:lock-plan: ${error.message}`;
  yield* Console.error(message);
  return yield* failWithReportedExit(message);
});

const skillsLockPlanCommand = Command.make(
  "lock-plan",
  {
    json: Flag.Boolean("json").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Print the skills-lock-migration-plan/v3 report as JSON")
    ),
    write: Flag.Boolean("write").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Write the reviewed plan named by --expect: skills-lock.json as v2 plus .agents/skill-patches, atomically"
      )
    ),
    expect: Flag.String("expect").pipe(
      Flag.optional,
      Flag.withDescription("The reviewed planDigest (from --json) that --write must match")
    ),
  },
  Effect.fn("Skills.lockPlanCommand")(function* (options) {
    yield* runSkillsLockPlanCommand(options).pipe(
      Effect.catchTags({ SkillsCommandError: reportLockPlanError, SkillsLockWriteRefusal: reportLockPlanError })
    );
  })
).pipe(
  Command.withDescription(
    "Plan the skills-lock v2 migration read-only, or write a reviewed plan with --write --expect <planDigest>"
  ),
  Command.provide(Layer.mergeAll(SkillUpstreamContentSourceLive, SkillPatchOwnerSourceLive))
);

const runSkillsMaterializeCommand = Effect.fn("Skills.runSkillsMaterializeCommand")(function* (options: {
  readonly check: boolean;
  readonly skill: O.Option<string>;
}) {
  const repoRoot = yield* findRepoRoot().pipe(
    SkillsCommandError.mapError("Failed to locate repository root for skills materialize.")
  );
  const materializer = yield* SkillMaterializer;
  const report = yield* materializer.materialize(repoRoot, options.check ? "check" : "write", options.skill);
  yield* Console.log(renderSkillMaterializeSummary(report));
  // --check fails on any difference; a write run fails only on what it cannot repair (local drift).
  const failing = A.filter(report.rows, (row) =>
    options.check ? row.status !== "current" : row.status === "local-drift"
  );
  if (A.isReadonlyArrayNonEmpty(failing)) {
    return yield* SkillsDriftError.new(
      A.length(failing),
      `${A.length(failing)} skill(s) differ from skills-lock.json: ${A.join(
        A.map(failing, (row) => `${row.skill} (${row.status})`),
        ", "
      )}. Vendored: run beep skills materialize. Local: run beep skills update.`
    );
  }
});

const reportMaterializeError = Effect.fn("Skills.materializeCommand.reportError")(function* (error: {
  readonly message: string;
}) {
  const message = `skills:materialize: ${error.message}`;
  yield* Console.error(message);
  return yield* failWithReportedExit(message);
});

const skillsMaterializeCommand = Command.make(
  "materialize",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Verify every installed tree against the lock without writing; fail on any difference")
    ),
    skill: Flag.String("skill").pipe(Flag.withDescription("Materialize or check one lock entry"), Flag.optional),
  },
  Effect.fn("Skills.materializeCommand")(function* (options) {
    yield* runSkillsMaterializeCommand(options).pipe(
      Effect.catchTags({
        SkillsCommandError: reportMaterializeError,
        SkillsDriftError: reportMaterializeError,
        SkillMaterializeRefusal: reportMaterializeError,
        SkillPatchApplyError: reportMaterializeError,
        SkillUpstreamContentError: reportMaterializeError,
      })
    );
  })
).pipe(
  Command.withDescription(
    "Rebuild vendored skill trees from their pinned upstream plus patch series, verified before written; --check verifies only"
  ),
  Command.provide(SkillMaterializerLive)
);

const reportTrainError = (command: string) =>
  Effect.fn("Skills.trainCommand.reportError")(function* (error: { readonly message: string }) {
    const message = `skills:${command}: ${error.message}`;
    yield* Console.error(message);
    return yield* failWithReportedExit(message);
  });

const writeTextOutput = Effect.fn("Skills.writeTextOutput")(function* (target: string, text: string) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.writeFileString(target, text).pipe(SkillsCommandError.mapError(`Failed to write ${target}.`, target));
});

const runSkillsReplayCommand = Effect.fn("Skills.runSkillsReplayCommand")(function* (options: {
  readonly skill: O.Option<string>;
  readonly json: boolean;
  readonly markdown: O.Option<string>;
}) {
  const repoRoot = yield* findRepoRoot().pipe(
    SkillsCommandError.mapError("Failed to locate repository root for skills replay.")
  );
  const train = yield* SkillUpdateTrain;
  const batch = yield* train.replay(repoRoot, options.skill);
  if (O.isSome(options.markdown)) {
    yield* writeTextOutput(options.markdown.value, renderSkillReplayMarkdown(batch));
  }
  yield* Console.log(options.json ? Str.trimEnd(renderSkillReplayJson(batch)) : renderSkillReplaySummary(batch));
  // Contract 6: a conflicted hunk fails the job; a fuzz-only replay fails too, because relock refuses it (B27),
  // and so does a changed license, which needs a reviewed lock-plan (B30).
  const unclean = A.filter(batch.reports, (report) => !isSkillReplayClean(report));
  if (A.isReadonlyArrayNonEmpty(unclean)) {
    return yield* SkillsDriftError.new(
      A.length(unclean),
      `${A.length(unclean)} skill(s) do not replay cleanly at their pins: ${A.join(
        A.map(
          unclean,
          (report) => `${report.skill} (${report.licenseMatches ? report.status : `${report.status}, license changed`})`
        ),
        ", "
      )}. The lock is untouched; the update waits for the review ritual.`
    );
  }
});

const skillsReplayCommand = Command.make(
  "replay",
  {
    skill: Flag.String("skill").pipe(Flag.withDescription("Replay one vendored lock entry"), Flag.optional),
    json: Flag.Boolean("json").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Print the skills-replay/v1 report as JSON")
    ),
    markdown: Flag.String("markdown").pipe(
      Flag.withDescription("Also write the pull-request comment markdown to this file"),
      Flag.optional
    ),
  },
  Effect.fn("Skills.replayCommand")(function* (options) {
    const report = reportTrainError("replay");
    yield* runSkillsReplayCommand(options).pipe(
      Effect.catchTags({
        SkillsCommandError: report,
        SkillsDriftError: report,
        SkillRelockRefusal: report,
        SkillsLockWriteRefusal: report,
        SkillMaterializeRefusal: report,
        SkillUpstreamContentError: report,
      })
    );
  })
).pipe(
  Command.withDescription(
    "Replay vendored patch series onto the pristine tree at each lock pin and classify every hunk; writes nothing"
  ),
  Command.provide(SkillUpdateTrainLive)
);

const runSkillsRelockCommand = Effect.fn("Skills.runSkillsRelockCommand")(function* (options: {
  readonly skill: string;
  readonly expect: O.Option<string>;
  readonly json: boolean;
}) {
  const repoRoot = yield* findRepoRoot().pipe(
    SkillsCommandError.mapError("Failed to locate repository root for skills relock.")
  );
  const train = yield* SkillUpdateTrain;
  const receipt = yield* train.relock(repoRoot, options.skill, options.expect);
  yield* Console.log(
    options.json
      ? Str.trimEnd(renderSkillRelockReceiptJson(receipt))
      : `skills relock ${receipt.skill}: ${receipt.outcome} at ${receipt.sourceRevision} (planDigest ${receipt.planDigest}; snapshot ${receipt.snapshot.treeHash}; effective ${receipt.effective.treeHash})`
  );
});

const skillsRelockCommand = Command.make(
  "relock",
  {
    skill: Flag.String("skill").pipe(Flag.withDescription("The vendored lock entry whose pin moved")),
    expect: expectPlanDigestFlag,
    json: Flag.Boolean("json").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Print the skills-relock-plan/v1 receipt as JSON")
    ),
  },
  Effect.fn("Skills.relockCommand")(function* (options) {
    const report = reportTrainError("relock");
    yield* runSkillsRelockCommand(options).pipe(
      Effect.catchTags({
        SkillsCommandError: report,
        SkillRelockRefusal: report,
        SkillsLockWriteRefusal: report,
        SkillMaterializeRefusal: report,
        SkillUpstreamContentError: report,
      })
    );
  })
).pipe(
  Command.withDescription(
    "Record a bumped pin's snapshot and effective hashes after a clean replay; plan without --expect, write with --expect <planDigest>"
  ),
  Command.provide(SkillUpdateTrainLive)
);

const decodeTrainPullRequestsJson = S.decodeUnknownEffect(S.fromJsonString(SkillTrainPullRequests));

const runSkillsTrainIssueCommand = Effect.fn("Skills.runSkillsTrainIssueCommand")(function* (options: {
  readonly batch: string;
  readonly prs: string;
  readonly bodyOut: string;
}) {
  const fs = yield* FileSystem.FileSystem;
  const text = yield* fs
    .readFileString(options.prs)
    .pipe(SkillsCommandError.mapError(`Failed to read ${options.prs}.`, options.prs));
  const prs = yield* decodeTrainPullRequestsJson(text).pipe(
    SkillsCommandError.mapError(
      `${options.prs} is not gh pr list --json number,title,url,headRefName,comments output.`,
      options.prs
    )
  );
  const issue = renderSkillTrainBatchIssue(options.batch, prs);
  yield* writeTextOutput(options.bodyOut, issue.body);
  yield* Console.log(issue.title);
});

const skillsTrainIssueCommand = Command.make(
  "train-issue",
  {
    batch: Flag.String("batch").pipe(Flag.withDescription("The batch identifier, such as the ISO week 2026-W42")),
    prs: Flag.String("prs").pipe(
      Flag.withDescription("gh pr list --json number,title,url,headRefName,comments output for the open update PRs")
    ),
    bodyOut: Flag.String("body-out").pipe(Flag.withDescription("Write the rendered issue body to this file")),
  },
  Effect.fn("Skills.trainIssueCommand")(function* (options) {
    yield* runSkillsTrainIssueCommand(options).pipe(
      Effect.catchTag("SkillsCommandError", reportTrainError("train-issue"))
    );
  })
).pipe(
  Command.withDescription(
    "Render the parent tracking issue of one update-train batch; prints the stable title and writes the body"
  )
);

/**
 * Skills command group.
 *
 * **Example** (Create the skills command runner)
 *
 * ```ts
 * import { skillsCommand } from "@beep/repo-cli/commands/Skills"
 * import * as Command from "effect/cli/Command";
 * import * as Effect from "effect/Effect";
 * const run = Command.run(skillsCommand, { version: "0.0.0" })
 * console.log(Effect.isEffect(run)) // true
 * ```
 *
 * @category use-cases
 * @since 0.0.0
 */
export const skillsCommand = Command.make("skills", {}, () =>
  Console.log(
    "Skills commands:\n- bun run beep skills update\n- bun run beep skills update --check\n- bun run beep skills recover\n- bun run beep skills provenance <skill>\n- bun run beep skills lock-plan [--json]\n- bun run beep skills lock-plan --write --expect <planDigest>\n- bun run beep skills materialize [--check] [--skill <name>]\n- bun run beep skills replay [--skill <name>] [--json] [--markdown <file>]\n- bun run beep skills relock --skill <name> [--json] [--expect <planDigest>]\n- bun run beep skills train-issue --batch <id> --prs <file> --body-out <file>\n- bun run beep skills review [--skill <name>] [--json] [--interactive | --decisions <file>] [--reviewer <handle>] [--ghost] [--budget <minutes>]\n- bun run beep skills patch add --skill <name> [--json] [--expect <planDigest>]\n- bun run beep skills patch label --skill <name> [--json] [--expect <planDigest>]"
  )
).pipe(
  Command.withDescription("Manage repo-local Claude and Codex skill mirrors"),
  Command.withSubcommands([
    skillsUpdateCommand,
    skillsRecoverCommand,
    skillsProvenanceCommand,
    skillsLockPlanCommand,
    skillsMaterializeCommand,
    skillsReplayCommand,
    skillsRelockCommand,
    skillsTrainIssueCommand,
    skillsReviewCommand,
    skillsPatchCommand,
  ])
);
