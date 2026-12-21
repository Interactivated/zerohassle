import { assertEquals, assertMatch } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { attachmentPath, isUuid, MAX_ATTACHMENT_BYTES, validateAttachment } from "./validation.ts";

Deno.test("allowed files pass and get their type from the extension", () => {
  assertEquals(validateAttachment({ name: "Photo.JPG", type: "image/jpeg", size: 1000 }), { ok: true, extension: "jpg", contentType: "image/jpeg" });
  assertEquals(validateAttachment({ name: "notes.txt", type: "", size: 10 }), { ok: true, extension: "txt", contentType: "text/plain" });
});

Deno.test("files over 10MB and empty files are refused", () => {
  assertEquals(validateAttachment({ name: "a.pdf", type: "application/pdf", size: MAX_ATTACHMENT_BYTES + 1 }).ok, false);
  assertEquals(validateAttachment({ name: "a.pdf", type: "application/pdf", size: 0 }).ok, false);
  assertEquals(validateAttachment({ name: "a.pdf", type: "application/pdf", size: MAX_ATTACHMENT_BYTES }).ok, true);
});

Deno.test("scripts, web pages and mislabelled files are refused", () => {
  for (const name of ["page.html", "image.svg", "run.exe", "code.js", "noextension", "photo.png.html"]) {
    assertEquals(validateAttachment({ name, type: "", size: 10 }).ok, false, name);
  }
  assertEquals(validateAttachment({ name: "photo.png", type: "text/html", size: 10 }).ok, false);
});

Deno.test("files are stored in the conversation's or the ticket's own folder", () => {
  const id = "11111111-2222-4333-8444-555555555555";
  assertMatch(attachmentPath({ conversationId: id }, "png", 5), new RegExp(`^${id}/5-[0-9a-f]{8}\\.png$`));
  assertMatch(attachmentPath({ ticketId: id }, "pdf", 5), new RegExp(`^ticket-${id}/5-[0-9a-f]{8}\\.pdf$`));
  assertEquals(isUuid(id), true);
  assertEquals(isUuid("../other"), false);
});
