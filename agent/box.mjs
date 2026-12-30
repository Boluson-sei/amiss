// Box through a Sprites connector. No key lives here: the gateway adds it.
// There is deliberately no function that changes, renames, moves or deletes a file. Amiss can only add new ones.
import { again } from './again.mjs';
export function boxClient({ gateway, jobsFolder, fetchFn = fetch, waits }) {
  const call = async (path, opt) => {
    const r = await again(fetchFn, `${gateway.replace(/\/$/, '')}/${path}`, opt, waits);
    if (!r.ok) throw new Error(`Box said ${r.status} for ${path.split('?')[0]}`);
    return r;
  };
  const list = async (id) => (await (await call(`2.0/folders/${encodeURIComponent(id)}/items?fields=id,name,type,size,sha1,created_at,modified_at&limit=200`)).json()).entries;
  return {
    jobs: async () => (await list(jobsFolder)).filter((e) => e.type === 'folder').slice(0, 60),
    files: async (job) => (await list(job)).filter((e) => e.type === 'file' && /\.(txt|md)$/i.test(e.name) && e.size < 40000),
    read: async (id) => (await call(`2.0/files/${encodeURIComponent(id)}/content`)).text(),
    addFolder: async (name) => {
      const f = await call('2.0/folders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, parent: { id: String(jobsFolder) } }) });
      return (await f.json()).id;
    },
    add: async (job, name, text) => {
      const f = new FormData();
      f.append('attributes', JSON.stringify({ name, parent: { id: String(job) } })); // must come before the file
      f.append('file', new Blob([text], { type: 'text/plain' }), name);
      return (await (await call('upload/files/content', { method: 'POST', body: f })).json()).entries[0].id;
    },
  };
}
