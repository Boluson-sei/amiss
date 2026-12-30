// Run by the Sprite's schedule. It asks the running app to look, so only one process ever writes the notes.
import { config } from './setup.mjs';
for (let i = 0; ; i++) try {
  const r = await fetch(`http://127.0.0.1:${process.env.PORT || 8080}/api/me/look`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: `amiss=${config.ownerKey}` }, body: '{}', signal: AbortSignal.timeout(480000) });
  console.log(new Date().toISOString(), r.status, (await r.text()).slice(0, 80)); process.exit(r.ok ? 0 : 1);
} catch (e) { if (i > 9) { console.error(new Date().toISOString(), e.message); process.exit(1); } await new Promise((k) => setTimeout(k, 2000)); }
