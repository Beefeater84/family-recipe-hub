// Checks a deployed copy: it refuses strangers and returns the recipe of one short video.
// The first run extracts and saves it (about $0.002), later runs get the saved one for free.
// Run: npm run smoke -- https://<name>.<subdomain>.workers.dev
// Takes ACCESS_TOKEN from .env.
const address = process.argv[2]?.replace(/\/+$/, '');
const token = process.env.ACCESS_TOKEN;
if (!address || !token) {
  console.error('Usage: npm run smoke -- <address>   (ACCESS_TOKEN must be set in .env)');
  process.exit(1);
}
const VIDEO = 'https://youtube.com/shorts/Sigy-np_jmU';

const send = headers => fetch(`${address}/extract`, {
  method: 'POST', headers, body: JSON.stringify({ url: VIDEO }), signal: AbortSignal.timeout(180_000),
});
function check(name, ok, details = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${details}`);
  if (!ok) process.exitCode = 1;
}

const stranger = await send({});
check('refuses a request without the token', stranger.status === 401, `HTTP ${stranger.status}`);

const listTools = headers => fetch(`${address}/mcp`, {
  method: 'POST', signal: AbortSignal.timeout(30_000),
  headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
});
const mcpStranger = await listTools({});
check('MCP refuses a request without the token', mcpStranger.status === 401, `HTTP ${mcpStranger.status}`);
const signIn = await fetch(`${address}/.well-known/oauth-authorization-server`, { signal: AbortSignal.timeout(30_000) });
const { issuer } = await signIn.json().catch(() => ({}));
check('MCP offers the sign-in page', issuer === new URL(address).origin, `HTTP ${signIn.status}`);
const mcp = await listTools({ Authorization: `Bearer ${token}` });
check('MCP lists its tools', mcp.status === 200 && (await mcp.text()).includes('list_recipes'), `HTTP ${mcp.status}`);

const started = Date.now();
const response = await send({ Authorization: `Bearer ${token}` });
const body = await response.json().catch(() => ({}));
const recipe = body.recipes?.[0];
check('the recipe is in the database', body.saved === true);
check('returns a recipe', response.status === 200 && body.status === 'ok' && recipe?.ingredients.length > 0,
  recipe ? `"${recipe.title}", ${recipe.ingredients.length} ingredients, ${Math.round((Date.now() - started) / 1000)} s`
    : `HTTP ${response.status} ${body.error ?? body.status ?? ''}`);

const read = path => fetch(address + path, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
const list = await read('/recipes');
const { recipes = [] } = await list.json().catch(() => ({}));
check('lists the saved recipes', recipes.some(item => item.id === recipe?.id), `HTTP ${list.status}, ${recipes.length} recipes`);
const one = await read(`/recipes/${recipe?.id}`);
const saved = await one.json().catch(() => ({}));
check('opens a saved recipe', saved.recipe?.ingredients.length === recipe?.ingredients.length, `HTTP ${one.status}`);

const exported = await read('/export');
const file = await exported.text();
check('exports the collection', exported.status === 200 && file.includes(recipe?.id), `HTTP ${exported.status}, ${file.length} characters`);
// Everything in the file is already saved, so this changes nothing.
const imported = await fetch(`${address}/import`, {
  method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: file, signal: AbortSignal.timeout(30_000),
});
const { added, skipped } = await imported.json().catch(() => ({}));
check('imports it back without duplicates', added === 0 && skipped > 0, `HTTP ${imported.status}, added ${added}, skipped ${skipped}`);
