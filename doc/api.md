# API

For apps that work with the recipes of your family. Assistants connect
through [MCP](mcp.md) instead.

Every request needs the access token of your copy:
`Authorization: Bearer <ACCESS_TOKEN>`. The family has one token, and it
opens everything, so do not publish it or put it into the address.

| Request | Answer |
|---|---|
| `POST /extract` with `{"url": "https://..."}` | Recipes from the link, in the format of [ADR 0001](adr/0001-recipe-format.md). They are saved at once |
| `GET /recipes` | `{"recipes": [...]}`: all saved recipes, newest first. Each has `id`, `title`, `language`, `meals` (empty if not known), `ingredients` (names only), `source`, `created_at` |
| `GET /recipes/<id>` | One whole recipe: `schema_version`, `source`, `created_at`, `recipe` |
| `GET /export` | The whole collection as one JSON file |
| `POST /import` with such a file | `{"added": 3, "skipped": 1}` |

There is no search request: load the list once and filter it in the app
([why](adr/0003-recipe-storage.md)).

## Export and import

The file is a backup and a way to move to another copy of the app:

```sh
curl -H "Authorization: Bearer <token>" https://<address>/export -o recipes.json
curl -H "Authorization: Bearer <token>" https://<address>/import --data-binary @recipes.json
```

```json
{
  "format": "family-recipe-hub",
  "exported_at": "2026-12-23T10:00:00.000Z",
  "recipes": [
    {
      "schema_version": 1,
      "source_key": "youtube:...",
      "source": { "type": "url", "value": "https://..." },
      "created_at": "2026-12-23T10:00:00.000Z",
      "recipe": { "id": "...", "title": "..." }
    }
  ]
}
```

- `recipe` is a recipe in the format of ADR 0001. `source_key` lets the app
  recognise a link it already has; it may be missing.
- A recipe with an `id` that is already saved is skipped, never overwritten.
- If anything in the file is wrong, nothing is imported, and the error names
  the place: `recipes.1.recipe.title` is the second recipe, counting from 0.
- Cloudflare may stop the import of a very large file (error 1102). Nothing is
  imported then: try again or split the file.

## Errors

An error is `{"error": "..."}` with the HTTP status: 400 wrong request,
401 wrong token, 404 no such recipe or address, 405 wrong method,
502 the recipe could not be extracted or the database does not work.
