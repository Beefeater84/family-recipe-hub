// HTTP entry point: POST /extract {"url": "..."} → recipe in the ADR 0001 format.
import { extractRecipe, UnsupportedLinkError } from './extract/index.ts';

export interface Env {
  OPENROUTER_API_KEY: string;
  ACCESS_TOKEN: string;
}

const fail = (status: number, message: string) => Response.json({ error: message }, { status });

// Hashes have equal length, so the comparison takes the same time for any wrong token.
async function sameToken(given: string, expected: string): Promise<boolean> {
  const digest = async (value: string) =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i]! ^ b[i]!;
  return difference === 0;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname !== '/extract') return fail(404, 'Not found');
    if (request.method !== 'POST') return fail(405, 'Use POST');
    // Without a token anyone could spend the family's OpenRouter credits.
    if (!env.ACCESS_TOKEN || !env.OPENROUTER_API_KEY) return fail(500, 'ACCESS_TOKEN or OPENROUTER_API_KEY is not set');
    const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1] ?? '';
    if (!await sameToken(token, env.ACCESS_TOKEN)) return fail(401, 'Wrong or missing token');

    const body = await request.json().catch(() => null) as { url?: unknown } | null;
    if (typeof body?.url !== 'string') return fail(400, 'Send JSON: {"url": "https://..."}');

    const started = Date.now();
    try {
      const { result, cost, error } = await extractRecipe(body.url, env.OPENROUTER_API_KEY);
      console.log(JSON.stringify({ source: result.source.value, status: result.status,
        recipes: result.recipes.length, cost, ms: Date.now() - started, error }));
      return Response.json(result);
    } catch (error) {
      if (error instanceof UnsupportedLinkError) return fail(400, error.message);
      console.error(error);
      return fail(502, 'Extraction failed');
    }
  },
};
