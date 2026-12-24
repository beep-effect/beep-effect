# Effect module index: AI

Generated from effect 4.2.2 by `bun run beep effect-idioms index --write`. Do not edit by hand.

| Module | Summary | Repo home |
| --- | --- | --- |
| `@effect/ai-anthropic` | An Anthropic provider integration for Effect AI SDK | `@beep/anthropic` |
| `@effect/ai-openai` | An OpenAI provider integration for Effect AI SDK | `@beep/openai` |
| `effect/ai/AgUi` | Converts between `effect/ai` values and the Agent User Interaction (AG-UI) protocol. |  |
| `effect/ai/AgUiSchema` | Defines schemas for the Agent User Interaction (AG-UI) protocol. |  |
| `effect/ai/AgUiServer` | Serves Agent User Interaction (AG-UI) runs over HTTP. |  |
| `effect/ai/AiError` | Defines shared errors for AI operations. |  |
| `effect/ai/AnthropicStructuredOutput` | Adapts Effect Schema codecs to the JSON Schema subset accepted by Anthropic structured output. |  |
| `effect/ai/Chat` | Stateful conversation sessions on top of a language model. |  |
| `effect/ai/Decision` | Defines decisions that a `DecisionModel` answers over a single input. |  |
| `effect/ai/DecisionModel` | Defines the provider-neutral service for structured decisions. |  |
| `effect/ai/EmbeddingModel` | Defines the provider-neutral service for text embeddings. |  |
| `effect/ai/IdGenerator` | Provides identifier generation for AI features. |  |
| `effect/ai/LanguageModel` | Defines the shared service for language model providers. |  |
| `effect/ai/McpApps` | Serves interactive views from MCP servers with the MCP Apps extension. |  |
| `effect/ai/McpClient` | Connects to MCP servers with scoped Effect clients. |  |
| `effect/ai/McpClientError` | Errors produced by `McpClient` operations and transports. |  |
| `effect/ai/McpProtocol` | Defines the MCP protocol implementations that an `McpServer` can support. |  |
| `effect/ai/McpSchema` | Defines schemas for Model Context Protocol messages. |  |
| `effect/ai/McpServer` | Builds Model Context Protocol (MCP) servers with Effect. | `@beep/mcp-kit` |
| `effect/ai/McpTest` | In-memory test client for `McpServer` registrations. |  |
| `effect/ai/Model` | Wraps an AI model layer with provider and model metadata. |  |
| `effect/ai/OpenAiStructuredOutput` | Adapts Effect schemas for OpenAI structured output. |  |
| `effect/ai/Prompt` | Defines prompts sent to AI language models. |  |
| `effect/ai/Response` | Defines a shared data model for AI model output. |  |
| `effect/ai/ResponseIdTracker` | Track provider response IDs for incremental language model calls. |  |
| `effect/ai/Skill` | Standalone Agent Skill value and schema for local agents and MCP servers. |  |
| `effect/ai/Telemetry` | Adds OpenTelemetry GenAI attributes to Effect AI spans. |  |
| `effect/ai/Tokenizer` | Service for model-specific token counting and prompt truncation. |  |
| `effect/ai/Tool` | Definitions and helpers for tools that AI models can request during a workflow. |  |
| `effect/ai/Toolkit` | Groups AI tools together with their handlers. |  |
| `effect/ai/TranscriptionModel` | Defines the provider-neutral service for speech-to-text. |  |
| `effect/ai/WorkloadIdentity` | Authenticates an `HttpClient` by exchanging workload identity tokens for cached access tokens. |  |
