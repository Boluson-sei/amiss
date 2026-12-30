import test from 'node:test'; import assert from 'node:assert/strict'; import { mkdtemp } from 'node:fs/promises'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { boxClient } from './box.mjs'; import { makeBrain } from './brain.mjs'; import { store, night, guess, morning, learned } from './agent.mjs';
import { createHash } from 'node:crypto'; const sha = (x) => createHash('sha1').update(x).digest('hex');
const text = 'Ferry leaves pier 4 at 09:20.\nLunch at the blue house on Friday.\n';
function fakeBox() {
  const files = { 11: { name: 'Harbour.txt', parent: 'src', versions: [text] } }; let n = 100; const log = [];
  const fetchFn = async (url, o = {}) => {
    const p = url.replace('https://gw/', ''); log.push([o.method || 'GET', p]); let m;
    if ((m = p.match(/^2\.0\/folders\/(\w+)\/items/))) return Response.json({ entries: Object.entries(files).filter(([, f]) => f.parent === m[1]).map(([id, f]) => ({ id, name: f.name, type: 'file', size: f.versions.at(-1).length, sha1: sha(f.versions.at(-1)) })) });
    if ((m = p.match(/^2\.0\/files\/(\w+)\?fields=sha1/))) return Response.json({ sha1: sha(files[m[1]].versions.at(-1)) });
    if ((m = p.match(/^2\.0\/files\/(\w+)\/content/))) return new Response(files[m[1]].versions.at(-1));
    const keys = [...o.body.keys()]; assert.deepEqual(keys, ['attributes', 'file']); const a = JSON.parse(o.body.get('attributes')), t = await o.body.get('file').text();
    if (p === 'upload/files/content') { files[++n] = { name: a.name, parent: a.parent.id, versions: [t] }; return Response.json({ entries: [{ id: String(n) }] }); }
    if ((m = p.match(/^upload\/files\/(\w+)\/content/))) { files[m[1]].versions.push(t); return Response.json({ entries: [{ id: m[1] }] }); }
    return new Response('', { status: 403 });
  };
  return { files, log, box: boxClient({ gateway: 'https://gw/', sourceFolder: 'src', copiesFolder: 'cop', fetchFn }) };
}
const db = async () => store(join(await mkdtemp(join(tmpdir(), 'amiss-')), 'state.json'));
test('a night: original untouched, forged copy lands only in the copies folder', async () => {
  const { files, log, box } = fakeBox(), d = await db();
  assert.deepEqual(await night({ box, db: d, seed: 1 }), { left: 'Harbour.txt', chosenBy: 'rules' });
  assert.deepEqual(files[11].versions, [text]);
  const copy = files[101]; assert.equal(copy.parent, 'cop'); assert.equal(copy.versions.length, 1); assert.notEqual(copy.versions[0], text); assert.equal(await box.sha1('11'), (await d.load()).pending.sha1);
  assert(!log.some(([m, p]) => m !== 'GET' && p.includes('/11/')));
  assert.match((await night({ box, db: d, seed: 2 })).skipped, /not answered/);
});
test('memory survives a restart; the answer is never sent early', async () => {
  const { box } = fakeBox(), d = await db(); await night({ box, db: d, seed: 3 });
  const s = await d.load(); assert(!('was' in morning(s)) && !('start' in morning(s)));
  const { start, now } = s.pending; assert.equal(guess(s, start, start + now.length).result, 'caught'); await d.save(s);
  const again = await d.load(); assert.equal(learned(again).nights, 1); assert.equal(learned(again).rows[0].caught, 1); assert.equal(again.pending, null);
});
test('two wrong guesses is a miss, and nonsense guesses cost nothing', async () => {
  const { box } = fakeBox(), d = await db(); await night({ box, db: d, seed: 4 }); const s = await d.load();
  for (const [a, b] of [[-1, 2], [0, 9999], [0, s.pending.forged.length], ['0', 3]]) assert(guess(s, a, b).error);
  assert.equal(s.pending.tries, 2); assert.equal(guess(s, 0, 5).result, 'wrong'); assert.equal(guess(s, 0, 5).result, 'missed'); assert.equal(s.notebook.missed[s.nights[0].kind], 1);
});
test('same folder for source and copies is refused; Box errors are reported', async () => {
  assert.throws(() => boxClient({ gateway: 'x', sourceFolder: 1, copiesFolder: '1' }));
  const box = boxClient({ gateway: 'https://gw', sourceFolder: 1, copiesFolder: 2, fetchFn: async () => new Response('', { status: 403 }) });
  await assert.rejects(night({ box, db: await db() }), /Box said 403/);
});
test('the model may choose, but code decides', async () => {
  const run = async (idea) => { const { box } = fakeBox(), d = await db(); await night({ box, db: d, seed: 7, brain: async () => idea }); return (await d.load()).pending; };
  const good = await run({ index: 0, now: '7', note: 'hm' }); assert.equal(good.proposed, true); assert.equal(good.now, '7'); assert.equal(good.note, 'hm');
  for (const bad of [{ index: 0, now: 'rm -rf' }, { index: 0, now: '4' }, { index: 99, now: '7' }, null]) { const p = await run(bad); assert.equal(p.proposed, false); assert(p.ok); assert.equal(p.note, null); }
  const { box } = fakeBox(); assert((await night({ box, db: await db(), brain: async () => { throw new Error('offline'); } })).left);
});
test('the model connector: tries free models only, skips a broken one, never sees a key', async () => {
  const seen = []; const fetchFn = async (u, o = {}) => { assert(!Object.keys(o.headers || {}).some((k) => /auth/i.test(k)));
    if (u.endsWith('/v1/models')) return Response.json({ data: [{ id: 'paid/x', context_length: 9e6 }, { id: 'a/broken:free', context_length: 9 }, { id: 'b/good:free', context_length: 5 }] });
    assert(u.endsWith('/gw/v1/chat/completions')); const { model } = JSON.parse(o.body); seen.push(model);
    return model.startsWith('a/') ? new Response('', { status: 429 }) : Response.json({ choices: [{ message: { content: 'Sure! {"index":0,"now":"5","note":"You never count piers."}' } }] }); };
  const { box } = fakeBox(), d = await db();
  const r = await night({ box, db: d, seed: 1, brain: makeBrain({ gateway: 'http://gw/gw/', fetchFn }) });
  assert.deepEqual(seen, ['a/broken:free', 'b/good:free']); assert.equal(r.chosenBy, 'b/good:free'); const p = (await d.load()).pending; assert.equal(p.now, '5'); assert.equal(p.note, 'You never count piers.');
});
