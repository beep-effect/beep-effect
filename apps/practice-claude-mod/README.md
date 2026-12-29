# Practice plugin for Claude Code

The `oip-practice` plugin: five firm skills for the attorney's Claude Code
sessions. It holds no code and needs no build. Claude Code reads the skills from
`skills/` and the plugin and marketplace manifests from `.claude-plugin/`.

- `review-contract` reviews assignments, licenses, inventor agreements, joint
  development agreements, and NDAs involving inventions.
- `triage-nda` screens NDAs before inventor disclosures and client pitches.
- `legal-risk-assessment` uses a severity x likelihood grid for prosecution risks.
- `brief` prepares daily, topic, and urgent matter briefs.
- `meeting-briefing` prepares inventor, client, examiner, foreign associate,
  and IP agreement meetings, with follow-up actions for attorney review.

The briefing skills read matter, docket, document, and email records through
practice-kg. Every skill requires source citations and plain statements about
missing records. The skills assist preparation and do not provide legal advice.

Raise `version` in `.claude-plugin/plugin.json` when a skill changes. Delivery
is in the [runbook](../../docs/runbooks/practice-claude-mod-delivery.md).

## License

These five skills adapt Anthropic's `legal` plugin for Oppold IP Law. They are
licensed under Apache-2.0. Attribution and the original license are in
[`skills/NOTICE`](./skills/NOTICE) and [`skills/LICENSE`](./skills/LICENSE). The
rest of this folder is MIT.
