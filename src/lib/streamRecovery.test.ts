import { describe, it, expect } from "vitest";
import { decideStreamRecovery } from "./streamRecovery";
describe("decideStreamRecovery", () => {
  it("uses the non-streaming fallback only when zero deltas arrived", () => {
    expect(decideStreamRecovery(false)).toBe("non_streaming_fallback");
  });
  it("fetches the persisted reply once any delta arrived", () => {
    expect(decideStreamRecovery(true)).toBe("fetch_persisted_reply");
  });
});
