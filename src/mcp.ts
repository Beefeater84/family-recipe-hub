// MCP entry point: lets an assistant (Claude, Codex) turn a link into a recipe, read the saved ones and delete them.
// The caller checks the access token before calling serveMcp.
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { UnsupportedLinkError } from './extract/index.ts';
import type { Extraction } from './recipe.ts';
import type { RecipeSummary, SavedRecipe } from './store.ts';

export interface Actions {
  extract(url: string): Promise<Extraction>;
  list(): Promise<RecipeSummary[]>;
  get(id: string): Promise<SavedRecipe | null>;
  /** Returns the title of the deleted recipe, or null if there is no such recipe. */
  remove(id: string): Promise<string | null>;
}

const text = (value: string, isError = false) => ({ content: [{ type: 'text' as const, text: value }], isError });

// One short line per recipe: the whole collection has to fit into the chat.
const line = ({ id, title, meals, ingredients }: RecipeSummary) =>
  [id, title, meals.join(', ') || '-', ingredients.join(', ')].map(part => part.replace(/\s+/g, ' ')).join(' | ');

export function serveMcp(request: Request, { extract, list, get, remove }: Actions): Promise<Response> {
  const { origin } = new URL(request.url);
  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: 'family-recipe-hub', title: 'Family Recipe Hub', version: '1.0.0', icons: [
      { src: `${origin}/icon.png`, mimeType: 'image/png', sizes: ['512x512'] },
      { src: `${origin}/icon.svg`, mimeType: 'image/svg+xml', sizes: ['any'] },
    ] });
    server.registerTool('extract_recipe', {
      title: 'Extract a recipe',
      description: 'Extracts the recipe from a YouTube or TikTok video link (ingredients with amounts, and steps) and saves it to the family collection. '
        + 'Returns JSON. "recipes" may hold several recipes; it is empty when "status" is "no_recipe". '
        + 'If "saved" is false, the recipe was extracted but not saved: tell the user. '
        + 'A null amount means the source does not state it: do not invent one. '
        + 'Usually takes 10-20 seconds, sometimes a few minutes. A link that is already saved returns at once and costs nothing.',
      inputSchema: z.object({ url: z.string().describe('Link to a YouTube or TikTok video') }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    }, async ({ url }) => {
      try {
        const result = await extract(url);
        if (result.status === 'error') return text('Could not read a recipe from this link', true);
        return text(JSON.stringify(result));
      } catch (error) {
        if (error instanceof UnsupportedLinkError) return text(error.message, true);
        console.error(error);
        return text('Extraction failed', true);
      }
    });
    server.registerTool('list_recipes', {
      title: 'List saved recipes',
      description: 'Lists all recipes saved by the family, newest first, one per line: id | title | meals | ingredients. '
        + 'Meals are breakfast, lunch, dinner, snack, dessert; "-" means not known: judge by the title and ingredients. '
        + 'There is no search: read the list and pick what fits. Recipes are in different languages, '
        + 'so match by meaning ("chicken thighs" and "куриная грудка" are both chicken). Use get_recipe for amounts and steps.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    }, async () => {
      try {
        const recipes = await list();
        return text(recipes.length ? recipes.map(line).join('\n') : 'No recipes are saved yet');
      } catch (error) {
        console.error('Could not read the database', error);
        return text('Could not read the saved recipes', true);
      }
    });
    server.registerTool('get_recipe', {
      title: 'Get a saved recipe',
      description: 'Returns one saved recipe as JSON: ingredients with amounts, steps and the source link. '
        + 'A null amount means the source does not state it: do not invent one.',
      inputSchema: z.object({ id: z.string().describe('Recipe id from list_recipes') }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    }, async ({ id }) => {
      try {
        const saved = await get(id);
        return saved ? text(JSON.stringify(saved)) : text('No such recipe. Take the id from list_recipes', true);
      } catch (error) {
        console.error('Could not read the database', error);
        return text('Could not read the saved recipes', true);
      }
    });
    server.registerTool('delete_recipe', {
      title: 'Delete a saved recipe',
      description: 'Deletes one saved recipe from the family collection for good, for example when the family cooked it and did not like it. '
        + 'Use it only when the user clearly asks to delete: a complaint about a dish is not a request. '
        + 'Take the id from list_recipes. If several recipes fit, ask which one. Returns the title of the deleted recipe: tell it to the user.',
      inputSchema: z.object({ id: z.string().describe('Recipe id from list_recipes') }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    }, async ({ id }) => {
      try {
        const title = await remove(id);
        return title === null ? text('No such recipe. Take the id from list_recipes', true) : text(`Deleted: ${title}`);
      } catch (error) {
        console.error('Could not delete the recipe', error);
        return text('Could not delete the recipe', true);
      }
    });
    return server;
  }, {
    // Claude Code drops a request without a first byte in 60 seconds, and extraction can take longer.
    // A stream opens at once and is kept alive until the recipe is ready.
    responseMode: 'sse',
  });
  return handler.fetch(request);
}
