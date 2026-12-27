// Saves and reads recipes in the family database (Cloudflare D1). The schema and the reasons for it: doc/adr/0003-recipe-storage.md.
import type { Extraction, Recipe } from './recipe.ts';

/** The part of the D1 API used here, so that tests can run on plain SQLite. */
export interface Statement {
  bind(...values: (string | number | null)[]): Statement;
  all<T>(): Promise<{ results: T[] }>;
}
export interface Database {
  prepare(sql: string): Statement;
  /** Runs all statements in one transaction. */
  batch<T>(statements: Statement[]): Promise<{ results: T[] }[]>;
}

// Applied in order, once each. Only add to the end: released entries are already applied in other families' copies.
const MIGRATIONS: string[][] = [
  [
    `CREATE TABLE recipes (
      id             TEXT PRIMARY KEY,
      source_key     TEXT,
      source_type    TEXT NOT NULL,
      source_value   TEXT NOT NULL,
      schema_version INTEGER NOT NULL,
      language       TEXT NOT NULL,
      title          TEXT NOT NULL,
      recipe         TEXT NOT NULL,
      created_at     TEXT NOT NULL
    )`,
    'CREATE INDEX recipes_source_key ON recipes (source_key)',
  ],
];

async function schemaVersion(db: Database): Promise<number> {
  const { results } = await db.prepare('SELECT MAX(version) AS version FROM schema_migrations').all<{ version: number | null }>();
  return results[0]?.version ?? 0;
}

// The Worker does this itself: the token of Workers Builds has no access to D1.
async function migrate(db: Database): Promise<void> {
  await db.prepare('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY)').all();
  for (let version = await schemaVersion(db) + 1; version <= MIGRATIONS.length; version++) {
    try {
      await db.batch([
        ...MIGRATIONS[version - 1]!.map(sql => db.prepare(sql)),
        db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').bind(version),
      ]);
    } catch (error) {
      // Another request may have applied the same change a moment earlier.
      if (await schemaVersion(db) < version) throw error;
    }
  }
}

interface Row { source_type: Extraction['source']['type']; source_value: string; schema_version: Extraction['schema_version']; recipe: string }

/** Recipes saved earlier from the same source, or null. */
export async function findSaved(db: Database, sourceKey: string): Promise<Extraction | null> {
  await migrate(db);
  const { results } = await db.prepare(
    'SELECT source_type, source_value, schema_version, recipe FROM recipes WHERE source_key = ? ORDER BY rowid',
  ).bind(sourceKey).all<Row>();
  const first = results[0];
  if (!first) return null;
  return {
    schema_version: first.schema_version,
    source: { type: first.source_type, value: first.source_value },
    status: 'ok',
    saved: true,
    recipes: results.map(row => JSON.parse(row.recipe) as Recipe),
  };
}

/** Saves all recipes of one source together. If the source is already saved, nothing changes. */
export async function save(db: Database, sourceKey: string, { schema_version, source, recipes }: Extraction): Promise<void> {
  await migrate(db);
  const savedAt = new Date().toISOString();
  // The same link may be sent twice at once. The condition keeps the first set whole instead of mixing the two.
  await db.batch(recipes.map(recipe => db.prepare(
    `INSERT OR IGNORE INTO recipes (id, source_key, source_type, source_value, schema_version, language, title, recipe, created_at)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
     WHERE NOT EXISTS (SELECT 1 FROM recipes WHERE source_key = ?2 AND created_at <> ?9)`,
  ).bind(recipe.id, sourceKey, source.type, source.value, schema_version, recipe.language, recipe.title, JSON.stringify(recipe), savedAt)));
}

/** One line of the list: enough to choose a recipe or to search on the phone. */
export interface RecipeSummary {
  id: string;
  title: string;
  language: string;
  /** Empty: not known. */
  meals: string[];
  /** Names only. */
  ingredients: string[];
  source: Extraction['source'];
  created_at: string;
}

/** The whole collection, newest first. A family has a few hundred recipes, so there are no pages and no search (ADR 0003). */
export async function listRecipes(db: Database): Promise<RecipeSummary[]> {
  await migrate(db);
  // SQLite picks the names out: parsing every recipe here would spend the 10 ms of CPU a free Worker has.
  const { results } = await db.prepare(
    `SELECT id, title, language, source_type, source_value, created_at,
       (SELECT json_group_array(json_extract(value, '$.name')) FROM json_each(recipe, '$.ingredients')) AS ingredients,
       (SELECT json_group_array(value) FROM json_each(recipe, '$.meals') WHERE type = 'text') AS meals
     FROM recipes ORDER BY created_at DESC, rowid`,
  ).all<Omit<RecipeSummary, 'ingredients' | 'meals' | 'source'> & Pick<Row, 'source_type' | 'source_value'> & { ingredients: string; meals: string }>();
  return results.map(({ id, title, language, source_type, source_value, created_at, ingredients, meals }) =>
    ({ id, title, language, meals: JSON.parse(meals) as string[], ingredients: JSON.parse(ingredients) as string[], source: { type: source_type, value: source_value }, created_at }));
}

export interface SavedRecipe extends Pick<Extraction, 'schema_version' | 'source'> {
  created_at: string;
  recipe: Recipe;
}

export async function getRecipe(db: Database, id: string): Promise<SavedRecipe | null> {
  await migrate(db);
  const { results } = await db.prepare('SELECT source_type, source_value, schema_version, recipe, created_at FROM recipes WHERE id = ?')
    .bind(id).all<Row & { created_at: string }>();
  const row = results[0];
  return row ? {
    schema_version: row.schema_version,
    source: { type: row.source_type, value: row.source_value },
    created_at: row.created_at,
    recipe: JSON.parse(row.recipe) as Recipe,
  } : null;
}

/** Deletes one recipe for good and returns its title, or null if there is no such recipe. Others from the same source stay. */
export async function deleteRecipe(db: Database, id: string): Promise<string | null> {
  await migrate(db);
  const { results } = await db.prepare('DELETE FROM recipes WHERE id = ? RETURNING title').bind(id).all<{ title: string }>();
  return results[0]?.title ?? null;
}

export interface StoredRecipe extends Pick<Extraction, 'schema_version' | 'source'> {
  /** Without it a repeated link would not be recognised after an import. */
  source_key: string | null;
  created_at: string;
  /** JSON text, exactly as stored. */
  recipe: string;
}

/** Everything that is stored, oldest first: for the export. */
export async function readAll(db: Database): Promise<StoredRecipe[]> {
  await migrate(db);
  const { results } = await db.prepare(
    'SELECT schema_version, source_key, source_type, source_value, created_at, recipe FROM recipes ORDER BY created_at, rowid',
  ).all<Row & Pick<StoredRecipe, 'source_key' | 'created_at'>>();
  return results.map(({ schema_version, source_key, source_type, source_value, created_at, recipe }) =>
    ({ schema_version, source_key, source: { type: source_type, value: source_value }, created_at, recipe }));
}

const ADD_AT_ONCE = 100;

/** Adds checked recipes and returns how many were new. A recipe with a known ID is left as it is. */
export async function addAll(db: Database, entries: object[]): Promise<number> {
  await migrate(db);
  // A free Worker may send 50 queries per request, so one query adds many recipes.
  const statements: Statement[] = [];
  for (let i = 0; i < entries.length; i += ADD_AT_ONCE) {
    statements.push(db.prepare(
      `INSERT OR IGNORE INTO recipes (id, source_key, source_type, source_value, schema_version, language, title, recipe, created_at)
       SELECT value ->> '$.recipe.id', value ->> '$.source_key', value ->> '$.source.type', value ->> '$.source.value', value ->> '$.schema_version',
         value ->> '$.recipe.language', value ->> '$.recipe.title', value -> '$.recipe', value ->> '$.created_at'
       FROM json_each(?) WHERE true RETURNING id`,
    ).bind(JSON.stringify(entries.slice(i, i + ADD_AT_ONCE))));
  }
  if (!statements.length) return 0;
  const results = await db.batch<{ id: string }>(statements);
  return results.reduce((sum, { results: added }) => sum + added.length, 0);
}
