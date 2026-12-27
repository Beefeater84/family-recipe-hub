# Connect an assistant (MCP)

After this you can drop a YouTube or TikTok link into a chat with ChatGPT, Claude
or Codex and ask for the recipe, or ask about the saved ones: "What do we have
with chicken?" The assistant uses the tools of your own copy of the app:
`extract_recipe`, `list_recipes`, `get_recipe` and `delete_recipe`. The recipe is also saved to your family
database; a link that is already saved returns at once and costs nothing.

Cooked it and did not like it? Ask: "Delete the ramen recipe." It is deleted
for good, there is no trash. To keep a recipe, do nothing.

You need two things:

- the address: `https://<name>.<subdomain>.workers.dev/mcp`
- the access token: the `ACCESS_TOKEN` secret of your copy

The token is your family password: whoever has it spends your OpenRouter
credits. Do not publish it or put it into the address.

There are two ways to connect ([ADR 0005](adr/0005-assistant-sign-in.md)):

- **Sign-in page (OAuth).** The assistant opens a page of your app, you enter
  the token there once. ChatGPT works only this way.
- **Token in the settings.** You paste the token into the assistant.

## ChatGPT

A server is added in the browser, not in the phone app. OpenAI decides which
plans can do it: if there is no **Add custom MCP server**, your plan or
workspace does not allow it.

1. Open [chatgpt.com/plugins](https://chatgpt.com/plugins), click **+** →
   **Add custom MCP server**.
2. Enter a name, for example `Recipes`, and the address with `/mcp` at the end.
3. Authentication: **OAuth**. Leave the client ID and secret empty.
4. Confirm the warning and click **Create as a plugin**, then install it.
5. On the page of your app enter the token and click **Allow**.

To check, open a new chat, type `@`, choose the plugin and ask:
"What recipes do we have?" ChatGPT asks for confirmation before it adds
a new recipe.

## Claude (web, desktop, phone)

Add the connector once, on the web or in the desktop app. After that it works
everywhere you use the same Claude account.

### Prepare

- **Address.** Cloudflare dashboard → Workers & Pages → your Worker. Copy its
  `workers.dev` address and add `/mcp` at the end.
- **Token.** The value of `ACCESS_TOKEN`. Cloudflare does not show it again
  after saving, so take it from your `.env` or password manager.
  If it is lost, [create a new one](#create-or-replace-the-token).

### Connect

1. Open **Settings → Connectors**.
2. Click **Add custom connector** (in some versions: **Add → Custom → Web**).
3. Enter a name, for example `Recipes`, and the address. Click **Continue**.
4. **Sign-in method**: choose **API key**.
5. Paste the token. **Send as**: choose **Authorization: Bearer**.
   Do not type the word `Bearer` yourself.
6. Click **Add**.

With this choice there is no sign-in page: the token replaces it.

If there is no **API key** choice, pick **No sign-in**, open
**Request headers** and add a header. Here the word `Bearer` is required:

- name: `authorization`
- value: `Bearer <token>`

### Check

Open a new chat, make sure the connector is on, and send:

> Get the recipe: https://youtube.com/shorts/Sigy-np_jmU

Allow the `extract_recipe` tool if Claude asks. The recipe usually comes
in 10–20 seconds.

### If it does not work

| What you see | What to do |
|---|---|
| Error 401, "Wrong or missing token" | The token differs from the one in Cloudflare, or `Bearer` is missing or doubled |
| Error 404 | The address does not end with `/mcp`, or your copy is an old version without it |
| Error 500, "… is not set" | Add both secrets in Cloudflare |
| Claude does not call the tool | Turn the connector on in the chat menu |

## Claude Code

With the sign-in page:

```sh
claude mcp add --scope user --transport http recipes https://<address>/mcp
claude mcp login recipes
```

Or with the token, for example for a computer without a browser:

```sh
claude mcp add --scope user --transport http recipes https://<address>/mcp --header "Authorization: Bearer <token>"
```

Do not use `--scope project`: it writes the token into `.mcp.json`,
a file that is meant to be committed.

## Codex

Put the token into an environment variable, for example `RECIPES_TOKEN`,
and add to `~/.codex/config.toml`:

```toml
[mcp_servers.recipes]
url = "https://<address>/mcp"
bearer_token_env_var = "RECIPES_TOKEN"
tool_timeout_sec = 240
```

## Create or replace the token

1. Generate a long random value:
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
2. In the Cloudflare dashboard: Workers & Pages → your Worker → Settings →
   Variables and Secrets → `ACCESS_TOKEN`, type **Secret** → Deploy.
   Or run `npx wrangler secret put ACCESS_TOKEN`.
3. Enter the new token in every connected assistant: the old one stops working,
   and everyone who used the sign-in page has to sign in again.

`OPENROUTER_API_KEY` is changed in the same place. Use a separate OpenRouter
key for this app and give it a credit limit: it caps the loss if the token leaks.
