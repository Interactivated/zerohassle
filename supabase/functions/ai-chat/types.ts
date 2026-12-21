// Types for the chat handler.

/**
 * A value whose shape is only known at run time: a row from one of the many
 * differently-shaped database queries the handler runs in parallel, or a JSON
 * payload from a model provider. This is the single place in the chat handler
 * where `any` is allowed; new code should describe its data with one of the
 * interfaces below instead.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Dynamic = any;

/** One stored chat message as the handler reads it. */
export interface ChatHistoryMessage {
  role: string;
  content: string;
  created_at?: string;
  is_human_agent?: boolean | null;
}

/** A knowledge document, or document chunk, returned by a search. */
export interface KnowledgeDoc {
  id: string;
  file_name?: string | null;
  content?: string | null;
  source_type?: string | null;
  source_url?: string | null;
  similarity?: number | null;
  /** Sort-only score for case-study questions. */
  boostedSimilarity?: number;
  [column: string]: unknown;
}

/** A CSV (product) row returned by a search. */
export interface CsvKnowledgeRow {
  id: string;
  file_name?: string | null;
  content_text?: string | null;
  row_data?: Record<string, string | undefined> | null;
  similarity?: number | null;
  [column: string]: unknown;
}

/** A tool in the format the model gateway expects. */
export interface ToolDefinition {
  type: string;
  function: { name: string; description?: string; parameters?: unknown };
}

/** A tool call the model asked for. */
export interface ToolCall {
  id?: string;
  function: { name: string; arguments: string };
}

/** Tickets handed back to the widget after a visitor verified their email. */
export interface RestoredTickets {
  email: string;
  tickets: Dynamic[];
  widgetId: string | null;
  conversationId: string | null;
}

/** A part of a Gemini response: text or a requested tool call. */
export interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
}
