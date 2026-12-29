import { Git } from "@beep/git/Git";
import { removeGitWorktree, runRepoCommandCapture } from "@beep/repo-cli/test/RepoRun";
import { detectCheckoutRepository, detectPrRepository, readProvenanceLabels } from "@beep/repo-cli/test/Yeet";
import { expect, it } from "@effect/vitest";
import { assertFalse, assertTrue } from "@effect/vitest/utils";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { PlatformLayer } from "./yeet-pr-fixtures.ts";

const runGit = Effect.fn("GitAdoptionSitesTest.runGit")(function* (cwd: string, args: ReadonlyArray<string>) {
  const result = yield* runRepoCommandCapture("git", args, cwd);
  expect(result.exitCode, result.output).toBe(0);
  return result.output;
});

const commit = Effect.fn("GitAdoptionSitesTest.commit")(function* (
  repoRoot: string,
  file: string,
  text: string,
  message: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.writeFileString(path.join(repoRoot, file), text);
  yield* runGit(repoRoot, ["add", file]);
  yield* runGit(repoRoot, ["commit", "--quiet", "-m", message]);
});

const withRepository = <A, E, R>(use: (root: string, repoRoot: string) => Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      return yield* fs.makeTempDirectory({ prefix: "git-adoption-sites-" });
    }),
    Effect.fnUntraced(function* (root) {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = path.join(root, "repo");
      yield* fs.makeDirectory(repoRoot);
      yield* runGit(repoRoot, ["init", "--quiet", "-b", "main"]);
      yield* runGit(repoRoot, ["config", "user.email", "git-adoption@example.invalid"]);
      yield* runGit(repoRoot, ["config", "user.name", "Git Adoption Test"]);
      yield* runGit(repoRoot, ["config", "commit.gpgsign", "false"]);
      yield* commit(repoRoot, "OWNERS", "* @base\n", "base");
      return yield* use(root, repoRoot);
    }),
    (root) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* fs.remove(root, { force: true, recursive: true });
      })
  );

it.layer(PlatformLayer, { timeout: "30 seconds" })("git adoption sites", (it) => {
  it.effect("keeps a directory whose path looks like an option instead of handing it to git", () =>
    withRepository((_root, repoRoot) =>
      Effect.gen(function* () {
        const removeGitWorktree2 = yield* removeGitWorktree(repoRoot, "--help");
        expect(removeGitWorktree2).toBe(false);
        const git = yield* Git;
        const fs = yield* FileSystem.FileSystem;
        const entries = yield* git.worktreeList(repoRoot);
        const root = yield* fs.realPath(repoRoot);
        expect(entries).toContainEqual(expect.objectContaining({ path: root }));
      })
    )
  );

  it.effect("reads the configured origin URL, not an insteadOf rewrite of it", () =>
    withRepository((_root, repoRoot) =>
      Effect.gen(function* () {
        yield* runGit(repoRoot, ["remote", "add", "origin", "https://github.com/Owner/Repo.git"]);
        yield* runGit(repoRoot, ["config", "url.https://mirror.invalid/.insteadOf", "https://github.com/"]);
        const detected = yield* detectPrRepository(repoRoot);
        expect(detected.owner).toBe("owner");
        expect(detected.name).toBe("repo");
      })
    )
  );

  it.effect("fails typed when the checkout has no origin or a non-GitHub origin", () =>
    withRepository((_root, repoRoot) =>
      Effect.gen(function* () {
        const missing = yield* detectPrRepository(repoRoot).pipe(Effect.flip);
        expect(missing.message).toBe("Expected a github.com origin URL.");
        yield* runGit(repoRoot, ["remote", "add", "origin", "https://gitlab.invalid/owner/repo.git"]);
        const foreign = yield* detectPrRepository(repoRoot).pipe(Effect.flip);
        expect(foreign.message).toBe("Expected a github.com origin URL.");
      })
    )
  );

  it.effect("takes the GitHub repository a mirror origin pushes to", () =>
    withRepository((_root, repoRoot) =>
      Effect.gen(function* () {
        const mirror = "git@mirror.invalid:owner/repo.git";
        yield* runGit(repoRoot, ["remote", "add", "origin", mirror]);
        yield* runGit(repoRoot, ["remote", "set-url", "--push", "origin", mirror]);
        yield* runGit(repoRoot, ["remote", "set-url", "--add", "--push", "origin", "git@github.com:Owner/Repo.git"]);
        yield* runGit(repoRoot, ["remote", "set-url", "--add", "--push", "origin", "https://github.com/owner/repo"]);
        const detected = yield* detectPrRepository(repoRoot);
        expect([detected.owner, detected.name]).toEqual(["owner", "repo"]);
      })
    )
  );

  it.effect("prefers a GitHub fetch URL over GitHub push URLs", () =>
    withRepository((_root, repoRoot) =>
      Effect.gen(function* () {
        yield* runGit(repoRoot, ["remote", "add", "origin", "https://github.com/Owner/Repo.git"]);
        yield* runGit(repoRoot, ["remote", "set-url", "--push", "origin", "https://github.com/other/fork.git"]);
        const detected = yield* detectPrRepository(repoRoot);
        expect([detected.owner, detected.name]).toEqual(["owner", "repo"]);
      })
    )
  );

  it.effect("fails typed when a mirror origin pushes to two GitHub repositories", () =>
    withRepository((_root, repoRoot) =>
      Effect.gen(function* () {
        yield* runGit(repoRoot, ["remote", "add", "origin", "https://gitlab.invalid/owner/repo.git"]);
        yield* runGit(repoRoot, ["remote", "set-url", "--push", "origin", "https://github.com/owner/repo.git"]);
        yield* runGit(repoRoot, [
          "remote",
          "set-url",
          "--add",
          "--push",
          "origin",
          "https://github.com/other/fork.git",
        ]);
        const ambiguous = yield* detectPrRepository(repoRoot).pipe(Effect.flip);
        expect(ambiguous.message).toBe("Expected origin's push URLs to name one github.com repository.");
      })
    )
  );

  it.effect("reads the checkout repository from origin's fetch URL on any host", () =>
    withRepository((_root, repoRoot) =>
      Effect.gen(function* () {
        const detect = (url: string) =>
          runGit(repoRoot, ["remote", "set-url", "origin", url]).pipe(
            Effect.andThen(detectCheckoutRepository(repoRoot)),
            Effect.map((repository) => [repository.host, repository.owner, repository.name])
          );
        yield* runGit(repoRoot, ["remote", "add", "origin", "git@github.com:Owner/Repo.git"]);
        const githubSsh = yield* detect("git@github.com:Owner/Repo.git");
        expect(githubSsh).toEqual(["github.com", "owner", "repo"]);
        const githubHttps = yield* detect("https://github.com/Owner/Repo");
        expect(githubHttps).toEqual(["github.com", "owner", "repo"]);
        const gitlabScp = yield* detect("git@GitLab.Example.com:Team/App.git");
        expect(gitlabScp).toEqual(["gitlab.example.com", "team", "app"]);
        const sshPort = yield* detect("ssh://git@gitlab.example.com:2222/team/app.git");
        expect(sshPort).toEqual(["gitlab.example.com", "team", "app"]);
      })
    )
  );

  it.effect("keys the checkout by its fetch URL, not a GitHub push URL or an insteadOf rewrite", () =>
    withRepository((_root, repoRoot) =>
      Effect.gen(function* () {
        yield* runGit(repoRoot, ["remote", "add", "origin", "git@gitlab.example.com:team/app.git"]);
        yield* runGit(repoRoot, ["remote", "set-url", "--push", "origin", "git@github.com:owner/app.git"]);
        yield* runGit(repoRoot, ["config", "url.https://mirror.invalid/.insteadOf", "git@gitlab.example.com:"]);
        const checkout = yield* detectCheckoutRepository(repoRoot);
        expect([checkout.host, checkout.owner, checkout.name]).toEqual(["gitlab.example.com", "team", "app"]);
        const pullRequests = yield* detectPrRepository(repoRoot);
        expect([pullRequests.host, pullRequests.owner, pullRequests.name]).toEqual(["github.com", "owner", "app"]);
      })
    )
  );

  it.effect("fails typed when the checkout has no origin or an unparsable one", () =>
    withRepository((_root, repoRoot) =>
      Effect.gen(function* () {
        const missing = yield* detectCheckoutRepository(repoRoot).pipe(Effect.flip);
        expect(missing.message).toBe("Expected an origin remote URL.");
        yield* runGit(repoRoot, ["remote", "add", "origin", "/srv/git/app.git"]);
        const localPath = yield* detectCheckoutRepository(repoRoot).pipe(Effect.flip);
        expect(localPath.message).toBe("Expected the origin URL to name host/owner/name.");
        yield* runGit(repoRoot, ["remote", "set-url", "origin", "git@gitlab.example.com:group/subgroup/app.git"]);
        const nested = yield* detectCheckoutRepository(repoRoot).pipe(Effect.flip);
        expect(nested._tag).toBe("YeetCommandError");
      })
    )
  );

  it.effect("turns the provenance labels off only for an off value", () =>
    withRepository((root, repoRoot) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const readProvenanceLabels4 = yield* readProvenanceLabels(repoRoot);
        assertTrue(readProvenanceLabels4);
        yield* runGit(repoRoot, ["config", "beep.provenance.labels", "off"]);
        const readProvenanceLabels5 = yield* readProvenanceLabels(repoRoot);
        assertFalse(readProvenanceLabels5);
        yield* runGit(repoRoot, ["config", "beep.provenance.labels", " off "]);
        const readProvenanceLabels6 = yield* readProvenanceLabels(repoRoot);
        assertFalse(readProvenanceLabels6);
        yield* runGit(repoRoot, ["config", "beep.provenance.labels", "OFF"]);
        const readProvenanceLabels7 = yield* readProvenanceLabels(repoRoot);
        assertTrue(readProvenanceLabels7);
        yield* runGit(repoRoot, ["config", "beep.provenance.labels", "on"]);
        const readProvenanceLabels8 = yield* readProvenanceLabels(repoRoot);
        assertTrue(readProvenanceLabels8);
        const readProvenanceLabels9 = yield* readProvenanceLabels(path.join(root, "vanished"));
        assertTrue(readProvenanceLabels9);
      })
    )
  );

  it.effect("wraps a git failure reading the origin URL as a typed Yeet error", () =>
    withRepository((root) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const error = yield* detectPrRepository(path.join(root, "vanished")).pipe(Effect.flip);
        expect(error.command).toBe("git config --get remote.origin.url");
      })
    )
  );
});
