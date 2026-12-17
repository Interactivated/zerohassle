// When a streamed ai-chat reply breaks: only re-ask the model (non-streaming
// fallback) if nothing was streamed yet; otherwise the server already has the
// reply, so load the persisted message instead of generating a duplicate.
export type StreamRecovery = "non_streaming_fallback" | "fetch_persisted_reply";
export function decideStreamRecovery(receivedDelta: boolean): StreamRecovery {
  return receivedDelta ? "fetch_persisted_reply" : "non_streaming_fallback";
}
