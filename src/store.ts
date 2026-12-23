// Saves recipes in the family database (Cloudflare D1). The schema and the reasons for it: doc/adr/0003-recipe-storage.md.
import type { Extraction, Recipe } from './recipe.ts';

/** The part of the D1 API used here, so that tests can run on plain SQLite. */
export interface Statement {
  bind(...values: (string | number | null)[]): Statement;
  all<T>(): Promise<{ results: T[] }>;
}
export interface Database {
  prepare(sql: string): Statement;
  /** Runs all statements in one transaction. */
  batch(statements: Statement[]): Promise<unknown>;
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
