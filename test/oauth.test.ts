import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import worker from '../src/worker.ts';
import { testDatabase } from './helpers.ts';

const APP = 'https://app.test';
const CALLBACK = 'https://chatgpt.com/connector/oauth/abc';

/** Cloudflare KV in memory. */
function testKv() {
  const items = new Map<string, { value: string; metadata: unknown }>();
  const read = (value: string | undefined, options: any) =>
    value === undefined ? null : (options?.type ?? options) === 'json' ? JSON.parse(value) : value;
  return {
    get: async (key: string, options?: any) => read(items.get(key)?.value, options),
    getWithMetadata: async (key: string, options?: any) =>
      ({ value: read(items.get(key)?.value, options), metadata: items.get(key)?.metadata ?? null }),
    put: async (key: string, value: string, options?: any) => { items.set(key, { value, metadata: options?.metadata }); },
    delete: async (key: string) => { items.delete(key); },
    list: async ({ prefix = '' } = {}) => ({ list_complete: true,
      keys: [...items].filter(([name]) => name.startsWith(prefix)).map(([name, { metadata }]) => ({ name, metadata })) }),
  };
}

const newEnv = () => ({ OPENROUTER_API_KEY: 'key', ACCESS_TOKEN: 'secret', DB: testDatabase(), OAUTH_KV: testKv() });
type TestEnv = ReturnType<typeof newEnv>;
const ctx = { waitUntil() {}, passThroughOnException() {}, props: {} };
const call = (env: TestEnv, path: string, init?: RequestInit) => worker.fetch(new Request(APP + path, init), env, ctx);
const form = (env: TestEnv, path: string, values: Record<string, string>, headers = {}) =>
  call(env, path, { method: 'POST', body: new URLSearchParams(values), headers });
const listTools = (env: TestEnv, token?: string) => call(env, '/mcp', {
  method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
    ...(token ? { Authorization: `Bearer ${token}` } : {}) },
});

/** Registers an assistant and opens the sign-in page, as ChatGPT does. */
async function openPage(env: TestEnv, clientName = 'ChatGPT') {
  const registered = await call(env, '/oauth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: clientName, redirect_uris: [CALLBACK], token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }) });
  assert.equal(registered.status, 201);
  const { client_id } = await registered.json() as any;
  const verifier = 'v'.repeat(64);
  const path = `/authorize?${new URLSearchParams({ response_type: 'code', client_id, redirect_uri: CALLBACK, state: 'state1',
    resource: `${APP}/mcp`, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })}`;
  const page = await call(env, path);
  assert.equal(page.status, 200);
  const html = await page.text();
  const answer = (values: Record<string, string>) => form(env, path,
    { handle: html.match(/name="handle" value="([^"]+)"/)![1]!, ...values },
    { Cookie: page.headers.getSetCookie().map(cookie => cookie.split(';')[0]).join('; '), Origin: APP });
  return { client_id, verifier, html, answer };
}

async function signIn(env: TestEnv) {
  const { client_id, verifier, answer } = await openPage(env);
  const back = await answer({ decision: 'approve', password: 'secret' });
  assert.equal(back.status, 302);
  const location = new URL(back.headers.get('Location')!);
  assert.equal(location.origin + location.pathname, CALLBACK);
  assert.equal(location.searchParams.get('state'), 'state1');
  assert.equal(location.searchParams.get('iss'), APP);
  const response = await form(env, '/oauth/token', { grant_type: 'authorization_code', client_id, code_verifier: verifier,
    code: location.searchParams.get('code')!, redirect_uri: CALLBACK, resource: `${APP}/mcp` });
  assert.equal(response.status, 200);
  const tokens = await response.json() as { access_token: string; refresh_token: string };
  return { ...tokens, refresh: () => form(env, '/oauth/token', { grant_type: 'refresh_token', client_id, refresh_token: tokens.refresh_token }) };
}

test('an assistant finds out where to sign in', async () => {
  const env = newEnv();
  const refused = await listTools(env);
  assert.equal(refused.status, 401);
  const address = refused.headers.get('WWW-Authenticate')!.match(/resource_metadata="([^"]+)"/)![1]!;
  const resource = await (await call(env, new URL(address).pathname)).json() as any;
  assert.equal(resource.resource, `${APP}/mcp`);
  assert.deepEqual(resource.authorization_servers, [APP]);
  const server = await (await call(env, '/.well-known/oauth-authorization-server')).json() as any;
  assert.equal(server.issuer, APP);
  assert.ok(server.code_challenge_methods_supported.includes('S256'));
});

test('the family password lets an assistant in', async () => {
  const env = newEnv();
  const { access_token, refresh } = await signIn(env);
  const tools = await listTools(env, access_token);
  assert.equal(tools.status, 200);
  assert.match(await tools.text(), /list_recipes/);
  assert.equal((await refresh()).status, 200);
  assert.equal((await listTools(env, 'secret')).status, 200); // the access token itself still works
  // The assistant's token is only for /mcp.
  assert.equal((await call(env, '/export', { headers: { Authorization: `Bearer ${access_token}` } })).status, 401);
});

test('a wrong password or a refusal gives no access', async t => {
  t.mock.method(console, 'warn', () => {});
  const env = newEnv();
  const { answer } = await openPage(env);
  for (const password of ['wrong', '']) {
    const again = await answer({ decision: 'approve', password });
    assert.equal(again.status, 403);
    assert.equal(again.headers.get('Location'), null);
    assert.match(await again.text(), /Wrong password/);
  }
  const denied = await answer({ decision: 'deny' });
  assert.equal(new URL(denied.headers.get('Location')!).searchParams.get('error'), 'access_denied');
});

test('a new ACCESS_TOKEN signs everyone out', async t => {
  t.mock.method(console, 'warn', () => {});
  const env = newEnv();
  const { access_token, refresh } = await signIn(env);
  env.ACCESS_TOKEN = 'changed';
  assert.equal((await listTools(env, access_token)).status, 401);
  assert.equal((await refresh()).status, 400);
});

test('the name of an assistant cannot inject code into the page', async () => {
  const { html } = await openPage(newEnv(), '<script>alert(1)</script>');
  assert.ok(!html.includes('<script>'));
});
