import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { forge, newNotebook, record, judge, missRate } from '../engine/forge.mjs';
export const fresh = () => ({ notebook: newNotebook(), nights: [], pending: null });
export function store(path) {
  return {
    load: async () => { try { return JSON.parse(await readFile(path, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fresh(); throw e; } },
    save: async (s) => { await mkdir(dirname(path), { recursive: true }); await writeFile(path + '.tmp', JSON.stringify(s)); await rename(path + '.tmp', path); },
  };
}
export async function night({ box, db, now = new Date(), seed = crypto.randomUUID(), names = [], brain }) {
  const s = await db.load();
  if (s.pending) return { skipped: 'You have not answered the last one yet.' };
  const list = await box.sources();
  const files = await Promise.all(list.map(async (f) => ({ id: f.id, name: f.name, text: await box.read(f.id), names })));
  const idea = brain ? await brain(files, s.notebook).catch((e) => { console.error('Model skipped:', e.message); return null; }) : null; // no model, no problem: the rules take over
  const f = forge(files, s.notebook, seed, { proposal: idea });
  if (!f) return { skipped: 'No text file with a detail to change.' };
  const src = files.find((x) => x.name === f.file);
  const stem = f.file.replace(/\.(\w+)$/, '');
  const copyId = await box.leaveCopy(`${stem} (${now.toISOString().slice(0, 16).replace(/[:T]/g, '-')}).txt`, f.forged);
  s.pending = { ...f, sourceId: src.id, copyId, sha1: list.find((x) => x.id === src.id).sha1, note: idea && f.proposed ? idea.note : null, at: now.toISOString(), tries: 2 };
  await db.save(s);
  return { left: f.file, chosenBy: f.proposed ? idea.model || 'model' : 'rules' };
}
export const morning = (s) => s.pending && { file: s.pending.file, text: s.pending.forged, at: s.pending.at, tries: s.pending.tries };
export function guess(s, a, b) {
  const p = s.pending;
  if (!p) return { error: 'Nothing to guess.' };
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b <= a || b > p.forged.length || /\s/.test(p.forged.slice(a, b))) return { error: 'Pick one word.' };
  const right = judge(p, a, b);
  if (!right && --p.tries > 0) return { result: 'wrong', tries: p.tries };
  record(s.notebook, p.kind, right);
  s.nights.push({ at: p.at, file: p.file, kind: p.kind, was: p.was, now: p.now, caught: right });
  const proof = p.sourceId ? { sourceId: p.sourceId, sha1: p.sha1 } : undefined;
  s.pending = null;
  return { result: right ? 'caught' : 'missed', was: p.was, now: p.now, start: p.start, end: p.start + p.now.length, kind: p.kind, note: p.note ?? null, proof };
}
export const learned = (s) => {
  const rows = Object.entries(s.notebook.seen).map(([kind, seen]) => ({ kind, seen, caught: seen - (s.notebook.missed[kind] || 0), miss: missRate(s.notebook, kind) })).sort((a, b) => b.miss - a.miss);
  return { nights: s.nights.length, rows, tonight: rows.find((r) => r.caught < r.seen)?.kind ?? null };
};
