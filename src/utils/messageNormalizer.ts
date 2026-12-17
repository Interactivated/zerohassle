/**
 * Normalizes chat message content to fix display issues like duplicated lines.
 * 
 * This handles cases where system messages were accidentally inserted multiple times
 * and got concatenated into a single DB row (e.g., "Agent joined\nAgent joined\nAgent joined").
 */

// Pattern to detect "agent joined" style messages
const AGENT_JOINED_PATTERN = /👋\s*.+?\s+has joined the chat and will assist you shortly\./g;

/**
 * Normalizes message content by removing duplicate consecutive lines,
 * especially for system messages like "agent joined".
 */
export function normalizeMessageContent(content: string): string {
  if (!content) return content;
  
  // Check if this looks like a duplicated "joined" message
  const joinMatches = content.match(AGENT_JOINED_PATTERN);
  if (joinMatches && joinMatches.length > 1) {
    // If we found multiple identical "joined" messages, keep only the first unique one
    const uniqueMatches = [...new Set(joinMatches)];
    if (uniqueMatches.length === 1) {
      // All duplicates were identical - return just one
      return uniqueMatches[0];
    }
    // Different agents joined - keep all unique ones
    return uniqueMatches.join('\n');
  }
  
  // General deduplication for any repeated lines (within 3 lines)
  const lines = content.split('\n');
  if (lines.length <= 1) return content;
  
  const deduped: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    // Skip empty lines that are duplicated
    if (!trimmed && deduped.length > 0 && !deduped[deduped.length - 1].trim()) {
      continue;
    }
    // Skip if this exact line was in the last 2 entries
    const lastTwo = deduped.slice(-2).map(l => l.trim());
    if (trimmed && lastTwo.includes(trimmed)) {
      continue;
    }
    deduped.push(line);
  }
  
  return deduped.join('\n');
}

/**
 * Checks if a message content indicates an agent joined event.
 */
export function isAgentJoinedMessage(content: string): boolean {
  return AGENT_JOINED_PATTERN.test(content);
}
