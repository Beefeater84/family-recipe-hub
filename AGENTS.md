# Family Recipe Hub

An app that turns recipes from the internet into one family recipe collection.
You send a link (for now a short video from YouTube or TikTok), and the app
extracts a structured recipe from it and saves it.

## Who it is for

Ordinary families, not developers. The project is public and self-hosted:
each family deploys its own copy and uses its own OpenRouter key.
We do not run a shared service for other people.
Installation must be simple (deploy button, setup wizard). This is a
first-class requirement, not polish.

## How it is built

One core (API and a database) and several ways to send a recipe:

- PWA: the main one; on a phone it works as a share target
- Telegram bot: each install creates its own bot
- MCP server: drop a link into a Claude Code or Codex chat

The whole family uses one instance.
Recipes are not locked into one app: they can be exported to other apps,
and any family member can build their own app on top of the shared data.

## Scope

Now: extracting recipes and saving them.
Later, in the same app: weekly menu, shopping list.

## Where things are

- `src/extract/`: link → recipe (ADR 0002). Uses only `fetch`, no platform code.
  `src/worker.ts` is the HTTP entry point on Cloudflare Workers.
- `src/store.ts`: saves and reads recipes in Cloudflare D1 (ADR 0003). To change the schema,
  add a migration to the end of the list; never edit a released one.
- `src/transfer.ts`: export and import of the whole collection.
- `src/mcp.ts`: the `/mcp` address for assistants, same access token.
  ChatGPT signs in with OAuth instead: `src/oauth.ts` (ADR 0005).
  How to connect: `doc/mcp.md`. The HTTP API for apps: `doc/api.md`.
- `public/`: the icon, served to anyone without the token. Never put private files here.
- `test/`: tests without network. Run `npm test` and `npm run typecheck`.
  After changing the model or the prompt also run all the test links:
  `doc/research/tests/scripts/run-module.mjs`.
- Secrets: copy `.env.example` to `.env` for `npm run dev`;
  on Cloudflare use `wrangler secret put`.
- `doc/adr/`: decisions. Read them before changing anything they cover.
  ADR 0001 is the recipe format, the contract between all parts.
- `doc/research/`: research and tests; start with its `README.md`.
- `doc/research/tests/expected/`: ground truth, checked by a human.
  Do not edit it without the owner.
- `doc/research/tests/results/` and other test runs: keep them,
  they are the evidence for the chosen extraction process.
- Task state and next steps live in GitHub issues (Project #6), not here.
- Rules for writing docs: `doc/AGENTS.md`.

## Deploying

Merging into `main` deploys: Cloudflare Workers Builds runs `npm run deploy`,
which stops if the types or tests fail. Do not deploy unmerged code to the
owner's copy. After a deploy: `npm run smoke -- <address>`.
Setup, manual deploy and rollback: `doc/deploy.md`.
