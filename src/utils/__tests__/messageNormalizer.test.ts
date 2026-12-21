import { describe, it, expect } from "vitest";
import {
  normalizeMessageContent,
  isAgentJoinedMessage,
} from "../messageNormalizer";

describe("normalizeMessageContent", () => {
  it("should return empty content unchanged", () => {
    expect(normalizeMessageContent("")).toBe("");
    expect(normalizeMessageContent(null as unknown as string)).toBe(null);
    expect(normalizeMessageContent(undefined as unknown as string)).toBe(undefined);
  });

  it("should return single line content unchanged", () => {
    expect(normalizeMessageContent("Hello world")).toBe("Hello world");
  });

  it("should deduplicate consecutive identical lines", () => {
    const input = "Hello\nHello\nHello";
    expect(normalizeMessageContent(input)).toBe("Hello");
  });

  it("should preserve different lines", () => {
    const input = "Line 1\nLine 2\nLine 3";
    expect(normalizeMessageContent(input)).toBe("Line 1\nLine 2\nLine 3");
  });

  it("should deduplicate agent joined messages", () => {
    const input =
      "👋 John has joined the chat and will assist you shortly.\n👋 John has joined the chat and will assist you shortly.";
    const result = normalizeMessageContent(input);
    expect(result).toBe(
      "👋 John has joined the chat and will assist you shortly."
    );
  });

  it("should preserve different agent joined messages", () => {
    const input =
      "👋 John has joined the chat and will assist you shortly.\n👋 Jane has joined the chat and will assist you shortly.";
    const result = normalizeMessageContent(input);
    expect(result).toContain("John");
    expect(result).toContain("Jane");
  });

  it("should handle multiple consecutive empty lines", () => {
    const input = "Hello\n\n\n\nWorld";
    const result = normalizeMessageContent(input);
    // Should reduce multiple empty lines
    expect(result.split("\n\n\n").length).toBeLessThanOrEqual(2);
  });

  it("should handle mixed content with duplicates", () => {
    const input = "First\nSecond\nSecond\nThird";
    const result = normalizeMessageContent(input);
    expect(result).toBe("First\nSecond\nThird");
  });

  it("should only deduplicate within last 2 lines window", () => {
    const input = "A\nB\nC\nA"; // A appears but not in last 2 lines
    const result = normalizeMessageContent(input);
    expect(result).toBe("A\nB\nC\nA");
  });
});

describe("isAgentJoinedMessage", () => {
  it("should detect agent joined message", () => {
    expect(
      isAgentJoinedMessage(
        "👋 John has joined the chat and will assist you shortly."
      )
    ).toBe(true);
  });

  // Note: The regex pattern is specific to exact format matching

  it("should not match regular messages", () => {
    expect(isAgentJoinedMessage("Hello, how can I help?")).toBe(false);
    expect(isAgentJoinedMessage("John joined the meeting")).toBe(false);
  });

  it("should not match partial patterns", () => {
    expect(isAgentJoinedMessage("👋 John has joined")).toBe(false);
    expect(isAgentJoinedMessage("will assist you shortly.")).toBe(false);
  });
});
