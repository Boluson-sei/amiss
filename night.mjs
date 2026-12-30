import { night } from './agent/agent.mjs'; import { box, brain, db, names } from './setup.mjs';
if (!box) { console.error('Run first-run.mjs first.'); process.exit(1); }
console.log(new Date().toISOString(), JSON.stringify(await night({ box, db, names, brain })));
