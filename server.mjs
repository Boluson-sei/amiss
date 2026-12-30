import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { timingSafeEqual, createHash } from 'node:crypto';
import { fresh, guess, learned, morning, night } from './agent/agent.mjs'; import { forge } from './engine/forge.mjs'; import { samples } from './samples.mjs'; import { box, brain, config, db, names } from './setup.mjs';
const KEY = config.ownerKey || '', REPO = /^https:\/\/github\.com\/[\w./-]+$/.test(config.repo || '') ? config.repo : 'https://github.com/Boluson-sei/amiss';
const page = (await readFile(new URL('./public/index.html', import.meta.url), 'utf8')).replace('__REPO__', REPO);
const sessions = new Map(), TTL = 2 * 3600e3;
const h = (s) => createHash('sha256').update(s).digest(), same = (a, b) => timingSafeEqual(h(a), h(b));
const owner = (req) => KEY.length >= 16 && same((req.headers.cookie || '').match(/(?:^|; )amiss=([^;]+)/)?.[1] || '', KEY);
const body = async (req) => { let s = ''; for await (const c of req) { s += c; if (s.length > 2000) throw Object.assign(new Error('Too long.'), { code: 413 }); } return s ? JSON.parse(s) : {}; };
let busy = false;
const routes = {
  'POST /api/sample/start': async () => {
    const t = Date.now(); for (const [k, v] of sessions) if (t - v.t > TTL || sessions.size > 5000) sessions.delete(k);
    const id = crypto.randomUUID(); sessions.set(id, { t, round: 0, s: fresh() }); return { id, file: samples[0].name, text: samples[0].text };
  },
  'POST /api/sample/next': async (_, b) => { const x = session(b); x.round++; const f = samples[x.round % samples.length]; x.s.pending = null; return { file: f.name, text: f.text }; },
  'POST /api/sample/sleep': async (_, b) => { const x = session(b), f = samples[x.round % samples.length]; if (!x.s.pending) x.s.pending = { ...forge([f], x.s.notebook, crypto.randomUUID()), at: new Date().toISOString(), tries: 2 }; return morning(x.s); },
  'POST /api/sample/guess': async (_, b) => { const x = session(b), r = guess(x.s, b.a, b.b); return { ...r, learned: learned(x.s) }; },
  'GET /api/me': async (req) => { need(req); const s = await db.load(); return { morning: morning(s), learned: learned(s), box: !!box, brain: !!brain }; },
  'POST /api/me/guess': async (req, b) => {
    need(req); const s = await db.load(), r = guess(s, b.a, b.b); await db.save(s);
    if (r.proof) { try { r.untouched = !!box && (await box.sha1(r.proof.sourceId)) === r.proof.sha1; } catch { r.untouched = null; } delete r.proof; }
    return { ...r, learned: learned(s) };
  },
  'POST /api/me/night': async (req) => { need(req); if (!box) throw Object.assign(new Error('Box is not connected yet.'), { code: 409 }); if (busy) throw Object.assign(new Error('Already busy.'), { code: 409 }); busy = true; try { return await night({ box, db, names, brain }); } finally { busy = false; } },
};
function session(b) { const x = sessions.get(b?.id); if (!x) throw Object.assign(new Error('This game has ended. Start again.'), { code: 404 }); x.t = Date.now(); return x; }
function need(req) { if (!owner(req)) throw Object.assign(new Error('This page belongs to someone else.'), { code: 401 }); }
export const server = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), json = (c, o) => { res.writeHead(c, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };
  res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('content-security-policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'");
  try {
    if (u.pathname === '/me' && u.searchParams.has('key')) { if (KEY.length < 16 || !same(u.searchParams.get('key'), KEY)) return json(401, { error: 'Wrong key.' }); res.writeHead(303, { location: '/me', 'set-cookie': `amiss=${KEY}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000` }); return res.end(); }
    if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/me')) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); return res.end(page); }
    const f = routes[`${req.method} ${u.pathname}`]; if (!f) return json(404, { error: 'Nothing here.' });
    if (req.method === 'POST' && !/^application\/json/.test(req.headers['content-type'] || '')) return json(415, { error: 'Send JSON.' });
    json(200, await f(req, req.method === 'POST' ? await body(req) : null));
  } catch (e) { const c = e.code >= 400 && e.code < 500 ? e.code : e instanceof SyntaxError ? 400 : 500; if (c === 500) console.error(e); json(c, { error: c === 500 ? 'Something broke on my side. Try again.' : e.message }); }
});
if (process.argv[1] === new URL(import.meta.url).pathname) server.listen(process.env.PORT || 8080, () => console.log('Amiss is awake'));
