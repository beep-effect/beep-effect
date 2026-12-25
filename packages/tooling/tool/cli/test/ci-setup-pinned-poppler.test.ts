import { findRepoRoot } from "@beep/repo-utils/Root";
import { it } from "@beep/test-runner";
import { currentHostPlatform } from "@beep/utils/HostProcess";
import { NodeServices } from "@effect/platform-node";
import { assert } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as P from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { parseWorkflowYaml, yamlAt } from "./support/WorkflowYaml.ts";

const PINNED_STEP = "Install native PDF text extraction (pinned)";
const APT_STEP = "Install native PDF text extraction (apt)";
const REGIONAL_MIRROR = "http://azure.archive.ubuntu.com/ubuntu/";
const SNAPSHOT = "https://snapshot.ubuntu.com/ubuntu/";
const LIBRARY = "libpoppler134_1.2.3_amd64.deb";
const TOOLS = "poppler-utils_1.2.3_amd64.deb";
const PINNED_BODY = "pinned";
const PINNED_BODY_SHA256 = "3fab5c181bd28a09b64397df76ae2bfaf1eac182979b5fdb7a342858004f36af";

const ActionStep = S.Struct({
  name: S.optionalKey(S.String),
  if: S.optionalKey(S.String),
  run: S.optionalKey(S.String),
  with: S.optionalKey(S.Record(S.String, S.String)),
});
const decodeActionSteps = S.decodeUnknownEffect(S.Array(ActionStep));
const decodeSeconds = S.decodeUnknownEffect(
  S.Struct({
    budget: S.FiniteFromString,
    grace: S.FiniteFromString,
    install: S.FiniteFromString,
    pause: S.FiniteFromString,
    update: S.FiniteFromString,
  })
);
const SECONDS_THE_RETRY_NEEDS = 60;
const SECONDS_AROUND_THE_COMMANDS = 5;
const KILL_GRACE = /--kill-after=(\d+)s/;

type RunnerCase = {
  readonly aptManaged: string;
  readonly imageOs: string;
  readonly regionalBody: string;
  readonly snapshotBody: string;
  readonly unpackStatus: string;
  readonly pdftotextStatus: string;
};
const HEALTHY: RunnerCase = {
  aptManaged: "",
  imageOs: "ubuntu24",
  regionalBody: PINNED_BODY,
  snapshotBody: PINNED_BODY,
  unpackStatus: "0",
  pdftotextStatus: "0",
};

it.layer(NodeServices.layer, { timeout: "30 seconds" })("setup-monorepo-ci pinned poppler", (it) => {
  const readSteps = Effect.fnUntraced(function* () {
    const fs = yield* FileSystem.FileSystem;
    const repoRoot = yield* findRepoRoot();
    const text = yield* fs.readFileString(`${repoRoot}/.github/actions/setup-monorepo-ci/action.yml`);
    return yield* decodeActionSteps(yamlAt(parseWorkflowYaml(text), ["runs", "steps"]));
  });
  const readStep = Effect.fnUntraced(function* (name: string) {
    const steps = yield* readSteps();
    return yield* Effect.fromOption(A.findFirst(steps, (step) => step.name === name));
  });

  const runPinnedStep = Effect.fnUntraced(function* (runner: RunnerCase) {
    const fs = yield* FileSystem.FileSystem;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const step = yield* readStep(PINNED_STEP);
    const work = yield* fs.makeTempDirectoryScoped();
    const stubs = `${work}/bin`;
    yield* fs.makeDirectory(stubs);
    yield* fs.writeFileString(`${work}/log`, "");
    yield* fs.writeFileString(`${work}/output`, "");
    const stub = (name: string, body: string) =>
      Effect.andThen(fs.writeFileString(`${stubs}/${name}`, `#!/usr/bin/bash\n${body}\n`), () =>
        fs.chmod(`${stubs}/${name}`, 0o755)
      );
    yield* stub("sudo", '[[ "$1" == "-n" ]] && shift\nexec "$@"');
    yield* stub("apt-get", 'echo "apt-get $*" >> "$STUB_LOG"');
    yield* stub("dpkg-deb", 'echo "dpkg-deb $*" >> "$STUB_LOG"\nexit "$STUB_UNPACK_STATUS"');
    yield* stub(
      "dpkg-query",
      '[[ "$2" == "$STUB_APT_MANAGED" ]] || exit 1\nprintf "Package: %s\\nStatus: install ok installed\\n" "$2"'
    );
    yield* stub("ldconfig", 'echo "ldconfig" >> "$STUB_LOG"');
    yield* stub("pdftotext", 'echo "pdftotext $*" >> "$STUB_LOG"\nexit "$STUB_PDFTOTEXT_STATUS"');
    yield* stub(
      "curl",
      A.join(
        [
          'url="${!#}"',
          'echo "curl $url" >> "$STUB_LOG"',
          'while [[ "$1" != --output ]]; do shift; done',
          `body="$STUB_REGIONAL_BODY"; [[ "$url" == ${SNAPSHOT}* ]] && body="$STUB_SNAPSHOT_BODY"`,
          '[[ -n "$body" ]] || exit 22',
          'printf "%s" "$body" > "$2"',
        ],
        "\n"
      )
    );
    const child = yield* spawner.spawn(
      ChildProcess.make("/usr/bin/bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", step.run ?? "exit 99"], {
        cwd: work,
        env: {
          PATH: `${stubs}:/usr/bin:/bin`,
          GITHUB_OUTPUT: `${work}/output`,
          ImageOS: runner.imageOs,
          LIBPOPPLER_SHA256: PINNED_BODY_SHA256,
          POPPLER_UTILS_SHA256: PINNED_BODY_SHA256,
          POPPLER_VERSION: "1.2.3",
          RUNNER_ARCH: "X64",
          RUNNER_TEMP: work,
          STUB_APT_MANAGED: runner.aptManaged,
          STUB_LOG: `${work}/log`,
          STUB_PDFTOTEXT_STATUS: runner.pdftotextStatus,
          STUB_REGIONAL_BODY: runner.regionalBody,
          STUB_SNAPSHOT_BODY: runner.snapshotBody,
          STUB_UNPACK_STATUS: runner.unpackStatus,
        },
        extendEnv: false,
        stdout: "pipe",
        stderr: "pipe",
      })
    );
    const [status, stdout] = yield* Effect.all(
      [child.exitCode, child.stdout.pipe(Stream.decodeText(), Stream.mkString)],
      { concurrency: "unbounded" }
    );
    const output = yield* fs.readFileString(`${work}/output`);
    const logText = yield* fs.readFileString(`${work}/log`);
    const log = A.filter(Str.split(logText, "\n"), Str.isNonEmpty);
    return {
      status: Number(status),
      stdout,
      output: Str.trim(output),
      downloads: A.filter(log, Str.startsWith("curl ")),
      installs: A.map(A.filter(log, P.not(Str.startsWith("curl "))), Str.replaceAll(`${work}/`, "")),
    };
  });

  it.effect.skipIf(currentHostPlatform !== "linux")(
    "unpacks both packages from the regional mirror, without apt, when their digests match",
    Effect.fnUntraced(function* () {
      const result = yield* runPinnedStep(HEALTHY);
      assert.strictEqual(result.status, 0);
      assert.strictEqual(result.output, "installed=true");
      assert.deepStrictEqual(result.downloads, [
        `curl ${REGIONAL_MIRROR}pool/main/p/poppler/${LIBRARY}`,
        `curl ${REGIONAL_MIRROR}pool/main/p/poppler/${TOOLS}`,
      ]);
      assert.deepStrictEqual(result.installs, [
        `dpkg-deb --extract pinned-poppler/${LIBRARY} /`,
        `dpkg-deb --extract pinned-poppler/${TOOLS} /`,
        "ldconfig",
        "pdftotext -v",
      ]);
    })
  );

  it.effect.skipIf(currentHostPlatform !== "linux")(
    "takes the dated snapshot when the regional mirror fails or serves other bytes",
    Effect.fnUntraced(function* () {
      for (const regionalBody of ["", "tampered"]) {
        const result = yield* runPinnedStep({ ...HEALTHY, regionalBody });
        assert.strictEqual(result.status, 0);
        assert.strictEqual(result.output, "installed=true");
        assert.strictEqual(A.filter(result.downloads, Str.includes(SNAPSHOT)).length, 2);
      }
    })
  );

  it.effect.skipIf(currentHostPlatform !== "linux")(
    "leaves files that apt already manages to apt, before any download",
    Effect.fnUntraced(function* () {
      for (const aptManaged of ["libpoppler134", "poppler-utils"]) {
        const result = yield* runPinnedStep({ ...HEALTHY, aptManaged });
        assert.strictEqual(result.status, 0);
        assert.strictEqual(result.output, "installed=false");
        assert.include(result.stdout, `apt already manages ${aptManaged}`);
        assert.deepStrictEqual(result.downloads, []);
        assert.deepStrictEqual(result.installs, []);
      }
    })
  );

  it.effect.skipIf(currentHostPlatform !== "linux")(
    "hands over to the ordinary apt install, without failing, whenever the pin cannot be used",
    Effect.fnUntraced(function* () {
      const unavailable = yield* runPinnedStep({ ...HEALTHY, regionalBody: "", snapshotBody: "tampered" });
      const refused = yield* runPinnedStep({ ...HEALTHY, unpackStatus: "2" });
      const missingLibrary = yield* runPinnedStep({ ...HEALTHY, pdftotextStatus: "127" });
      const otherImage = yield* runPinnedStep({ ...HEALTHY, imageOs: "ubuntu26" });
      for (const result of [unavailable, refused, missingLibrary, otherImage]) {
        assert.strictEqual(result.status, 0);
        assert.strictEqual(result.output, "installed=false");
        assert.include(result.stdout, "::warning::setup-monorepo-ci: ");
      }
      assert.deepStrictEqual(unavailable.installs, []);
      assert.deepStrictEqual(otherImage.downloads, []);

      const apt = yield* readStep(APT_STEP);
      assert.include(apt.if ?? "", "steps.pinned-pdf-tools.outputs.installed == 'false'");
    })
  );

  it.effect("leaves the ordinary apt install room for its second mirror after the first one was killed", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const repoRoot = yield* findRepoRoot();
      const action = yield* fs.readFileString(`${repoRoot}/.github/actions/apt-install/action.yml`);
      const apt = yield* readStep(APT_STEP);
      const { budget, grace, install, pause, update } = yield* decodeSeconds({
        budget: apt.with?.["budget-seconds"],
        grace: KILL_GRACE.exec(action)?.[1],
        install: apt.with?.["install-timeout-seconds"],
        pause: yamlAt(parseWorkflowYaml(action), ["inputs", "backoff-seconds", "default"]),
        update: apt.with?.["update-timeout-seconds"],
      });
      const hungAttempt = update + install + grace + SECONDS_AROUND_THE_COMMANDS;
      assert.isAtLeast(budget - hungAttempt - pause, SECONDS_THE_RETRY_NEEDS);
    })
  );
});
