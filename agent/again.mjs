// The gateway sometimes cannot renew its sign-in for a moment. Reads are tried again.
// A write is only tried again when the gateway says it never reached Box, so nothing is saved twice.
export async function again(fetchFn, url, opt = {}, waits = [2000, 5000, 10000]) {
  for (let i = 0; ; i++) {
    const read = !opt.method || opt.method === 'GET'; let r, err;
    try { r = await fetchFn(url, { signal: AbortSignal.timeout(20000), ...opt }); } catch (e) { err = e; }
    const passing = err ? read : r.status >= 500 && (read || /oauth_unreachable/.test(await r.clone().text()));
    if (!passing || i >= waits.length) { if (err) throw err; return r; }
    await new Promise((k) => setTimeout(k, waits[i]));
  }
}
