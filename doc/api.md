# API

For apps that work with the recipes of your family. Assistants connect
through [MCP](mcp.md) instead.

Every request needs the access token of your copy:
`Authorization: Bearer <ACCESS_TOKEN>`. The family has one token, and it
opens everything, so do not publish it or put it into the address.

| Request | Answer |
|---|---|
| `POST /extract` with `{"url": "https://..."}` | Recipes from the link, in the format of [ADR 0001](adr/0001-recipe-format.md). They are saved at once |
| `GET /recipes` | `{"recipes": [...]}`: all saved recipes, newest first. Each has `id`, `title`, `language`, `ingredients` (names only), `source`, `created_at` |
| `GET /recipes/<id>` | One whole recipe: `schema_version`, `source`, `created_at`, `recipe` |

There is no search request: load the list once and filter it in the app
([why](adr/0003-recipe-storage.md)).

An error is `{"error": "..."}` with the HTTP status: 400 wrong request,
401 wrong token, 404 no such recipe or address, 405 wrong method,
502 the recipe could not be extracted or the database could not be read.
