import * as NodeURL from "node:url";
import { Git, NotARepositoryError } from "@beep/git/Git";
import { gitCommand, pushGuardMain, pushGuardOutput } from "@beep/repo-cli/commands/Git";
import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

const HOME = O.some("/home/someone");
const ON_FEATURE = "/work/repo";
const UNNAMED = "/work/unnamed";
const BROKEN = "/work/broken";

const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));

const payload = (command: string, cwd: string) => encodeJson({ tool_name: "Bash", tool_input: { command }, cwd });

const refusalIn = Effect.fn("test.refusalIn")(function* (cwd: string, command: string) {
  const stdin = yield* payload(command, cwd);
  return yield* pushGuardOutput(stdin, HOME);
});

const onFeature = (command: string) => refusalIn(ON_FEATURE, command);
const onMain = (command: string) => refusalIn("/work/on-main", command);
const refusalText = (refusal: O.Option<string>) => O.getOrElse(refusal, () => "");

const PUBLIC_URL = "https://github.com/beep-effect/beep-effect.git";
const PRIVATE_URL = "git@github.com:beep-effect/beep-effect-private.git";
const PRIVATE_MIRROR = "git@git.example.net:elpresidank/beep-effect-private.git";

const originConfig: Record<string, Record<string, ReadonlyArray<string>>> = {
  "/work/private": { "remote.origin.url": [PRIVATE_URL] },
  "/work/private-twice": {
    "remote.origin.url": [PUBLIC_URL],
    "remote.origin.pushurl": [PRIVATE_MIRROR, PRIVATE_URL],
  },
  "/work/private-and-public": { "remote.origin.pushurl": [PRIVATE_URL, PUBLIC_URL] },
  "/work/reads-private": { "remote.origin.url": [PRIVATE_URL], "remote.origin.pushurl": [PUBLIC_URL] },
  "/work/rewritten": { "remote.origin.url": [PRIVATE_URL] },
  "/work/private/./sub": { "remote.origin.url": [PRIVATE_URL] },
  "/work/tags-off": { "remote.origin.url": [PRIVATE_URL], "push.followTags": ["false"] },
  "/work/follows-tags": { "remote.origin.url": [PRIVATE_URL], "push.followTags": ["true"] },
  "/work/bare-setting": { "remote.origin.url": [PRIVATE_URL], "push.followTags": [""] },
  "/work/pushes-submodules": { "remote.origin.url": [PRIVATE_URL], "push.recurseSubmodules": ["on-demand"] },
  "/work/recurses": { "remote.origin.url": [PRIVATE_URL], "submodule.recurse": ["true"] },
  "/work/remapped": { "remote.origin.url": [PRIVATE_URL], "remote.origin.push": ["refs/heads/main:refs/tags/v1"] },
  "/work/fork": { "remote.origin.url": ["https://github.com/someone/beep-effect-private.git"] },
  "/work/lookalike": { "remote.origin.url": ["https://github.com/beep-effect/beep-effect-private-copy.git"] },
};

const originValues = (directory: string, key: string): ReadonlyArray<string> =>
  originConfig[directory]?.[key] ?? (key === "remote.origin.url" ? [PUBLIC_URL] : []);

const GitByFolder = Git.layerTest({
  configGetAll: (directory, key) =>
    directory === BROKEN
      ? Effect.fail(NotARepositoryError.make({ cwd: directory }))
      : Effect.succeed(originValues(directory, key)),
  remoteUrl: (directory) =>
    Effect.succeed(
      directory === "/work/rewritten"
        ? O.some(PUBLIC_URL)
        : A.head([...originValues(directory, "remote.origin.pushurl"), ...originValues(directory, "remote.origin.url")])
    ),
  currentBranch: (directory) =>
    directory === BROKEN
      ? Effect.fail(NotARepositoryError.make({ cwd: directory }))
      : Effect.succeed(
          directory === UNNAMED ? O.none() : Str.endsWith("/on-main")(directory) ? O.some("main") : O.some("feat/x")
        ),
});

it.layer(GitByFolder, { timeout: "30 seconds" })("the push guard", (it) => {
  describe("what it refuses", () => {
    it.effect.each([
      "git push --force",
      "git push -f origin feat/x",
      "git push -uf origin feat/x",
      "git push --force-with-lease origin feat/x",
      "git push --force-with-lease=feat/x:abc origin feat/x",
      "git push origin +feat/x",
      "git push --mirror origin",
      "git push --all origin",
      "git push --tags",
      "git push origin --follow-tags",
      "git push origin main",
      "git push origin feat/x:main",
      "git push origin HEAD:main",
      "git push origin HEAD:refs/heads/main",
      "git push origin refs/heads/main",
      "git push origin :main",
      "git push origin --delete main",
      "git push origin refs/tags/beep-ci-abc",
      "git -C /elsewhere push origin main",
      "git -c push.default=current push origin main",
      "/usr/bin/git push origin main",
      "cd /work/repo && git add -A && git commit -m x && git push origin main",
      "git commit -m 'fix: x'; git push origin main",
      "echo $(git push origin main)",
      'git push origin "ma\\in"',
      "git push origin ma\\in",
      "git --no-pager push origin main",
      "git push -- origin main",
      "git push origin main:",
      "FOO=1; git push origin main",
      "git --git-dir .git push origin main",
      "git --work-tree . push origin main",
      "git --namespace x push origin main",
      "git push origin :",
      "git push origin tag beep-ci-abc",
      "git push origin feat/x tag v1.0.0",
      "git \\\npush origin main",
      "git push origin \\\n  main",
      "git push -u origin feat/x # then main\ngit push origin main",
      "git push origin main>/dev/null",
      "git push origin main>>push.log 2>&1",
      "git push origin main</dev/null",
      "git push origin main <&-",
      "git --version && git push origin main",
      "git &>/dev/null push origin main",
      "git &>>push.log push origin main",
      "command -p git push origin main",
      "env -i git push origin main",
      "env -u HOME git push origin main",
      "time -p git push origin main",
      "git push -onote origin main",
      "git push -uo note origin main",
      "git push --dry-run --no-dry-run origin main",
      "git push origin 'refs/heads/*:refs/heads/*'",
      "git push origin '*:*'",
      "git push origin 'refs/*'",
      "! git push origin main",
      "case x in x) git push origin main;; esac",
      "| cat; git push origin main",
      `cat <<EOF\n$(git push origin main\nEOF`,
      `cat <<EOF\n'$(git push origin main)'\nEOF`,
      `cat <<EOF\nx $(\n  git push origin main\n) y\nEOF`,
      `cat <<EOF\n$(echo ok) then $(git push origin main)\nEOF`,
      `cat <<EOF\n\\\\$(git push origin main)\nEOF`,
      `cat <<EOF\n$\\\n(git push origin main)\nEOF`,
      `cat <<EOF\nx\\\nEOF\ndon't\nEOF\ngit push origin main`,
      `cat <<EOF\n$(git push origin main)\\`,
      "git push $(echo origin) main",
      `cat <<EOF\n\\\\\\\\$(git push origin main)\nEOF`,
      `cat <<EOF\n\\\\\\\n$(git push origin main)\nEOF`,
      `cat <<'EOF' "$(\n  git push origin main\n)"\ntext\nEOF`,
      `cat <<'EOF' $(\n  git push origin main\n)\ntext\nEOF`,
      "false || git push origin main",
      `echo "done: $(git push origin main || echo 'failed :(')"`,
      `echo "$(echo ')'; git push origin main)"`,
      `echo "$(printf '(')"; git push origin main`,
      `echo "a $(echo "(") b"; git push origin main`,
      'output="$(git push origin main)"',
      'echo "pushed: $(cd /x && git push origin main) done"',
      'echo "$(echo "$(git push origin main)")"',
      "git pu''sh origin main",
      'g"i"t p\\ush origin main',
      "if git push origin main; then echo ok; fi",
      "if ! git push origin main; then echo failed; fi",
      "true && { git push origin main; }",
      "for r in a; do git push origin main; done",
      "while true; do git push origin main; done",
      "until git push origin main; do sleep 1; done",
      "if false; then :; elif git push origin main; then :; else git push origin main; fi",
      "git push origin HEAD:heads/main",
      "git push origin :heads/main",
      "git push origin 'heads/*'",
      "git push origin :tags/beep-ci-abc",
      "git push origin HEAD:tags/beep-ci-abc",
      "cat > notes <<'EOF'\nnotes\nEOF\ngit push origin main",
      "cat <<'A' <<'B'\none\nA\ngit status\nB\ngit push origin main",
      "cat <<EOF\n$(git push origin main)\nEOF",
      "TAG=v1 git push origin HEAD:refs/tags/$TAG",
      "git push --force-with-leas origin feat/x",
      "git push --force-with=feat/x origin feat/x",
      "git push --forc origin feat/x",
      "git push --force-if origin feat/x",
      "git push --mirr origin",
      "git push --al origin",
      "git push --follow origin feat/x",
      "git push --dele origin main",
      "git push origin tag $TAG",
      "git push origin :tags/$TAG",
    ])("refuses %s", (command) =>
      Effect.gen(function* () {
        const refusal = yield* onFeature(command);
        assertTrue(O.isSome(refusal));
      })
    );

    it.effect.each([
      "git push",
      "git push origin",
      "git push -u origin HEAD",
      "git push origin @",
      "git push origin 2>&1 | tail -5",
      "git push origin > /dev/null",
      "git push origin >/dev/null 2>&1",
      "git push 2>&1",
      "git push origin >&2",
      "git push origin 2> push.log",
      "git push origin &> push.log",
      "> push.log git push origin",
      "git push origin # publish",
      "git push origin>/dev/null",
      "git push 2>/dev/null",
      "git push # publish the lane",
      "git \\\npush",
      'git push origin "$(git branch --show-current)"',
      "git push -u origin $BRANCH",
    ])("refuses %s from a checkout of main", (command) =>
      Effect.gen(function* () {
        const refusal = yield* onMain(command);
        assertTrue(O.isSome(refusal));
      })
    );

    it.effect.each([
      "git push",
      "git push -u origin feat/x",
      "git push origin HEAD",
      "git push --set-upstream origin feat/x",
      "git push origin feat/x:feat/x",
      "git push origin --delete feat/old",
      "git push -o ci.skip origin feat/x",
      "git push --set-up origin feat/x",
      "git push --push-opt ci.skip origin feat/x",
      "git push --push-option=ci.skip origin feat/x",
      "git push --porcelain origin feat/x",
      "git push --dele origin feat/old",
      "git push --repo origin feat/x",
      "git push origin feat/main-screen",
      "git push --dry-run origin feat/x",
      'git commit -m "docs: never git push origin main"',
      "echo 'git push --force'",
      "rg 'git push origin main' docs",
      "git log --oneline -1 && git status",
      "git stash push -u -m tag",
      "git push origin 2>&1 | tail -5",
      "git push -u origin feat/x > /dev/null 2>&1",
      "# git push origin main",
      "git push -u origin feat/x # not main",
      "git push -u origin feat/x>/dev/null 2>&1",
      "git push origin main2>/dev/null",
      "git --version",
      "command -v git",
      "env -C /x/on-main git push -u origin feat/x",
      "git push --no-dry-run --dry-run origin main",
      "git push -un origin main",
      "git push origin 'feat/*:feat/*'",
      "sleep 1 & git push -u origin feat/x",
      "cd /work/repo && cd sub && git push -u origin feat/x",
      "git switch feat/y && git push -u origin feat/y",
      "git --git-dir=.git push origin feat/x",
      "git push --dry-run origin main",
      "git push -n --force origin feat/x",
      "git push --dry-run --tags",
      "! git status",
      "git status || git push -u origin feat/x",
      "cd /work/repo && cd sub && git push -u origin feat/x | tail -1",
      "if git status; then git push -u origin feat/x; fi",
      "{ git push -u origin feat/x; }",
      "! git push -u origin feat/x",
      "git push origin feat/heads/main",
      "cat <<EOF > notes\nhello\nEOF\ngit status",
      "git commit -F - <<'EOF'\nfix: tidy\nEOF",
      "echo $(date) && git status",
      "for f in $(ls); do echo $f; done",
    ])("lets %s through", (command) =>
      Effect.gen(function* () {
        const refusal = yield* onFeature(command);
        assertNone(refusal);
      })
    );

    it.effect.each(["git push -u origin feat/x 2>&1 | tail -5", "git push origin feat/x > /dev/null"])(
      "lets %s through from a checkout of main, since it names its branch",
      (command) =>
        Effect.gen(function* () {
          const refusal = yield* onMain(command);
          assertNone(refusal);
        })
    );

    it.effect.each([
      "git switch main && git push",
      "git checkout main; git push origin",
      "git --git-dir .git push",
      "git --work-tree=. push origin HEAD",
      "false && cd /work/repo; git push origin HEAD",
      "env -C /x/on-main git push",
      "env --chdir=/x/on-main git push origin HEAD",
      "env -C/x/on-main git push",
      "git status && cd /work/repo && git push",
      "git --git-dir=/work/on-main/.git -C /work/repo push origin HEAD",
      "git --work-tree /work/on-main -C /work/repo push",
      "GIT_DIR=/work/on-main/.git git push",
      "GIT_DIR=/work/on-main/.git git -C /work/repo push origin HEAD",
      "env GIT_WORK_TREE=/work/on-main git push",
      "export GIT_DIR=/work/on-main/.git && git -C /work/repo push",
      "if cd /work/repo; then cd /x/on-main; else cd /work/repo; fi; git push",
      "while cd /work/repo; do break; done; git push",
      "cd /x/on-main || cd /work/repo; git push",
      "cd /x/on-main || cd /work/repo && git push origin HEAD",
    ])("refuses %s, whose branch it cannot know, and asks for the branch", (command) =>
      Effect.gen(function* () {
        const refusal = yield* onFeature(command);
        expect(refusalText(refusal)).toContain("Name the branch: `git push origin <branch>`");
      })
    );

    it.effect("refuses a push naming no destination when the branch cannot be named, and asks for it", () =>
      Effect.gen(function* () {
        const bare = yield* refusalIn(UNNAMED, "git push");
        const head = yield* refusalIn(UNNAMED, "git push origin HEAD");
        const named = yield* refusalIn(UNNAMED, "git push -u origin feat/x");
        const unreadable = yield* refusalIn(BROKEN, "git push");
        expect(refusalText(bare)).toContain("Name the branch: `git push origin <branch>`");
        assertTrue(O.isSome(head));
        assertTrue(O.isSome(unreadable));
        assertNone(named);
      })
    );

    it.effect("says nothing for a payload it cannot read, or one for another tool", () =>
      Effect.gen(function* () {
        const otherTool = yield* encodeJson({ tool_name: "Write", tool_input: {} });
        const unreadable = yield* pushGuardOutput("not json", HOME);
        const notBash = yield* pushGuardOutput(otherTool, HOME);
        assertNone(unreadable);
        assertNone(notBash);
      })
    );
  });

  describe("failing closed", () => {
    it.effect.each([
      `cat <<EOF\ngit push origin main\nEOF`,
      `cat <<EOF\ndon't git push origin main\nEOF\ngit push -u origin feat/x`,
      `cat <<EOF\n\\$(git push origin main)\nEOF`,
      `cat <<EOF\n\\\\$(git push origin main)\nEOF`,
      `cat <<EOF\n$\\\n(git push origin main)\nEOF`,
      `cat <<EOF\nx\\\nEOF\ndon't\nEOF\ngit push origin main`,
      "git push $(echo origin) main",
      'git push -u origin "$(git branch --show-current)"',
      "cat > /tmp/push-example <<'EOF'\ngit push origin main\nEOF",
      "cat<<\\EOF\ngit push origin main\nEOF",
      "git commit -F - <<'EOF'\nfix: x\nEOF\ngit push -u origin feat/x",
      `echo "$(printf '(')"; git push -u origin feat/x`,
      'output="$(git push -u origin feat/x)"',
      "echo $(cd /work/repo) && git push",
      "git $(echo pu)sh origin main",
      "git `echo push` origin main",
      "echo `git push origin main`",
      "diff <(git push origin main) x",
      "tee >(git push origin main)",
      "git pu\\\nsh origin main",
      "cd /x/on-main |\\\n| cd /work/repo; git push origin HEAD",
      "eval git push origin main",
      "eval 'git push origin main'",
      'bash -c "git push origin main"',
      "sh -c 'git push origin main'",
      "/bin/bash -lc 'git push origin main'",
      "zsh -ec 'git push origin main'",
      "alias p='git push origin main'; p",
      "git -c alias.p=push p origin main",
      "echo main | xargs git push origin",
      "xargs -I{} git push origin {} < branches",
      "git $'push' origin main",
      'git $"push" origin main',
      "git $'\\x70ush' origin main",
      "git $(printf '\\x70ush') origin main",
      "$'\\x67it' $'\\x70\\x75\\x73\\x68' origin main",
    ])("refuses %s, which it cannot read, and asks for a plain push", (command) =>
      Effect.gen(function* () {
        const refusal = yield* onFeature(command);
        expect(refusalText(refusal)).toContain("fails closed");
        expect(refusalText(refusal)).toContain("Run the push as its own plain command");
      })
    );

    it.effect.each([
      ["nice -n 19 git push origin main", "nice"],
      ["sudo git push origin main", "sudo"],
      ["timeout 60 git push -u origin feat/x", "timeout"],
      ["ssh host git push origin main", "ssh"],
      ["$GIT push origin main", "$GIT"],
      ["${GIT:-git} push -u origin feat/x", "${GIT:-git}"],
      ["G=git; $G status", "$G"],
    ] as const)("refuses %s, a push run through another program", ([command, program]) =>
      Effect.gen(function* () {
        const refusal = yield* onFeature(command);
        expect(refusalText(refusal)).toContain(`run through \`${program}\``);
      })
    );

    it.effect.each(["p=push; git $p origin main", "V=pu; git ${V}sh origin main", "git ${VERB} origin main"])(
      "refuses %s, whose git subcommand an expansion builds",
      (command) =>
        Effect.gen(function* () {
          const refusal = yield* onFeature(command);
          expect(refusalText(refusal)).toContain("is built by an expansion");
        })
    );

    it.effect.each([
      "cat <<EOF > notes\nhello\nEOF",
      'cat << "EOF" > notes\ngit status\nEOF\ngit status',
      "echo $(git rev-parse HEAD)",
      "eval echo hi",
      "echo $'a\\tb'",
      "IFS=$'\\n' read -r line",
      "echo push",
      "rg push docs",
    ])("lets %s through, since it never mentions a git push", (command) =>
      Effect.gen(function* () {
        const refusal = yield* onFeature(command);
        assertNone(refusal);
      })
    );
  });

  describe("text that pushes nothing", () => {
    it.effect.each([
      "node -e 'const xs = []; xs.push(`a${1}`); console.log(xs)'",
      "bun --print 'const xs = []; xs.push(`a`); xs'",
      "node - <<'EOF'\nconst xs = [];\nxs.push(1);\nrows?.push(`${2}`);\nEOF",
      "bun run - <<'EOF' > out.txt\n[].push(1)\nEOF",
    ])("lets %s through, whose only push is a method call in a quoted script", (command) =>
      Effect.gen(function* () {
        const refusal = yield* onFeature(command);
        assertNone(refusal);
      })
    );

    it.effect.each([
      'node -e "const xs = []; xs.push($(date +%s))"',
      "bun run - <<EOF\n[].push(1)\nEOF",
      "x='.push('; nice $(printf tig | rev) ${x:1:4} origin main",
      "x='.push('; echo \"$($(printf tig | rev) ${x:1:4} origin main)\"",
      "node -e '1' '.push('; nice $(printf tig | rev) origin main",
      "node -e 'xs.push(1)'; nice $(printf tig | rev) origin main",
      "node -e 'xs.push(1)' $(printf x)",
      "node -e 'xs.push(1)' | $(printf x)",
      "bun exec 'x=\".push(\"; $(printf tig | rev) ${x:1:4} origin main'",
      "bash - <<'EOF'\nx='.push('; $(printf tig | rev) ${x:1:4} origin main\nEOF",
      "node - <<'EOF' | bash\nxs.push(1)\nEOF",
      "node - <<'EOF'\nxs.push(1)\nEOF\n$(printf x)",
      "node run.js <<'EOF'\n$(xs.push(1))\nEOF",
      "node - <<'EOF'\nxs.push(1) // then push\nEOF",
    ])("refuses %s, whose method call the shell may expand or run", (command) =>
      Effect.gen(function* () {
        const refusal = yield* onFeature(command);
        expect(refusalText(refusal)).toContain("fails closed");
      })
    );

    it.effect.each([
      "echo \"$(printf tig | sed -E 's/(t)(i)(g)/\\3\\2\\1/') x\"",
      "echo \"$($(printf tig | sed -E 's/(t)(i)(g)/\\3\\2\\1/') $(printf hsup | sed -E 's/(h)(s)(u)(p)/\\4\\3\\2\\1/') origin main)\"",
      "echo \"$(echo \"$($(printf tig | sed -E 's/(t)(i)(g)/\\3\\2\\1/') $(printf hsup | sed -E 's/(h)(s)(u)(p)/\\4\\3\\2\\1/') origin main)\")\"",
      "echo \"`$(printf tig | sed -E 's/(t)(i)(g)/\\3\\2\\1/') $(printf hsup | sed -E 's/(h)(s)(u)(p)/\\4\\3\\2\\1/') origin main`\"",
      "nice $(printf tig | sed -E 's/(t)(i)(g)/\\3\\2\\1/') $(printf hsup | sed -E 's/(h)(s)(u)(p)/\\4\\3\\2\\1/') origin main",
      "echo \"$(printf tig | sed -E 's/(t)(i)(g)/\\3\\2\\1/') $(printf hsup | sed -E 's/(h)(s)(u)(p)/\\4\\3\\2\\1/') origin main\" | sh",
      "x=$(echo ab | sed -E 's/(a)(b)/\\2\\1/')",
      "grep -E '(.)\\1' $(git ls-files docs)",
    ])("refuses %s, whose backreference may build a word the shell runs", (command) =>
      Effect.gen(function* () {
        const refusal = yield* onFeature(command);
        expect(refusalText(refusal)).toContain("spells text with escape codes");
      })
    );

    it.effect.each([
      "cat > notes.md <<'EOF'\nThe hook runs before each push. Don't push twice.\nEOF",
      'cat <<"EOF" > notes.md\npush `x` and $(y)\nEOF\n',
      "cat << 'EOF' >> notes.md\n$x push\nEOF",
      "tee -a notes.md <<'EOF' >/dev/null\nafter the push\nEOF",
      "git commit -F - <<'EOF'\nfix: stop refusing prose about a push\n\n$DRAFT text\nEOF",
    ])("lets %s through, whose push is prose in a here-document", (command) =>
      Effect.gen(function* () {
        const refusal = yield* onFeature(command);
        assertNone(refusal);
      })
    );

    it.effect.each([
      "echo $(printf '\\160ush')",
      "echo $(printf '\\x70ush')",
      "echo $(printf 'a \\55f')",
      "echo $(printf 'a\\40b')",
      "echo $(printf %b '\\0160ush')",
      "echo $(printf 'pu\\0sh')",
      "echo $(printf '\\07')",
      "$(printf '\\147it \\160ush origin main')",
      "git $(printf '\\160ush') origin main",
      "git $(printf '\\0160ush') origin main",
      "git push origin feat/x $(printf '\\55\\55force')",
    ])("refuses %s, which spells text with an octal or hex escape", (command) =>
      Effect.gen(function* () {
        const refusal = yield* onFeature(command);
        expect(refusalText(refusal)).toContain("spells text with escape codes");
      })
    );

    it.effect.each([
      "echo $(printf '\\1''60ush')",
      'echo $(printf "\\1"60ush)',
      'echo $(printf "\\1$x")',
      'echo $(printf "\\1${x}")',
      "echo $(printf \\\\1{60,61})",
      "echo $(printf {\\\\1,x}60)",
      'echo $(printf %b "$(printf "\\\\1%s" 60)")',
      "echo $(printf %b $(printf %s \\\\1)60)",
      'echo $(printf "\\1\\\n60ush")',
    ])("refuses %s, whose single digit the shell can join to more", (command) =>
      Effect.gen(function* () {
        const refusal = yield* onFeature(command);
        expect(refusalText(refusal)).toContain("fails closed");
      })
    );

    it.effect.each([
      "$(echo tig | sed -E 's/(t)(i)(g)/\\3\\2\\1/') origin main",
      "x=$(echo tig | sed -E 's/(t)(i)(g)/\\3\\2\\1/'); $x origin main",
      "git `echo hsup | sed -E 's/(h)(s)(u)(p)/\\4\\3\\2\\1/'` origin main",
      "`echo tig | sed -E 's/(t)(i)(g)/\\3\\2\\1/'` origin main",
      "eval $(echo tig | sed -E 's/(t)(i)(g)/\\3\\2\\1/')",
      "bash <<EOF\n$(echo tig | sed -E 's/(t)(i)(g)/\\3\\2\\1/')\nEOF",
      "bash <(echo tig | sed -E 's/(t)(i)(g)/\\3\\2\\1/')",
    ])("refuses %s, where the shell may run what a backreference builds", (command) =>
      Effect.gen(function* () {
        const refusal = yield* onFeature(command);
        expect(refusalText(refusal)).toContain("fails closed");
      })
    );

    it.effect.each([
      "node - <<'EOF'\nxs.push(1); run('git push origin main')\nEOF",
      "node - <<'EOF'\nxs.push(1); run('gi' + 't', 'push')\nEOF",
      "node -e 'git.push(`main`)'",
      "G=gi; bash <<EOF\n.push(; ${G}t push origin main\nEOF",
      "$G .push(",
    ])("refuses %s, whose push is more than a method call or names git", (command) =>
      Effect.gen(function* () {
        const refusal = yield* onFeature(command);
        expect(refusalText(refusal)).toContain("fails closed");
      })
    );

    it.effect.each([
      "cat > notes <<'EOF'\ngit push origin main\nEOF",
      "cat > notes <<'EOF'\ng''it push origin main\nEOF",
      "cat > notes <<EOF\nafter the push $(x)\nEOF",
      "cat > notes <<EOF\nafter the push\nEOF",
      "cat > notes <<\\EOF\nafter the push\nEOF",
      "cat > notes <<-'EOF'\nafter the push\nEOF",
      "cat > notes <<'EOF'x\nafter the push\nEOFx",
      "cat <<<'EOF'\n$G push origin main\nEOF",
      "cat <<'EOF' | bash\n$G push origin main\nEOF",
      "cat <<'EOF' > >(bash)\n$G push origin main\nEOF",
      "bash <<'EOF'\n$G push origin main\nEOF",
      "env cat <<'EOF'\n$G push origin main\nEOF",
      "cat > run <<'EOF'\n$G push origin main\nEOF\nbash run",
      "cat > run <<'EOF'\nnotes\nEOF\n$G push origin main\nEOF",
      "cat > run <<'EOF'\n$G push origin main",
      "cat <<'A' <<'B'\nA\n$G push origin main\nB",
      "cat '<<\"EOF\" \n$G push'\nEOF",
      'cat "${x:-"\'"}" <<\'EOF\'\nafter the push\nEOF',
      "cat # <<'EOF'\n$G push origin main\nEOF",
      "cat <<'EOF' > notes\nafter the \\160ush\nEOF",
      "git -c core.editor=x commit -F - <<'EOF'\nafter the push\nEOF",
      "git commit -F - <<'EOF' && git push origin main\nafter the push\nEOF",
      "git push origin main <<'EOF'\npush\nEOF",
    ])("refuses %s, whose here-document body may be more than data", (command) =>
      Effect.gen(function* () {
        const refusal = yield* onFeature(command);
        assertTrue(O.isSome(refusal));
      })
    );

    it.effect("tells an agent whose command pushes nothing to use a file", () =>
      Effect.gen(function* () {
        const refusal = yield* onFeature("node - <<'EOF'\nrun('git'); xs.push(1)\nEOF");
        expect(refusalText(refusal)).toContain("write its text or script to a file with the file tools");
      })
    );
  });

  describe("a push to main of the private repository", () => {
    it.effect.each([
      ["/work/private", "git push origin main"],
      ["/work/private", "git push --no-verify origin main\n"],
      ["/work/private-twice", "git push -u origin main"],
      [ON_FEATURE, "git -C /work/private push --no-verify origin main"],
      [ON_FEATURE, "cd /work/private && git push origin main"],
      ["/work/private", "cd ./sub && git push origin main"],
      ["/work/tags-off", "git push origin main"],
    ] as const)("from %s, lets %s through", ([cwd, command]) =>
      Effect.gen(function* () {
        const refusal = yield* refusalIn(cwd, command);
        assertNone(refusal);
      })
    );

    it.effect.each([
      "git push --force origin main",
      "git push -f origin main",
      "git push --force-with-lease origin main",
      "git push origin +main",
      "git push origin :main",
      "git push --delete origin main",
      "git push --mirror origin",
      "git push --all origin",
      "git push --tags origin main",
      "git push origin tag v1.0.0",
      "git push origin feat/x:main",
      "git push origin main refs/tags/v1",
      "git push upstream main",
      `git push ${PUBLIC_URL} main`,
      "git push --repo=upstream origin main",
      "git -c remote.origin.pushurl=x push origin main",
      "git --git-dir /work/repo/.git push origin main",
      "GIT_DIR=/work/repo/.git git push origin main",
      "git remote set-url origin x && git push origin main",
      "git push origin main; git push upstream main",
      "cd $OLDPWD && git push origin main",
      "cd /work/repo && git push origin main",
      "cd sub && git push origin main",
      "cd . && git push origin main",
      "cd ~someone/x && git push origin main",
      "cd /work/private/link/../../repo && git push origin main",
      "git -C /work/repo push origin main",
    ])("from a private checkout, still refuses %s", (command) =>
      Effect.gen(function* () {
        const refusal = yield* refusalIn("/work/private", command);
        expect(refusalText(refusal)).toMatch(/^Refused: /);
      })
    );

    it.effect.each([
      ON_FEATURE,
      BROKEN,
      "/work/private-and-public",
      "/work/reads-private",
      "/work/rewritten",
      "/work/fork",
      "/work/lookalike",
      "/work/follows-tags",
      "/work/bare-setting",
      "/work/pushes-submodules",
      "/work/recurses",
      "/work/remapped",
    ])("refuses it from %s, whose settings send it elsewhere or push more than main", (cwd) =>
      Effect.gen(function* () {
        const refusal = yield* refusalIn(cwd, "git push origin main");
        expect(refusalText(refusal)).toContain("a push to `main`");
      })
    );

    it.effect("refuses it from a folder under `~` when the home folder is not known", () =>
      Effect.gen(function* () {
        const stdin = yield* payload("cd ~/private && git push origin main", "/work/private");
        const refusal = yield* pushGuardOutput(stdin, O.none());
        expect(refusalText(refusal)).toContain("a push to `main`");
      })
    );
  });

  describe("what it says", () => {
    it.effect("names what it refused, the rule, and the push to write instead", () =>
      Effect.gen(function* () {
        const toMain = yield* onFeature("git push origin main").pipe(Effect.map(refusalText));
        const fromMain = yield* onMain("git push").pipe(Effect.map(refusalText));
        const deletion = yield* onFeature("git push origin :main").pipe(Effect.map(refusalText));
        const force = yield* onFeature("git push origin +feat/x").pipe(Effect.map(refusalText));
        assertTrue(Str.startsWith("Refused: a push to `main`. `main` is PR-only")(toMain));
        expect(toMain).toContain("`git push -u origin <branch>`");
        expect(fromMain).toContain("a push to the checked-out branch, `main`");
        expect(deletion).toContain("a deletion of `main`");
        expect(force).toContain("a force push (`+feat/x`)");
      })
    );
  });

  describe("the folder a push is read in", () => {
    it.effect.each([
      ["/x/on-main", "git push"],
      [ON_FEATURE, "cd /other/on-main && git push"],
      [ON_FEATURE, "cd on-main && git push"],
      [ON_FEATURE, "cd ~/on-main && git push origin HEAD"],
      [ON_FEATURE, "git -C /other/on-main push"],
      [ON_FEATURE, "cd /other; git -C on-main push"],
    ] as const)("from %s, refuses %s on main", ([cwd, command]) =>
      Effect.gen(function* () {
        const refusal = yield* refusalIn(cwd, command);
        expect(refusalText(refusal)).toContain("the checked-out branch, `main`");
      })
    );

    it.effect.each(["cd - && git push", "cd $OLDPWD && git push", "cd ~someone && git push"])(
      "refuses %s, whose folder it cannot follow, and asks for the branch",
      (command) =>
        Effect.gen(function* () {
          const refusal = yield* onFeature(command);
          expect(refusalText(refusal)).toContain("Name the branch: `git push origin <branch>`");
        })
    );

    it.effect.each([
      "cd /work/repo | cat; git push",
      "(cd /work/repo); git push origin HEAD",
      "cd /work/repo & git push",
      "true | cd /work/repo; git push",
      "cd /work/repo || true && cd /work/repo & git push",
      "cd /work/repo && true & git push",
      "{ cd /work/repo; } & git push",
      "if true; then cd /work/repo; fi & git push",
      "cd /work/repo && (true; true) & git push",
      "cd /work/repo && { { true; }; } & git push",
      "cd /work/repo && if { true; }; then true; fi & git push",
      "cd /work/repo && { '}'; true; } & git push",
      "cd /work/repo && true &\ngit push",
    ])("from a checkout of main, refuses %s, whose cd runs in a subshell, and asks for the branch", (command) =>
      Effect.gen(function* () {
        const refusal = yield* refusalIn("/x/on-main", command);
        expect(refusalText(refusal)).toContain("Name the branch: `git push origin <branch>`");
      })
    );

    it.effect.each([
      ["/x/on-main", "cd /work/repo && git push"],
      ["/x/on-main", "cd /work/repo && cd sub && git push origin HEAD"],
      [ON_FEATURE, "cd /other/on-main/sub && git push"],
      [ON_FEATURE, "git -C /other/on-main push -u origin feat/x"],
      ["/x/on-main", "cd ~ && git push"],
      ["/x/on-main", "cd && git push"],
      ["/x/on-main", "cd /work/repo && true; git push"],
      ["/x/on-main", "cd /work/repo; sleep 1 & git push"],
      ["/x/on-main", "cd /work/repo\nsleep 1 &\ngit push"],
    ] as const)("from %s, lets %s through", ([cwd, command]) =>
      Effect.gen(function* () {
        const refusal = yield* refusalIn(cwd, command);
        assertNone(refusal);
      })
    );
  });
});

const runGit = Command.runWith(gitCommand, { version: "0.0.0" });

const printed = Effect.fn("test.printed")(function* <E, R>(program: Effect.Effect<unknown, E, R>, command: string) {
  const stdin = yield* payload(command, ON_FEATURE);
  const written = yield* Ref.make(A.empty<string | Uint8Array>());
  const stdio = Stdio.make({
    args: Effect.succeed(A.empty<string>()),
    stdin: Stream.make(stdin).pipe(Stream.encodeText),
    stdout: () => Sink.forEach((chunk: string | Uint8Array) => Ref.update(written, A.append(chunk))),
    stderr: () => Sink.drain,
  });
  yield* program.pipe(Effect.provideService(Stdio.Stdio, stdio));
  return yield* Ref.get(written);
});

it.layer(Layer.merge(NodeServices.layer, GitByFolder), { timeout: "30 seconds" })("the guard program", (it) => {
  it.effect("prints the refusal for a refused push and nothing for anything else", () =>
    Effect.gen(function* () {
      const refused = yield* printed(pushGuardMain, "git push origin main");
      const allowed = yield* printed(pushGuardMain, "git status");
      expect(A.map(refused, (chunk) => `${chunk}`)).toEqual([
        expect.stringMatching(/^Refused: a push to `main`\..*\n$/s),
      ]);
      expect(allowed).toEqual([]);
    })
  );

  it.effect("runs as bun run beep git guard", () =>
    Effect.gen(function* () {
      const refused = yield* printed(runGit(["guard"]), "git push --force");
      expect(A.map(refused, (chunk) => `${chunk}`)).toEqual([expect.stringContaining("a force push")]);
    })
  );
});

const WITHOUT_AMBIENT_REPOSITORY = {
  GIT_DIR: undefined,
  GIT_WORK_TREE: undefined,
  GIT_INDEX_FILE: undefined,
  GIT_COMMON_DIR: undefined,
  GIT_OBJECT_DIRECTORY: undefined,
  GIT_ALTERNATE_OBJECT_DIRECTORIES: undefined,
};

const SCRIPT = NodeURL.fileURLToPath(new URL("../../../../../.claude/hooks/push-guard.sh", import.meta.url));

it.layer(NodeServices.layer, { timeout: "60 seconds" })("the hook script, on a real checkout", (it) => {
  it.effect(
    "refuses a bare git push from a checkout of main and one spelled in escapes, and lets a branch's push through",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-hook-guard-" });
        const repo = path.join(root, "repo");
        const run = Effect.fn("test.run")(function* (command: string, args: ReadonlyArray<string>, stdin?: string) {
          const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
          const handle = yield* spawner.spawn(
            ChildProcess.make(command, args, {
              env: WITHOUT_AMBIENT_REPOSITORY,
              extendEnv: true,
              ...(stdin === undefined ? {} : { stdin: Stream.make(stdin).pipe(Stream.encodeText) }),
            })
          );
          const [stderr, code] = yield* Effect.all(
            [handle.stderr.pipe(Stream.decodeText, Stream.mkString), handle.exitCode],
            { concurrency: "unbounded" }
          );
          return { stderr, code: Number(code) };
        }, Effect.scoped);
        const barePush = yield* payload("git push", repo);
        const namedPush = yield* payload("git push -u origin feat/x", repo);
        const splitPush = yield* payload("git pu''sh origin main", repo);
        const continuedPush = yield* payload("git pu\\\nsh origin main", repo);
        yield* run("git", ["init", "-q", "-b", "main", repo]);
        const bare = yield* run("bash", [SCRIPT], barePush);
        const named = yield* run("bash", [SCRIPT], namedPush);
        const split = yield* run("bash", [SCRIPT], splitPush);
        const continued = yield* run("bash", [SCRIPT], continuedPush);
        const escaped = yield* Effect.forEach(
          [
            "$'\\x67it' $'\\x70ush' origin main",
            "$'\\147it' $'\\160ush' origin main",
            "$'\\u0067it' $'\\U00000070ush' origin main",
          ],
          Effect.fnUntraced(function* (command) {
            const stdin = yield* payload(command, repo);
            return yield* run("bash", [SCRIPT], stdin);
          }),
          { concurrency: 1 }
        );
        const harmless = yield* payload("printf '%s\\n' \"a\tb\"", repo);
        const unread = yield* run("bash", [SCRIPT], harmless);
        yield* run("git", ["-C", repo, "switch", "-q", "-c", "feat/x"]);
        const onBranch = yield* run("bash", [SCRIPT], barePush);
        expect(bare.code).toBe(2);
        expect(bare.stderr).toContain("Refused: a push to the checked-out branch, `main`.");
        expect([named.code, named.stderr]).toEqual([0, ""]);
        expect(split.code).toBe(2);
        expect(continued.code).toBe(2);
        expect(A.map(escaped, ({ code }) => code)).toEqual([2, 2, 2]);
        expect([unread.code, unread.stderr]).toEqual([0, ""]);
        expect([onBranch.code, onBranch.stderr]).toEqual([0, ""]);
      })
  );

  it.effect("refuses a push and lets a plain git command run when the guard program is missing or stops", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "beep-hook-broken-" });
      const hooks = path.join(root, ".claude", "hooks");
      const program = path.join(root, "packages/tooling/tool/cli/src/commands/Git");
      const script = path.join(hooks, "push-guard.sh");
      yield* fs.makeDirectory(hooks, { recursive: true });
      yield* fs.copyFile(SCRIPT, script);
      const judge = Effect.fn("test.judge")(function* (command: string) {
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
        const stdin = yield* payload(command, "/repo");
        const handle = yield* spawner.spawn(
          ChildProcess.make("bash", [script], { stdin: Stream.make(stdin).pipe(Stream.encodeText) })
        );
        const [stderr, code] = yield* Effect.all(
          [handle.stderr.pipe(Stream.decodeText, Stream.mkString), handle.exitCode],
          {
            concurrency: "unbounded",
          }
        );
        return { stderr, code: Number(code) };
      }, Effect.scoped);
      const commands = ["git push origin feat/x", "git ${V}sh origin main", "git status"];
      const missing = yield* Effect.forEach(commands, judge, { concurrency: "unbounded" });
      yield* fs.makeDirectory(program, { recursive: true });
      yield* fs.writeFileString(path.join(program, "PushGuard.hook.entry.ts"), "throw new Error('broken');\n");
      const stopped = yield* Effect.forEach(commands, judge, { concurrency: "unbounded" });
      expect(A.map(missing, ({ code }) => code)).toEqual([2, 2, 0]);
      expect(A.map(stopped, ({ code }) => code)).toEqual([2, 2, 0]);
      expect(missing[0]?.stderr).toContain("its program is missing");
      expect(stopped[0]?.stderr).toContain("its program stopped with an error");
    })
  );
});
