// HTTP entry point for apps (doc/api.md) and, at /mcp, for assistants (src/mcp.ts).
// Every address needs the access token; /mcp also takes an OAuth sign-in (src/oauth.ts). Recipes are in the ADR 0001 format.
import { extractRecipe, findVideo, UnsupportedLinkError } from './extract/index.ts';
import { serveMcp } from './mcp.ts';
import { isOAuthPath, sameToken, serveOAuth, serveProtected } from './oauth.ts';
import type { Extraction } from './recipe.ts';
import { deleteRecipe, findSaved, getRecipe, listRecipes, save, type Database } from './store.ts';
import { exportRecipes, importRecipes, ImportFileError } from './transfer.ts';

export interface Env {
  OPENROUTER_API_KEY: string;
  ACCESS_TOKEN: string;
  DB: Database;
  /** Cloudflare KV with the OAuth sign-ins. Without it only the access token works. */
  OAUTH_KV?: unknown;
}

const fail = (status: number, message: string) => Response.json({ error: message }, { status });

// A broken database must not cost the family the recipe: it is still extracted and returned, with "saved": false.
async function extract(url: string, env: Env): Promise<Extraction> {
  const started = Date.now();
  const link = await findVideo(url);
  // One video has many addresses, so a repeated link is recognised by the video ID.
  const sourceKey = `${link.platform}:${link.id}`;
  try {
    const known = await findSaved(env.DB, sourceKey);
    if (known) {
      console.log(JSON.stringify({ source: known.source.value, status: 'already_saved', recipes: known.recipes.length }));
      return known;
    }
  } catch (error) {
    console.error('Could not read the database', error);
  }
  const { result, cost, error } = await extractRecipe(link, env.OPENROUTER_API_KEY);
  if (result.status === 'ok') {
    try {
      await save(env.DB, sourceKey, result);
      result.saved = true;
    } catch (error) {
      console.error('Could not save the recipe', error);
      result.saved = false;
    }
  }
  console.log(JSON.stringify({ source: result.source.value, status: result.status,
    recipes: result.recipes.length, saved: result.saved, cost, ms: Date.now() - started, error }));
  return result;
}

export default {
  async fetch(request: Request, env: Env, ctx?: unknown): Promise<Response> {
    const { pathname } = new URL(request.url);
    const recipeId = pathname.match(/^\/recipes\/([\w-]+)$/)?.[1];
    const isRead = pathname === '/recipes' || pathname === '/export' || recipeId !== undefined;
    const isWrite = pathname === '/extract' || pathname === '/import';
    const isOAuth = env.OAUTH_KV !== undefined && isOAuthPath(pathname);
    if (!isRead && !isWrite && !isOAuth && pathname !== '/mcp') return fail(404, 'Not found');
    if (isWrite && request.method !== 'POST') return fail(405, 'Use POST');
    if (isRead && request.method !== 'GET') return fail(405, 'Use GET');
    // Without a token anyone could spend the family's OpenRouter credits.
    if (!env.ACCESS_TOKEN || !env.OPENROUTER_API_KEY) return fail(500, 'ACCESS_TOKEN or OPENROUTER_API_KEY is not set');
    if (isOAuth) return serveOAuth(request, env, ctx);

    const mcp = () => serveMcp(request, {
      extract: url => extract(url, env),
      list: () => listRecipes(env.DB),
      get: id => getRecipe(env.DB, id),
      remove: id => deleteRecipe(env.DB, id),
    });
    const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1] ?? '';
    if (!await sameToken(token, env.ACCESS_TOKEN)) {
      if (pathname === '/mcp' && env.OAUTH_KV !== undefined) return serveProtected(request, env, ctx, mcp);
      return fail(401, 'Wrong or missing token');
    }
    if (pathname === '/mcp') return mcp();

    if (isRead) {
      try {
        if (pathname === '/export') {
          return new Response(await exportRecipes(env.DB), { headers: {
            'Content-Type': 'application/json',
            'Content-Disposition': `attachment; filename="recipes-${new Date().toISOString().slice(0, 10)}.json"`,
          } });
        }
        if (!recipeId) return Response.json({ recipes: await listRecipes(env.DB) });
        const saved = await getRecipe(env.DB, recipeId);
        return saved ? Response.json(saved) : fail(404, 'No such recipe');
      } catch (error) {
        console.error('Could not read the database', error);
        return fail(502, 'Could not read the database');
      }
    }

    const body = await request.json().catch(() => null) as { url?: unknown } | null;
    if (pathname === '/import') {
      try {
        return Response.json(await importRecipes(env.DB, body));
      } catch (error) {
        if (error instanceof ImportFileError) return fail(400, error.message);
        console.error('Could not import', error);
        return fail(502, 'Could not write to the database');
      }
    }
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
