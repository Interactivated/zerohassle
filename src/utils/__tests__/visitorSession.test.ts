import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  getVisitorSessionId,
  getSignedToken,
  setSignedToken,
  clearVisitorSession,
  setSupabaseConfig,
  getSessionHeadersSync,
} from "../visitorSession";

describe("Visitor Session Management", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe("getVisitorSessionId", () => {
    it("should generate a new session ID if none exists", () => {
      const sessionId = getVisitorSessionId();
      expect(sessionId).toBeDefined();
      expect(typeof sessionId).toBe("string");
      expect(sessionId.length).toBeGreaterThan(0);
    });

    it("should return the same session ID on subsequent calls", () => {
      const firstId = getVisitorSessionId();
      const secondId = getVisitorSessionId();
      expect(firstId).toBe(secondId);
    });

    it("should persist session ID in localStorage", () => {
      const sessionId = getVisitorSessionId();
      const storedId = localStorage.getItem("zh_visitor_session_id");
      expect(storedId).toBe(sessionId);
    });

    it("should generate session ID with fingerprint component", () => {
      const sessionId = getVisitorSessionId();
      // Should contain UUID and fingerprint separated by dash
      expect(sessionId).toContain("-");
    });
  });

  describe("getSignedToken / setSignedToken", () => {
    it("should return null when no token is stored", () => {
      expect(getSignedToken()).toBeNull();
    });

    it("should store and retrieve signed token", () => {
      const token = "test-session-id.test-signature";
      setSignedToken(token);
      expect(getSignedToken()).toBe(token);
    });

    it("should persist token in localStorage", () => {
      const token = "session.signature";
      setSignedToken(token);
      expect(localStorage.getItem("zh_visitor_signed_token")).toBe(token);
    });
  });

  describe("clearVisitorSession", () => {
    it("should clear session ID from localStorage", () => {
      getVisitorSessionId(); // Create a session
      setSignedToken("test.token");

      clearVisitorSession();

      expect(localStorage.getItem("zh_visitor_session_id")).toBeNull();
      expect(localStorage.getItem("zh_visitor_signed_token")).toBeNull();
    });
  });

  describe("setSupabaseConfig", () => {
    it("should set Supabase configuration", () => {
      // Should not throw
      expect(() =>
        setSupabaseConfig("https://test.supabase.co", "test-key")
      ).not.toThrow();
    });
  });

  describe("getSessionHeadersSync", () => {
    it("should return headers with session ID", () => {
      const headers = getSessionHeadersSync();
      expect(headers["x-visitor-session-id"]).toBeDefined();
    });

    it("should include signed token if available", () => {
      setSignedToken("session.signature");
      const headers = getSessionHeadersSync();
      expect(headers["x-visitor-session-token"]).toBe("session.signature");
    });

    it("should not include signed token if not set", () => {
      localStorage.clear();
      getVisitorSessionId(); // Generate new session without signed token
      const headers = getSessionHeadersSync();
      expect(headers["x-visitor-session-token"]).toBeUndefined();
    });
  });
});
