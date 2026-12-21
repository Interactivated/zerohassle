import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isTicketAttachmentUrl } from "./attachment.ts";

const T = "11111111-2222-4333-8444-555555555555";
const BACKEND = "https://x.supabase.co";
const ok = (url: string, backend: string | undefined = BACKEND) => isTicketAttachmentUrl(url, T, backend);

Deno.test("only links into this ticket's attachment folder are accepted", () => {
  assertEquals(ok(`https://x.supabase.co/storage/v1/object/sign/chat-attachments/ticket-${T}/1.png?token=a`), true);
  assertEquals(ok(`https://x.supabase.co/storage/v1/object/sign/chat-attachments/ticket-other/1.png`), false);
  assertEquals(ok(`https://x.supabase.co/storage/v1/object/sign/chat-attachments/ticket-${T}/../../a`), false);
  assertEquals(ok("https://evil.example/login"), false);
  assertEquals(ok("javascript:alert(1)"), false);
});

Deno.test("the link must be on this backend's own origin, not just have the right path", () => {
  const path = `/storage/v1/object/sign/chat-attachments/ticket-${T}/1.png`;
  assertEquals(ok(`https://evil.example${path}`), false);
  assertEquals(ok(`https://x.supabase.co.evil.example${path}`), false);
  assertEquals(ok(`https://x.supabase.co@evil.example${path}`), false);
  assertEquals(ok(`http://x.supabase.co${path}`), false);
  assertEquals(ok(`https://x.supabase.co:8443${path}`), false);
  assertEquals(ok(`https://x.supabase.co/redirect${path}`), false);
  assertEquals(ok(`https://x.supabase.co${path}`, "https://x.supabase.co/"), true);
  assertEquals(ok(`https://x.supabase.co${path}`, "not a url"), false);
  assertEquals(ok(`https://x.supabase.co${path}`, ""), false);
});
