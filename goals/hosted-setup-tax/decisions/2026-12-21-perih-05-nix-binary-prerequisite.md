---
title: "PERIH-05 preserves nonempty lane records through a binary prerequisite"
date: 2026-12-21
lane: "t3/perih-05-nix-shell-ci-lane"
reversal: "Revert the prerequisite commit; the hosted Nix job keeps its existing workspace setup until a reviewed binary pin admits the switch."
---

The hosted Nix lane emits a root lane gate record and raw log through CiLaneRecorder on both red and green. Its Turbo task list is empty, but its report list is not. An empty no-workspace carrier would discard real evidence. Add a narrow ci nix command to the main-built CI binary and expose the existing append-gate-reports and task-outcomes commands there unchanged. Share the canonical Nix argv with CiLane, preserve collect-all execution and the first failed command exit status, and reuse the existing recorder and schemas. Separate the lane-name schema from the dispatcher so report schemas do not pull the full lane machinery into the binary. This PR is a prerequisite: the hosted Nix install, selection guards, trusted release pin, report action and uploads remain unchanged. Switch the job only after a reviewed main-built binary pin includes these commands; this decision does not claim PERIH-05 complete. Tests compile the binary and run it in checkouts without node_modules, compare report carriers byte for byte with the full CLI, and use a malformed input-free flake to prove a real Nix failure without downloading flake inputs.
