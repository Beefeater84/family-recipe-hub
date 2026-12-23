// MCP entry point: lets an assistant (Claude, Codex) turn a link into a recipe from the chat.
// The caller checks the access token before calling serveMcp.
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { UnsupportedLinkError } from './extract/index.ts';
import type { Extraction } from './recipe.ts';

const text = (value: string, isError = false) => ({ content: [{ type: 'text' as const, text: value }], isError });

export function serveMcp(request: Request, extract: (url: string) => Promise<Extraction>): Promise<Response> {
  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: 'family-recipe-hub', version: '1.0.0' });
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
    return server;
  }, {
    // Claude Code drops a request without a first byte in 60 seconds, and extraction can take longer.
    // A stream opens at once and is kept alive until the recipe is ready.
    responseMode: 'sse',
  });
  return handler.fetch(request);
}
