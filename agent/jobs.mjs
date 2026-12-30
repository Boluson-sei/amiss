// One job is one Box folder: the request, and the person's draft. Amiss looks at every job and re-checks what changed.
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises'; import { dirname } from 'node:path';
import { check, list, start, test } from '../check/check.mjs';
export const fresh = () => ({ jobs: {}, looked: null });
export const store = (path) => ({
  load: async () => { try { return JSON.parse(await readFile(path, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fresh(); throw e; } },
  save: async (s) => { await mkdir(dirname(path), { recursive: true }); await writeFile(path + '.tmp', JSON.stringify(s)); await rename(path + '.tmp', path); },
});
// The time on the person's own clock, kept in the UTC fields.
export function wall(zone, at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(at).map((x) => [x.type, x.value]));
  return new Date(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
}
const ASK = /^(asked|ask|brief|request|requirements|rules|what they asked)/i, MINE = /^amiss /i;
export function pick(files) {
  const newest = (l) => l.sort((a, b) => b.modified_at.localeCompare(a.modified_at) || Number(b.id) - Number(a.id))[0];
  return { ask: newest(files.filter((f) => ASK.test(f.name))), work: newest(files.filter((f) => !ASK.test(f.name) && !MINE.test(f.name))) };
}
export function forgets(s) { const n = {}; for (const j of Object.values(s.jobs)) for (const k of j.missed || []) n[k] = (n[k] || 0) + 1; return n; }
const report = (name, r) => [`${name}`, '', ...r.items.map((i) => `${{ done: 'DONE', missing: 'MISSING', unsure: 'LOOK AT THIS' }[i.status]}: ${i.name}\n  ${i.why}`), ...(r.fix ? ['', 'Fixed version:', '', r.fix.text] : []), '', 'Amiss wrote this file. Your own files were not changed.'].join('\n');
export async function sweep({ box, db, zone = 'UTC', brain, at = new Date() }) {
  const s = await db.load(), now = wall(zone, at), seen = new Set(), out = { checked: [], failed: [] };
  for (const folder of await box.jobs()) {
    seen.add(folder.id);
    try {
      const { ask, work } = pick(await box.files(folder.id)), old = s.jobs[folder.id], stamp = `2/${ask?.sha1}/${work?.sha1}`;
      if (old?.stamp === stamp) { old.name = folder.name; continue; }
      let note; const j = { name: folder.name, stamp, missed: old?.missed || [], workId: work?.id, workName: work?.name };
      if (ask) {
        const askText = await box.read(ask.id), askedAt = wall(zone, new Date(ask.created_at)), workText = work ? await box.read(work.id) : '';
        const r = await check({ ask: askText, work: workText, now, askedAt, model: work ? brain : null, forgets: forgets(s) });
        Object.assign(j, { items: work ? r.items : list(askText, now, askedAt), fix: work ? r.fix : null, work: workText, ask: askText, askedAt: askedAt.toISOString() });
        if (work) { j.missed = [...new Set([...j.missed, ...r.items.filter((i) => i.status === 'missing' && i.kind !== 'deadline' && i.kind !== 'gaps').map((i) => i.kind)])]; if (!r.empty && `2/${old?.stamp}` !== stamp) note = report(folder.name, r); }
      }
      s.jobs[folder.id] = j; out.checked.push(folder.name);
      if (note) await box.add(folder.id, `Amiss check ${now.toISOString().slice(0, 19).replace(/[T:]/g, '-')} ${work.sha1.slice(0, 6)}.txt`, note).catch((e) => console.error('Report not saved:', e.message)); // the result still counts
    } catch (e) { console.error(`${folder.id}: ${e.message}`); out.failed.push(folder.name); }
  }
  for (const id of Object.keys(s.jobs)) if (!seen.has(id)) s.jobs[id].gone = true; else delete s.jobs[id].gone;
  s.looked = now.toISOString(); await db.save(s); return out;
}
const LABEL = { tag: 'Tagging people', hashtag: 'Adding hashtags', link: 'Adding a link', length: 'Length limits', wording: 'Exact words', point: 'Points they asked for' };
export function view(s, now) {
  const jobs = Object.entries(s.jobs).filter(([, j]) => !j.gone).map(([id, j]) => {
    const items = (j.items || []).map(({ when, ...i }) => when ? { ...i, ...test({ kind: 'deadline', when: new Date(when) }, '', now), ...(!j.workId && { status: 'todo' }) } : i);
    const due = (j.items || []).find((i) => i.when)?.when || null, n = (k) => items.filter((i) => i.status === k).length, missing = n('missing'), unsure = n('unsure');
    const state = !j.items ? 'no-request' : !j.workId ? 'waiting' : !items.length ? 'no-request' : missing ? (j.fix && !j.fix.left && items.every((i) => i.status !== 'missing' || i.kind !== 'deadline') ? 'fixed' : 'missing') : unsure ? 'look' : 'ready';
    return { id, name: j.name, due, state, missing, unsure, items, work: j.work || '', ask: j.ask || '', askedAt: j.askedAt || null, fix: j.fix || null };
  });
  const order = { fixed: 0, missing: 0, look: 1, 'no-request': 2, waiting: 2, ready: 3 };
  jobs.sort((a, b) => order[a.state] - order[b.state] || (a.due || '9').localeCompare(b.due || '9'));
  return { jobs, need: jobs.filter((j) => ['fixed', 'missing', 'look'].includes(j.state)).length, looked: s.looked, forgets: Object.entries(forgets(s)).sort((a, b) => b[1] - a[1]).map(([k, times]) => ({ name: LABEL[k] || k, times })) };
}
// The person pressed "Use this version": it goes in as a new file, then gets checked like any other draft.
export async function use({ box, db, id }) {
  const s = await db.load(), j = Object.hasOwn(s.jobs, id) && s.jobs[id]; if (!j?.fix) return false;
  await box.add(id, `${j.workName.replace(/( ready \d+)?\.\w+$/, '')} ready ${Date.now()}.txt`, j.fix.text); return true;
}
// A job added from the web page: a new folder in Box with the request inside.
export async function addJob({ box, name, ask }) {
  const clear = String(name || '').replace(/[\\/\p{C}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/^[. ]+|[. ]+$/g, '') || ask.split('\n')[0].replace(/[\\/\p{C}]/gu, ' ').trim().slice(0, 50).replace(/^[. ]+|[. ]+$/g, '') || 'New job';
  if ((await box.jobs()).some((j) => j.name.toLowerCase() === clear.toLowerCase())) return { taken: clear };
  const id = await box.addFolder(clear); await box.add(id, 'asked.txt', ask); return { id: String(id) };
}
export async function startJob({ db, id, now, brain }) { const s = await db.load(); if (!Object.hasOwn(s.jobs, id) || !s.jobs[id].ask) return null; return start({ ask: s.jobs[id].ask, now, model: brain?.start }); }
export async function saveDraft({ box, db, id, text, now }) { if (!Object.hasOwn((await db.load()).jobs, id)) return false; await box.add(id, `draft ${now.toISOString().slice(0, 19).replace(/[T:]/g, '-')} ${crypto.randomUUID().slice(0, 4)}.txt`, text); return true; }
