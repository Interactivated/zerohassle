/**
 * Shared chunking utilities for RAG optimization
 * Provides intelligent document chunking with overlap and context preservation
 */

// Approximate token count (1 token ≈ 4 chars for English)
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Split text into overlapping chunks for better semantic search
 * Uses paragraph/sentence boundaries when possible
 */
export function chunkDocument(
  content: string,
  options: {
    maxChunkTokens?: number;
    overlapTokens?: number;
    preserveParagraphs?: boolean;
  } = {}
): { content: string; tokenCount: number }[] {
  const {
    maxChunkTokens = 500,
    overlapTokens = 50,
    preserveParagraphs = true,
  } = options;

  const maxChunkChars = maxChunkTokens * 4;
  const overlapChars = overlapTokens * 4;

  if (!content || content.trim().length === 0) {
    return [];
  }

  // If content is small enough, return as single chunk
  if (content.length <= maxChunkChars) {
    return [{ content: content.trim(), tokenCount: estimateTokens(content) }];
  }

  const chunks: { content: string; tokenCount: number }[] = [];

  if (preserveParagraphs) {
    // Split by paragraphs first
    const paragraphs = content.split(/\n\n+/).filter(p => p.trim());
    let currentChunk = '';

    for (const paragraph of paragraphs) {
      const trimmedParagraph = paragraph.trim();
      
      // If paragraph itself is too large, split it by sentences
      if (trimmedParagraph.length > maxChunkChars) {
        // Flush current chunk first
        if (currentChunk.trim()) {
          chunks.push({
            content: currentChunk.trim(),
            tokenCount: estimateTokens(currentChunk),
          });
          currentChunk = '';
        }

        // Split large paragraph by sentences
        const sentenceChunks = splitBySentences(trimmedParagraph, maxChunkChars, overlapChars);
        chunks.push(...sentenceChunks);
        continue;
      }

      // Check if adding this paragraph would exceed limit
      const potentialLength = currentChunk.length + (currentChunk ? 2 : 0) + trimmedParagraph.length;
      
      if (potentialLength > maxChunkChars) {
        // Save current chunk with overlap
        if (currentChunk.trim()) {
          chunks.push({
            content: currentChunk.trim(),
            tokenCount: estimateTokens(currentChunk),
          });
          
          // Add overlap from end of current chunk
          const overlapText = getOverlapText(currentChunk, overlapChars);
          currentChunk = overlapText ? overlapText + '\n\n' + trimmedParagraph : trimmedParagraph;
        } else {
          currentChunk = trimmedParagraph;
        }
      } else {
        currentChunk += (currentChunk ? '\n\n' : '') + trimmedParagraph;
      }
    }

    // Don't forget the last chunk
    if (currentChunk.trim()) {
      chunks.push({
        content: currentChunk.trim(),
        tokenCount: estimateTokens(currentChunk),
      });
    }
  } else {
    // Simple sliding window approach
    let start = 0;
    while (start < content.length) {
      const end = Math.min(start + maxChunkChars, content.length);
      const chunk = content.slice(start, end).trim();
      
      if (chunk) {
        chunks.push({
          content: chunk,
          tokenCount: estimateTokens(chunk),
        });
      }

      // Move start forward, accounting for overlap
      start = end - overlapChars;
      if (start >= content.length - overlapChars) break;
    }
  }

  return chunks;
}

/**
 * Split text by sentences for large paragraphs
 */
function splitBySentences(
  text: string,
  maxChars: number,
  overlapChars: number
): { content: string; tokenCount: number }[] {
  // Split by common sentence endings
  const sentencePattern = /(?<=[.!?])\s+/g;
  const sentences = text.split(sentencePattern).filter(s => s.trim());
  
  const chunks: { content: string; tokenCount: number }[] = [];
  let currentChunk = '';

  for (const sentence of sentences) {
    const trimmedSentence = sentence.trim();
    
    // If single sentence is too long, split by words
    if (trimmedSentence.length > maxChars) {
      if (currentChunk.trim()) {
        chunks.push({
          content: currentChunk.trim(),
          tokenCount: estimateTokens(currentChunk),
        });
        currentChunk = '';
      }
      
      // Split by words
      const wordChunks = splitByWords(trimmedSentence, maxChars, overlapChars);
      chunks.push(...wordChunks);
      continue;
    }

    const potentialLength = currentChunk.length + (currentChunk ? 1 : 0) + trimmedSentence.length;
    
    if (potentialLength > maxChars) {
      if (currentChunk.trim()) {
        chunks.push({
          content: currentChunk.trim(),
          tokenCount: estimateTokens(currentChunk),
        });
        
        const overlapText = getOverlapText(currentChunk, overlapChars);
        currentChunk = overlapText ? overlapText + ' ' + trimmedSentence : trimmedSentence;
      } else {
        currentChunk = trimmedSentence;
      }
    } else {
      currentChunk += (currentChunk ? ' ' : '') + trimmedSentence;
    }
  }

  if (currentChunk.trim()) {
    chunks.push({
      content: currentChunk.trim(),
      tokenCount: estimateTokens(currentChunk),
    });
  }

  return chunks;
}

/**
 * Split text by words as last resort
 */
function splitByWords(
  text: string,
  maxChars: number,
  overlapChars: number
): { content: string; tokenCount: number }[] {
  const words = text.split(/\s+/).filter(w => w.trim());
  const chunks: { content: string; tokenCount: number }[] = [];
  let currentChunk = '';

  for (const word of words) {
    const potentialLength = currentChunk.length + (currentChunk ? 1 : 0) + word.length;
    
    if (potentialLength > maxChars && currentChunk) {
      chunks.push({
        content: currentChunk.trim(),
        tokenCount: estimateTokens(currentChunk),
      });
      
      const overlapText = getOverlapText(currentChunk, overlapChars);
      currentChunk = overlapText ? overlapText + ' ' + word : word;
    } else {
      currentChunk += (currentChunk ? ' ' : '') + word;
    }
  }

  if (currentChunk.trim()) {
    chunks.push({
      content: currentChunk.trim(),
      tokenCount: estimateTokens(currentChunk),
    });
  }

  return chunks;
}

/**
 * Get overlap text from the end of a chunk
 */
function getOverlapText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  
  // Try to break at word boundary
  const lastPortion = text.slice(-maxChars);
  const firstSpaceIndex = lastPortion.indexOf(' ');
  
  if (firstSpaceIndex > 0 && firstSpaceIndex < maxChars / 2) {
    return lastPortion.slice(firstSpaceIndex + 1);
  }
  
  return lastPortion;
}

/**
 * Flatten a JSON row into searchable text
 * Used for CSV data to enable semantic search
 */
export function flattenRowToText(row: Record<string, unknown>): string {
  const parts: string[] = [];
  
  for (const [key, value] of Object.entries(row)) {
    if (value === null || value === undefined) continue;
    
    const cleanKey = key.replace(/_/g, ' ').replace(/([A-Z])/g, ' $1').trim();
    const cleanValue = String(value).trim();
    
    if (cleanValue) {
      parts.push(`${cleanKey}: ${cleanValue}`);
    }
  }
  
  return parts.join('. ');
}

/**
 * Generate a summary of a chunk using AI (for long documents)
 * Returns null if content is short enough not to need summarization
 */
export async function generateChunkSummary(
  content: string,
  maxSummaryLength = 200
): Promise<string | null> {
  // Only summarize if content is substantial
  if (content.length < 500) return null;

  const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY');
  if (!LOVABLE_API_KEY) return null;

  try {
    const response = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${LOVABLE_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash-lite',
        messages: [
          {
            role: 'system',
            content: `You are a summarization assistant. Create a brief, keyword-rich summary of the provided content in ${maxSummaryLength} characters or less. Focus on key topics, entities, and concepts that would be useful for semantic search.`,
          },
          {
            role: 'user',
            content: content.slice(0, 4000), // Limit input
          },
        ],
        max_tokens: 100,
      }),
    });

    if (!response.ok) return null;

    const data = await response.json();
    return data.choices?.[0]?.message?.content?.slice(0, maxSummaryLength) || null;
  } catch (error) {
    console.error('[chunking] Error generating summary:', error);
    return null;
  }
}
