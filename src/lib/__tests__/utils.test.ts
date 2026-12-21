import { describe, it, expect } from "vitest";
import { cn } from "../utils";

describe("cn (className utility)", () => {
  it("should merge class names correctly", () => {
    expect(cn("foo", "bar")).toBe("foo bar");
  });

  it("should handle conditional classes", () => {
    const on = true;
    const off = false;
    expect(cn("base", on && "active")).toBe("base active");
    expect(cn("base", off && "active")).toBe("base");
  });

  it("should handle undefined and null values", () => {
    expect(cn("base", undefined, null, "end")).toBe("base end");
  });

  it("should merge Tailwind classes correctly", () => {
    // tailwind-merge should handle conflicting classes
    expect(cn("p-2", "p-4")).toBe("p-4");
    expect(cn("bg-red-500", "bg-blue-500")).toBe("bg-blue-500");
  });

  it("should handle object syntax", () => {
    expect(cn("base", { active: true, disabled: false })).toBe("base active");
  });

  it("should handle array syntax", () => {
    expect(cn("base", ["item1", "item2"])).toBe("base item1 item2");
  });

  it("should handle empty inputs", () => {
    expect(cn()).toBe("");
    expect(cn("")).toBe("");
  });

  it("should preserve non-conflicting classes", () => {
    expect(cn("text-lg", "font-bold", "text-red-500")).toBe(
      "text-lg font-bold text-red-500"
    );
  });

  it("should handle responsive and state variants", () => {
    expect(cn("md:p-4", "lg:p-6")).toBe("md:p-4 lg:p-6");
    expect(cn("hover:bg-red-500", "focus:bg-blue-500")).toBe(
      "hover:bg-red-500 focus:bg-blue-500"
    );
  });
});
