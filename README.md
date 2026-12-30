# Amiss

**A personal agent that takes a job from the brief to ready to send.**

A brand brief, a job advert, contest rules: each one is a list of small demands, and it is easy to miss one. Amiss turns the request into a list, starts the draft, tells you what is missing, fixes the small things, and remembers what you tend to forget.

**Try it:** https://amiss-casxq.sprites.app (no sign-up)

Built for Fly.io Hack-mas 2026.

## What it does
- Paste a request and it becomes a job: a folder in Box, a to-do list and a due date. Or make the folder yourself, with the request in `asked.txt` and your draft beside it.
- No draft yet? Amiss writes a first one that covers the list. It is told to leave a gap like `[say how it tastes]` wherever the request does not give a fact, a job is never "ready" while a gap is open, and it will not check an AI draft that you have not changed.
- The list ticks off while you type.
- Amiss runs on its own Fly.io Sprite, wakes up on a schedule and checks every job that changed.
- Each thing they asked for is marked done, missing, or "have a look yourself". Every mark has a reason.
- Missing tags and hashtags are added in a fixed copy, saved as a new file. It has no code that edits, renames or deletes your files.
- It counts what you miss across jobs and lists those first next time.

## How it works
| Part | File |
|---|---|
| Finds the requirements, checks them, starts a draft, proposes and re-checks the fix | `check/check.mjs` |
| Looks at every job, remembers results and what you forget | `agent/jobs.mjs` |
| Box through the Sprites connector, with no key on the Sprite | `agent/box.mjs` |
| Optional model through the OpenRouter connector | `agent/brain.mjs` |
| Web page and API | `server.mjs`, `public/index.html` |
| What the schedule runs | `sweep.mjs` |

Rules settle what can be counted: tags, hashtags, links, exact words, word and character limits, reading time, deadlines. "By Friday" means the Friday after the request was saved, not whichever Friday is next.

A model is optional, and reads what rules cannot, such as tone. Code does not take its word for it: "done" only stands if the model quotes words that really are in your draft, and a rewrite is thrown away if it drops your words or breaks a limit. A first draft from the model goes through sentence by sentence: anything with a number, link or name tag that the request does not have is taken out, and at most four gaps stay. If nothing good is left, you get a plain outline instead. With an OpenRouter connector and no model named, Amiss uses free models. Your request and draft are then sent to that model, so keep private things out, or leave the connector off.

## Run your own
1. In the Fly.io dashboard add a Box connector and give it the name prefix `amiss`.
2. Create a Sprite called `amiss` and copy this folder to `/home/sprite/amiss`.
3. On the Sprite, run `ZONE=Europe/Paris node first-run.mjs` with your own time zone. It finds the connector, makes the folder `Amiss jobs`, adds example jobs if it is empty, and prints the link to your private page.
4. Register `node server.mjs` as the web service on port 8080, and schedule `node sweep.mjs` with a Sprites automation.

`npm test` needs Node 20 or newer and nothing else.

## Limits
- An AI draft can still contain something untrue. Read it before you use it; Amiss checks it against the request, not against the world.
- Text only: `.txt` and `.md` files under 40 KB. It reads a video's script or caption, not the video. Length in seconds is an estimate at 2.5 words a second.
- English requests.
- One owner per Sprite. Visitors see example jobs, never your Box files.
