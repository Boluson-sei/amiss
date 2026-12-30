import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { timingSafeEqual, createHash } from 'node:crypto';
import { check, start } from './check/check.mjs'; import { addJob, fresh, saveDraft, startJob, sweep, use, view, wall } from './agent/jobs.mjs'; import { samples } from './samples.mjs'; import { box, brain, config, db, zone } from './setup.mjs';
const KEY = config.ownerKey || '', REPO = /^https:\/\/github\.com\/[\w./-]+$/.test(config.repo || '') ? config.repo : 'https://github.com/Boluson-sei/amiss';
const page = (await readFile(new URL('./public/index.html', import.meta.url), 'utf8')).replace('__REPO__', REPO);
const checker = await readFile(new URL('./check/check.mjs', import.meta.url));
const h = (s) => createHash('sha256').update(s).digest(), same = (a, b) => timingSafeEqual(h(a), h(b));
const owner = (req) => KEY.length >= 16 && same((req.headers.cookie || '').match(/(?:^|; )amiss=([^;]+)/)?.[1] || '', KEY);
const body = async (req) => { let s = ''; for await (const c of req) { s += c; if (s.length > 30000) throw Object.assign(new Error('Too long.'), { code: 413 }); } return s ? JSON.parse(s) : {}; };
const bad = (m, code = 400) => Object.assign(new Error(m), { code });
let running = null; const look = () => running ??= sweep({ box, db, zone, brain }).finally(() => { running = null; });
// The public page may use the model a limited number of times a day. After that it uses the rules alone.
let day = '', used = 0; const spare = () => { const d = new Date().toISOString().slice(0, 10); if (d !== day) { day = d; used = 0; } return used < 25 && ++used; };
const mine = async () => ({ ...view(await db.load(), wall(zone)), now: wall(zone).toISOString(), box: !!box, brain: !!brain });
const clock = (b) => { const now = new Date(/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(b?.now) ? b.now.slice(0, 16) + ':00Z' : Date.now()); if (Number.isNaN(+now)) throw bad('That is not a time.'); return now; };
// Visitors see made-up jobs, put through the same code as the real ones.
async function example(now) {
  let s = fresh(); const t = now.toISOString(), db = { load: async () => s, save: async (x) => { s = x; } };
  await sweep({ db, at: now, box: { jobs: async () => samples.map((x, i) => ({ id: `job-${i + 1}`, name: x.name })), files: async (id) => Object.keys(samples[id.slice(4) - 1].files).map((name, i) => ({ id: `${id}/${name}`, name, sha1: `${id}-${i}`, created_at: t, modified_at: t })), read: async (id) => { const [j, name] = id.split('/'); return samples[j.slice(4) - 1].files[name]; }, add: async () => null } });
  const v = view(s, now); for (const j of v.jobs) j.ask = samples[j.id.slice(4) - 1].files['asked.txt']; return { ...v, now: t, example: true };
}
const routes = {
  'POST /api/check': async (_, b) => {
    const ask = String(b?.ask ?? '').trim(), work = String(b?.work ?? '').trim();
    if (!ask) throw bad('Paste what they asked for first.'); if (!work) throw bad('Paste what you made first.'); if (ask.length > 6000 || work.length > 12000) throw bad('That is too long for this page.', 413);
    const now = clock(b);
    return check({ ask, work, now, model: brain && (async (a) => (spare() ? brain(a) : null)) });
  },
  'POST /api/start': async (_, b) => { const ask = String(b?.ask ?? '').trim(); if (!ask) throw bad('Paste what they asked for first.'); if (ask.length > 6000) throw bad('That is too long for this page.', 413); return start({ ask, now: clock(b), model: brain && spare() ? brain.start : null }); },
  'POST /api/example': async (_, b) => example(clock(b)),
  'GET /api/me': async (req) => { need(req); return mine(); },
  'POST /api/me/look': async (req) => { need(req); if (!box) throw bad('Box is not connected yet.', 409); await look(); return mine(); },
  'POST /api/me/add': async (req, b) => {
    need(req); if (!box) throw bad('Box is not connected yet.', 409); const ask = String(b?.ask ?? '').trim(); if (!ask) throw bad('Paste what they asked for first.'); if (ask.length > 12000) throw bad('That is too long.', 413);
    const r = await addJob({ box, name: b.name, ask }); if (r.taken) throw bad(`You already have a job called "${r.taken}". Give this one another name.`, 409); if (running) await running; await look(); return { ...await mine(), added: r.id };
  },
  'POST /api/me/start': async (req, b) => { need(req); const r = await startJob({ db, id: String(b?.id), now: wall(zone), brain }); if (!r) throw bad('I could not find that job.', 404); return r; },
  'POST /api/me/draft': async (req, b) => { need(req); if (!box) throw bad('Box is not connected yet.', 409); const text = String(b?.text ?? '').trim(); if (!text) throw bad('Write something first.'); if (!(await saveDraft({ box, db, id: String(b?.id), text, now: wall(zone) }))) throw bad('I could not find that job.', 404); if (running) await running; await look(); return mine(); },
  'POST /api/me/use': async (req, b) => { need(req); if (!box) throw bad('Box is not connected yet.', 409); if (running) await running; if (!(await use({ box, db, id: String(b?.id) }))) throw bad('There is no fixed version for this job.', 404); await look(); return mine(); },
};
function need(req) { if (!owner(req)) throw Object.assign(new Error('This page belongs to someone else.'), { code: 401 }); }
export const server = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), json = (c, o) => { res.writeHead(c, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };
  res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('content-security-policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'");
  try {
    if (u.pathname === '/me' && u.searchParams.has('key')) { if (KEY.length < 16 || !same(u.searchParams.get('key'), KEY)) return json(401, { error: 'Wrong key.' }); res.writeHead(303, { location: '/me', 'set-cookie': `amiss=${KEY}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000` }); return res.end(); }
    if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/me')) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); return res.end(page); }
    if (req.method === 'GET' && u.pathname === '/check.mjs') { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' }); return res.end(checker); } // the page ticks things off while you type, with the same code
    const f = routes[`${req.method} ${u.pathname}`]; if (!f) return json(404, { error: 'Nothing here.' });
    if (req.method === 'POST' && !/^application\/json/.test(req.headers['content-type'] || '')) return json(415, { error: 'Send JSON.' });
    json(200, await f(req, req.method === 'POST' ? await body(req) : null));
  } catch (e) { const c = e.code >= 400 && e.code < 500 ? e.code : e instanceof SyntaxError ? 400 : 500; if (c === 500) console.error(e); json(c, { error: c === 500 ? 'Something broke on my side. Try again.' : e.message }); }
});
if (process.argv[1] === new URL(import.meta.url).pathname) server.listen(process.env.PORT || 8080, () => console.log('Amiss is awake'));
