---
title: Keep the UI theme schema names independent of file placement
date: 2026-12-30
reversal: Restore the registry import in ThemeMode.value.ts and remove the private UI composer.
---

The UI package derives its own names from the UI slug. Keep the historical
`themes/theme-provider` segment even though the schemas live in a value
module. Preserve the public import paths, the three encoded preferences
and the default `mui-mode` storage key. Check both identifier strings and
a saved mode across a provider remount with an opposing system setting.
