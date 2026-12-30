# Amiss

**A personal agent that sneaks into your files at night, changes one thing in a copy, and learns what you miss.**

Every night Amiss wakes up on its own Fly.io Sprite, reads a Box folder, picks one detail (a time, a name, a colour) and changes it in a copy. In the morning you find the lie. It keeps a notebook on what you miss and aims for that next time.

**Try it:** https://amiss-casxq.sprites.app (sample notes, no sign-up)

Built for Fly.io Hack-mas 2026.

After setup, your originals are only ever read. Amiss has no code that edits, renames or deletes them, and after each round it asks Box for the original's fingerprint to confirm nothing changed.

## How it works
| Part | File |
|---|---|
| Nightly visit: read, choose, forge, leave a copy, remember | `agent/agent.mjs`, run by `night.mjs` |
| Box through the Sprites connector, with no key on the Sprite | `agent/box.mjs` |
| Exactly one change, aimed at your weak spot | `engine/forge.mjs` |
| Model through the OpenRouter connector: it suggests what you'd miss, code decides | `agent/brain.mjs` |
| Web page and API | `server.mjs`, `public/index.html` |

With an OpenRouter connector and no model named, Amiss uses OpenRouter's free models. The model sees your notes' lines, so keep private things out of the folder. If it is missing, offline or suggests something that isn't a like-for-like swap, the rules choose instead.

## Run your own
1. In the Fly.io dashboard add a Box connector and give it the name prefix `amiss`.
2. Create a Sprite called `amiss` and copy this folder to `/home/sprite/amiss`.
3. On the Sprite, run `node first-run.mjs`. It finds the connector, makes the folders `Amiss originals` and `Amiss copies`, adds sample notes if the first is empty, and prints the link to your private page.
4. Register `node server.mjs` as the web service on port 8080, and schedule `node night.mjs` once a night with a Sprites automation.
5. Put your own `.txt` or `.md` files in `Amiss originals`.

Settings live in `data/config.json`: `names` (names it may swap), `brain` (`model`, optional) and `repo`.

`npm test` needs Node 20 or newer and nothing else.

## Limits
- Text files only, under 20 KB.
- One owner per Sprite. Visitors to the public page play with sample notes, not Box files.
- English month, day, colour and direction words.
