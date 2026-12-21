# Execution receipts

- 2026-12-21. Starting from a checkout that predated #2853 caused modify/delete conflicts
  with retired graph wiring. Comparing against the current remote base before applying
  local edits keeps unrelated wiring out of a feature change.
- 2026-12-21. `yeet open` starts a readiness monitor along with publication. Separating
  final-check verification from publication lets one owner handle the review window and
  prevents multiple monitors from following the same branch.
- 2026-12-21: Full package verification passed, but worker final-check's scoped Effect/Vitest
  lint found manual context provision and inner-scope lifetime review in the new integration
  fixture. Moving it under a framework-owned `it.layer` removed the findings; the unit layer
  also gained an explicit hook timeout. Running scoped Effect/Vitest lint before the first
  implementation commit would have caught these lifecycle requirements earlier.
- 2026-12-21: Two independent MCP clients in one shared transport fixture failed on the
  second initialize with "initialize must not include an MCP-Session-Id header". The session
  lives on the transport. Give each independent client a fresh layer and approve only the
  mutation it uses.
