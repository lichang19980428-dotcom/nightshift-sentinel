// model.js — the crew's voice. Uses Omega (@future-agi/omega-core) with
// an OpenAI-compatible endpoint (local Ollama by default) to write a
// short human summary of each round. If the model is unreachable the
// crew falls back to a template summary and says so in the log — the
// patrol and repair work never depends on the model being up.
export async function summariseRound({ round, results, queue }) {
  const facts = results.map((r) => r.summary).join('; ');
  const open = queue.items.filter((i) => i.status === 'queued' || i.status === 'blocked').length;
  const fallback = { text: `Round ${round}: ${facts}. Open items: ${open}.`, modelUsed: false };
  const baseUrl = process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434/v1';
  const model = process.env.OLLAMA_MODEL || 'qwen2.5-coder:7b';
  try {
    const { chatCompletionsModel, runAgent } = await import('@future-agi/omega-core');
    const provider = chatCompletionsModel({ baseUrl, model });
    const result = await runAgent({
      model: provider,
      name: 'watcher- summariser',
      instructions: 'You are the night-shift watcher. Summarise the round in two short, honest sentences. Mention failures plainly.',
      input: `Round ${round} facts: ${facts}. Open queue items: ${open}.`,
      maxTurns: 1,
    });
    const text = typeof result === 'string' ? result : (result?.output ?? result?.text ?? '');
    if (text && String(text).trim().length > 0) return { text: String(text).trim(), modelUsed: true };
    return fallback;
  } catch {
    return fallback;
  }
}
