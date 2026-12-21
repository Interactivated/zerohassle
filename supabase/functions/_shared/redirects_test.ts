import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { DEFAULT_ALLOWED_REDIRECT_ORIGINS, isAllowedRedirect, resolveSafeRedirect } from "./redirects.ts";

const allowed = [...DEFAULT_ALLOWED_REDIRECT_ORIGINS, "https://*.preview.example.com", "http://localhost:8080"];
const fallback = "https://zerohassle.ai/change-password";

Deno.test("password reset redirects stay on allowed origins", () => {
  assertEquals(isAllowedRedirect("https://zerohassle.ai/change-password", allowed), true);
  assertEquals(isAllowedRedirect("https://www.zerohassle.ai/change-password?x=1", allowed), true);
  assertEquals(isAllowedRedirect("https://a.preview.example.com/change-password", allowed), true);
  assertEquals(isAllowedRedirect("http://localhost:8080/change-password", allowed), true);
});

Deno.test("foreign, look-alike and malformed redirects are refused", () => {
  for (const bad of [
    "https://evil.example/change-password",
    "https://zerohassle.ai.evil.example/change-password",
    "https://zerohassle.ai@evil.example/change-password",
    "https://evilzerohassle.ai/",
    "https://preview.example.com/",
    "http://zerohassle.ai/change-password",
    "javascript:alert(1)",
    "//evil.example",
    "/change-password",
    "",
    null,
    undefined,
  ]) {
    assertEquals(isAllowedRedirect(bad, allowed), false, String(bad));
  }
});

Deno.test("a refused redirect falls back to our own site", () => {
  assertEquals(resolveSafeRedirect("https://evil.example/x", allowed, fallback), fallback);
  assertEquals(resolveSafeRedirect("https://zerohassle.ai/change-password", allowed, fallback), "https://zerohassle.ai/change-password");
});
