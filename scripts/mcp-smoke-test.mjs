// MCP smoke test — spawns the real server over stdio and exercises the
// full JSON-RPC flow: initialize -> tools/list -> tools/call (all 5 tools).
// Run: node scripts/mcp-smoke-test.mjs
// Exit 0 only when every tool returns a non-error result.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = spawn('node', ['src/agent.mjs', 'serve-mcp'], { cwd: ROOT, stdio: ['pipe', 'pipe', 'inherit'] });

const rl = readline.createInterface({ input: server.stdout, crlfDelay: Infinity });
const pending = new Map();
let nextId = 1;
const responses = [];

rl.on('line', (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    console.error('Non-JSON line from server:', line);
    return;
  }
  responses.push(msg);
  if (msg.id !== undefined && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});

function request(method, params) {
  const id = nextId++;
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  return new Promise((resolve) => pending.set(id, resolve));
}

function notify(method, params) {
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
}

const failures = [];
function check(name, cond, detail = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  if (!cond) failures.push(name);
}

const init = await request('initialize', {
  protocolVersion: '2024-11-05',
  capabilities: {},
  clientInfo: { name: 'aura-smoke-test', version: '1.0.0' },
});
check('initialize returns serverInfo', init.result?.serverInfo?.name === 'aura-cmc-agent', JSON.stringify(init.result?.serverInfo));
notify('notifications/initialized');

const list = await request('tools/list', {});
const toolNames = (list.result?.tools ?? []).map((t) => t.name);
check('tools/list returns 5 tools', toolNames.length === 5, toolNames.join(', '));
for (const expected of ['get_quote', 'get_top_movers', 'get_fear_greed', 'get_global_metrics', 'get_briefing']) {
  check(`tool present: ${expected}`, toolNames.includes(expected));
}

async function callTool(name, args) {
  const res = await request('tools/call', { name, arguments: args });
  const text = res.result?.content?.[0]?.text ?? '';
  const isError = res.result?.isError === true;
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text; // Markdown briefing is plain text
  }
  return { isError, text, parsed };
}

const fg = await callTool('get_fear_greed', {});
check('get_fear_greed returns a value', !fg.isError && typeof fg.parsed?.value === 'number', `value=${fg.parsed?.value} ${fg.parsed?.classification ?? ''}`);

const movers = await callTool('get_top_movers', { limit: 5 });
check('get_top_movers returns 5 gainers + 5 losers', !movers.isError && movers.parsed?.gainers?.length === 5 && movers.parsed?.losers?.length === 5, `gainers[0]=${movers.parsed?.gainers?.[0]?.symbol ?? '?'}`);

const quote = await callTool('get_quote', { symbol: 'BTC' });
check('get_quote BTC returns a price', !quote.isError && typeof quote.parsed?.price_usd === 'number', `price=$${quote.parsed?.price_usd}`);

const quoteBad = await callTool('get_quote', { symbol: 'NOTACOIN' });
check('get_quote unknown symbol returns a clean error (not a crash)', quoteBad.isError === true, quoteBad.text.slice(0, 80));

const gm = await callTool('get_global_metrics', {});
check('get_global_metrics returns total market cap', !gm.isError && typeof gm.parsed?.total_market_cap_usd === 'number', `mcap=$${gm.parsed?.total_market_cap_usd}`);

const briefing = await callTool('get_briefing', {});
check('get_briefing returns the daily briefing markdown', !briefing.isError && briefing.text.includes('# AURA — Daily Market Briefing'), `chars=${briefing.text.length}`);

const unknown = await request('tools/call', { name: 'no_such_tool', arguments: {} });
check('unknown tool returns isError (not a crash)', unknown.result?.isError === true);

server.kill();
process.exit(failures.length === 0 ? 0 : 1);
