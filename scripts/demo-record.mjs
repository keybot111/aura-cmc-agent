// AURA demo script — runs one full briefing end-to-end and prints the
// commands a screen recording should show. Used for the demo video.
//   node scripts/demo-record.mjs [--fixtures]
//
// Steps shown on screen:
//   1. node --test                      (all unit tests pass)
//   2. node src/agent.mjs run           (live briefing from CMC)
//   3. node src/agent.mjs serve-mcp     (ask the MCP server a question)
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const useFixtures = process.argv.includes('--fixtures');

function step(title, cmd, args) {
  console.log(`\n=== ${title} ===`);
  console.log(`$ ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', env: process.env });
  if (r.status !== 0) {
    console.error(`Step failed: ${title} (exit ${r.status})`);
    process.exit(r.status ?? 1);
  }
}

step('1. Unit tests', 'node', ['--test', 'test/signals.test.mjs', 'test/cmc.test.mjs']);
step(
  '2. Generate the daily briefing',
  'node',
  ['src/agent.mjs', 'run', ...(useFixtures ? ['--fixtures'] : [])],
);
console.log('\n=== 3. MCP server ===');
console.log('$ node src/agent.mjs serve-mcp');
console.log('Then, in an MCP client, call: get_fear_greed() and get_top_movers({limit: 5})');
console.log('\nDemo run complete. Outputs in public/ — open public/index.html to see the briefing.');
