# December dependency cache review

The audit found one blocking change on the root subject `//`.
The inputs to `//#lint:policy-fingerprint` now follow the current workspace
manifest list in `standards/policy-tools.fingerprint.json` and `turbo.json`.
The task command, outputs and environment are unchanged. The root source
list follows the same workspace set. This review grants no cache qualification.
