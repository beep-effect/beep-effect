import { decideMainVerdict } from "@beep/repo-cli/commands/Ci";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Str from "effect/String";

const sha = Str.repeat("a", 40);
const heavySha = Str.repeat("b", 40);
const olderSha = Str.repeat("c", 40);
const stamp = "2026-12-21T12:00:00Z";
const fixture = () => {
  const snapshot = {
    census: "complete",
    capturedAt: stamp,
    rows: [{ sha, docsOnly: false, committedAt: "2026-12-21T11:00:00Z", runIds: [10], verdict: "cancelled" }],
    runs: [
      {
        id: 10,
        run_attempt: 1,
        event: "push",
        ref: "refs/heads/main",
        path: ".github/workflows/check.yml",
        head_sha: sha,
        status: "completed",
        conclusion: "cancelled",
        created_at: "2026-12-21T11:01:00Z",
        updated_at: "2026-12-21T11:02:00Z",
        referenced_workflows: [{ path: "beep-effect/beep-effect/.github/workflows/heavy.yml@main", sha: heavySha }],
      },
    ],
  };
  const proposedShas: Array<string> = [];
  return {
    enabled: true,
    now: stamp,
    maxAgeSeconds: 60,
    maxAttempts: 3,
    observed: snapshot,
    rechecked: structuredClone(snapshot),
    proposedShas,
  };
};
const refuseReason = (input: unknown) => {
  const result = decideMainVerdict(input);
  expect(result._tag).toBe("Refused");
  return result._tag === "Refused" ? result.reason : undefined;
};
const both = (change: (snapshot: ReturnType<typeof fixture>["observed"]) => void) => {
  const input = fixture();
  change(input.observed);
  input.rechecked = structuredClone(input.observed);
  return input;
};

describe("offline missing main verdict decision", () => {
  it("keeps event SHA distinct from referenced heavy workflow SHA", () => {
    expect(decideMainVerdict(fixture())).toEqual({
      _tag: "Proposed",
      runId: 10,
      attempt: 1,
      eventSha: sha,
      referencedWorkflows: [{ path: "beep-effect/beep-effect/.github/workflows/heavy.yml@main", sha: heavySha }],
    });
  });
  it.each([null, {}, { enabled: true }])("refuses missing required controls and evidence: %s", (input) => {
    expect(refuseReason(input)).toBe("invalid-input");
  });
  it("honours the explicit kill switch", () => {
    expect(refuseReason({ ...fixture(), enabled: false })).toBe("disabled");
  });
  it.each(["partial", "unknown"])("refuses a %s census", (census) => {
    expect(
      refuseReason(
        both((s) => {
          s.census = census;
        })
      )
    ).toBe("incomplete-census");
  });
  it("does not invent a run for an empty census", () => {
    expect(
      refuseReason(
        both((s) => {
          s.rows = [];
          s.runs = [];
        })
      )
    ).toBe("no-eligible-push");
  });
  it.each(["unread", "no-run", "open", "success", "failure"])(
    "does not reinterpret scorecard verdict %s",
    (verdict) => {
      expect(
        refuseReason(
          both((s) => {
            s.rows[0]!.verdict = verdict;
          })
        )
      ).toBe(verdict === "unread" ? "incomplete-census" : "no-eligible-push");
    }
  );
  it("refuses documentation-only rows", () => {
    expect(
      refuseReason(
        both((s) => {
          s.rows[0]!.docsOnly = true;
        })
      )
    ).toBe("no-eligible-push");
  });
  it.each(["pull_request", "pull_request_target", "workflow_dispatch", "schedule", "merge_group"])(
    "refuses %s event",
    (event) => {
      expect(
        refuseReason(
          both((s) => {
            s.runs[0]!.event = event;
          })
        )
      ).toBe("no-eligible-push");
    }
  );
  it.each(["refs/heads/feature", "refs/tags/main"])("refuses ref %s", (ref) => {
    expect(
      refuseReason(
        both((s) => {
          s.runs[0]!.ref = ref;
        })
      )
    ).toBe("no-eligible-push");
  });
  it("requires the original Check workflow", () => {
    expect(
      refuseReason(
        both((s) => {
          s.runs[0]!.path = ".github/workflows/heavy.yml";
        })
      )
    ).toBe("no-eligible-push");
  });
  it("never joins a run by its heavy implementation SHA", () => {
    expect(
      refuseReason(
        both((s) => {
          s.rows[0]!.sha = heavySha;
        })
      )
    ).toBe("no-eligible-push");
  });
  it.each(["success", "failure", "timed_out", "skipped"])("refuses a stale cancelled census after %s", (conclusion) => {
    expect(
      refuseReason(
        both((s) => {
          s.runs[0]!.conclusion = conclusion;
        })
      )
    ).toBe("stale-verdict");
  });
  it("refuses a newer successful run absent from the old census", () => {
    expect(
      refuseReason(
        both((s) => {
          s.runs.push({ ...s.runs[0]!, id: 11, conclusion: "success", created_at: "2026-12-21T11:30:00Z" });
        })
      )
    ).toBe("stale-verdict");
  });
  it("refuses a missing census run in the listing", () => {
    expect(
      refuseReason(
        both((s) => {
          s.rows[0]!.runIds.push(11);
        })
      )
    ).toBe("stale-verdict");
  });
  it.each(["queued", "pending", "in_progress", "waiting", "requested"])(
    "refuses %s main work on older and newer SHAs outside the census",
    (status) => {
      for (const created_at of ["2026-12-21T10:00:00Z", "2026-12-21T11:30:00Z"]) {
        expect(
          refuseReason(
            both((s) => {
              s.runs.push({ ...s.runs[0]!, id: 11, head_sha: olderSha, status, created_at });
            })
          )
        ).toBe("main-busy");
      }
    }
  );
  it("refuses unknown main status", () => {
    expect(
      refuseReason(
        both((s) => {
          s.runs[0]!.status = "unknown";
        })
      )
    ).toBe("unknown-run-state");
  });
  it("ignores busy PR runs in the shared listing", () => {
    const input = both((s) => {
      s.runs.push({ ...s.runs[0]!, id: 11, event: "pull_request", status: "in_progress" });
    });
    expect(decideMainVerdict(input)._tag).toBe("Proposed");
  });
  it.each([3, 4])("refuses exhausted attempt %s", (run_attempt) => {
    expect(
      refuseReason(
        both((s) => {
          s.runs[0]!.run_attempt = run_attempt;
        })
      )
    ).toBe("attempt-bound");
  });
  it.each([0, 4])("refuses unsafe attempt ceiling %s", (maxAttempts) => {
    expect(refuseReason({ ...fixture(), maxAttempts })).toBe("invalid-input");
  });
  it("refuses a repeated proposal even if its attempt changed", () => {
    const input = both((s) => {
      s.runs[0]!.run_attempt = 2;
    });
    input.proposedShas = [sha];
    expect(refuseReason(input)).toBe("already-proposed");
  });
  it.each(["row", "run", "row-run"])("refuses duplicate %s evidence", (kind) => {
    expect(
      refuseReason(
        both((s) => {
          if (kind === "row") s.rows.push(s.rows[0]!);
          if (kind === "run") s.runs.push(s.runs[0]!);
          if (kind === "row-run") s.rows[0]!.runIds.push(10);
        })
      )
    ).toBe("duplicate-evidence");
  });
  it("selects the newest eligible missing commit independently of listing order", () => {
    const input = both((s) => {
      s.rows.unshift({ ...s.rows[0]!, sha: olderSha, runIds: [9], committedAt: "2026-12-21T10:00:00Z" });
      s.runs.push({ ...s.runs[0]!, id: 9, head_sha: olderSha, created_at: "2026-12-21T10:01:00Z" });
    });
    expect(decideMainVerdict(input)).toMatchObject({ _tag: "Proposed", runId: 10 });
  });
  it("selects the newest original run for one commit", () => {
    const input = both((s) => {
      s.rows[0]!.runIds.push(11);
      s.runs.unshift({ ...s.runs[0]!, id: 11, created_at: "2026-12-21T11:30:00Z", updated_at: "2026-12-21T11:31:00Z" });
    });
    expect(decideMainVerdict(input)).toMatchObject({ _tag: "Proposed", runId: 11 });
  });
  it.each(["commit", "run"])("refuses ambiguous newest %s", (kind) => {
    expect(
      refuseReason(
        both((s) => {
          if (kind === "commit") s.rows.push({ ...s.rows[0]!, sha: olderSha, runIds: [11] });
          else s.rows[0]!.runIds.push(11);
          s.runs.push({ ...s.runs[0]!, id: 11, head_sha: kind === "commit" ? olderSha : sha });
        })
      )
    ).toBe("ambiguous-newest");
  });
  it.each(["2026-12-21T11:58:59Z", "2026-12-21T12:00:01Z"])("refuses stale or future capture %s", (capturedAt) => {
    expect(
      refuseReason(
        both((s) => {
          s.capturedAt = capturedAt;
        })
      )
    ).toBe("stale-observation");
  });
  it("accepts the freshness boundary", () => {
    expect(
      decideMainVerdict(
        both((s) => {
          s.capturedAt = "2026-12-21T11:59:00Z";
        })
      )._tag
    ).toBe("Proposed");
  });
  it("refuses a recheck older than the initial observation", () => {
    const input = fixture();
    input.rechecked.capturedAt = "2026-12-21T11:59:59Z";
    expect(refuseReason(input)).toBe("stale-observation");
  });
  it.each(["attempt", "push", "verdict", "heavy"])("refuses %s racing between observations", (race) => {
    const input = fixture();
    if (race === "attempt") input.rechecked.runs[0]!.run_attempt = 2;
    if (race === "push") input.rechecked.runs.push({ ...input.rechecked.runs[0]!, id: 11 });
    if (race === "verdict") input.rechecked.rows[0]!.verdict = "success";
    if (race === "heavy") input.rechecked.runs[0]!.referenced_workflows[0]!.sha = olderSha;
    expect(refuseReason(input)).toBe("changed-observation");
  });
  it("bounds input arrays before evaluating", () => {
    const input = fixture();
    input.proposedShas = A.makeBy(1001, () => sha);
    expect(refuseReason(input)).toBe("invalid-input");
  });
  it("bounds attempts across distinct original runs for the same SHA", () => {
    expect(
      refuseReason(
        both((s) => {
          s.rows[0]!.runIds.push(11);
          s.runs.push({ ...s.runs[0]!, id: 11, run_attempt: 2, created_at: "2026-12-21T11:00:30Z" });
        })
      )
    ).toBe("attempt-bound");
  });
  it("refuses runs outside the documented rerun age", () => {
    expect(
      refuseReason(
        both((s) => {
          s.rows[0]!.committedAt = "2026-11-21T11:00:00Z";
          s.runs[0]!.created_at = "2026-11-21T12:00:00Z";
        })
      )
    ).toBe("expired-run");
  });
  it.each(["before-commit", "before-run", "future-update"])("refuses inconsistent run time %s", (kind) => {
    expect(
      refuseReason(
        both((s) => {
          if (kind === "before-commit") s.runs[0]!.created_at = "2026-12-21T10:59:00Z";
          if (kind === "before-run") s.runs[0]!.updated_at = "2026-12-21T11:00:00Z";
          if (kind === "future-update") s.runs[0]!.updated_at = "2026-12-21T12:00:01Z";
        })
      )
    ).toBe("stale-verdict");
  });
});
