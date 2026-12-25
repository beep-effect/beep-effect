import { REDACTION_PLACEHOLDER, sanitizeSensitiveText } from "@beep/observability";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";

describe("CauseRedaction", () => {
  it("redacts secret-shaped tokens and home paths", () => {
    expect(sanitizeSensitiveText("API_KEY=sk-EXAMPLEKEY00")).toBe("API_KEY=[REDACTED]");
    expect(sanitizeSensitiveText("Bearer sk-EXAMPLEKEY00")).toBe("Bearer [REDACTED]");
    expect(sanitizeSensitiveText("at /home/ada/app/index.ts:10")).toBe("at /home/[REDACTED]/app/index.ts:10");
    expect(sanitizeSensitiveText("authorization: token-value-here")).toBe("authorization: [REDACTED]");
  });

  it("redacts several secrets and a home path inside one message", () => {
    const safe = sanitizeSensitiveText("auth failed for /home/ada with token sk-EXAMPLEKEY00");

    expect(safe).toContain(REDACTION_PLACEHOLDER);
    expect(safe).not.toContain("sk-EXAMPLEKEY00");
    expect(safe).not.toContain("/home/ada");
  });

  it("collapses different secrets in the same position to the same text", () => {
    const first = sanitizeSensitiveText("Authorization: Bearer aaaaaaaaaaaaaaaa");
    const second = sanitizeSensitiveText("Authorization: Bearer bbbbbbbbbbbbbbbb");

    expect(first).not.toContain("aaaaaaaaaaaaaaaa");
    expect(first).toBe(second);
  });
});
