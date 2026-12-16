// Stateless text contracts only. The runner owns fixture selection, the exact
// model/effort allowlist, pricing, reservations and any transport.
function check(ok) {
  if (!ok) throw new Error('Invalid benchmark request or response')
}
const positive = n => Number.isSafeInteger(n) && n > 0
const text = s => typeof s === 'string' && s.trim().length > 0 && !s.includes('\0')
const optionalCount = n => n === undefined || (Number.isSafeInteger(n) && n >= 0)

export function headers(provider, key) {
  check(typeof key === 'string' && /^[!-~]+$/.test(key))
  const common = {'Content-Type': 'application/json'}
  if (provider === 'openai') return {...common, Authorization: 'Bearer ' + key}
  if (provider === 'anthropic') return {...common, 'x-api-key': key, 'anthropic-version': '2026-10-21'}
  if (provider === 'google') return {...common, 'x-goog-api-key': key, 'Api-Revision': '2026-05-20'}
  throw new Error('Unknown benchmark provider')
}

export function buildRequest({provider, model, effort}, messages, maxOutputTokens) {
  check(Array.isArray(messages) && messages.length === 2 &&
    messages[0]?.role === 'system' && messages[1]?.role === 'user')
  const system = messages[0].content, input = messages[1].content
  check(text(system) && text(input) && text(model) && positive(maxOutputTokens))
  check(['low', 'medium', 'high', 'xhigh', 'max'].includes(effort))
  if (provider === 'openai') {
    check(model.startsWith('gpt-'))
    return {url: 'https://api.openai.com/v1/responses', body: {
      model, instructions: system, input, store: false, reasoning: {effort},
      text: {format: {type: 'json_object'}}, max_output_tokens: maxOutputTokens
    }}
  }
  if (provider === 'anthropic') {
    check(model.startsWith('claude-'))
    return {url: 'https://api.anthropic.com/v1/messages', body: {
      model, system, messages: [{role: 'user', content: input}], max_tokens: maxOutputTokens,
      thinking: {type: 'adaptive'}, output_config: {effort}
    }}
  }
  check(provider === 'google' && model.startsWith('gemini-') && effort !== 'max')
  return {url: 'https://generativelanguage.googleapis.com/v1beta/interactions', body: {
    model, system_instruction: system, input, store: false,
    generation_config: {thinking_level: effort, max_output_tokens: maxOutputTokens},
    response_format: {type: 'text', mime_type: 'application/json'}
  }}
}

function only(items, type, ignored = []) {
  check(Array.isArray(items) && items.every(item => item?.type === type || ignored.includes(item?.type)))
  const results = items.filter(item => item.type === type)
  check(results.length === 1)
  return results[0]
}

// Accept a single JSON object, optionally surrounded by one complete Markdown
// fence. Never extract an object from a longer answer or log parse errors.
function parseDraft(value) {
  check(text(value) && value.length <= 16000)
  const trimmed = value.trim()
  const fence = /^```(?:json)?[ \t]*\r?\n([\s\S]+)\r?\n```$/i.exec(trimmed)
  let draft
  try {
    draft = JSON.parse(fence ? fence[1] : trimmed)
  } catch {
    throw new Error('Invalid benchmark JSON')
  }
  check(draft && typeof draft === 'object' && !Array.isArray(draft) && Object.keys(draft).length === 1)
  if (Object.hasOwn(draft, 'gap')) {
    check(text(draft.gap) && draft.gap.length <= 300)
  } else {
    const parts = draft.paragraphs
    check(Array.isArray(parts) && parts.length > 0 && parts.length <= 6 &&
      parts.every(part => text(part?.source) && text(part.text) && Object.keys(part).length === 2) &&
      JSON.stringify(parts).length <= 5000)
  }
  return draft
}

// Responses may resolve an alias to a dated snapshot. Preserve the reported
// identity so a change between runs is visible in the benchmark export.
function matchesModel(provider, model, actual) {
  if (!text(model) || !text(actual)) return false
  if (actual === model) return true
  if (provider !== 'openai' || !actual.startsWith(model + '-')) return false
  const date = actual.slice(model.length + 1)
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0,10) === date
}

export function parseResponse({provider, model}, raw) {
  check(matchesModel(provider, model, raw?.model) && raw.usage && raw.error == null)
  const u = raw.usage
  let value, inputTokens = u.input_tokens, outputTokens = u.output_tokens
  if (provider === 'openai') {
    check(raw.status === 'completed' && raw.incomplete_details == null)
    const message = only(raw.output, 'message', ['reasoning'])
    check(message.role === 'assistant' && message.status === 'completed')
    value = only(message.content, 'output_text').text
    // OpenAI and Anthropic already include internal reasoning in output_tokens.
    check(u.total_tokens === undefined || u.total_tokens === inputTokens + outputTokens)
  } else if (provider === 'anthropic') {
    check(raw.role === 'assistant' && raw.stop_reason === 'end_turn')
    value = only(raw.content, 'text', ['thinking', 'redacted_thinking']).text
    // Count cache hits at the full input price. No cache writes were requested.
    check(optionalCount(u.cache_read_input_tokens) && positive(inputTokens) &&
      (u.cache_creation_input_tokens === undefined || u.cache_creation_input_tokens === 0))
    inputTokens += u.cache_read_input_tokens ?? 0
  } else {
    check(provider === 'google' && raw.status === 'completed')
    value = only(only(raw.steps, 'model_output', ['thought']).content, 'text').text
    // Interactions reports output and thought counts separately. An absent
    // thought count is only safe when the reported total confirms zero.
    check(positive(u.total_output_tokens) && optionalCount(u.total_thought_tokens) &&
      (u.total_tool_use_tokens === undefined || u.total_tool_use_tokens === 0))
    inputTokens = u.total_input_tokens
    outputTokens = u.total_output_tokens + (u.total_thought_tokens ?? 0)
    check(positive(u.total_tokens) && u.total_tokens === inputTokens + outputTokens)
  }
  check(positive(inputTokens) && positive(outputTokens) && positive(inputTokens + outputTokens))
  return {draft: parseDraft(value), inputTokens, outputTokens, model: raw.model}
}
