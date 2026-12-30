# Configuration and logs

## At startup

Read configuration in the host or app with Effect Config. Decode it once.
Keep environment names in the adapter and pass typed values inward. Domain
code must run against explicit inputs without a process environment.

A missing optional setting can have a documented default. Reject a present
invalid setting. Fail closed for permissions. For example, a graph host
without a principal must deny every protected lookup. A rejected model key
must stop intake before it reads mail.

Keep secrets redacted from acquisition through service construction.
Resolve a secret only at the transport boundary. Use a reference in
configuration and a synthetic value in tests. Never interpolate a credential
into diagnostics, command arguments, paths or test snapshots.

## At runtime

Read the host platform and architecture through `HostProcessPlatform` and
`HostProcessArchitecture` from `@beep/utils/HostProcess`. Provide explicit
values in Effect tests. Synchronous callers can use `currentHostPlatform`
and `currentHostArchitecture`. The shared reference module owns detection.
The compiler shim reads the platform before the Effect runtime starts so it
can choose how to launch the compiler.

Use canonical namespace imports for Node built-ins, such as
`import * as NodeFSP from "node:fs/promises"`. The same rule applies in tests.

Give an operation a stable span name. Start a new span at a meaningful
boundary such as a poll cycle or an adapter call. Carry the correlation ID
through the operation. Keep labels bounded so repeated work can be counted.

| Safe when the owner allows it | Exclude |
| --- | --- |
| Stage, outcome and counts | Request bodies, prompts and document text |
| Opaque operation IDs | Addresses, subjects, names and matter references |
| Duration and byte count | File paths, credentials, raw causes and tool arguments |

Apply the stricter package policy when one exists. Practice service logs and
spans carry only IDs, counts and stages. An audit record has its own storage
and access rules. Logging an outbox refusal cannot replace its audit record.

Filter attributes before an SDK or a tool framework can attach raw input.
In particular, tool dispatch can annotate the active span before decoding.
Test with a sentinel in a rejected request and inspect both the log and the
span. Verify that neither success nor failure exposes the sentinel.

## Checks

Oxlint enforces `beep/namespace-node-imports`, `beep/no-global-process-runtime`
and `beep/no-direct-process-io` as errors. Review configuration defaults, nested causes and
third-party instrumentation separately. See [failure handling](errors.md).
