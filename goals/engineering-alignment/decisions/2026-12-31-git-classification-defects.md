---
title: Tag unexpected Git reference classifications
date: 2026-12-31
reversal: Restore the string payloads and their three message assertions together.
---

The directory and upstream queries treat an unexpected unknownRef classification
as a defect. Keep their error channels and method-specific messages stable while
giving the defect a private tag. Keep ordinary unknown references on their existing
paths. The scripted process fixtures use the existing NotStubbedError for pipelines
they do not implement.
