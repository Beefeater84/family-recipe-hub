// Checks a deployed copy: it refuses strangers and turns one short video into a recipe (about $0.002).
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

const started = Date.now();
const response = await send({ Authorization: `Bearer ${token}` });
const body = await response.json().catch(() => ({}));
const recipe = body.recipes?.[0];
check('returns a recipe', response.status === 200 && body.status === 'ok' && recipe?.ingredients.length > 0,
  recipe ? `"${recipe.title}", ${recipe.ingredients.length} ingredients, ${Math.round((Date.now() - started) / 1000)} s`
    : `HTTP ${response.status} ${body.error ?? body.status ?? ''}`);
