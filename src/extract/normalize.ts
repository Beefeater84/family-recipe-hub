// Turns the raw answer of the model into the recipe format. The model is not trusted to keep the shape.
import { MEALS, type Extraction, type FoundIn, type Ingredient, type Recipe } from '../recipe.ts';

const FOUND_IN = new Set<unknown>(['description', 'speech', 'frame', 'text', 'image'] satisfies FoundIn[]);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];

function text(value: unknown): string | null {
  if (typeof value === 'number') return String(value);
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function number(value: unknown): number | null {
  if (typeof value === 'string' && /^\d+([.,]\d+)?$/.test(value.trim())) return Number(value.trim().replace(',', '.'));
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function ingredient(raw: unknown): Ingredient | null {
  if (!isObject(raw)) return null;
  const name = text(raw.name);
  if (!name) return null;
  const amount = number(raw.amount);
  // An amount that is not one number ("4–5") must not get lost: it belongs to the note.
  const lost = amount === null ? text(raw.amount) : null;
  const unit = text(raw.unit);
  const note = [lost && [lost, unit].filter(Boolean).join(' '), text(raw.note)].filter(Boolean).join(', ') || null;
  const quote = text(raw.quote);
  return {
    name, amount, unit: lost ? null : unit, note,
    optional: raw.optional === true,
    ...(quote ? { quote } : {}),
    ...(FOUND_IN.has(raw.found_in) ? { found_in: raw.found_in as FoundIn } : {}),
  };
}

function recipe(raw: unknown, id: string): Recipe | null {
  if (!isObject(raw)) return null;
  const title = text(raw.title);
  const ingredients = list(raw.ingredients).map(ingredient).filter(item => item !== null);
  if (!title || !ingredients.length) return null;
  const named = list(raw.meals);
  const meals = MEALS.filter(meal => named.includes(meal));
  return {
    id,
    language: text(raw.language) ?? 'und',
    title,
    servings: number(raw.servings),
    time_minutes: number(raw.time_minutes),
    ...(meals.length ? { meals } : {}),
    ingredients,
    steps: list(raw.steps).map(text).filter(step => step !== null),
  };
}

/** Returns null when the answer cannot be used and the model should be asked again. */
export function normalizeAnswer(answer: string, videoId: string): Pick<Extraction, 'status' | 'recipes'> | null {
  let parsed: unknown;
  try { parsed = JSON.parse(answer.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { return null; }
  // Sometimes the model wraps the object into a list, or returns only the list of recipes.
  if (Array.isArray(parsed)) parsed = isObject(parsed[0]) && parsed[0].recipes ? parsed[0] : { status: 'ok', recipes: parsed };
  if (!isObject(parsed)) return null;
  if (parsed.status === 'no_recipe') return { status: 'no_recipe', recipes: [] };
  const recipes = list(parsed.recipes).map((raw, i) => recipe(raw, `${videoId}-${i + 1}`)).filter(item => item !== null);
  return recipes.length ? { status: 'ok', recipes } : null;
}
