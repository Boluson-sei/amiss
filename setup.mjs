// Builds the agent's parts from data/config.json, which first-run.mjs writes. No keys are involved.
import { readFileSync } from 'node:fs';
import { boxClient } from './agent/box.mjs'; import { makeBrain } from './agent/brain.mjs'; import { store } from './agent/agent.mjs';
const at = (p) => new URL(p, import.meta.url).pathname;
export const configPath = process.env.CONFIG_FILE || at('./data/config.json');
let c = {}; try { c = JSON.parse(readFileSync(configPath, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
export const config = c;
export const db = store(process.env.STATE_FILE || at('./data/state.json'));
export const names = c.names || [];
export const box = c.box ? boxClient(c.box) : null;
export const brain = makeBrain(c.brain || {});
