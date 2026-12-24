# @beep/semantica

Construction-side canary lab for the D13 document-to-knowledge-graph chain. The
lab is headless-first. Its generated web shell stays minimal while tests and the
CLI provide the proof surface.

`src-tauri` is frozen through C2 under S4. W1 remains out of the repository and
is selected only through its committed manifest under B3. D14's local-only
corpus is excluded from committed inputs and documentation.

The P1 command shape is:

```bash
bun run canary manifest build --out fixtures/w1.manifest.json
bun run canary manifest check [--manifest fixtures/w1.manifest.json]
bun run canary c0 [--manifest <path>] [--paper <id>] [--offline]
bun run canary c1 [--manifest <path>] [--paper <id>] [--offline]
bun run canary c1 --measure --offline --paper 057e356e94f8
bun run canary c2 [--manifest <path>] [--paper <id>] [--offline]
```

C1 measurement forces offline replay and re-measures the SPARQL counts with the digest. It needs the matching W1 corpus and cached extraction and embedding responses. After the witnesses, independent RDFC-1.0 oracle and full rebuild agree, it writes `canonical.nq` beside the report and replaces `g-projection.json` in the configured gold directory. Normal C1 reports `unmeasured` for v1 and checks the pin for v2.

## Development

```bash
bun run dev
bun run canary c0 --offline
bun run check
bun run test
bun run lint
```

The contract behind the ids above (D13, S4, B3, D14) is [goals/semantica-canary/SPEC.md](https://github.com/beep-effect/beep-effect-goals-archive/blob/main/goals/semantica-canary/SPEC.md);
the law table is `explorations/semantica-lab/DECISIONS.md`.

This workspace exports nothing reusable. Keep app internals behind `@/*` and
promote earned code to a durable owner before another workspace imports it.

## License

MIT
