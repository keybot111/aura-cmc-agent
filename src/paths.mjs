// AURA — shared paths and constants.
// Kept in its own module with NO imports from agent.mjs or mcp.mjs:
// agent.mjs dynamically imports mcp.mjs for `serve-mcp`, and mcp.mjs
// needs the same paths — putting them here avoids an import cycle that
// deadlocks Node's ESM loader (a top-level await waiting on a module
// that statically imports the awaiting module never settles).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CACHE_DIR = path.join(ROOT, 'data', 'cache');
export const FIXTURE_DIR = path.join(ROOT, 'data', 'fixtures');
export const PUBLIC_DIR = path.join(ROOT, 'public');
export const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24h
