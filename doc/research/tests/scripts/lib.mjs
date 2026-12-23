// Shared paths and helpers for the test scripts.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

export const TESTS = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const path = (...p) => resolve(TESTS, ...p);
export const readJson = p => JSON.parse(readFileSync(p, 'utf8'));
const numbers = dir => readdirSync(dir).map(f => f.match(/^(\d+)\.json$/)?.[1]).filter(Boolean).sort();
export const NS = numbers(path('expected'));
// Links are only ever added at the end, so a run covers every link up to its last answer.
// Older runs are compared on the links that existed then; a gap in the middle counts as a failure.
export function linksOf(answersDir) {
  const last = numbers(answersDir).at(-1) ?? '';
  return NS.filter(n => n <= last);
}

export function apiKey() {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error('OPENROUTER_API_KEY is not set. Run with: node --env-file=.env <script>');
  return key;
}

// The instruction lives in a markdown file inside a ```text block.
export function readPrompt(file) {
  const md = readFileSync(file, 'utf8');
  const m = md.match(/```text\r?\n([\s\S]*?)\r?\n```/);
  if (!m) throw new Error(`No \`\`\`text block in ${file}`);
  return m[1].replace(/\r\n/g, '\n'); // git on Windows may check out CRLF
}

// Where fetched sources live. Set SOURCES=<dir> to run the whole test on a fresh fetch.
export const SOURCES = process.env.SOURCES ? resolve(process.env.SOURCES) : path('sources');
