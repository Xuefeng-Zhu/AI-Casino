// Only read the content channel. In particular, never retain or log reasoning deltas.
async function* events(body: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pending = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      pending += decoder.decode(value, { stream: !done });
      // Network chunks can split both UTF-8 characters and SSE event boundaries.
      const frames = pending.split(/\r?\n\r?\n/);
      pending = frames.pop()!;
      if (done && pending) frames.push(pending);
      if (pending.length > 262144) throw Error('Incomplete answer');
      for (const frame of frames) {
        const data = frame
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).replace(/^ /, ''))
          .join('\n');
        if (data) yield data;
      }
      if (done) return;
    }
  } catch {
    // Network and decoding errors may contain provider payloads.
    if (signal.aborted) throw Object.assign(Error('Hedra timeout'), { name: 'TimeoutError' });
    throw Error('Incomplete answer');
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// Normalize a single streamed choice to the same validation path as a JSON reply.
// A finish chunk alone is insufficient: usage or a terminal error may still follow.
export async function readHedraStream(response: Response, model: string, signal: AbortSignal) {
  if (!response.body || !/^text\/event-stream(?:;|$)/i.test(response.headers.get('content-type') ?? ''))
    throw Error('Incomplete answer');
  let content = '';
  let finish: string | undefined;
  let verified = false;
  let usage: { prompt_tokens?: number; completion_tokens?: number } | undefined;
  for await (const data of events(response.body, signal)) {
    if (data.trim() === '[DONE]') {
      if (!verified) throw Error('Unverified model');
      if (!finish) throw Error('Incomplete answer');
      return { model, usage, choices: [{ finish_reason: finish, message: { content } }] };
    }
    let chunk;
    try {
      chunk = JSON.parse(data);
    } catch {
      throw Error('Incomplete answer');
    }
    if (chunk?.error?.code === 'DEADLINE_EXCEEDED')
      throw Object.assign(Error('Hedra timeout'), { name: 'TimeoutError' });
    if (chunk?.error || !Array.isArray(chunk?.choices)) throw Error('Incomplete answer');
    if (chunk.model !== undefined) {
      if (chunk.model !== model) throw Error('Unverified model');
      verified = true;
    }
    if (chunk.usage)
      usage = { prompt_tokens: chunk.usage.prompt_tokens, completion_tokens: chunk.usage.completion_tokens };
    if (!chunk.choices.length && chunk.usage) continue;
    const choice = chunk.choices[0];
    if (finish || chunk.choices.length !== 1 || !choice || (choice.index !== undefined && choice.index !== 0))
      throw Error('Incomplete answer');
    const delta = choice.delta?.content;
    if (delta != null) {
      if (typeof delta !== 'string' || content.length + delta.length > 65536) throw Error('Incomplete answer');
      content += delta;
    }
    if (choice.finish_reason != null) {
      if (!['stop', 'length'].includes(choice.finish_reason)) throw Error('Incomplete answer');
      finish = choice.finish_reason;
    }
  }
  throw Error('Incomplete answer');
}
