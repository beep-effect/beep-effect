import { sanitizeSensitiveText } from "@beep/observability/CauseRedaction";
import { describe, expect, it } from "@effect/vitest";
import * as A from "effect/Array";

const canary = () => A.join(["canary", "Alpha", "4927", "Beta"], "");

describe("CauseRedaction canonical bank compatibility", () => {
  it("preserves rendering while covering the assignment and header unions", () => {
    for (const name of ["TOKEN", "2-session-id", "pass", "passwd"]) {
      const input = `${name} : ${canary()},suffix`;
      expect(sanitizeSensitiveText(input) === `${name} : [REDACTED]`).toBe(true);
    }
    for (const header of ["Authorization", "Proxy-Authorization", "Cookie", "Set-Cookie"]) {
      expect(sanitizeSensitiveText(`${header}: ${canary()}`) === `${header}: [REDACTED]`).toBe(true);
    }
    expect(sanitizeSensitiveText("  public\t text  ")).toBe("public text");
  });
});
