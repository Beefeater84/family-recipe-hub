// Shared paths and helpers for the test scripts.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

export const TESTS = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const path = (...p) => resolve(TESTS, ...p);
export const readJson = p => JSON.parse(readFileSync(p, 'utf8'));
export const NS = Array.from({ length: 19 }, (_, i) => String(i + 1).padStart(2, '0'));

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
