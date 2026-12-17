import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  const geminiApiKey = Deno.env.get("GEMINI_API_KEY");
  if (!geminiApiKey) {
    return new Response(JSON.stringify({ error: "GEMINI_API_KEY not set" }), {
      status: 500,
      headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
    });
  }

  // First: list available models to confirm the key works at all
  const listUrl = `https://generativelanguage.googleapis.com/v1/models?key=${geminiApiKey}`;
  const listRes = await fetch(listUrl);
  const listBody = await listRes.json();

  if (!listRes.ok) {
    return new Response(JSON.stringify({
      step: "list-models",
      status: listRes.status,
      error: listBody,
      keyPrefix: geminiApiKey.slice(0, 12) + "...",
    }), {
      status: 200,
      headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
    });
  }

  // Second: try v1beta which has broader model availability
  const listBetaUrl = `https://generativelanguage.googleapis.com/v1beta/models?key=${geminiApiKey}`;
  const listBetaRes = await fetch(listBetaUrl);
  const listBetaBody = await listBetaRes.json();

  // Third: try all embedding model variants
  const embedPayload = JSON.stringify({
    content: { parts: [{ text: "test embedding" }] },
    taskType: "RETRIEVAL_DOCUMENT",
  });

  const urls = {
    "text-embedding-004-v1": `https://generativelanguage.googleapis.com/v1/models/text-embedding-004:embedContent?key=${geminiApiKey}`,
    "text-embedding-004-v1beta": `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${geminiApiKey}`,
    "gemini-embedding-001-v1beta": `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${geminiApiKey}`,
    "text-embedding-004-v1beta-no-task": `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${geminiApiKey}`,
  };

  const embedResults: Record<string, unknown> = {};
  for (const [name, url] of Object.entries(urls)) {
    const body = name.includes("no-task")
      ? JSON.stringify({ content: { parts: [{ text: "test embedding" }] } })
      : embedPayload;
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body });
    const resBody = await res.json();
    embedResults[name] = { status: res.status, result: res.ok ? { dimensions: resBody?.embedding?.values?.length } : resBody };
  }

  return new Response(JSON.stringify({
    step: "embed-content",
    listV1Status: listRes.status,
    listV1betaStatus: listBetaRes.status,
    allModelsV1: listBody?.models?.map((m: { name: string }) => m.name),
    allModelsV1beta: listBetaBody?.models?.map((m: { name: string }) => m.name).filter((n: string) => n.includes("embed")),
    embedResults,
    keyPrefix: geminiApiKey.slice(0, 12) + "...",
  }), {
    status: 200,
    headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
  });
});
