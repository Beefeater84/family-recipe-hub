// OAuth sign-in for assistants that cannot send the access token themselves (ChatGPT).
// The person opens our page, enters ACCESS_TOKEN as the family password, and the assistant gets its own token.
import {
  AuthorizationError, CimdFetchError, OAuthAuthorizationServer, OAuthError, OAuthResourceServer,
} from '@cloudflare/workers-oauth-provider';

export interface OAuthEnv {
  ACCESS_TOKEN: string;
  OAUTH_KV?: unknown;
}

/** Stored with every sign-in, so a new ACCESS_TOKEN signs everyone out. */
interface Props { password: string }

const DAY = 24 * 60 * 60;

export async function hash(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

// Hashes have equal length, so the comparison takes the same time for any wrong token.
export async function sameToken(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([hash(given), hash(expected)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

export const isOAuthPath = (pathname: string) =>
  pathname === '/authorize' || pathname.startsWith('/oauth/') || pathname.startsWith('/.well-known/oauth-');

// Every family has its own address, so it comes from the request and not from the settings.
const authorizationServer = (origin: string) => new OAuthAuthorizationServer<any>({
  issuer: origin,
  resources: [`${origin}/mcp`],
  defaultResource: `${origin}/mcp`,
  clientIdMetadataDocumentEnabled: true,
  clientRegistrationEndpoint: '/oauth/register',
  // A sign-in lives while the assistant is used at least once in this time.
  refreshTokenTTL: 90 * DAY,
  refreshTokenIdleTTL: 90 * DAY,
  tokenExchangeCallback: async ({ grantType, props, env }) => {
    if (grantType === 'refresh_token' && (props as Props).password !== await hash(env.ACCESS_TOKEN)) {
      throw new OAuthError('invalid_grant', { description: 'The access token of this copy has changed: sign in again' });
    }
  },
});

/** Serves /mcp for a caller with an OAuth token; everyone else gets a 401 that says where to sign in. */
export function serveProtected(request: Request, env: OAuthEnv, ctx: any, handler: () => Promise<Response>): Promise<Response> {
  const { origin } = new URL(request.url);
  return new OAuthResourceServer<any, Props>({
    resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin] },
    validateToken: () => async (resource, token) => {
      const valid = await authorizationServer(origin).validateToken<Props>(resource, token, env);
      return valid && valid.props.password === await hash(env.ACCESS_TOKEN) ? valid : null;
    },
    handler: { fetch: handler },
  }).fetch(request, env, ctx);
}

export async function serveOAuth(request: Request, env: OAuthEnv, ctx: any): Promise<Response> {
  const { origin, pathname } = new URL(request.url);
  if (pathname.startsWith('/.well-known/oauth-protected-resource')) {
    return serveProtected(request, env, ctx, async () => new Response('Not found', { status: 404 }));
  }
  if (pathname !== '/authorize') return authorizationServer(origin).fetch(request, env, ctx);
  try {
    return await authorize(request, env);
  } catch (error) {
    if (error instanceof AuthorizationError && error.redirectTo) return Response.redirect(error.redirectTo, 302);
    if (error instanceof AuthorizationError) return new Response(error.description, { status: 400 });
    if (error instanceof CimdFetchError) return new Response('This app could not be verified', { status: 400 });
    throw error;
  }
}

async function authorize(request: Request, env: OAuthEnv): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return new Response('Use GET or POST', { status: 405 });
  const oauth = authorizationServer(new URL(request.url).origin).getOAuthApi(env);
  const form = request.method === 'POST' ? await request.formData() : null;
  if (form) {
    const handle = String(form.get('handle'));
    if (form.get('decision') !== 'approve') {
      const denied = await oauth.denyConsent(request, handle);
      return new Response(null, { status: 302, headers: denied.headers });
    }
    if (await sameToken(String(form.get('password')).trim(), env.ACCESS_TOKEN)) {
      const approved = await oauth.approveConsent(request, handle);
      const props: Props = { password: await hash(env.ACCESS_TOKEN) };
      const { redirectTo } = await oauth.completeAuthorization({
        request: approved.request, userId: 'family', metadata: {}, scope: approved.request.scope, props,
      });
      approved.headers.set('Location', redirectTo);
      return new Response(null, { status: 302, headers: approved.headers });
    }
  }
  // First visit or a wrong password. The form posts to the same address, so the query still describes the request.
  const wanted = await oauth.parseAuthRequest(new Request(request.url));
  const details = await oauth.describeConsent(wanted);
  const consent = await oauth.beginConsent(wanted);
  consent.headers.set('Content-Type', 'text/html; charset=utf-8');
  return new Response(consentPage(details, consent.handle, form !== null), { status: form ? 403 : 200, headers: consent.headers });
}

const escape = (value: string) => value.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

function consentPage(details: { clientName: string; clientDomain?: string; redirectHost: string; redirectIsLoopback: boolean },
  handle: string, wrongPassword: boolean): string {
  const name = escape(details.clientName);
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<link rel="icon" href="/icon.svg">
<title>Connect ${name}</title>
<style>
  :root { color-scheme: light dark; font: 1.1rem/1.5 system-ui, sans-serif }
  body { max-width: 26rem; margin: 10vh auto; padding: 0 1rem }
  input, button { font: inherit; padding: .6rem; width: 100%; box-sizing: border-box; margin-top: .6rem }
  .error { color: #d33 }
</style>
<img src="/icon.svg" alt="" width="72" height="72">
<h1>Connect ${name} to your family recipes?</h1>
<p>It will be able to read and delete the saved recipes and add new ones, which spends your OpenRouter credits.</p>
<p>${details.clientDomain ? `Published by <b>${escape(details.clientDomain)}</b>.` : 'The name of this app is not verified.'}
Access goes to <b>${escape(details.redirectHost)}</b>.</p>
${details.redirectIsLoopback ? '<p><b>This is an app on your computer.</b> Continue only if you have just started connecting it.</p>' : ''}
${wrongPassword ? '<p class="error" role="alert">Wrong password. Try again.</p>' : ''}
<form method="post">
  <input type="hidden" name="handle" value="${escape(handle)}">
  <label>Family password (ACCESS_TOKEN)
    <input type="password" name="password" autocomplete="current-password" autofocus></label>
  <button name="decision" value="approve">Allow</button>
  <button name="decision" value="deny">Cancel</button>
</form>
</html>`;
}
