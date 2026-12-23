import type { TestContext } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import type { Database, Statement } from '../src/store.ts';

export interface Call { url: string; body: any }

/** Replaces fetch for one test. The handler gets the address and the JSON body. */
export function mockFetch(t: TestContext, handler: (call: Call, index: number) => Response | Promise<Response>): Call[] {
  const calls: Call[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init?: RequestInit) => {
    const call = { url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null };
    calls.push(call);
    return handler(call, calls.length - 1);
  });
  return calls;
}

/** The D1 API on top of SQLite in memory: the same SQL runs for real. */
export function testDatabase(): Database & { sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(':memory:');
  const statement = (sql: string, values: (string | number | null)[] = []): Statement => ({
    bind: (...next) => statement(sql, next),
    all: async <T>() => ({ results: sqlite.prepare(sql).all(...values) as T[] }),
  });
  return {
    sqlite,
    prepare: sql => statement(sql),
    async batch<T>(statements: Statement[]) {
      sqlite.exec('BEGIN');
      try {
        const results = await Promise.all(statements.map(item => item.all<T>()));
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

export const redirect = (location: string) => new Response(null, { status: 301, headers: { location } });
export const page = (content: string, status = 'completed') =>
  Response.json({ output: [{ type: 'openrouter:web_fetch', status, content }], usage: { cost: 0.001 } });
export const noCall = () => Response.json({ output: [{ type: 'message' }], usage: { cost: 0.001 } });
export const answer = (value: unknown) =>
  Response.json({ choices: [{ message: { content: typeof value === 'string' ? value : JSON.stringify(value) } }], usage: { cost: 0.002 } });

export const PAGE = 'Description and transcript. '.repeat(20);
export const TIKTOK_PAGE = '# Easy in 10 minutes #food\n\n**@a** · 11s\n\n## Transcript\n\n_No speech was transcribed for this video._';
export const RECIPE = {
  status: 'ok',
  recipes: [{ language: 'ru', title: 'Торт', servings: null, time_minutes: null, steps: ['Смешать'],
    ingredients: [{ name: 'мука', amount: 200, unit: 'г', note: null, optional: false, quote: 'мука 200 г', found_in: 'description' }] }],
};
