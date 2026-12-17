import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  storeTickets,
  getStoredTickets,
  getVerifiedEmail,
  clearStoredTickets,
  updateStoredTickets,
} from "../ticketStorage";

// Mock visitorSession to return consistent session ID
vi.mock("../visitorSession", () => ({
  getVisitorSessionId: () => "mock-session-id-12345",
}));

describe("Ticket Storage", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  const mockTickets = [
    { id: "ticket-1", subject: "Test Ticket 1", status: "open" },
    { id: "ticket-2", subject: "Test Ticket 2", status: "closed" },
  ];

  describe("storeTickets", () => {
    it("should store tickets in localStorage", () => {
      storeTickets("widget-123", mockTickets, "test@example.com");

      const stored = localStorage.getItem("zh_tickets_widget-123");
      expect(stored).toBeDefined();

      const parsed = JSON.parse(stored!);
      expect(parsed.tickets).toEqual(mockTickets);
      expect(parsed.email).toBe("test@example.com");
    });

    it("should store email separately", () => {
      storeTickets("widget-123", mockTickets, "test@example.com");
      expect(localStorage.getItem("zh_verified_email_widget-123")).toBe(
        "test@example.com"
      );
    });

    it("should include timestamp", () => {
      const before = Date.now();
      storeTickets("widget-123", mockTickets, "test@example.com");
      const after = Date.now();

      const stored = JSON.parse(localStorage.getItem("zh_tickets_widget-123")!);
      expect(stored.timestamp).toBeGreaterThanOrEqual(before);
      expect(stored.timestamp).toBeLessThanOrEqual(after);
    });

    it("should handle empty widgetId gracefully", () => {
      expect(() => storeTickets("", mockTickets, "test@example.com")).not.toThrow();
    });
  });

  describe("getStoredTickets", () => {
    it("should return null for non-existent widget", () => {
      expect(getStoredTickets("nonexistent")).toBeNull();
    });

    it("should return stored tickets data", () => {
      storeTickets("widget-123", mockTickets, "test@example.com");

      const result = getStoredTickets("widget-123");
      expect(result).not.toBeNull();
      expect(result!.tickets).toEqual(mockTickets);
      expect(result!.email).toBe("test@example.com");
    });

    it("should return null for empty widgetId", () => {
      expect(getStoredTickets("")).toBeNull();
    });
  });

  describe("getVerifiedEmail", () => {
    it("should return null for non-existent widget", () => {
      expect(getVerifiedEmail("nonexistent")).toBeNull();
    });

    it("should return verified email", () => {
      storeTickets("widget-123", mockTickets, "test@example.com");
      expect(getVerifiedEmail("widget-123")).toBe("test@example.com");
    });

    it("should return null for empty widgetId", () => {
      expect(getVerifiedEmail("")).toBeNull();
    });
  });

  describe("clearStoredTickets", () => {
    it("should remove stored tickets", () => {
      storeTickets("widget-123", mockTickets, "test@example.com");

      clearStoredTickets("widget-123");

      expect(getStoredTickets("widget-123")).toBeNull();
      expect(getVerifiedEmail("widget-123")).toBeNull();
    });

    it("should handle non-existent widget gracefully", () => {
      expect(() => clearStoredTickets("nonexistent")).not.toThrow();
    });

    it("should handle empty widgetId gracefully", () => {
      expect(() => clearStoredTickets("")).not.toThrow();
    });
  });

  describe("updateStoredTickets", () => {
    it("should update existing tickets", () => {
      storeTickets("widget-123", mockTickets, "test@example.com");

      const updatedTickets = [
        { id: "ticket-1", subject: "Updated Ticket", status: "resolved" },
      ];
      updateStoredTickets("widget-123", updatedTickets);

      const result = getStoredTickets("widget-123");
      expect(result!.tickets).toEqual(updatedTickets);
      expect(result!.email).toBe("test@example.com"); // Email preserved
    });

    it("should not create new entry if none exists", () => {
      updateStoredTickets("nonexistent", mockTickets);
      expect(getStoredTickets("nonexistent")).toBeNull();
    });
  });
});
