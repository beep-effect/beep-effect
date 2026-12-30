---
title: Give the test harness ownership of Effect execution
date: 2026-12-30
reversal: Revert the runner rule and its fixtures together with the test migrations.
---

The test harness owns the runtime and clock for test effects. OIP can use
a fixed submission timestamp and the test clock to exercise timing without
starting a separate runtime. Domain suites read their search configuration
through the shared registration boundary before registering cases.

A runner passed as a pipeline step executes just as a direct call does.
Check both forms while leaving the initial value of a standalone pipe alone.
The old allowance export remains empty for consumers of the lint package.
