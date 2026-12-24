import { Git } from "@beep/git/Git";
import { pushGuardOutput } from "@beep/repo-cli/commands/Git";
import { describe, expect, it } from "@effect/vitest";
import { assertNone } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";

const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));

const refusalOf = Effect.fn("test.refusalOf")(function* (command: string) {
  const stdin = yield* encodeJson({ tool_name: "Bash", tool_input: { command }, cwd: "/work/repo" });
  return yield* pushGuardOutput(stdin, O.some("/home/someone"));
});

const heredoc = (reader: string, body: string, after = "") => `${reader} <<'EOF'\n${body}\nEOF${after}`;
const python = (body: string) => heredoc("python3 -", body);
const message = (body: string) => `"$(${heredoc("cat", body, "\n")})"`;

const GitOnFeature = Git.layerTest({ currentBranch: () => Effect.succeedSome("feat/x") });

it.layer(GitOnFeature, { timeout: "30 seconds" })("the push guard's proof that a command pushes nothing", (it) => {
  describe("each harmless shape beside a hostile one", () => {
    it.effect.each([
      ["find test -iname '*pushguard*' | xargs wc -l", "echo main | xargs git push origin", "`xargs git`"],
      ["git ls-files | xargs grep -n push", "echo push | xargs -I{} sh -c 'git {}'", "`xargs sh`"],
      ["ls push | xargs -0 -n 1 -I {} cat {}", "echo git | xargs -Icat cat push origin main", "`xargs -Icat`"],
      ["ls push | xargs", "ls push | xargs -n", "`xargs -n`"],
      [
        `git commit -m ${message("fix: refuse git push to main\n\nDon't run (it).")}`,
        `git commit -m ${message("fix: x\nEOF\ngit push origin main")}`,
        "`git push`",
      ],
      [
        heredoc("git commit -F -", "fix: refuse git push to main"),
        heredoc("git commit -F -", "fix: x", "\ngit push origin main"),
        "`git push`",
      ],
      [
        heredoc("cat > notes.md", "run git push origin feat"),
        heredoc("cat > notes.md", "git push origin main", "\nbash notes.md"),
        "`bash`",
      ],
      [
        heredoc("cat > notes.md", "after the push", "\nwc -l notes.md"),
        heredoc("cat > .git/hooks/post-commit", "git push origin main", "\ngit commit -m x"),
        "a write to `.git/hooks/post-commit`",
      ],
      [heredoc("(cat", "git push origin main", "\n)"), heredoc("(cat", "git push origin main", "\n) | sh"), "`sh`"],
      [
        `cat <<'EOF' "$(echo x)"\ngit push origin main\nEOF`,
        `cat <<'EOF' "$(\necho x)"\ngit push origin main\nEOF`,
        "a line break between a here-document and its text",
      ],
      [
        "cat <<'EOF' | tee -a push.log\npush\nEOF",
        "cat <<'EOF' | tee run\ngit push\nEOF",
        "the argument `run` of `tee`",
      ],
      ["echo '$(git push origin main)'", 'echo "$(git push origin main)"', "`git push`"],
      ["rg -n '`git push`' docs", "rg -n `git push` docs", "the argument `…` of `rg`"],
      [
        'git commit -m "fix: $(date) (see #1 for git push)"',
        'git commit -m "$(date)"; git push origin main',
        "`git push`",
      ],
      ["printf '%s\\n' $(printf x) git push origin main", "printf -v PATH /tmp/push; cat $(ls)", "`-v` of `printf`"],
      [
        'for f in $(git ls-files | grep push); do wc -l "$f"; done',
        "for PATH in /tmp/push; do cat $(ls); done",
        "the loop variable `PATH`",
      ],
      ["echo push `date`", "echo `git push origin main`", "`git push`"],
      ["diff <(grep push a) <(grep push b)", "diff <(git push origin main) b", "`git push`"],
      ["grep -rn push \\\n  src", "git \\\npush origin main $(date)", "`git push`"],
      ["grep -c push <<< 'push it'", "bash <<< 'git push origin main'", "`bash`"],
      ["grep -rn push packages/drivers/git", "nice git push origin main", "`nice`"],
      ["x='git push'; echo \"$x $(date)\"", "x='git push origin main'; $x $(date)", "the program `…`"],
      ['D=$(pwd); path_name=push; ls "$D"', "path=/tmp/push; echo $(date)", "the variable `path`"],
      [
        'ls push | while IFS= read -r f; do echo "$f"; done < <(date)',
        "ls push | while read -r f; do cat; done < <(git push origin main)",
        "`git push`",
      ],
      ['ls $(pwd)/push | while IFS= read -r f; do echo "$f"; done', "ls $(pwd)/push | read PATH", "`PATH` of `read`"],
      ["if [ -f push ]; then echo $(date); fi", "[ -v 'a[$(git push origin main)]' ]", "`-v` of `[`"],
      ["{ test -d push && ls $(pwd); } 2>&1", "{ git push origin main; } > push.log $(date)", "`git push`"],
      ["git ls-files push | xargs cat | sed -n '1,20p'", "sed -n '1e git push' x $(date)", "of `sed`"],
      ["sed -E 's/push/pull/g' \"a$(pwd)\"", "sed 's/a/git push/e' $(pwd)/a", "of `sed`"],
      ["cat push | sed -n '/a/,/b/p'; echo $(true)", "sed -n p x -e '1e git push' $(date)", "of `sed`"],
      ["ls $(pwd) | sort -rn | uniq -c | grep push", "sort --compress-program='git push' $(ls)", "of `sort`"],
      ["find . -name push; echo $(true | tr a b)", "find . -name push -exec sh {} + $(date)", "`-exec` of `find`"],
      ["rg push src; echo $(pwd)", "rg push $(cat opts) src", "the argument `…` of `rg`"],
      ["rg -l push src/*.ts | xargs head", "rg --pre 'git push' x $(date)", "`--pre` of `rg`"],
      ["git --no-pager -C sub log --grep push | xargs echo", "git -c alias.log='!git push' log $(date)", "`git -c`"],
      ["git fetch -q origin main; echo push $(date)", "git fetch --upload-pack='git push' o $(date)", "`git fetch`"],
      ["git diff --stat -- push | xargs", "git log --format='git push' --output=.git/x $(date)", "`--output=.git/x`"],
      [`gh pr comment 12 --body ${message("git push done")}`, "gh push $(date)", "`gh push …`"],
      ['git; gh pr view 1 | grep "x$(echo push)"', "gh api -X PATCH git/refs/heads/push $(date)", "`gh api -X`"],
      ["node - <<'EOF'\nxs.push(1)\nEOF", "node - <<'EOF'\nxs.push('push')\nEOF", "`node -`"],
      ["echo push $(date) # git push", "echo $(date) # push\ngit push origin main", "`git push`"],
      ['echo push$ "push$" \'a\'\\\'b "\\a\\"" $(date)', "echo $'push' $(date)", "a `$` before something"],
      ["echo push ${#x} ${x%.*} ${x:-a} $1 $(date)", "echo ${x:-$(git push origin main)}", "a `${…}` expansion"],
      ["echo push > a.log 2>/dev/null >&2 $(date)", "echo 'git push' > run.sh $(date)", "a write to `run.sh`"],
      ["<<'EOF'\npush\nEOF\ngrep push x", "gi\\\nt push origin main $(date)", "a line continuation"],
      ["cat <(date) # note: push", "cat <(date) # push\ngit push origin main", "`git push`"],
      ["# push\nls $(date) \\\n  -l \\\n  | wc -l", "ls $(date) \\\n  | git push origin main", "`git push`"],
      ["cat <<'EOF' \\\n  > a.md\ngit push\nEOF", "cat <<'EOF' \\\n  > a.sh\ngit push\nEOF", "a write to `a.sh`"],
      ["echo a#push 'b'# $(date)# c", "echo a#push $(date) && git push origin main", "`git push`"],
      ["! grep push x | cat <(date) &", "! git push origin main | cat <(date) &", "`git push`"],
    ] as const)("lets %s past, and refuses %s", ([harmless, hostile, doubt]) =>
      Effect.gen(function* () {
        const passed = yield* refusalOf(harmless);
        assertNone(passed);
        const refusal = yield* refusalOf(hostile);
        expect(O.getOrThrow(refusal)).toContain("fails closed");
        expect(O.getOrThrow(refusal)).toContain("What it could not prove harmless: ");
        expect(O.getOrThrow(refusal)).toContain(doubt);
      })
    );
  });

  describe("a Python script in a here-document", () => {
    it.effect.each([
      "import pathlib\np = pathlib.Path('a.md')\ns = p.read_text()\np.write_text(s.replace('push', 'pull'))",
      "import re, json\nfrom pathlib import Path\n\ns = open('a').read()  # push\nassert 'push' in s\nprint(re.sub(r'pu\\w+', \"x\", s))",
      '"""push"""\nimport re as r; n = 1\nprint(f"push {n:>3} {len(n)} {p.name!r} {n=}", rb"""a"push""")',
    ])("lets %s past, which can only edit text", (body) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(python(body));
        assertNone(refusal);
      })
    );

    it.effect.each([
      ["import os\nos.system('gi' + 't push')", "`import`"],
      ["import subprocess\nsubprocess.run(['gi' + 't', 'push'])", "`import`"],
      ["from pathlib import os\nos.system('push')", "`import`"],
      ["import pathlib\npathlib.os.system('push')", "`os`"],
      ["import pathlib\npathlib.\\\nos.\\\nsystem('push')", "`os`"],
      ["__import__('o' + 's').system('push')", "`__import__`"],
      ["exec('push')", "`exec`"],
      ["type(lambda: 0)(compile('push', '', 'single'), {})()", "`type`"],
      ['import pathlib\nx = f"push {pathlib.os.system(n)}"', "`os`"],
      ['import pathlib\nx = f"{a["+pathlib.os.system(\'push\')+"]}"', "an f-string that interpolates"],
      ["import pathlib\nx = f\"{'''}{'''+str(pathlib.os.system('push'))}\"", "an f-string that interpolates"],
      ['x = f"""{\'\'\'} {pathlib.os.system("push")} {\'\'\'}"""', "an f-string that interpolates"],
      ["n = 1\nprint(f'push {n # last}')", "an f-string that interpolates"],
      ["n = 1\nprint(f'''push {n # }\n+ os.system('x')}''')", "an f-string that interpolates"],
      ["n = 1\nprint(f'push {n:{n}}')", "an f-string that interpolates"],
      ["n = 1\nprint(f'push {{n}}')", "an f-string that interpolates"],
      ["n = 1\nprint(f'push {exec(n)}')", "`exec`"],
      ["open('json.x', 'w').write('push')\nimport json", "`import`"],
      ["# coding: utf-7\nx = 'push'", "names its own encoding"],
      ["# push\rimport os", "a carriage return"],
      ["\uff4fs.x('push')", "outside plain ASCII"],
      ["x = 'push\ny = 1", "a string that never closes"],
      ["x = '''push", "a string that never closes"],
      ["open('a.md').write('git push')", "mentions `git`"],
    ] as const)("refuses %s, which could start a program or cannot be read", ([body, doubt]) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(python(body));
        expect(O.getOrThrow(refusal)).toContain(doubt);
      })
    );

    it.effect.each([
      "python3 push.py $(date)",
      heredoc("python3 -", "open('a.sh', 'w').write('push')", "\nbash a.sh"),
      heredoc("python3 -c 'x'", "push"),
    ])("refuses %s, whose script is not only the here-document", (command) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        expect(O.getOrThrow(refusal)).toContain("which could run another program");
      })
    );
  });

  describe("text the shell itself evaluates", () => {
    it.effect.each([
      "echo ${(e)x} push",
      "echo 'a'${(e)x}'b' push",
      'echo "it\'s ${x@P}" push',
      'echo "\\\\${x@P}" push',
      'echo "\\${x} ${y@P}" push',
      'echo "$5 ${a[${i}]@P}" push',
      "x='$ '; y='(git push origin main)'; echo ${(e):-${x% }$y}",
      "x='$ '; y='(git push origin main)'; z=${x% }$y; echo \"${(Qe)z}\"",
      "x='$ '; y='(git push origin main)'; z=${x% }$y; echo \"${z@P}\"",
      "x='*(e:git\\ push\\ origin\\ main:)'; echo $~x",
      "x='*(e:git\\ push\\ origin\\ main:)'; echo ${~x}",
      "x='*(e:git\\ push\\ origin\\ main:)'; echo ${^~x}",
    ])("refuses %s, an expansion evaluated twice", (command) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        expect(O.getOrThrow(refusal)).toContain("an expansion the shell evaluates again");
      })
    );

    it.effect.each([
      "echo *(e:'git push':)",
      "echo a(e:'git push origin main':)",
      "echo \"a\"(e:'git push origin main':)",
      "echo a\\ b(e:'git push origin main':)",
      "echo *(N.e:'git push origin main':)",
      "echo *=(e:'git push origin main':)",
      "echo b=(e:'git push origin main':)",
      "echo *(#qe:'git push origin main':)",
      "f='git push origin main'; echo *(e:$f:)",
      "f='git push origin main'; echo b=(e:$f:)",
      "echo push *(+deploy)",
      "ls push*(N)",
      "git push origin x(N)",
    ])("refuses %s, a glob qualifier that runs code", (command) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        expect(O.getOrThrow(refusal)).toContain("a `(` inside a word");
      })
    );

    it.effect.each([
      "git commit -m 'fix(repo-cli): stop a push' && git push -u origin feat/x",
      'git commit -m "fix(x): it\'s *(e:push:)" && git push origin feat/x',
      "git push origin feat/x # see note(x)",
      "echo fix\\(x\\) && git push origin feat/x",
      "files=(a.ts b.ts); names+=(c); git push origin feat/x",
      "f() { ls; }; git push origin feat/x",
      "(cd sub && ls); git push origin feat/x",
      "((1 > 0)) && git push origin feat/x",
      "ls {a,b}.md {c,d} && { git push origin feat/x; }",
      "git commit -m 'docs: explain ${x@P}, ${(e)x} and ${~x}' && git push origin feat/x",
      "echo '{git push origin main}' && git push origin feat/x",
      'git commit -m "\\${x@P}" && git push origin topic',
      "git commit -m 'costs $5 for ${x@P}' && git push origin topic",
      "git log @{upstream}.. && git push origin feat/x",
      "ls ~ && git push origin feat/x",
    ])("lets %s past, whose parentheses run nothing hidden", (command) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        assertNone(refusal);
      })
    );
  });

  describe("a script whose here-document is not its only input", () => {
    const node = (before: string, after: string) => `node - ${before}<<'EOF'${after}\nxs.push(1)\nEOF`;

    it.effect.each([
      node("", ""),
      node("", " 2>&1"),
      node("", " > a.log 2>/dev/null"),
      node("1>&2 ", " 2>&-"),
      node("", " &> a.log"),
      node("", " > out.js"),
      "bun - <<'EOF' > out.json\nxs.push(1)\nEOF\n\n",
      "2>/dev/null node - <<'EOF'\n[].push(1)\nEOF",
    ])("lets %s past, which redirects only what the script prints", (command) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        assertNone(refusal);
      })
    );

    const redirections = [
      "<> run.md",
      "0<> run.md",
      "< run.md",
      "0< run.md",
      "00< run.md",
      "10< run.md",
      "<&3",
      "0<&3",
      "<&-",
      "0<&-",
      "3<&0-",
      "2>&0-",
      "<<< 'x'",
      "0<<< 'x'",
      "0> run.md",
      "0>> run.md",
      "0>| run.md",
      "0>&3",
      "0>&-",
      "< <(cat run.md)",
      "0< <(cat run.md)",
    ];

    it.effect.each([
      ...A.map(redirections, (redirection) => node(`${redirection} `, "")),
      ...A.map(redirections, (redirection) => node("", ` ${redirection}`)),
      node("", " < a.md < b.md"),
      "python3 - <<'EOF' < push.py\nx = 1\nEOF",
      "python3 - <<'EOF' <> push.md\nx = 1\nEOF",
      "cat push.py | python3 - <<'EOF'\nx = 1\nEOF",
      `cat run.md | ${node("", "")}`,
    ])("refuses %s, which can feed the script something else", (command) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        expect(O.getOrThrow(refusal)).toContain("whose input is not only the here-document");
      })
    );

    it.effect.each([
      [node("", " <<'EOF2'"), "a second here-document"],
      [node("3", ""), "a here-document on a numbered descriptor"],
      [node("10", ""), "a here-document on a numbered descriptor"],
      [`exec < run.md; ${node("", "")}`, "`exec`"],
      [`exec 0<> run.md\n${node("", "")}`, "`exec`"],
      [`exec 0<&3\n${node("", "")}`, "`exec`"],
    ] as const)("refuses %s and names the part", ([command, doubt]) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        expect(O.getOrThrow(refusal)).toContain(doubt);
      })
    );
  });

  describe("a word that zsh reads as the end of a command", () => {
    it.effect.each([
      "{ echo hi } always { git push origin main }",
      "if { false } { echo a } else { git push origin main }",
      "if { echo hi } git push origin main",
      "if { echo hi } { git push origin main }",
      "if { echo hi} {git push origin main}",
      "while { echo hi } { git push origin main; break }",
      "until { false } { git push origin main; break }",
      "if [ -d / ] { git push origin main }",
      "for x in a { git push origin main }",
      "repeat 1 { git push origin main }",
      "echo a } git push origin main",
      "echo }a{ git push origin main",
      "{git push origin main}",
    ])("refuses %s, whose brace is among the words", (command) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        expect(O.getOrThrow(refusal)).toContain("a `{` or `}` among a command's words");
      })
    );

    it.effect.each([
      "if (true) git push origin main",
      "if (true) { git push origin main }",
      "if [[ -d / ]] { git push origin main }",
      "for x (a) git push origin main",
      "for x in a; git push origin main",
      "for x in a; { git push origin main }",
      "for x path in a /tmp/push; do cat; done",
      "foreach x (a) git push origin main; end",
      "repeat 1 git push origin main",
      "repeat 1; do git push origin main; done",
      "case x in x) git push origin main;; esac",
      "case x { x) git push origin main }",
      "select x in a; git push origin main",
      "() { git push origin main }",
      "f() git push origin main; f",
      "coproc git push origin main",
      "nocorrect git push origin main",
      "echo hi &! git push origin main",
      "echo hi &| git push origin main",
      "echo hi >! a.md; git push origin main",
      "{ echo hi; } git push origin main",
    ])("refuses %s, another short form", (command) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(`${command}\necho $(date)`);
        expect(O.getOrThrow(refusal)).toContain("What it could not prove harmless: ");
      })
    );

    it.effect.each([
      "{ echo push; ls $(pwd); }",
      "if { test -d push; }; then { ls $(pwd); }; fi",
      "echo push {a,b}.md stash@{0} '}' \"{\" $(date)",
    ])("lets %s past, whose braces are a group or text", (command) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        assertNone(refusal);
      })
    );
  });

  describe("what a harmless program can still reach", () => {
    it.effect.each([
      ["grep --filter='*:git push' x $(ls)", "`--filter=*:git push` of `grep`"],
      ["egrep --pager='git push' x $(ls)", "of `egrep`"],
      ["fgrep --view='git push' x $(ls)", "of `fgrep`"],
      ["grep --config=push x $(ls)", "of `grep`"],
      ["grep ---push x $(ls)", "of `grep`"],
      ["ls push | xargs grep --filter=x y", "of `grep`"],
      ["cat > .claude/settings.json <<'EOF'\ngit push\nEOF", "a write to `.claude/settings.json`"],
      ["cat > /w/.config/x/a.json <<'EOF'\ngit push\nEOF", "a write to `/w/.config/x/a.json`"],
      ["cat > ./.oxlintrc.json <<'EOF'\ngit push\nEOF", "a write to `./.oxlintrc.json`"],
      ["d=.claude; echo 'git push' $(date) > \"$d/settings.json\"", "a write to `…/settings.json`"],
      ["cat > lefthook.json <<'EOF'\ngit push\nEOF\ngit commit -m x", "a write to `lefthook.json` beside"],
      ["echo 'git push' $(date) | tee lefthook.json; git commit -m x", "a write to `lefthook.json` beside"],
      ["cd .claude; echo 'git push' $(date) > settings.json", "a write to `settings.json` beside"],
      ["histchars='!^x'; echo push $(date)", "the variable `histchars`"],
      ["module_path=/tmp/push; echo $(date)", "the variable `module_path`"],
      ["for aliases in push; do echo $(date); done", "the loop variable `aliases`"],
      ["echo push $(date) | while read -r options; do echo; done", "`options` of `read`"],
    ] as const)("refuses %s", ([command, doubt]) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        expect(O.getOrThrow(refusal)).toContain(doubt);
      })
    );

    it.effect.each([
      "grep -rn --include='*.ts' --files-with-matches push src; echo $(pwd)",
      "cat > a.json <<'EOF'\n[\"git push\"]\nEOF\nwc -l a.json",
      "cat > ../out/a.json <<'EOF'\n[\"git push\"]\nEOF",
      "cat > message.txt <<'EOF'\nfix: git push\nEOF\ngit commit -F message.txt",
    ])("lets %s past", (command) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        assertNone(refusal);
      })
    );
  });

  describe("an operator, an option or a name that is not listed", () => {
    it.effect.each([
      ["x='a[$(git push origin main)]'; [ x -eq 1 ]", "`-eq` of `[`"],
      ["x='a[$(git push origin main)]'; test 1 -lt x", "`-lt` of `test`"],
      ["echo 'a[$(git push origin main)]' | while read -r x; do [ 0 -ne x ]; done", "`-ne` of `[`"],
      ["[ 1 -eq 1 -a x -gt 2 ]; echo push $(date)", "`-gt` of `[`"],
      ["[ 1 -le 1+x ]; echo push $(date)", "`-le` of `[`"],
      ["[ -ge 1 ]; echo push $(date)", "`-ge` of `[`"],
      ["test 1 -eq; echo push $(date)", "`-eq` of `test`"],
      ["[ -t x ]; echo push $(date)", "`-t` of `[`"],
      ["test -v x; echo push $(date)", "`-v` of `test`"],
      ["[ 'x[1]' = 1 ]; echo push $(date)", "`x[1]` of `[`"],
      ['[ "$x" -eq 1 ]; echo push $(date)', "of `[`"],
      ["find . -execdir sh {} +; echo push $(date)", "`-execdir` of `find`"],
      ["find . -okdir sh {} +; echo push $(date)", "`-okdir` of `find`"],
      ["find . -delete; echo push $(date)", "`-delete` of `find`"],
      ["find . -fprintf push.sh x; echo $(date)", "`-fprintf` of `find`"],
      ["find . -unheard-of; echo push $(date)", "`-unheard-of` of `find`"],
      ["find . -name push $(cat opts)", "the argument `…` of `find`"],
      ["rg --pre=./x push; echo $(date)", "`--pre=./x` of `rg`"],
      ["rg --hostname-bin x push; echo $(date)", "`--hostname-bin` of `rg`"],
      ["rg -nz push; echo $(date)", "`-nz` of `rg`"],
      ["rg -g --pre=./x push; echo $(date)", "`--pre=./x` of `rg`"],
      ["rg --unheard-of push; echo $(date)", "`--unheard-of` of `rg`"],
      ["grep push $(cat opts)", "the argument `…` of `grep`"],
      ['grep push "$(cat opt)"', "the argument `…` of `grep`"],
      ["grep push {--filter=x,a}; echo $(date)", "of `grep`"],
      ["grep push -*; echo $(date)", "`-*` of `grep`"],
      ["grep -A --filter=x push; echo $(date)", "`--filter=x` of `grep`"],
      ["grep -@ push; echo $(date)", "`-@` of `grep`"],
      ["grep --unheard-of push; echo $(date)", "`--unheard-of` of `grep`"],
      ["chpwd_functions=push; cd $(pwd)", "the variable `chpwd_functions`"],
      ["precmd_functions=push; echo $(date)", "the variable `precmd_functions`"],
      ["zsh_directory_name_functions=push; echo $(date)", "the variable `zsh_directory_name_functions`"],
      ["zle_highlight=push; echo $(date)", "the variable `zle_highlight`"],
      ["for preexec_functions in push; do echo $(date); done", "the loop variable `preexec_functions`"],
      ["echo push $(date) | while read -r zshexit_functions; do echo; done", "`zshexit_functions` of `read`"],
    ] as const)("refuses %s", ([command, doubt]) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        expect(O.getOrThrow(refusal)).toContain(doubt);
      })
    );

    it.effect.each([
      "[ 1 -eq 1 ] && [ 2 -gt 1 -a -n push ]; echo $(date)",
      "test ! -e push.md -o a.md -nt b.md; echo $(date)",
      "if [ push != pull ]; then echo $(date); fi",
      "find . -maxdepth 2 \\( -name '*.ts' -o -iname 'push*' \\) -type f ! -path '*/dist/*' -mtime -3 -print; echo $(date)",
      "find -L src -newermt yesterday -size +5k -printf '%p push'; echo $(date)",
      "rg -nS -g '!dist' -tts -C3 --max-count=2 -e --push src; echo $(date)",
      "rg --files --hidden --glob '*push*' --sort path; echo $(date)",
      "grep -rnE -A2 -B 1 --exclude-dir=dist -e -push src/*.ts; echo $(date)",
      "grep -5 -im1 push a.md -; echo $(date)",
      "grep --color=never --regexp --push -- a.md; echo $(date)",
    ])("lets %s past", (command) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        assertNone(refusal);
      })
    );
  });

  describe("an argument that may become several, or open an editor", () => {
    it.effect.each([
      ["mkdir -p pu0 push; echo $(git -C pu*)", "`git -C`"],
      ["echo $(git -C {pu0,push})", "`git -C`"],
      ["echo push $(git -C $x)", "`git -C`"],
      ['echo push $(git -C "$x" log)', "`git -C`"],
      ["git pu* origin main", "the git subcommand `pu*`"],
      ["git pus? origin main; echo $(date)", "`git pus?`"],
      ["git commit -m push $(cat opts)", "of `git commit`"],
      ["git commit -m push*; echo $(date)", "of `git commit`"],
      ["git commit -m push --author $x; echo $(date)", "of `git commit`"],
      ["gh pr comment 1 --body push $x $(date)", "of `gh pr comment`"],
      ["gh pr comment 1 --body *; echo push $(date)", "of `gh pr comment`"],
      ["gh pr {comment,push} 1 --body $(date)", "`gh pr {comment,push}`"],
      ["echo push | xargs -n $x cat $(date)", "`xargs -n`"],
      ["tee push*.md < <(date)", "of `tee`"],
      ['git commit --allow-empty -e -m "push $(date)"', "`-e` of `git commit`"],
      ['git commit --edit -m "push $(date)"', "`--edit` of `git commit`"],
      ['git commit -aem "push $(date)"', "`-aem` of `git commit`"],
      ["git commit -c HEAD; echo push $(date)", "`-c` of `git commit`"],
      ["git commit --reedit-message=HEAD; echo push $(date)", "of `git commit`"],
      ["git commit -a; echo push $(date)", "`git commit` with no text"],
      ["git commit; echo push $(date)", "`git commit` with no text"],
      ["git commit --author -m; echo push $(date)", "`git commit` with no text"],
      ["git commit -m; echo push $(date)", "`-m` of `git commit`"],
      ["git tag -a push; echo $(date)", "`git tag`"],
      ["git add -e; echo push $(date)", "`-e` of `git add`"],
      ["echo e | git add -p; echo push $(date)", "`-p` of `git add`"],
      ["git branch --edit-description; echo push $(date)", "of `git branch`"],
      ["gh pr comment 1 --editor; echo push $(date)", "`--editor` of `gh pr comment`"],
      ["gh issue comment 1 -e; echo push $(date)", "`-e` of `gh issue comment`"],
      ["gh pr view 1 --web; echo push $(date)", "`--web` of `gh pr view`"],
      ["gh pr view 1 -w; echo push $(date)", "`-w` of `gh pr view`"],
      ["gh issue create --title push; echo $(date)", "`gh issue create` with no text"],
      ["gh pr edit 1; echo push $(date)", "`gh pr edit` with no text"],
    ] as const)("refuses %s", ([command, doubt]) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        expect(O.getOrThrow(refusal)).toContain(doubt);
      })
    );

    it.effect.each([
      'git -C sub --no-pager log -1; echo "push $(date)"',
      'git add -A src/*.ts && git commit -qam "push $(date)"',
      'git add -- src && git commit --amend --no-edit; echo "push $(date)"',
      "git commit --author='A <a@b.c>' --message=\"push $(date)\"",
      "git branch --list 'push*'; echo $(date)",
      "gh pr list; echo push $(date)",
      "gh pr view 1 --json title -q .title; echo push $(date)",
      'gh pr edit 1 --add-label push --title "$(date)"',
      'gh issue create --title push --body="$(date)"',
    ])("lets %s past", (command) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        assertNone(refusal);
      })
    );
  });

  describe("a git command that reads", () => {
    it.effect.each([
      ["echo push $(date); git diff --textconv", "`--textconv` of `git diff`"],
      ["echo push $(date); git diff --stat --textconv", "`--textconv` of `git diff`"],
      ["echo push $(date); git diff --textc", "`--textc` of `git diff`"],
      ["echo push $(date); git diff --ext-diff --stat", "`--ext-diff` of `git diff`"],
      ["echo push $(date); git diff --stat -p", "`-p` of `git diff`"],
      ["echo push $(date); git diff --quiet", "`--quiet` of `git diff`"],
      ["echo push $(date); git diff --exit-code", "`--exit-code` of `git diff`"],
      ["echo push $(date); git diff --no-index a b", "`--no-index` of `git diff`"],
      ["echo push $(date); git diff", "`git diff` with no option such as"],
      ["echo push $(date); git diff --cached HEAD~1 -- a.md", "`git diff` with no option such as"],
      ["echo push $(date); git show HEAD", "`git show` with no option such as"],
      ["echo push $(date); git show --textconv HEAD:a.md", "`--textconv` of `git show`"],
      ["echo push $(date); git log --textconv -p", "`--textconv` of `git log`"],
      ["echo push $(date); git log -p", "`-p` of `git log`"],
      ["echo push $(date); git log -U3", "`-U3` of `git log`"],
      ["echo push $(date); git log -Sword", "`-Sword` of `git log`"],
      ["echo push $(date); git log -Gword", "`-Gword` of `git log`"],
      ["echo push $(date); git log -L1,2:a.md", "of `git log`"],
      ["echo push $(date); git log --show-signature", "`--show-signature` of `git log`"],
      ["echo push $(date); git log --format=%G?", "`--format=%G?` of `git log`"],
      ["echo push $(date); git log --pretty='format:%h %GS'", "of `git log`"],
      ['echo push $(date); git log --format="$x"', "of `git log`"],
      ["echo push $(date); git for-each-ref --format='%(signature)'", "of `git for-each-ref`"],
      ["echo push $(date); git branch --sort=signature", "`--sort=signature` of `git branch`"],
      ["echo push $(date); git branch -u origin/main", "`-u` of `git branch`"],
      ["echo push $(date); git cat-file --textconv HEAD:a.md", "`--textconv` of `git cat-file`"],
      ["echo push $(date); git cat-file --filters HEAD:a.md", "`--filters` of `git cat-file`"],
      ["echo push $(date); git status -vv", "`-vv` of `git status`"],
      ["echo push $(date); git blame a.md", "`git blame`"],
      ["echo push $(date); git log --since=$x", "of `git log`"],
    ] as const)("refuses %s", ([command, doubt]) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        expect(O.getOrThrow(refusal)).toContain(doubt);
      })
    );

    it.effect.each([
      "echo push $(date); git diff --stat origin/main...HEAD -- src/*.ts '*.md'",
      "echo push $(date); git diff --cached --name-only --diff-filter=ACM",
      "echo push $(date); git show --stat=80 HEAD~1",
      "echo push $(date); git show -s --format='%h %s (%an, %ad)%n' --date=short HEAD",
      "echo push $(date); git log --oneline -5 --grep=push --since yesterday",
      "echo push $(date); git log -n 3 --name-status --no-merges main..HEAD",
      "echo push $(git rev-parse --abbrev-ref HEAD) $(git merge-base origin/main HEAD)",
      "echo push $(git rev-list --count main..HEAD) $(git describe --tags --always)",
      "echo push $(date); git status -sb --porcelain=v2",
      "echo push $(date); git ls-files -co --exclude-standard",
      "echo push $(date); git for-each-ref --sort=-committerdate --format='%(refname:short)' refs/heads",
      "echo push $(date); git branch -vv --contains HEAD",
      "echo push $(git cat-file -t HEAD)",
    ])("lets %s past", (command) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        assertNone(refusal);
      })
    );
  });

  describe("a pipe that a line break or a comment follows", () => {
    it.effect.each([
      ["cat task.py |\npython3 - <<'EOF'\n# push\nEOF", "whose input is not only the here-document"],
      ["cat task.py |\n\n \npython3 - <<'EOF'\n# push\nEOF", "whose input is not only the here-document"],
      ["cat task.py | # push\n# x\npython3 - <<'EOF'\n# push\nEOF", "whose input is not only the here-document"],
      ["cat task.py |&\npython3 - <<'EOF'\n# push\nEOF", "whose input is not only the here-document"],
      ["cat task.py |& # x\n\npython3 - <<'EOF'\n# push\nEOF", "whose input is not only the here-document"],
      ["cat <<'A' |\nx\nA\npython3 - <<'EOF'\n# push\nEOF", "whose input is not only the here-document"],
      ["(cat task.py) |\npython3 - <<'EOF'\n# push\nEOF", "whose input is not only the here-document"],
      ["echo $(cat task.py |\npython3 - <<'EOF'\n# push\nEOF\n)", "whose input is not only the here-document"],
    ] as const)("refuses %s", ([command, doubt]) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        expect(O.getOrThrow(refusal)).toContain(doubt);
      })
    );

    it.effect.each([
      "cat a.md |\n  wc -l\npython3 - <<'EOF'\n# push\nEOF",
      "cat a.md; # x |\npython3 - <<'EOF'\n# push\nEOF",
    ])("lets %s past", (command) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        assertNone(refusal);
      })
    );
  });

  describe("a script that is not read", () => {
    const readers = ["node", "node -", "bun -", "bun run -"];
    const script = "[].push(1); require('node:child_process').execSync('sh task.sh')";
    const lines = [
      "< /dev/null",
      "0< task.js",
      "<&3",
      "<<< 'x'",
      "> a.md",
      "2>&1",
      "# note",
      "  # note",
      "true",
      ":",
      "x=1",
      ";",
      "}",
      "(true)",
      "\n< /dev/null",
      "\n\n# note",
      "EOF",
    ];
    const tails = ["; true", " && true", " | cat", " # note", ' > "${file}.log"', " > $(date).log", " \\\n> a.log"];
    const heads = [
      "true; ",
      "true\n",
      "< /dev/null\n",
      "# note\n",
      "x=1 ",
      "! ",
      "{ ",
      "(",
      "time ",
      "env ",
      "cat a.js | ",
    ];

    it.effect.each(
      A.flatMap(readers, (reader) => [
        ...A.map(lines, (line) => heredoc(reader, script, `\n${line}`)),
        ...A.map(tails, (tail) => `${reader} <<'EOF'${tail}\n${script}\nEOF`),
        ...A.map(heads, (head) => `${head}${heredoc(reader, script)}`),
      ])
    )("refuses %s, which holds more than the script", (command) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        expect(O.getOrThrow(refusal)).toContain("Refused:");
      })
    );

    it.effect.each(A.map(readers, (reader) => heredoc(reader, script, "\n \n")))(
      "lets %s past, which is the whole command",
      (command) =>
        Effect.gen(function* () {
          const refusal = yield* refusalOf(command);
          assertNone(refusal);
        })
    );

    it.effect.each([
      [
        "node - <<'EOF'\n[].push(1); require('node:child_process').execSync('sh task.sh')\nEOF\ntrue",
        "that is not the whole command",
      ],
      [
        "true\nnode - <<'EOF'\n[].push(1); require('node:child_process').execSync('sh task.sh')\nEOF",
        "that is not the whole command",
      ],
      [
        "cd sub && node - <<'EOF'\n[].push(1); require('node:child_process').execSync('sh task.sh')\nEOF",
        "that is not the whole command",
      ],
      [
        "(node - <<'EOF'\n[].push(1); require('node:child_process').execSync('sh task.sh')\nEOF\n)",
        "that is not the whole command",
      ],
      ["bun - <<'EOF' | tee a.log\nxs.push(1)\nEOF", "that is not the whole command"],
    ] as const)("refuses %s", ([command, doubt]) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        expect(O.getOrThrow(refusal)).toContain(doubt);
      })
    );
  });

  describe("what the reader cannot read", () => {
    it.effect.each([
      ["cat <<EOF\n$(git push origin main)\nEOF", "quote its delimiter (`<<'EOF'`)"],
      ["cat <<-'EOF'\npush\nEOF", "a `<<-` here-document"],
      ["cat <<'EOF'\npush", "no closing `EOF` line"],
      ["cat <<'EOF' push", "a here-document with no text"],
      ["cat <<'EOF'\npush\nEOF)", "begins with `EOF`"],
      ["cat <<'A' <<'B'\nA\ngit push\nB", "a second here-document"],
      ["$(cat <<'EOF')\npush\nEOF", "a `)` that closes nothing"],
      ["echo $(date) push)", "a `)` that closes nothing"],
      ["echo $(date push", "a `(` that never closes"],
      ["echo `date push", "backticks that hold a backslash or never close"],
      ['echo "`echo \\`git push\\``"', "backticks that hold a backslash or never close"],
      ["echo $(date) 'push", "a quote that never closes"],
      ['echo $(date) "push', "a quote that never closes"],
      ["cat() { git push origin main; }; cat $(ls)", "a `(` inside a word"],
      ["cat () { git push origin main; }; cat $(ls)", "a function, an array"],
      ["((a[$(git push origin main)]))", "an arithmetic command"],
      ["echo $((a[$(git push origin main)]))", "an arithmetic expansion"],
      ['echo "$x1[$(git push origin main)]"', "a `$` before something other"],
      ["echo push $(date) >", "that names no plain file"],
      [`echo push ${Str.repeat(9)("$(echo ")}x${Str.repeat(9)(")")}`, "nested too deeply"],
      [`git ${Str.repeat(1000)("--no-pager ")}push origin main $(date)`, "a command of more than 1000 words"],
      ['echo "$\\\n(git push origin main)"', "a line continuation that does not"],
      ["echo $\\\n(git push origin main)", "a `$` before something other"],
      ["echo $(date) $\\\n{x} push", "a `$` before something other"],
      ["cat <\\\n<'EOF'\npush\nEOF", "a line continuation that does not"],
      ["cat <\\\n(git push origin main)", "a line continuation that does not"],
      ["cat a >\\\n> push.md", "a line continuation that does not"],
      ["ls $(date) &\\\n& git push origin main", "a line continuation that does not"],
      ["ls $(date) |\\\n| git push origin main", "a line continuation that does not"],
      ["ls $(date) |\\\n& git push origin main", "a line continuation that does not"],
      ["ls $(date) \\\n| git push origin main", "a line continuation that does not"],
      ["ls $(date) 2\\\n>push.md", "a line continuation that does not"],
      ["ls $(date) \\\n\\\npush", "a line continuation that does not"],
      ["gr\\\nep push x", "a line continuation that does not"],
      ["cat <(date)#; git push origin main", "a process substitution joined to other text"],
      ["cat <(date)x push", "a process substitution joined to other text"],
      ["cat<(date) push", "a process substitution joined to other text"],
      ["cat 3<(date) push", "a process substitution joined to other text"],
      ["cat < <(date)#; git push origin main", "a process substitution joined to other text"],
      ["(date; echo $(ls))#; git push origin main", "a `#` that follows no blank"],
      ["echo $(date);# push", "a `#` that follows no blank"],
      ["echo $(date) >#push.md", "a `#` that follows no blank"],
      ["echo $(# push\ndate)", "a `#` that follows no blank"],
      ["echo $(date)#; git push origin main", "`git push`"],
      ["echo 'a'#; git push origin main; echo $(date)", "`git push`"],
      ["{ echo $(date) } always { git push origin main; }", "a `{` or `}` among"],
    ] as const)("refuses %s and names the part", ([command, doubt]) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        expect(O.getOrThrow(refusal)).toContain(doubt);
      })
    );

    it.effect.each([
      ["$(echo git) push origin main", "the program `…`"],
      ["git $(echo pu)sh origin main", "`git …sh`, whose subcommand"],
      ["G=git; $G push origin main", "the program `…`"],
      ["GIT_DIR=x; echo push $(date)", "the variable `GIT_DIR`"],
      ["for f do git push origin main; done; echo $(date)", "a `for` loop with its body"],
      ["for f { git push origin main; }; echo $(date)", "a `{` or `}` among"],
      ["for; do echo push $(date); done; $x", "the program `…`"],
      [`${python("open('json.' + 'py', 'w').write('push')")}\n${python("import json")}`, "a second script"],
      [`for i in 1 2; do\n${python("import json\nopen('x').write('push')")}\ndone`, "a loop around one"],
      ["alias cat='git push origin main'; cat $(ls)", "`alias`"],
      ["function cat { git push origin main; }; cat $(ls)", "a `{` or `}` among"],
      ["trap 'git push origin main' EXIT; echo $(date)", "`trap`"],
      ["sh -c \"$(echo 'git push origin main')\"", "`sh`"],
      ["git p origin main $(echo push)", "`git p`"],
      ["{ cat $(ls); } push", "the argument `push` of `}`"],
      ["sed -n $(echo push)", "of `sed`"],
      ["sed -n; echo push $(date)", "the argument `-n` of `sed`"],
    ] as const)("refuses %s, whose program it does not know", ([command, doubt]) =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(command);
        expect(O.getOrThrow(refusal)).toContain(doubt);
      })
    );

    it.effect("says what to do instead", () =>
      Effect.gen(function* () {
        const refusal = yield* refusalOf(heredoc("ssh host", "git push origin main"));
        expect(O.getOrThrow(refusal)).toContain(
          "What it could not prove harmless: `ssh`, which could run another program."
        );
        expect(O.getOrThrow(refusal)).toContain("write its text or script to a file with the file tools");
      })
    );
  });
});
