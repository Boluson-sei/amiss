import test from 'node:test'; import assert from 'node:assert/strict'; import { createServer } from 'node:http'; import { mkdtemp, readFile } from 'node:fs/promises'; import { spawn } from 'node:child_process'; import { createHash } from 'node:crypto'; import { tmpdir } from 'node:os';
import { addJob, fresh, pick, sweep, use, view, wall } from './jobs.mjs'; import { boxClient } from './box.mjs'; import { makeBrain } from './brain.mjs'; import { again } from './again.mjs'; import { samples } from '../samples.mjs';
// A small stand-in for Box that behaves like the calls Amiss makes. It refuses anything else.
function standIn() {
  let n = 100, tick = 0; const at = Date.parse('2026-12-30T09:00:00Z'), all = new Map([['0', { id: '0', type: 'folder' }]]), log = [];
  const put = (parent, name, type, text) => { for (const e of all.values()) if (e.parent === parent && e.name === name) return null; const id = String(++n), t = new Date(at + ++tick * 1000).toISOString(); const e = { id, parent, name, type, text, created_at: t, modified_at: t, ...(type === 'file' && { size: text.length, sha1: createHash('sha1').update(text).digest('hex') }) }; all.set(id, e); return e; };
  const srv = createServer(async (q, r) => {
    const u = new URL(q.url, 'http://x'), j = (c, o) => { r.writeHead(c, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); }, parts = []; for await (const c of q) parts.push(c); const raw = Buffer.concat(parts); let m; log.push(`${q.method} ${u.pathname}`);
    if (u.pathname === '/list') return j(200, { connections: [{ provider: 'box', gateway_base_url: `http://127.0.0.1:${srv.address().port}/box` }] });
    if (q.method === 'GET' && (m = u.pathname.match(/^\/box\/2\.0\/folders\/(\d+)\/items$/))) return all.has(m[1]) ? j(200, { entries: [...all.values()].filter((e) => e.parent === m[1]).map(({ text, ...e }) => e) }) : j(404, {});
    if (q.method === 'GET' && (m = u.pathname.match(/^\/box\/2\.0\/files\/(\d+)\/content$/))) { r.end(all.get(m[1]).text); return; }
    if (q.method === 'POST' && u.pathname === '/box/2.0/folders') { const b = JSON.parse(raw), e = put(b.parent.id, b.name, 'folder'); return e ? j(201, e) : j(409, {}); }
    if (q.method === 'POST' && u.pathname === '/box/upload/files/content') { const f = await new Response(raw, { headers: { 'content-type': q.headers['content-type'] } }).formData(), k = [...f.keys()]; if (k[0] !== 'attributes') return j(400, {}); const a = JSON.parse(f.get('attributes')), e = put(a.parent.id, a.name, 'file', await f.get('file').text()); return e ? j(201, { entries: [e] }) : j(409, {}); }
    j(405, {});
  });
  return { put, all, log, open: () => new Promise((k) => srv.listen(0, () => k(`http://127.0.0.1:${srv.address().port}`))), close: () => srv.close() };
}
const memory = () => { let s = fresh(); return { load: async () => structuredClone(s), save: async (x) => { s = structuredClone(x); } }; };
const at = new Date('2026-12-30T09:30:00Z'), now = wall('Africa/Lagos', at);
test('a full round in Box: check, learn, fix, check again, and never touch your files', async () => {
  const b = standIn(), root = await b.open(); try {
    const J = b.put('0', 'Amiss jobs', 'folder').id; for (const s of samples) { const f = b.put(J, s.name, 'folder').id; for (const [k, v] of Object.entries(s.files)) b.put(f, k, 'file', v); }
    const before = [...b.all.values()].filter((e) => e.type === 'file').map((e) => [e.id, e.sha1]), box = boxClient({ gateway: `${root}/box`, jobsFolder: J }), db = memory(), run = () => sweep({ box, db, at, zone: 'Africa/Lagos' });
    assert.equal((await run()).checked.length, 3); let v = view(await db.load(), now); const st = () => Object.fromEntries(v.jobs.map((j) => [j.name, j.state]));
    assert.deepEqual(st(), { 'Winter tea video': 'fixed', 'Design job application': 'missing', 'Bakery blog post': 'waiting' }); assert.equal(v.need, 2); assert.equal(v.jobs[0].due, '2027-01-01T18:00:00.000Z'); assert.deepEqual(v.forgets.map((f) => f.name).sort(), ['Adding a link', 'Tagging people']);
    const files = b.all.size; assert.equal((await run()).checked.length, 0); assert.equal(b.all.size, files, 'nothing new, nothing written');
    assert.equal(await use({ box, db, id: v.jobs[0].id }), true); assert.deepEqual((await run()).checked, ['Winter tea video']); v = view(await db.load(), now); assert.equal(st()['Winter tea video'], 'ready'); assert.equal(v.forgets.find((f) => f.name === 'Tagging people').times, 1);
    v = view(await db.load(), new Date('2027-01-02T00:00:00Z')); assert.equal(st()['Winter tea video'], 'missing', 'the deadline passes without a new file');
    for (const [id, sha] of before) assert.equal(createHash('sha1').update(b.all.get(id).text).digest('hex'), sha); assert(b.log.every((l) => /^(GET|POST) /.test(l)));
  } finally { b.close(); } });
test('"by Friday" stays the Friday it was written for', async () => { const b = standIn(), root = await b.open(); try { const J = b.put('0', 'J', 'folder').id, f = b.put(J, 'A', 'folder').id; b.put(f, 'brief.txt', 'file', 'Add #ad. Send it by Friday.'); b.put(f, 'x.txt', 'file', '#ad'); const db = memory(); await sweep({ box: boxClient({ gateway: `${root}/box`, jobsFolder: J }), db, at: new Date('2027-01-04T09:00:00Z') }); assert.equal(view(await db.load(), new Date('2027-01-04T09:00:00Z')).jobs[0].due.slice(0, 10), '2027-01-01'); } finally { b.close(); } });
test('one broken job does not stop the others', async () => { const db = memory(), f = (id, name) => ({ id, name, sha1: id, created_at: '2026-12-30T00:00:00Z', modified_at: '2026-12-30T00:00:00Z' }); const e = console.error; console.error = () => {}; const r = await sweep({ db, at, box: { jobs: async () => [{ id: '1', name: 'bad' }, { id: '2', name: 'good' }], files: async (j) => { if (j === '1') throw new Error('x'); return [f('8', 'asked.txt'), f('9', 'my.txt')]; }, read: async () => 'Add #ad.', add: async () => '1' } }); console.error = e; assert.deepEqual(r, { checked: ['good'], failed: ['bad'] }); });
test('picking files', () => { const f = (id, name, m) => ({ id, name, modified_at: m }); const p = pick([f('1', 'Brief.md', '1'), f('2', 'draft.txt', '2'), f('3', 'draft 2.txt', '3'), f('4', 'Amiss check 1.txt', '9')]); assert.equal(p.ask.id, '1'); assert.equal(p.work.id, '3'); });
test('the model connector: free models only, steady ones first, two requests at most', async () => {
  const asked = [], ids = ['a/paid', 'x/huge:free', '~x/latest:free', 'g/gemma-4-31b-it:free', 'n/nemotron-3.5-lightning:free', 's/toolcall:free', 'r/flint:free', 'z/other:free'];
  const make = (reply) => makeBrain({ gateway: 'http://g', fetchFn: async (u, o) => { if (u.endsWith('/v1/models')) return Response.json({ data: ids.map((id) => ({ id })) }); asked.push(JSON.parse(o.body).models); return reply(asked.length); } }), say = (content) => Response.json({ model: 'm', choices: [{ message: { content } }] });
  let brain = make((n) => (n === 1 ? new Response('{"error":{"code":429}}', { status: 429 }) : say('```json\n{"items":[],"fixed":""}\n```'))); assert.deepEqual(await brain({ ask: 'a', work: 'b', open: [], missing: [] }), { items: [], fixed: '' });
  assert.deepEqual(asked, [['g/gemma-4-31b-it:free', 'n/nemotron-3.5-lightning:free', 'r/flint:free'], ['x/huge:free', 'z/other:free', 'openrouter/free']]);
  assert.equal(makeBrain({}), null); asked.length = 0; await assert.rejects(make(() => Response.json({ error: { code: 503 } })).start({ ask: 'a' }), /503, 503/); assert.equal(asked.length, 2);
  asked.length = 0; await assert.rejects(make(() => say(' ')).start({ ask: 'a' }), /not usable/); assert.equal(await make(() => say('A fine draft.')).start({ ask: 'a' }), 'A fine draft.');
});
test('first run, server and schedule together', async () => {
  const b = standIn(), root = await b.open(), dir = await mkdtemp(`${tmpdir()}/amiss-`), port = 20000 + Math.floor(Math.random() * 20000), env = { ...process.env, GATEWAY_ROOT: root, CONFIG_FILE: `${dir}/c.json`, STATE_FILE: `${dir}/s.json`, PORT: port, ZONE: 'Africa/Lagos' }, cwd = new URL('..', import.meta.url).pathname;
  const run = (f) => new Promise((k) => { const p = spawn('node', [f], { cwd, env }); let o = ''; p.stdout.on('data', (d) => o += d); p.stderr.on('data', (d) => o += d); p.on('close', (c) => k([c, o])); });
  let srv; try {
    for (let i = 0; i < 2; i++) { const [c, o] = await run('first-run.mjs'); assert.equal(c, 0, o); } assert.equal([...b.all.values()].filter((e) => e.type === 'file').length, 5);
    const { ownerKey } = JSON.parse(await readFile(`${dir}/c.json`)); srv = spawn('node', ['server.mjs'], { cwd, env, stdio: 'ignore' });
    const [c, o] = await run('sweep.mjs'); assert.equal(c, 0, o);
    const go = async (p, body, cookie) => { const r = await fetch(`http://127.0.0.1:${port}${p}`, { method: body ? 'POST' : 'GET', headers: { ...(body && { 'content-type': 'application/json' }), ...(cookie && { cookie: `amiss=${cookie}` }) }, body: body && JSON.stringify(body) }); return [r.status, await r.json()]; };
    assert.equal((await go('/api/me'))[0], 401); assert.equal((await go('/api/me/look', {}))[0], 401); assert.equal((await go('/api/me/use', { id: '1' }, 'wrong'))[0], 401);
    let [, me] = await go('/api/me', null, ownerKey); assert.equal(me.need, 2); [, me] = await go('/api/me/use', { id: me.jobs[0].id }, ownerKey); assert.equal(me.need, 1); assert.equal((await go('/api/me/use', { id: '__proto__' }, ownerKey))[0], 404);
    const added = await go('/api/me/add', { name: '../Plum: cake/..', ask: 'Write about cake.\nUse the words "baked before sunrise".\nSend it by 8 January.' }, ownerKey), id = added[1].added, job = (x) => x.jobs.find((j) => j.id === id); assert.equal(added[0], 200); assert(!/[\\/]/.test(job(added[1]).name)); assert.equal(job(added[1]).state, 'waiting'); assert.equal(job(added[1]).items.length, 2);
    assert.equal((await go('/api/me/add', { name: job(added[1]).name.toUpperCase(), ask: 'x' }, ownerKey))[0], 409); assert.equal((await go('/api/me/add', { name: 'a', ask: ' ' }, ownerKey))[0], 400); for (const p of ['add', 'start', 'draft']) assert.equal((await go(`/api/me/${p}`, { id, ask: 'x', text: 'x' }))[0], 401);
    const first = (await go('/api/me/start', { id }, ownerKey))[1]; assert.equal(first.by, 'outline'); let d = (await go('/api/me/draft', { id, text: first.text }, ownerKey))[1]; assert.equal(job(d).state, 'missing'); d = (await go('/api/me/draft', { id, text: 'It is baked before sunrise.' }, ownerKey))[1]; assert.equal(job(d).state, 'ready'); assert.equal((await go('/api/me/draft', { id: '__proto__', text: 'x' }, ownerKey))[0], 404); assert.equal((await go('/api/start', { ask: 'Add #ad.' }))[1].text.includes('#ad'), true); assert.equal((await fetch(`http://127.0.0.1:${port}/check.mjs`)).headers.get('content-type'), 'text/javascript; charset=utf-8');
    const s = samples[0].files, [code, r] = await go('/api/check', { ask: s['asked.txt'], work: s['caption.txt'], now: '2026-12-30T10:00' }); assert.equal(code, 200); assert.equal(r.items[0].name, 'Tag @lumentea'); assert.equal((await go('/api/check', { ask: '', work: 'x' }))[0], 400); assert.equal((await go('/api/check', { ask: 'x'.repeat(7000), work: 'x' }))[0], 413); assert.equal((await go('/api/check', { ask: 'x', work: 'x'.repeat(40000) }))[0], 413);
  } finally { srv?.kill(); b.close(); } });
test('a passing gateway fault is tried again, but nothing is written twice', async () => {
  const go = async (method, body, fails, status = 500) => { let n = 0; const r = await again(async () => (n++ < fails ? new Response(body, { status }) : new Response('ok')), 'http://x', { method }, [1, 1]); return [n, r.status]; }, o = '{"error":"gateway error: :oauth_unreachable"}';
  assert.deepEqual(await go('GET', o, 2), [3, 200]); assert.deepEqual(await go('GET', o, 9), [3, 500]); assert.deepEqual(await go('POST', o, 1), [2, 200]); assert.deepEqual(await go('POST', 'other', 1), [1, 500]); assert.deepEqual(await go('GET', '', 1, 404), [1, 404]);
});
