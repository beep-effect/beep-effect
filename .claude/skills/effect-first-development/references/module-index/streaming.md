# Effect module index: streaming

Generated from effect 4.2.0 by `bun run beep effect-idioms index --write`. Do not edit by hand.

| Module | Summary | Repo home |
| --- | --- | --- |
| `effect/Channel` | Provides low-level building blocks for streaming data through Effect. |  |
| `effect/ChannelSchema` | Schema adapters for `Channel` boundaries. |  |
| `effect/Pull` | Models one low-level pull step for stream-like consumers. |  |
| `effect/Sink` | Consumes values from a `Stream` and produces one final result. |  |
| `effect/Stream` | Describes effectful sources that emit values over time. |  |
| `effect/SubscriptionRef` | Stores mutable state and publishes changes as a stream. |  |
| `effect/Take` | The `Take` module provides the stored representation of one pull result from a stream-like producer. |  |
| `effect/TxSubscriptionRef` | Stores transactional state and publishes committed changes. |  |
| `effect/encoding/Csv` | Encodes and decodes CSV streams, with optional schema transformations. | `@beep/csv` |
| `effect/encoding/JsonArray` | Encodes and decodes a single JSON array as a stream of its elements. |  |
| `effect/encoding/Ndjson` | Encodes and decodes newline-delimited JSON streams in Effect channels. | `@beep/jsonl` |
| `effect/encoding/Sse` | Parses and renders Server-Sent Events text streams. |  |
| `effect/encoding/Tar` | Encodes and decodes tar archives as streams in Effect channels. |  |
| `effect/encoding/Xml` | Decodes and encodes XML 1.0 documents as streams of events in Effect channels. |  |
| `effect/encoding/Zip` | Encodes and decodes zip archives as streams in Effect channels. |  |
| `effect/sql/SqlStream` | Low-level helpers for adapting push-based SQL row sources into Effect streams. |  |
| `effect/ui/Subscription` | Subscriptions are keyed Streams an instance runs while it asks for them. |  |
