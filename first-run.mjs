// Run once on the Sprite: finds the Box connector, makes the jobs folder, adds sample jobs if there are none.
import { mkdir, writeFile } from 'node:fs/promises'; import { dirname } from 'node:path'; import { randomBytes } from 'node:crypto';
import { config, configPath } from './setup.mjs'; import { samples } from './samples.mjs'; import { again } from './agent/again.mjs';
const root = process.env.GATEWAY_ROOT || 'http://sprite.internal/v1/gateway';
const get = async (u, o) => { const r = await again(fetch, u, o); if (!r.ok) throw new Error(`${r.status} from ${u.replace(root, 'gateway')}: ${(await r.text()).slice(0, 200)}`); return r.json(); };
const list = (await get(`${root}/list`)).connections || [];
const pick = (p) => list.find((x) => String(x.provider).toLowerCase() === p)?.gateway_base_url?.replace(/\/$/, '');
const gateway = pick('box'); if (!gateway) { console.error('No Box connector is open to this Sprite yet. Connect Box in the Fly.io dashboard first.'); process.exit(1); }
const items = async (id) => (await get(`${gateway}/2.0/folders/${id}/items?fields=id,name,type&limit=1000`)).entries;
const top = await items('0');
const add = (parent, name) => get(`${gateway}/2.0/folders`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, parent: { id: parent } }) });
const jobsFolder = (top.find((e) => e.type === 'folder' && e.name === 'Amiss jobs') || await add('0', 'Amiss jobs')).id;
// Example jobs go in only until the first run has finished once. A run that was cut short picks up where it stopped.
if (config.box?.jobsFolder !== jobsFolder) { const have = await items(jobsFolder); if (have.every((e) => samples.some((s) => s.name === e.name))) for (const s of samples) { const id = have.find((e) => e.name === s.name)?.id || (await add(jobsFolder, s.name)).id, files = await items(id); for (const [name, text] of Object.entries(s.files)) { if (files.some((e) => e.name === name)) continue; const f = new FormData(); f.append('attributes', JSON.stringify({ name, parent: { id } })); f.append('file', new Blob([text], { type: 'text/plain' }), name); await get(`${gateway}/upload/files/content`, { method: 'POST', body: f }); } } }
const zone = process.env.ZONE || config.zone || 'UTC'; new Intl.DateTimeFormat('en', { timeZone: zone });
const next = { ownerKey: config.ownerKey || randomBytes(18).toString('base64url'), repo: config.repo, zone, box: { gateway, jobsFolder }, brain: { model: config.brain?.model, gateway: pick('openrouter') } };
await mkdir(dirname(configPath), { recursive: true }); await writeFile(configPath, JSON.stringify(next, null, 2), { mode: 0o600 });
console.log(next.brain.gateway ? 'A model is connected.' : 'No OpenRouter connector found, so Amiss will use its rules only.');
console.log(process.env.QUIET ? 'Box is connected.' : `Box is connected. Your private page: /me?key=${next.ownerKey}`);
