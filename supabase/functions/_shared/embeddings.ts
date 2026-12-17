/**
 * Shared embedding utilities for RAG (Retrieval Augmented Generation)
 *
 * Strategy:
 * - If a customer provides their own OpenAI key → use OpenAI embeddings API directly
 *   (text-embedding-3-small, 1536-dim).
 * - Otherwise → use Google's `gemini-embedding-001` via the Gemini v1beta REST API
 *   with the system API key. It returns 3072-dim vectors which we truncate to 1536
 *   to match the existing pgvector column (vector(1536)). Truncating high-dim vectors
 *   preserves cosine similarity, so comparisons against already-stored vectors stay valid.
 *
 * Note: we previously tried `text-embedding-004` on the v1 endpoint first and fell back
 * to gemini-embedding-001 on 404. Google removed text-embedding-004 from v1
 * (confirmed: "models/text-embedding-004 is not found for API version v1"), so we now
 * call gemini-embedding-001 directly to avoid a wasted preflight round-trip and 404 log spam.
 */

const GEMINI_EMBED_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent';

/**
 * Pad or truncate a vector to exactly targetDim dimensions.
 * Cosine similarity is preserved when truncating high-dimensional vectors.
 */
function normalizeVector(vec: number[], targetDim: number): number[] {
  if (vec.length === targetDim) return vec;
  if (vec.length > targetDim) return vec.slice(0, targetDim);
  return [...vec, ...new Array(targetDim - vec.length).fill(0)];
}

/**
 * Generate an embedding for a text string.
 * Returns a 1536-dimension vector or null on failure.
 */
export async function generateEmbedding(
  text: string,
  customApiKey?: string | null,
  customProvider?: string | null
): Promise<number[] | null> {
  if (!text || text.trim().length === 0) {
    console.warn('[embeddings] Empty text provided, skipping embedding generation');
    return null;
  }

  // gemini-embedding-001 supports large inputs; be conservative to keep latency predictable.
  const MAX_CHARS = 20000;
  const truncatedText = text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) : text;

  try {
    // --- Path A: customer's own OpenAI key ---
    if (customApiKey && customProvider === 'openai') {
      const response = await fetch('https://api.openai.com/v1/embeddings', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${customApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'text-embedding-3-small',
          input: truncatedText,
          dimensions: 1536,
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`[embeddings] OpenAI API error (${response.status}):`, errorText);
        return null;
      }

      const data = await response.json();
      const embedding = data?.data?.[0]?.embedding;
      if (!embedding || !Array.isArray(embedding)) {
        console.error('[embeddings] Invalid OpenAI response format:', data);
        return null;
      }
      return embedding; // already 1536-dim
    }

    // --- Path B: Gemini gemini-embedding-001 (system key) ---
    const geminiApiKey = Deno.env.get('GEMINI_API_KEY');
    if (!geminiApiKey) {
      console.error('[embeddings] GEMINI_API_KEY not set; cannot generate system embedding');
      return null;
    }

    const response = await fetch(`${GEMINI_EMBED_URL}?key=${geminiApiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: { parts: [{ text: truncatedText }] },
        taskType: 'RETRIEVAL_DOCUMENT',
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`[embeddings] Gemini API error (${response.status}):`, errorText);
      return null;
    }

    const data = await response.json();
    const values = data?.embedding?.values;

    if (!values || !Array.isArray(values)) {
      console.error('[embeddings] Invalid Gemini response format:', data);
      return null;
    }

    // Normalize to 1536 dims so pgvector column stays compatible
    // (truncates the 3072-dim gemini-embedding-001 output).
    return normalizeVector(values, 1536);
  } catch (error) {
    console.error('[embeddings] Error generating embedding:', error);
    return null;
  }
}

/**
 * Generate embeddings for multiple texts in batch
 * More efficient for processing multiple documents
 */
export async function generateEmbeddingsBatch(
  texts: string[],
  customApiKey?: string | null,
  customProvider?: string | null
): Promise<(number[] | null)[]> {
  // Process in parallel with concurrency limit
  const BATCH_SIZE = 5;
  const results: (number[] | null)[] = [];

  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    const batchResults = await Promise.all(
      batch.map(text => generateEmbedding(text, customApiKey, customProvider))
    );
    results.push(...batchResults);
  }

  return results;
}
