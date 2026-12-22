// model.js — the crew's voice. Uses Omega (@future-agi/omega-core) with
// an OpenAI-compatible endpoint (local Ollama by default) to write a
// short human summary of each round. If the model is unreachable the
// crew falls back to a template summary and says so in the log — the
// patrol and repair work never depends on the model being up.
const PROVIDER_ID = 'local-ollama';

function extractText(result) {
  if (!result) return '';
  if (typeof result === 'string') return result;
  for (const candidate of [result.content, result.output, result.text, result.finalText, result.answer]) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate;
  }
  const messages = result.messages ?? result.transcript ?? [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const content = messages[i]?.content;
    if (typeof content === 'string' && content.trim()) return content;
    if (Array.isArray(content)) {
      const text = content.filter((p) => p?.type === 'text').map((p) => p.text).join(' ');
      if (text.trim()) return text;
    }
  }
  return '';
}

export async function summariseRound({ round, results, queue }) {
  const facts = results.map((r) => r.summary).join('; ');
  const open = queue.items.filter((i) => i.status === 'queued' || i.status === 'blocked').length;
  const fallback = { text: `Round ${round}: ${facts}. Open items: ${open}.`, modelUsed: false };
  const baseUrl = process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434/v1';
  const model = process.env.OLLAMA_MODEL || 'qwen2.5-coder:7b';
  try {
    const { chatCompletionsModel, runAgent } = await import('@future-agi/omega-core');
    const provider = chatCompletionsModel({ id: PROVIDER_ID, baseUrl, model, retry: false });
    const runPromise = runAgent(
      {
        name: 'Watcher',
        instructions: 'You are the night-shift watcher. Summarise the round in two short, honest sentences. Mention failures plainly.',
        model: PROVIDER_ID,
      },
      `Round ${round} facts: ${facts}. Open queue items: ${open}.`,
      { providers: [provider] },
    );
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('model call timed out')), 90_000));
    const result = await Promise.race([runPromise, timeout]);
    const text = extractText(result);
    if (text.trim().length > 0) return { text: text.trim(), modelUsed: true };
    return fallback;
  } catch {
    return fallback;
  }
}
