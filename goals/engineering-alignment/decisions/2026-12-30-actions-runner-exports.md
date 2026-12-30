---
title: Keep GitHub Actions runner helpers private
date: 2026-12-30
reversal: "To expose a helper, first give it a public module, test its public API and update both export maps and their reachability test. Regenerate the workspace aliases."
---

The runner file formatter, platform lookup and error fragments serve the two
public modules. Only the driver's tests and examples import their internal
paths. Block those paths in the source and publish maps before removing
declaration visibility tags. Keep the direct TypeScript mapping in the
driver's test project so its tests can still exercise the helpers.

The package check, 105 tests, lint, audit and examples passed. The generated
workspace aliases passed a second synchronization check. With comments
removed, all six declaration files matched before and after. With internal
declarations stripped, the three public files still matched. Node resolved
the root, ActionEnvironment and ActionOutputs to the expected source and
distribution paths and rejected all three internal paths in each map.
