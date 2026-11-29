# Effect module index: files, processes & terminal

Generated from effect 4.1.7 by `bun run beep effect-idioms index --write`. Do not edit by hand.

| Module | Summary | Repo home |
| --- | --- | --- |
| `@effect/platform-browser` | Platform specific implementations for the browser |  |
| `@effect/platform-bun` | Platform specific implementations for the Bun runtime |  |
| `@effect/platform-node` | Platform specific implementations for the Node.js runtime |  |
| `@effect/platform-node-shared` | Unified interfaces for common platform-specific services |  |
| `effect/Console` | Wraps console operations in Effect. |  |
| `effect/FileSystem` | Defines the portable file system service for Effect programs. |  |
| `effect/Glob` | Matches `/`-separated paths without accessing the file system, using the same pattern syntax as `FileSystem.glob`. | `@beep/glob` |
| `effect/Path` | Provides path operations through the Effect environment. |  |
| `effect/PlatformError` | Normalized errors for platform APIs. |  |
| `effect/Stdio` | Service contract for command-line arguments and standard input, output, and error output. |  |
| `effect/Terminal` | Service definition for interactive terminal capabilities. |  |
| `effect/cli/Prompt` | Builds interactive terminal prompts for CLI applications. |  |
| `effect/cli/TerminalCapabilities` | Detection of whether a CLI can color, animate, or prompt. |  |
| `effect/encoding/Tar` | Encodes and decodes tar archives as streams in Effect channels. |  |
| `effect/encoding/Zip` | Encodes and decodes zip archives as streams in Effect channels. |  |
| `effect/http/HttpPlatform` | Platform-specific support for serving files as HTTP server responses. |  |
| `effect/http/HttpStaticServer` | Serves static files for Effect HTTP applications. |  |
| `effect/persistence/UserDirectories` | Well-known directories for an application's persisted data. | `@beep/xdg` |
| `effect/process/ChildProcess` | Describes child processes before they are started. |  |
| `effect/process/ChildProcessSpawner` | Service boundary for starting and controlling child processes. |  |
| `effect/process/CommandLine` | Builds command lines, the single strings that a shell or a Windows program turns back into arguments, and argument lists from templates. |  |
