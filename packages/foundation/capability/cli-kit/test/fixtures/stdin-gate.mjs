
import { CliPrompt, CliRuntime } from "@beep/cli-kit";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Prompt from "effect/cli/Prompt";
import * as Effect from "effect/Effect";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";

const profile = Flag.String("profile").pipe(
  Flag.withFallbackPrompt(
    CliPrompt.fallback(Prompt.Select({ message: "Profile", choices: [{ title: "x", value: "x" }] }), {
      flag: "profile",
      otherwise: "x",
    })
  )
);

const read = Command.make("read", { profile }, () =>
  Effect.gen(function* () {
    yield* Effect.sleep("30 millis");
    const stdio = yield* Stdio.Stdio;
    const bytes = yield* Stream.runFold(
      stdio.stdin,
      () => 0,
      (total, chunk) => total + chunk.length
    );
    yield* Console.log(`bytes=${bytes}`);
  })
);

const root = Command.make("tool").pipe(Command.withSubcommands([read]));

NodeRuntime.runMain(
  CliRuntime.main(Command.runWith(root, { version: "1.0.0" })(process.argv.slice(2)), {
    platform: NodeServices.layer,
    env: {},
  })
);
