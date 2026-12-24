# Effect module index: files, processes & terminal

Generated from effect 4.2.2 by `bun run beep effect-idioms index --write`. Do not edit by hand.

| Module | Summary | Repo home |
| --- | --- | --- |
| `@effect/platform-bun` | Platform specific implementations for the Bun runtime |  |
| `@effect/platform-node` | Platform specific implementations for the Node.js runtime |  |
| `@effect/platform-node-shared` | Unified interfaces for common platform-specific services |  |
| `effect/Console` | Wraps console operations in Effect. |  |
| `effect/FileSystem` | Defines the portable file system service for Effect programs. |  |
| `effect/Glob` | Matches `/`-separated paths without accessing the file system, using the same pattern syntax as `FileSystem.glob`. | `@beep/glob` |
| `effect/IgnoreFile` | Parses `.gitignore` and `.dockerignore` files into a `PathFilter`, which matches root-relative paths without accessing the file system. |  |
| `effect/Path` | Provides path operations through the Effect environment. |  |
| `effect/PathFilter` | Decides which `/`-separated, root-relative paths to keep with an ordered list of exclusion and inclusion rules, without accessing the file system. |  |
| `effect/PlatformError` | Normalized errors for platform APIs. |  |
| `effect/Stdio` | Service contract for command-line arguments and standard input, output, and error output. |  |
| `effect/Terminal` | Service definition for interactive terminal capabilities. |  |
| `effect/cli/Prompt` | Builds interactive terminal prompts for CLI applications. | `@beep/cli-kit` |
| `effect/cli/TerminalCapabilities` | Detection of whether a CLI can color, animate, or prompt. |  |
| `effect/encoding/Crc32` | IEEE 802.3 CRC-32 checksums for buffers and streamed bytes. |  |
| `effect/encoding/Crc32c` | Castagnoli CRC-32C checksums for buffers and streamed bytes. |  |
| `effect/encoding/Tar` | Encodes and decodes tar archives as streams in Effect channels. |  |
| `effect/encoding/Zip` | Encodes and decodes zip archives as streams in Effect channels. |  |
| `effect/http/HttpPlatform` | Platform-specific support for serving files as HTTP server responses. |  |
| `effect/http/HttpStaticServer` | Serves static files for Effect HTTP applications. |  |
| `effect/persistence/UserDirectories` | Well-known directories for an application's persisted data. | `@beep/xdg` |
| `effect/process/ChildProcess` | Describes child processes before they are started. | `@beep/commands` |
| `effect/process/ChildProcessSpawner` | Service boundary for starting and controlling child processes. | `@beep/commands` |
| `effect/process/CommandLine` | Builds command lines, the single strings that a shell or a Windows program turns back into arguments, and argument lists from templates. |  |
| `effect/ui/html/HtmlFiles` | Pick files, read a `File` or `Blob` with interruption support, and request downloads of files the app creates. |  |
