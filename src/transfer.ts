// Export and import of the whole collection as one JSON file. The format: doc/api.md.
import { z } from 'zod';
import { SCHEMA_VERSION } from './recipe.ts';
import { addAll, readAll, type Database } from './store.ts';

const FORMAT = 'family-recipe-hub';

/** Written as text, one recipe per line: the recipes are stored as JSON, so there is no need to parse them. */
export async function exportRecipes(db: Database): Promise<string> {
  const lines = (await readAll(db)).map(({ recipe, ...rest }) => `${JSON.stringify(rest).slice(0, -1)},"recipe":${recipe}}`);
  return `{"format":"${FORMAT}","exported_at":"${new Date().toISOString()}","recipes":[\n${lines.join(',\n')}\n]}\n`;
}

// Unknown fields are kept (ADR 0001): a newer copy of the app may have written them.
const ingredient = z.looseObject({
  name: z.string().min(1),
  amount: z.number().nullable(),
  unit: z.string().nullable(),
  note: z.string().nullable(),
  optional: z.boolean(),
});
const entry = z.looseObject({
  schema_version: z.literal(SCHEMA_VERSION),
  source_key: z.string().nullish(),
  source: z.looseObject({ type: z.enum(['url', 'text', 'image']), value: z.string() })
    .refine(({ type, value }) => type !== 'url' || /^https?:\/\//i.test(value), 'the link must start with http:// or https://'),
  created_at: z.iso.datetime(),
  recipe: z.looseObject({
    id: z.string().regex(/^[\w-]{1,100}$/),
    language: z.string(),
    title: z.string().min(1),
    servings: z.number().nullable(),
    time_minutes: z.number().nullable(),
    ingredients: z.array(ingredient),
    steps: z.array(z.string()),
  }),
});
const file = z.looseObject({ format: z.literal(FORMAT), recipes: z.array(entry) });

export class ImportFileError extends Error {}

/** Adds the recipes that are not saved yet; saved ones stay as they are. A file with a mistake is refused as a whole. */
export async function importRecipes(db: Database, content: unknown): Promise<{ added: number; skipped: number }> {
  const parsed = file.safeParse(content);
  if (!parsed.success) {
    const { path, message } = parsed.error.issues[0]!;
    throw new ImportFileError(`Not a valid export file: ${path.join('.') || 'file'}: ${message}`);
  }
  // The file itself, not the parsed copy, where the fields are in another order.
  const { recipes } = content as { recipes: object[] };
  const added = await addAll(db, recipes);
  return { added, skipped: recipes.length - added };
}
