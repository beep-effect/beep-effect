---
title: "Todox stays disconnected and the Storybook access goes"
date: 2026-12-24
reversal: "Link the Vercel project again; add the trust subject and the environment back"
---

Question: what happens to the hosting that todox and Storybook leave behind?

Answer for todox: its Vercel project stays disconnected from this repository.
The site keeps serving its last build until the operator retires the project.

Answer for Storybook: remove both leftovers. The Storybook subject leaves the AWS
trust policy first, then its GitHub environment is deleted. The Cloudflare token
is not revoked, because other stacks use it.
