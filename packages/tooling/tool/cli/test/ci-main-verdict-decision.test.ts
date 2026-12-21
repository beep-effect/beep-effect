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
const addOlderCandidate = (snapshot: ReturnType<typeof fixture>["observed"]): void => {
  snapshot.rows.push({ ...snapshot.rows[0]!, sha: olderSha, runIds: [9], committedAt: "2026-12-21T10:00:00Z" });
  snapshot.runs.push({
    ...snapshot.runs[0]!,
    id: 9,
    head_sha: olderSha,
    created_at: "2026-12-21T10:01:00Z",
    updated_at: "2026-12-21T10:02:00Z",
  });
};

describe("offline missing main verdict decision", () => {
  it.each(["exhausted", "claimed"])("selects an older eligible commit when the newest is %s", (kind) => {
    const input = both((snapshot) => {
      addOlderCandidate(snapshot);
      if (kind === "exhausted") snapshot.runs[0]!.run_attempt = 3;
    });
    if (kind === "claimed") input.proposedShas = [sha];
    expect(decideMainVerdict(input)).toMatchObject({ _tag: "Proposed", runId: 9, eventSha: olderSha });
  });
  it("skips mixed claimed and exhausted commits in original event order", () => {
    const lastSha = Str.repeat("d", 40);
    const input = both((snapshot) => {
      addOlderCandidate(snapshot);
      snapshot.runs[1]!.run_attempt = 3;
      snapshot.rows.unshift({ ...snapshot.rows[0]!, sha: lastSha, runIds: [8], committedAt: "2026-12-21T12:00:00Z" });
      snapshot.runs.push({ ...snapshot.runs[0]!, id: 8, head_sha: lastSha, created_at: "2026-12-21T09:01:00Z" });
    });
    input.proposedShas = [sha];
    expect(decideMainVerdict(input)).toMatchObject({ _tag: "Proposed", runId: 8, eventSha: lastSha });
  });
  it("sums the newest SHA's budget over all original runs before trying an older SHA", () => {
    const input = both((snapshot) => {
      addOlderCandidate(snapshot);
      snapshot.rows[0]!.runIds.push(11);
      snapshot.runs.push({
        ...snapshot.runs[0]!,
        id: 11,
        run_attempt: 2,
        created_at: "2026-12-21T11:30:00Z",
        updated_at: "2026-12-21T11:31:00Z",
      });
    });
    expect(decideMainVerdict(input)).toMatchObject({ _tag: "Proposed", runId: 9, eventSha: olderSha });
  });
  it("selects the newest of several available older candidates", () => {
    const input = both((snapshot) => {
      addOlderCandidate(snapshot);
      const lastSha = Str.repeat("d", 40);
      snapshot.rows.push({ ...snapshot.rows[0]!, sha: lastSha, runIds: [8] });
      snapshot.runs.unshift({ ...snapshot.runs[0]!, id: 8, head_sha: lastSha, created_at: "2026-12-21T09:01:00Z" });
      snapshot.runs[1]!.run_attempt = 3;
    });
    expect(decideMainVerdict(input)).toMatchObject({ _tag: "Proposed", runId: 9 });
  });
  it.each(["exhausted", "claimed"])("retains the newest %s reason when no candidate is available", (kind) => {
    const input = both((snapshot) => {
      addOlderCandidate(snapshot);
      if (kind === "exhausted") snapshot.runs[0]!.run_attempt = 3;
      else snapshot.runs[1]!.run_attempt = 3;
    });
    input.proposedShas = [kind === "claimed" ? sha : olderSha];
    expect(refuseReason(input)).toBe(kind === "exhausted" ? "attempt-bound" : "already-proposed");
  });
  it.each(["claimed", "exhausted"])("refuses tied events even if the newest SHA is %s", (kind) => {
    const input = both((snapshot) => {
      addOlderCandidate(snapshot);
      snapshot.runs[1]!.created_at = snapshot.runs[0]!.created_at;
      snapshot.runs[1]!.updated_at = snapshot.runs[0]!.updated_at;
      if (kind === "exhausted") snapshot.runs[0]!.run_attempt = 3;
    });
    if (kind === "claimed") input.proposedShas = [sha];
    expect(refuseReason(input)).toBe("ambiguous-newest");
  });
  it("refuses ambiguous original runs on a skipped SHA before selecting older work", () => {
    const input = both((snapshot) => {
      addOlderCandidate(snapshot);
      snapshot.rows[0]!.runIds.push(11);
      snapshot.runs.push({ ...snapshot.runs[0]!, id: 11 });
    });
    input.proposedShas = [sha];
    expect(refuseReason(input)).toBe("ambiguous-newest");
  });
  it.each([
    ["missing-run", "stale-verdict"],
    ["future-date", "stale-verdict"],
    ["stale-claim", "stale-verdict"],
    ["busy", "main-busy"],
    ["duplicate", "duplicate-evidence"],
    ["unknown-state", "unknown-run-state"],
  ])("refuses %s evidence on a claimed SHA before selecting older work", (kind, expected) => {
    const input = both((snapshot) => {
      addOlderCandidate(snapshot);
      if (kind === "missing-run") snapshot.rows[0]!.runIds.push(11);
      if (kind === "future-date") snapshot.runs[0]!.updated_at = "2026-12-21T12:00:01Z";
      if (kind === "stale-claim") snapshot.runs[0]!.conclusion = "success";
      if (kind === "busy") snapshot.runs[0]!.status = "queued";
      if (kind === "duplicate") snapshot.rows.push(snapshot.rows[0]!);
      if (kind === "unknown-state") snapshot.runs[0]!.status = "unknown";
    });
    input.proposedShas = [sha];
    expect(refuseReason(input)).toBe(expected);
  });
  it.each(["changed", "partial", "stale"])(
    "refuses %s observations even when the newest candidate would be skipped",
    (kind) => {
      const input = both(addOlderCandidate);
      input.proposedShas = [sha];
      if (kind === "changed") input.rechecked.runs[0]!.run_attempt = 3;
      if (kind === "partial") input.observed.census = "partial";
      if (kind === "stale") input.observed.capturedAt = "2026-12-21T11:58:00Z";
      expect(refuseReason(input)).toBe(
        kind === "changed" ? "changed-observation" : kind === "partial" ? "incomplete-census" : "stale-observation"
      );
    }
  );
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
            if (verdict === "no-run") {
              s.rows[0]!.runIds = [];
              s.runs = [];
            }
            if (verdict === "success" || verdict === "failure") s.runs[0]!.conclusion = verdict;
          })
        )
      ).toBe(verdict === "unread" ? "incomplete-census" : verdict === "open" ? "stale-verdict" : "no-eligible-push");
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
      ).toBe("stale-verdict");
    }
  );
  it.each(["refs/heads/feature", "refs/tags/main"])("refuses ref %s", (ref) => {
    expect(
      refuseReason(
        both((s) => {
          s.runs[0]!.ref = ref;
        })
      )
    ).toBe("stale-verdict");
  });
  it("requires the original Check workflow", () => {
    expect(
      refuseReason(
        both((s) => {
          s.runs[0]!.path = ".github/workflows/heavy.yml";
        })
      )
    ).toBe("stale-verdict");
  });
  it("never joins a run by its heavy implementation SHA", () => {
    expect(
      refuseReason(
        both((s) => {
          s.rows[0]!.sha = heavySha;
        })
      )
    ).toBe("stale-verdict");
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
  it("refuses data updated after the initial capture even when it predates the recheck", () => {
    const input = both((s) => {
      s.runs[0]!.updated_at = "2026-12-21T11:59:30Z";
    });
    input.observed.capturedAt = "2026-12-21T11:59:00Z";
    expect(refuseReason(input)).toBe("stale-verdict");
  });
  it("accepts distinct capture times when all run dates predate both captures", () => {
    const input = both((s) => {
      s.runs[0]!.updated_at = "2026-12-21T11:58:59Z";
    });
    input.observed.capturedAt = "2026-12-21T11:59:00Z";
    expect(decideMainVerdict(input)).toMatchObject({ _tag: "Proposed", runId: 10 });
  });
  it.each(["code", "docs", "outside-census"])("refuses initial-capture future data in non-selected %s work", (kind) => {
    const input = both((s) => {
      s.runs.push({
        ...s.runs[0]!,
        id: 11,
        head_sha: olderSha,
        conclusion: "success",
        updated_at: "2026-12-21T11:59:30Z",
      });
      if (kind !== "outside-census")
        s.rows.push({ ...s.rows[0]!, sha: olderSha, runIds: [11], verdict: "success", docsOnly: kind === "docs" });
    });
    input.observed.capturedAt = "2026-12-21T11:59:00Z";
    expect(refuseReason(input)).toBe("stale-verdict");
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
  it.each(["before-run", "future-update"])("refuses inconsistent run time %s", (kind) => {
    expect(
      refuseReason(
        both((s) => {
          if (kind === "before-run") s.runs[0]!.updated_at = "2026-12-21T11:00:00Z";
          if (kind === "future-update") s.runs[0]!.updated_at = "2026-12-21T12:00:01Z";
        })
      )
    ).toBe("stale-verdict");
  });
  it.each(["open", "cancelled"])("refuses omitted %s evidence in another census row", (verdict) => {
    expect(
      refuseReason(
        both((s) => {
          s.rows.push({ ...s.rows[0]!, sha: olderSha, runIds: [11], verdict, committedAt: "2026-12-21T11:30:00Z" });
        })
      )
    ).toBe("stale-verdict");
  });
  it("refuses cross-row identity reuse even when one candidate is complete", () => {
    expect(
      refuseReason(
        both((s) => {
          s.rows.push({ ...s.rows[0]!, sha: olderSha });
        })
      )
    ).toBe("stale-verdict");
  });
  it("refuses a stale open row even after its run completed successfully", () => {
    expect(
      refuseReason(
        both((s) => {
          s.rows.push({ ...s.rows[0]!, sha: olderSha, runIds: [11], verdict: "open" });
          s.runs.push({ ...s.runs[0]!, id: 11, head_sha: olderSha, conclusion: "success" });
        })
      )
    ).toBe("stale-verdict");
  });
  it.each(["no-run", "cancelled", "success", "failure"])(
    "refuses inconsistent %s claims anywhere in the census",
    (verdict) => {
      expect(
        refuseReason(
          both((s) => {
            s.rows.push({ ...s.rows[0]!, sha: olderSha, runIds: [], verdict });
            if (verdict === "no-run") s.runs.push({ ...s.runs[0]!, id: 11, head_sha: olderSha });
          })
        )
      ).toBe("stale-verdict");
    }
  );
  it.each(["success", "cancelled"])("refuses a failure row backed only by %s", (conclusion) => {
    expect(
      refuseReason(
        both((s) => {
          s.rows[0]!.verdict = "failure";
          s.runs[0]!.conclusion = conclusion;
        })
      )
    ).toBe("stale-verdict");
  });
  it("refuses terminal state without a conclusion", () => {
    const input = fixture();
    const snapshot = { ...input.observed, runs: [{ ...input.observed.runs[0]!, conclusion: null }] };
    expect(refuseReason({ ...input, observed: snapshot, rechecked: snapshot })).toBe("stale-verdict");
  });
  it.each(["2026-12-21T09:00:00Z", "2026-12-21T11:00:00Z", "2026-12-21T12:30:00Z"])(
    "orders original Check events independently of committer time %s",
    (committedAt) => {
      const input = both((s) => {
        s.rows.push({ ...s.rows[0]!, sha: olderSha, runIds: [11], committedAt });
        s.runs.push({
          ...s.runs[0]!,
          id: 11,
          head_sha: olderSha,
          created_at: "2026-12-21T11:30:00Z",
          updated_at: "2026-12-21T11:31:00Z",
        });
      });
      expect(decideMainVerdict(input)).toMatchObject({ _tag: "Proposed", runId: 11, eventSha: olderSha });
    }
  );
  it("refuses equal Check event timestamps even when committer times differ", () => {
    expect(
      refuseReason(
        both((s) => {
          s.rows.push({ ...s.rows[0]!, sha: olderSha, runIds: [11], committedAt: "2026-12-21T10:00:00Z" });
          s.runs.push({ ...s.runs[0]!, id: 11, head_sha: olderSha });
        })
      )
    ).toBe("ambiguous-newest");
  });
  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "refuses non-positive-integral census run ID %s",
    (id) => {
      expect(
        refuseReason(
          both((s) => {
            s.rows[0]!.runIds = [id];
          })
        )
      ).toBe("invalid-input");
    }
  );
  it.each(["a", Str.repeat("a", 41), Str.repeat("A", 40)])("refuses non-canonical census SHA %s", (invalidSha) => {
    expect(
      refuseReason(
        both((s) => {
          s.rows[0]!.sha = invalidSha;
        })
      )
    ).toBe("invalid-input");
  });
  it("admits the 1000-ID decode boundary and still enforces the total attempt budget", () => {
    expect(
      refuseReason(
        both((s) => {
          const original = s.runs[0]!;
          s.rows[0]!.runIds = A.makeBy(1000, (i) => i + 1);
          s.runs = A.makeBy(1000, (i) => ({
            ...original,
            id: i + 1,
            created_at: i === 999 ? "2026-12-21T11:30:00Z" : original.created_at,
            updated_at: "2026-12-21T11:31:00Z",
          }));
        })
      )
    ).toBe("attempt-bound");
  });
  it("rejects 1001 embedded run IDs even when the run listing itself is small", () => {
    expect(
      refuseReason(
        both((s) => {
          s.rows[0]!.runIds = A.makeBy(1001, (i) => i + 1);
        })
      )
    ).toBe("invalid-input");
  });
  it("accepts explicitly normalized empty references for a never-started cancelled run", () => {
    expect(
      decideMainVerdict(
        both((s) => {
          s.runs[0]!.referenced_workflows = [];
        })
      )._tag
    ).toBe("Proposed");
  });
  it.each([null, undefined])("requires offline normalization of raw absent/null references: %s", (references) => {
    const input = fixture();
    const snapshot = { ...input.observed, runs: [{ ...input.observed.runs[0]!, referenced_workflows: references }] };
    expect(refuseReason({ ...input, observed: snapshot, rechecked: snapshot })).toBe("invalid-input");
  });
});
