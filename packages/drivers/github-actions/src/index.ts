/**
 * The GitHub Actions runner for Effect: the environment a step executes inside
 * and the files and commands it publishes through.
 *
 * **Details**
 *
 * {@link ActionEnvironment} reads the runner's variables and the webhook
 * payload. {@link ActionOutputs} publishes step outputs, exported variables,
 * `PATH` additions, the job summary, log masks and failure annotations.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

export {
  ActionEnvironment,
  ActionEnvironmentError,
  type ActionEnvironmentShape,
  GitHubContext,
  RunnerContext,
} from "./ActionEnvironment.ts";
export {
  type ActionOutputError,
  ActionOutputs,
  type ActionOutputsShape,
  DetachedOutputError,
  InvalidOutputNameError,
  OutputEncodeError,
  RecordedOutput,
  type RecordedOutputMember,
  type RecordingOutputs,
  RunnerFileUnavailableError,
  RunnerFileWriteError,
} from "./ActionOutputs.ts";
