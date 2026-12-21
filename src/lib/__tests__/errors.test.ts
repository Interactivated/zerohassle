import { describe, it, expect } from "vitest";
import { getErrorMessage, isNonEmptyString } from "../errors";

describe("getErrorMessage", () => {
  it("reads Error instances, strings and message objects", () => {
    expect(getErrorMessage(new Error("boom"))).toBe("boom");
    expect(getErrorMessage("plain")).toBe("plain");
    expect(getErrorMessage({ message: "from object" })).toBe("from object");
  });

  it("falls back when there is no usable message", () => {
    expect(getErrorMessage(null, "fallback")).toBe("fallback");
    expect(getErrorMessage({ message: 42 }, "fallback")).toBe("fallback");
    expect(getErrorMessage(new Error(""), "fallback")).toBe("fallback");
  });
});

describe("isNonEmptyString", () => {
  it("keeps only real strings", () => {
    expect(["a", null, undefined, "", "b"].filter(isNonEmptyString)).toEqual(["a", "b"]);
  });
});
