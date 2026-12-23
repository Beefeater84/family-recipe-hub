// Video link → recipe. The process and the reasons for it: doc/adr/0002-video-extraction-process.md.
// Uses only fetch, so it runs on Workers, in Node and anywhere else.
import { SCHEMA_VERSION, type Extraction } from '../recipe.ts';
import { resolveLink, type VideoLink } from './link.ts';
import { normalizeAnswer } from './normalize.ts';
import { chatJson, OpenRouterError, webFetch, type Answer, type FetchEngine } from './openrouter.ts';
import { RECIPE_PROMPT } from './prompt.ts';

export { UnsupportedLinkError, type VideoLink } from './link.ts';

const MODEL = 'deepseek/deepseek-v4.1-flash';
const MIN_PAGE_CHARS = 300;
// Every TikTok page that was read has this heading, even when the video has no speech.
const TIKTOK_PAGE = /^## Transcript\b/m;
const PAGE_ATTEMPTS = 2;
const PAGE_TIMEOUT_MS = 60_000;
const RECIPE_ATTEMPTS = 3;
const RECIPE_TIMEOUT_MS = 120_000;
const REDIRECT_TIMEOUT_MS = 15_000;

export interface ExtractionRun {
  result: Extraction;
  /** Cost in US dollars, as reported by OpenRouter. Requests that timed out are not counted. */
  cost: number;
  /** Why the status is "error"; for logs only. */
  error?: string;
}

/** Throws UnsupportedLinkError for a link that is not a YouTube or TikTok video. */
export const findVideo = (input: string): Promise<VideoLink> => resolveLink(input, AbortSignal.timeout(REDIRECT_TIMEOUT_MS));

export async function extractRecipe(link: VideoLink, apiKey: string): Promise<ExtractionRun> {
  let cost = 0;
  const finish = (status: Extraction['status'], recipes: Extraction['recipes'], error?: string): ExtractionRun => ({
    result: { schema_version: SCHEMA_VERSION, source: { type: 'url', value: link.canonical }, status, recipes },
    cost, ...(error ? { error } : {}),
  });
  try {
    const page = await readPage(link, apiKey);
    cost += page.cost;
    if (!page.value) return finish('error', [], 'The page has no description or transcript');
    const recipe = await buildRecipe(page.value, link.id, apiKey);
    cost += recipe.cost;
    if (!recipe.value) return finish('error', [], 'The model did not return a usable recipe');
    return finish(recipe.value.status, recipe.value.recipes);
  } catch (error) {
    if (error instanceof OpenRouterError) return finish('error', [], error.message);
    throw error;
  }
}

// A TikTok page may be very short and still complete, so its length says nothing.
function isPageRead(link: VideoLink, content: string): boolean {
  return link.platform === 'tiktok' ? TIKTOK_PAGE.test(content) : content.length > MIN_PAGE_CHARS;
}

/** Step 1: description and transcript. An empty text means that no engine could read the page. */
export async function readPage(link: VideoLink, apiKey: string): Promise<Answer<string>> {
  const engines: FetchEngine[] = link.platform === 'tiktok' ? ['firecrawl'] : ['exa', 'firecrawl'];
  let cost = 0;
  let failure: OpenRouterError | undefined;
  for (const engine of engines) {
    for (let attempt = 0; attempt < PAGE_ATTEMPTS; attempt++) {
      try {
        const page = await webFetch(link.target, engine, apiKey, PAGE_TIMEOUT_MS);
        cost += page.cost;
        if (isPageRead(link, page.value.content)) return { value: page.value.content, cost };
        if (page.value.called) break; // the engine has nothing for this page: go to the next one
      } catch (error) {
        if (!(error instanceof OpenRouterError) || !error.retryable) throw error;
        failure = error;
      }
    }
  }
  if (failure) throw failure;
  return { value: '', cost };
}

/** Step 2: recipe from the page text. Null means that every answer was unusable. */
export async function buildRecipe(page: string, videoId: string, apiKey: string): Promise<Answer<ReturnType<typeof normalizeAnswer>>> {
  let cost = 0;
  let failure: OpenRouterError | undefined;
  for (let attempt = 0; attempt < RECIPE_ATTEMPTS; attempt++) {
    try {
      const answer = await chatJson(MODEL, RECIPE_PROMPT, page, apiKey, RECIPE_TIMEOUT_MS);
      cost += answer.cost;
      const value = normalizeAnswer(answer.value, videoId);
      if (value) return { value, cost };
    } catch (error) {
      if (!(error instanceof OpenRouterError) || !error.retryable) throw error;
      failure = error;
    }
  }
  if (failure) throw failure;
  return { value: null, cost };
}
