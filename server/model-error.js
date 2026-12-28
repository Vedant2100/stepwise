// One plain sentence for every way the model provider can refuse a request. The provider's own wording
// (and its error types and dates in UTC) never reaches the learner; the details go to the server log.
export function modelFailure(status, data) {
  const type = data?.error?.type
  const raw = String(data?.error?.message ?? '')
  if (raw) console.error('model request failed:', status, type, raw)
  if (/usage limit|credit balance|billing/i.test(raw)) {
    // The provider says when access returns (in UTC). Pass the moment on, so the app can say it in the learner's own time.
    const at = raw.match(/(\d{4}-\d{2}-\d{2})(?:\D+(\d{2}:\d{2}))?\s*UTC/)
    const resetAt = at ? new Date(`${at[1]}T${at[2] ?? '00:00'}:00Z`) : null
    return { status: 503, code: 'out_of_credit', error: 'Stepwise has used up its AI allowance for now.', ...(resetAt && !isNaN(resetAt) && { resetAt: resetAt.toISOString() }) }
  }
  if (status === 429 || status === 529 || type === 'overloaded_error' || type === 'rate_limit_error') return { status: 503, code: 'busy', error: 'The AI is busy right now. Try again in a moment.' }
  if (status === 401 || status === 403) return { status: 500, code: 'key', error: 'Stepwise can’t reach its AI right now. Try again later.' }
  if (/too long|prompt is too long|max_tokens/i.test(raw)) return { status: 413, code: 'too_long', error: 'That’s too long for the AI to read at once. Try a shorter piece.' }
  return { status: 502, code: 'failed', error: 'The AI didn’t answer. Try again.' }
}
