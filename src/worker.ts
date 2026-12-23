// HTTP entry point. Both addresses need the access token and return the ADR 0001 format:
// POST /extract {"url": "..."} for apps, /mcp for assistants (src/mcp.ts).
import { extractRecipe, UnsupportedLinkError } from './extract/index.ts';
import { serveMcp } from './mcp.ts';
import type { Extraction } from './recipe.ts';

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

async function extract(url: string, env: Env): Promise<Extraction> {
  const started = Date.now();
  const { result, cost, error } = await extractRecipe(url, env.OPENROUTER_API_KEY);
  console.log(JSON.stringify({ source: result.source.value, status: result.status,
    recipes: result.recipes.length, cost, ms: Date.now() - started, error }));
  return result;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname !== '/extract' && pathname !== '/mcp') return fail(404, 'Not found');
    if (pathname === '/extract' && request.method !== 'POST') return fail(405, 'Use POST');
    // Without a token anyone could spend the family's OpenRouter credits.
    if (!env.ACCESS_TOKEN || !env.OPENROUTER_API_KEY) return fail(500, 'ACCESS_TOKEN or OPENROUTER_API_KEY is not set');
    const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1] ?? '';
    if (!await sameToken(token, env.ACCESS_TOKEN)) return fail(401, 'Wrong or missing token');

    if (pathname === '/mcp') return serveMcp(request, url => extract(url, env));

    const body = await request.json().catch(() => null) as { url?: unknown } | null;
    if (typeof body?.url !== 'string') return fail(400, 'Send JSON: {"url": "https://..."}');
    try {
      return Response.json(await extract(body.url, env));
    } catch (error) {
      if (error instanceof UnsupportedLinkError) return fail(400, error.message);
      console.error(error);
      return fail(502, 'Extraction failed');
    }
  },
};
