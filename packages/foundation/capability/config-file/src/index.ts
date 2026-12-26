/**
 * Composable config file loading for Effect: pluggable codecs, resolvers that
 * find the file, and merge strategies that combine several into one value.
 *
 * **Details**
 *
 * Name the codec you use (`JsoncCodec` or `YamlCodec`) and a bundler drops the
 * other. Build a service with `ConfigFile.Service` and `ConfigFile.layer`, or
 * read one known path with `ConfigFile.read`.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

export { ConfigCodecError } from "./ConfigCodec.ts";
export { ConfigEvent, ConfigEventPayload, ConfigEvents, ConfigSourceRef } from "./ConfigEvent.ts";
export {
  ConfigDefaultPathMissingError,
  ConfigEncodeOptions,
  ConfigFile,
  ConfigFileNotFoundError,
  ConfigFileReadError,
  ConfigFileWriteError,
  ConfigValidationError,
} from "./ConfigFile.ts";
export { ConfigMatch, ConfigProbe, ConfigResolver } from "./ConfigResolver.ts";
export { JsoncCodec } from "./JsoncCodec.ts";
export { MergeStrategy } from "./MergeStrategy.ts";
export { YamlCodec } from "./YamlCodec.ts";
export type { ConfigCodec } from "./ConfigCodec.ts";
export type { ConfigEventsShape } from "./ConfigEvent.ts";
export type {
  ConfigEncodeError,
  ConfigFileOptions,
  ConfigFileShape,
  ConfigFileTestOptions,
  ConfigLoadError,
  ConfigReadError,
  ConfigReadOptions,
  ConfigReadSchema,
  ConfigSaveError,
  ConfigUpdateError,
  ConfigWriteError,
} from "./ConfigFile.ts";
export type { UpwardWalkOptions } from "./ConfigResolver.ts";
export type { ConfigSource, NonEmptySources } from "./MergeStrategy.ts";
