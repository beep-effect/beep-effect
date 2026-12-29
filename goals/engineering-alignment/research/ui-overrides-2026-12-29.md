# Shared theme consumers

At 1e9a692 the only workspace imports of the component override modules were
the theme assembly and tests for chip, switch and form label styles. No app
imported the assembled provider. OIP listed MUI packages in its Next.js
optimization defaults. Its own CSS and preference script remain independent.

The retired declarations augmented InputBase, TextField, InputLabel,
FormControl, Radio, Switch, Chip and Autocomplete. The grid, picker and tree
modules imported MUI X augmentations. No other workspace imported those
controls or depended on their extra props. Pigment's installed stylesheet
contained only a placeholder comment.

The theme barrel, index, provider, init script, colors, scales, shadows,
theme factory, types and typography remain explicit package paths.
Node resolution from OIP accepted those ten paths and rejected private,
chip and controls subpaths. The source and published maps expose the same
theme names. The former component subpaths and typographyTheme override
are retired. The theme factory still accepts caller-supplied components.

The old chip corner and font, switch size and label spacing assertions
described removed styles. The replacement tests cover caller customization,
isolation between themes and the public desktop and touch scales.
