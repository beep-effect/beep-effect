---
title: Center the hidden-line pass on the target for two-point cameras
date: 2026-12-30
reversal: Remove the model translation and restore the original projector position together, then compare the camera goldens.
governs:
  - src/internal/kernel.ts#passOrigin
  - src/internal/kernel.ts#makeProjector
enforcedBy: []
---

OCCT computes curved silhouettes and face orientation with an eye one focal
distance from the world origin. A two-point camera may aim far above or below
the model. For a target-centered pass, translate the model by the negative
target and put the projector at the origin. Moving both preserves the frame
and places the eye correctly for visibility.

The projector points from the target toward the eye. Its horizontal axis
and direction determine the up vector by their cross product. Cameras using
the original world origin retain their existing placement and output.
