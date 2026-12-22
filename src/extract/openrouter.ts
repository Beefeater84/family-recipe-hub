// The two OpenRouter calls of the extraction process (doc/adr/0002-video-extraction-process.md).
const API = 'https://openrouter.ai/api/v1';

export class OpenRouterError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.retryable = retryable;
  }
}

export interface Answer<T> { value: T; cost: number }

async function post(path: string, apiKey: string, body: unknown, timeoutMs: number): Promise<any> {
  let status: number;
  let json: any;
  try {
    const response = await fetch(`${API}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs), // also covers reading the body
    });
    status = response.status;
    json = await response.json();
  } catch (error) {
    throw new OpenRouterError(`${path}: ${error}`, true);
  }
  if (status >= 400) {
    // A bad key (401), no credits (402) or a bad request will not fix themselves.
    const retryable = status === 408 || status === 429 || status >= 500;
    throw new OpenRouterError(`${path}: HTTP ${status} ${json?.error?.message ?? ''}`.trim(), retryable);
  }
  return json;
}

export type FetchEngine = 'exa' | 'firecrawl';

export interface PageAnswer {
  content: string;
  /** False when the helper model answered without calling the tool. */
  called: boolean;
}

/** Reads a page with the built-in web_fetch tool. The cheap model is only there to call the tool. */
export async function webFetch(url: string, engine: FetchEngine, apiKey: string, timeoutMs: number): Promise<Answer<PageAnswer>> {
  const json = await post('/responses', apiKey, {
    model: 'google/gemini-2.5-flash-lite',
    input: `Call the web fetch tool exactly once on this URL: ${url}\nThen reply only "ok".`,
    tools: [{ type: 'openrouter:web_fetch', parameters: { engine } }],
  }, timeoutMs);
  const item = json.output?.find((part: any) => part.type === 'openrouter:web_fetch');
  const content = item?.status === 'completed' ? item.content ?? '' : '';
  return { value: { content, called: Boolean(item) }, cost: json.usage?.cost ?? 0 };
}

/** Asks a model for a JSON answer and returns its raw text. */
export async function chatJson(model: string, system: string, user: string, apiKey: string, timeoutMs: number): Promise<Answer<string>> {
  const json = await post('/chat/completions', apiKey, {
    model,
    temperature: 0,
    response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
  }, timeoutMs);
  const text = json.choices?.[0]?.message?.content;
  if (!text) throw new OpenRouterError(`/chat/completions: empty answer ${json.error?.message ?? ''}`.trim(), true);
  return { value: text, cost: json.usage?.cost ?? 0 };
}
