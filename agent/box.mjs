// Box through a Sprites connector. No key lives here: the gateway adds it.
// There is deliberately no function that writes to, renames or deletes a file in the source folder.
export function boxClient({ gateway, sourceFolder, copiesFolder, fetchFn = fetch }) {
  if (String(sourceFolder) === String(copiesFolder)) throw new Error('The copies folder must be different from the source folder.');
  const call = async (path, opt) => {
    const r = await fetchFn(`${gateway.replace(/\/$/, '')}/${path}`, { signal: AbortSignal.timeout(20000), ...opt });
    if (!r.ok) throw new Error(`Box said ${r.status} for ${path.split('?')[0]}`);
    return r;
  };
  const list = async (folder) => (await (await call(`2.0/folders/${folder}/items?fields=id,name,type,size,sha1&limit=200`)).json()).entries;
  const send = async (path, attributes, text) => {
    const f = new FormData();
    f.append('attributes', JSON.stringify(attributes)); // must come before the file
    f.append('file', new Blob([text], { type: 'text/plain' }), attributes.name);
    return (await (await call(path, { method: 'POST', body: f })).json()).entries[0].id;
  };
  return {
    sources: async () => (await list(sourceFolder)).filter((e) => e.type === 'file' && /\.(txt|md)$/i.test(e.name) && e.size < 20000),
    read: async (id) => (await call(`2.0/files/${encodeURIComponent(id)}/content`)).text(),
    sha1: async (id) => (await (await call(`2.0/files/${encodeURIComponent(id)}?fields=sha1`)).json()).sha1,
    // Only ever creates a new file, and only in the copies folder.
    leaveCopy: (name, forged) => send('upload/files/content', { name, parent: { id: String(copiesFolder) } }, forged),
  };
}
