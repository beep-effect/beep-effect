# Effect module index: text, formats & encoding

Generated from effect 4.2.2 by `bun run beep effect-idioms index --write`. Do not edit by hand.

| Module | Summary | Repo home |
| --- | --- | --- |
| `effect/Bytes` | Joins and compares byte sequences stored in `Uint8Array` values. |  |
| `effect/Codegen` | Builds TypeScript modules with a mutable `Module` builder and structured code fragments. |  |
| `effect/Formatter` | Formats JavaScript values into readable strings. |  |
| `effect/Glob` | Matches `/`-separated paths without accessing the file system, using the same pattern syntax as `FileSystem.glob`. | `@beep/glob` |
| `effect/IgnoreFile` | Parses `.gitignore` and `.dockerignore` files into a `PathFilter`, which matches root-relative paths without accessing the file system. |  |
| `effect/JsonPatch` | The `JsonPatch` module computes and applies deterministic patch documents for JSON values. |  |
| `effect/JsonPointer` | Helpers for escaping JSON Pointer path segments and converting JSON Pointer URI fragments. |  |
| `effect/JsonSchema` | Helpers for normalizing and converting JSON Schema and OpenAPI schema documents. |  |
| `effect/PathFilter` | Decides which `/`-separated, root-relative paths to keep with an ordered list of exclusion and inclusion rules, without accessing the file system. |  |
| `effect/RegExp` | Tools for working with JavaScript regular expressions from the Effect module namespace. |  |
| `effect/SemVer` | Immutable [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html) values with strict parsing, canonical formatting, spec precedence ordering, and version bumps. | `@beep/semver` |
| `effect/SemVerRange` | npm-style version ranges over `SemVer` values. | `@beep/semver` |
| `effect/String` | Works with TypeScript `string` values. |  |
| `effect/TextDiff` | The `TextDiff` module computes edit scripts for arrays and text, applies and inverts them, groups line differences into hunks, and formats them as unified diffs. |  |
| `effect/chat/ChatMarkdown` | Posting long and streamed Markdown through `Chat`. |  |
| `effect/encoding/Base64` | Base64 encoding and decoding helpers. |  |
| `effect/encoding/Base64Url` | URL-safe Base64 encoding and decoding helpers. |  |
| `effect/encoding/Crc32` | IEEE 802.3 CRC-32 checksums for buffers and streamed bytes. |  |
| `effect/encoding/Crc32c` | Castagnoli CRC-32C checksums for buffers and streamed bytes. |  |
| `effect/encoding/Csv` | Encodes and decodes CSV streams, with optional schema transformations. | `@beep/csv` |
| `effect/encoding/EncodingError` | Shared error type for encoding and decoding operations. |  |
| `effect/encoding/Fnv1a` | Stable 32-bit and 64-bit FNV-1a hashes for strings and bytes. |  |
| `effect/encoding/Hex` | Hexadecimal encoding, decoding, and random value helpers. |  |
| `effect/encoding/Ini` | Parses INI configuration files. |  |
| `effect/encoding/Json5` | Parses JSON5 configuration files without external dependencies. |  |
| `effect/encoding/JsonArray` | Encodes and decodes a single JSON array as a stream of its elements. |  |
| `effect/encoding/Jsonc` | Parses JSON with JavaScript-style comments without external dependencies. | `@beep/jsonc` |
| `effect/encoding/Ndjson` | Encodes and decodes newline-delimited JSON streams in Effect channels. | `@beep/jsonl` |
| `effect/encoding/SchemaBinary` | A compact binary codec derived from the encoded side of a Schema. |  |
| `effect/encoding/Sse` | Parses and renders Server-Sent Events text streams. |  |
| `effect/encoding/Tar` | Encodes and decodes tar archives as streams in Effect channels. |  |
| `effect/encoding/Toml` | Parses TOML configuration files. | `@beep/toml` |
| `effect/encoding/Xml` | Decodes and encodes XML 1.0 documents as streams of events in Effect channels. |  |
| `effect/encoding/Yaml` | Parses and prints YAML configuration files. | `@beep/yaml` |
| `effect/encoding/Zip` | Encodes and decodes zip archives as streams in Effect channels. |  |
| `effect/http/Mime` | Standard MIME type lookup. |  |
| `effect/http/Template` | Builds HTTP response text from template literals. |  |
| `effect/protobuf/ProtobufDescriptor` | Descriptors of `.proto` files: their messages, enums, extensions and services, resolved from the `FileDescriptorProto`s that protoc, buf, gRPC server reflection and protoc plugins exchange. |  |
| `effect/protobuf/ProtobufDescriptorProto` | Built-in types and descriptors for Google's `google/protobuf/descriptor.proto`. |  |
| `effect/protobuf/ProtobufMessage` | Encodes and decodes the values of protobuf messages, as their descriptors from `ProtobufDescriptor` describe them. |  |
| `effect/protobuf/ProtobufReader` | Reads the protobuf wire format: tags, varints, fixed-width numbers, and length-delimited data, from a byte array. |  |
| `effect/protobuf/ProtobufWriter` | Writes the protobuf wire format: tags, varints, fixed-width numbers, and length-delimited data, into one growing buffer. |  |
| `effect/ui/html/Markdown` | Markdown documents as data, and the fold that renders them with `h`. |  |
| `effect/ui/html/MarkdownParser` | Parses Markdown source into a `Markdown.Document`, with no dependencies. |  |
| `effect/ui/html/MarkdownVite` | A Vite plugin that compiles imported `.md` files at build time into document modules, so no parser ships to the browser. |  |
