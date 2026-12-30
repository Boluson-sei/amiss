// Compares what was asked for with what was made. Rules settle what can be counted; a model may read the rest,
// but a "done" from the model only stands if it quotes words that really are in the work.
const WPS = 2.5; // words read aloud per second
export const clean = (s) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const words = (s) => s.trim().split(/\s+/).filter(Boolean).length;
const STOP = new Set('a an the that this it is are be was our your their we you they to of in on and or for with as at by its has have not please say mention include state'.split(' '));
const key = (s) => clean(s).replace(/[^\w\s'-]/g, ' ').split(/[\s-]+/).filter((w) => w && !STOP.has(w));
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
// `now` is the person's own wall clock, held in the UTC fields so no time zone can shift it.
export function due(line, now) {
  const t = clean(line); if (!/\b(by|before|due|deadline|until|closes?)\b/.test(t)) return null;
  const at = new Date(now); let found = false, m;
  if ((m = t.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${MONTHS.join('|')})(?:,? (\\d{4}))?`))) || (m = t.match(new RegExp(`\\b(${MONTHS.join('|')}) (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?`)))) {
    const [d, mo] = /^\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]]; at.setUTCFullYear(+(m[3] || now.getUTCFullYear()), MONTHS.indexOf(mo), +d); if (!m[3] && now - at > 180 * 864e5) at.setUTCFullYear(at.getUTCFullYear() + 1); found = true;
  } else if ((m = t.match(new RegExp(`\\b(${DAYS.join('|')})\\b`)))) { at.setUTCDate(at.getUTCDate() + ((DAYS.indexOf(m[1]) - now.getUTCDay() + 7) % 7)); found = true; }
  else if (/\btomorrow\b/.test(t)) { at.setUTCDate(at.getUTCDate() + 1); found = true; } else if (/\b(today|tonight)\b/.test(t)) found = true;
  if (!found) return null;
  const c = t.match(/\b(\d{1,2})(?::(\d{2}))? ?(am|pm)\b/) || t.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (c) at.setUTCHours(c[3] ? (+c[1] % 12) + (c[3] === 'pm' ? 12 : 0) : +c[1], +(c[2] || 0), 0, 0); else at.setUTCHours(23, 59, 0, 0);
  return at;
}
const left = (ms) => { const h = ms / 36e5; return h < 1 ? 'less than an hour' : h < 48 ? `${Math.floor(h)} hour${Math.floor(h) === 1 ? '' : 's'}` : `${Math.floor(h / 24)} days`; };
const quote = (t, s = t.replace(/\s+/g, ' ').replace(/ ([.,;:!?])/g, '$1')) => `"${s.length > 80 ? s.slice(0, 77).trimEnd() + '...' : s}"`;
const short = (s) => { const t = s.trim().replace(/[.;]+$/, ''); return t[0].toUpperCase() + t.slice(1); };
const UNIT = '\\s*[- ]?(seconds?|secs?|minutes?|mins?|words?|characters?|chars?)\\b', N = '(?<![\\d,])(\\d[\\d,]{0,8})';
const LIMIT = new RegExp(`(?:\\b(under|below|less than|max\\.?(?:imum)?(?: of)?|up to|at most|no more than|no longer than|within|at least|min\\.?(?:imum)?(?: of)?|more than|over|about|around|write|exactly)\\s+(?:a |an )?)?${N}(?:\\s*(?:-|–|to|and)\\s*${N})?${UNIT}(\\s*(?:max|min|or less|or fewer|or more))?`, 'gi');
// Turns "max. 300 words", "30-60 seconds", "write 500 words" into a lowest and highest allowed number.
function limit(m) {
  const how = `${m[1] || ''} ${m[5] || ''}`.toLowerCase(), u = m[4][0].toLowerCase(), mins = /^m/i.test(m[4]), num = (x) => +x.replace(/,/g, '') * (mins ? 60 : 1);
  const unit = u === 'w' ? 'words' : u === 'c' ? 'characters' : 'seconds', n = num(m[2]), what = `${m[2]}${m[3] ? ` to ${m[3]}` : ''} ${m[4].toLowerCase()}`;
  if (m[3]) return { unit, lo: n, hi: num(m[3]), name: `Keep it ${what}` };
  if (/at least|min|or more|(?<!no )more than|over/.test(how)) return { unit, lo: n, hi: Infinity, name: `At least ${what}` };
  if (/under|below|less|max|up to|at most|no more|no longer|within|fewer/.test(how)) return { unit, lo: 0, hi: n, name: `No more than ${what}` };
  if (/about|around|write|exactly/.test(how) || unit === 'seconds') return { unit, lo: Math.floor(n * 0.85), hi: Math.ceil(n * 1.15), name: `About ${what}` };
  return null;
}
export function rules(ask, now) {
  const out = [], rest = [];
  for (const raw of ask.split(/\n+|(?<=[.!?])\s+(?=[A-Z@#])/)) {
    const line = raw.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim(); if (!line) continue; const before = out.length;
    for (const m of line.matchAll(/(?<![\w.])([@#][\p{L}\p{N}_]+)/gu)) out.push({ kind: m[1][0] === '@' ? 'tag' : 'hashtag', name: `${m[1][0] === '@' ? 'Tag' : 'Add'} ${m[1]}`, need: m[1], line });
    const own = line.length <= 48 ? short(line) : null; // short lines keep the person's own words
    for (const m of line.matchAll(LIMIT)) { const l = limit(m); if (l) out.push({ kind: 'length', ...l, name: own || l.name, line }); }
    const when = due(line, now); if (when) out.push({ kind: 'deadline', name: own || `Send it by ${when.getUTCDate()} ${MONTHS[when.getUTCMonth()].replace(/^./, (c) => c.toUpperCase())}`, when, line });
    for (const m of line.matchAll(/["“]([^"”]{2,120})["”]/g)) out.push({ kind: 'wording', name: `Use the words "${m[1]}"`, need: m[1], line });
    if (/\b(link|url)\b/i.test(line) && !/\blink(ed|s)? (in|by|to our team)\b|\b(don't|do not|no|without)\b[^.]*\b(links?|url)\b/i.test(line)) out.push({ kind: 'link', name: own || 'Include a link', line });
    const says = line.match(/^(?:please )?(?:say|mention|state|make clear)(?: that)? (.+)/i); if (says && out.length === before) out.push({ kind: 'point', name: short(line), need: says[1], line });
    if (out.length === before) rest.push(line);
  }
  const seen = new Set(); return { rules: out.filter((r) => { const k = r.kind + (r.need || r.name + (r.unit || '')).toLowerCase(); return !seen.has(k) && seen.add(k); }), rest };
}
export function test(r, work, now) {
  const w = clean(work), yes = (why) => ({ status: 'done', why }), no = (why) => ({ status: 'missing', why });
  if (r.kind === 'tag' || r.kind === 'hashtag') return new RegExp(`(?<![\\p{L}\\p{N}_])${r.need}(?![\\p{L}\\p{N}_])`, 'iu').test(work) ? yes('It is in your text.') : no('It is not in your text.');
  if (r.kind === 'length') { const n = r.unit === 'words' ? words(work) : r.unit === 'characters' ? [...work.trim()].length : Math.ceil(words(work) / WPS), ok = n >= r.lo && n <= r.hi; const what = r.unit === 'seconds' ? `About ${n} second${n === 1 ? '' : 's'} when read aloud.` : `You have ${n} ${r.unit}.`; return ok ? yes(what) : no(what); }
  if (r.kind === 'deadline') { const ms = r.when - now; return ms > 0 ? yes(`You have ${left(ms)} left.`) : no('This time has passed.'); }
  if (r.kind === 'wording') return w.includes(clean(r.need)) ? yes('Those exact words are there.') : no('Those exact words are not there.');
  if (r.kind === 'link') { const m = work.match(/https?:\/\/[^\s)>\]]+|\b[\w-]+\.(?:com|org|net|io|app|dev|co|xyz|me)\b(?:\/\S*)?/i); return m ? yes(`Found ${m[0].slice(0, 60)}`) : no('There is no link in your text.'); }
  if (r.kind === 'point') { const k = key(r.need); const s = work.split(/(?<=[.!?])\s+|\n+/).find((x) => { const have = new Set(key(x)); return k.length && k.every((q) => have.has(q)); }); return s ? (/\b(not|never|no|isn't|aren't)\b/i.test(s) !== /\b(not|never|no|isn't|aren't)\b/i.test(r.need) ? { status: 'unsure', why: `You wrote ${quote(s.trim())}. Is that what they meant?` } : yes(`You wrote ${quote(s.trim())}`)) : { status: 'unsure', why: 'I could not find it word for word. Have a look yourself.' }; }
}
// What the model says is only kept when its quotes are real.
export function trust(ans, ask, work) {
  if (!Array.isArray(ans?.items)) return [];
  const A = clean(ask), W = clean(work);
  return ans.items.slice(0, 20).flatMap((i) => {
    if (typeof i?.asked !== 'string' || clean(i.asked).length < 4 || !A.includes(clean(i.asked))) return [];
    const real = typeof i.found === 'string' && clean(i.found).length > 2 && W.includes(clean(i.found));
    const status = i.status === 'done' ? (real ? 'done' : 'unsure') : i.status === 'missing' ? 'missing' : 'unsure';
    return [{ kind: 'point', name: short(String(i.name || i.asked)).slice(0, 90), line: i.asked, status, why: status === 'done' ? `You wrote ${quote(i.found.trim())}` : status === 'missing' ? String(i.why || 'I could not find this.').slice(0, 140) : 'I am not sure about this one. Have a look yourself.' }];
  });
}
// A line that only says what the job is ("Write a short cover note"), not something to tick off.
const JOB = /^(?:(?:please )?(?:make|write|create|design|record|build|draft|produce|film|shoot|prepare)\s+(?:us |me )?(?:a|an|about|the|your|our|one|some)\b|we\b|our\b|hi\b|hello\b|hey\b|dear\b|thanks\b|thank you\b)/i;
// Parts of a draft still waiting for the person, written like [say where the stall is]. A markdown link is not a gap.
const GAP = /\[(?!sic\]|\s*x\s*\])(?=[^\]\n]*[a-z]{3})[^\]\n]{3,200}\](?!\()/gi;
export const gaps = (t) => t.match(GAP) || [];
// The to-do list, before there is any work to check.
export function list(ask, now, askedAt = now) {
  const { rules: rs, rest } = rules(ask, askedAt);
  return [...rs.map((r) => ({ kind: r.kind, name: r.name, status: 'todo', why: r.kind === 'deadline' ? test(r, '', now).why : '', ...(r.when && { when: r.when.toISOString() }) })), ...rest.filter((l) => !JOB.test(l)).map((l) => ({ kind: 'point', name: short(l).slice(0, 90), status: 'todo', why: '' }))];
}
// A first draft: the model's sentences that pass, or an outline when there are none.
export async function start({ ask, now, model }) {
  let why; // when there is no model draft, `why` says what went wrong
  if (model) { const t = await model({ ask }).catch((e) => { why = String(e.message).slice(0, 120); return null; }); const d = typeof t === 'string' ? tidy(t, ask, now) : ''; if (d) return { text: d, by: 'model' }; why ??= 'nothing usable in the draft'; }
  const { rules: rs, rest } = rules(ask, now), of = (k) => rs.filter((r) => r.kind === k), job = rest.find((l) => JOB.test(l) && !/^(we|our|hi|hello|hey|dear|thanks|thank)\b/i.test(l));
  const lower = (l) => { const x = l.trim().replace(/[.;:]+$/, ''); return x[0].toLowerCase() + x.slice(1); };
  const parts = [`[Start here: ${job ? lower(job) : 'say what this is about'}.]`, ...of('wording').map((r) => `[Write a sentence around these words:] ${r.need}`), ...of('point').map((r) => `[${short(r.line)}.]`), ...rest.filter((l) => !JOB.test(l)).map((l) => `[${short(l).slice(0, 180)}.]`), ...(of('link').length ? ['[Add your link here.]'] : []), [...of('tag'), ...of('hashtag')].map((r) => r.need).join(' ')];
  return { text: parts.filter(Boolean).join('\n\n'), by: 'outline', ...(why && { why }) };
}
// Goes through a model's draft sentence by sentence. Out goes anything with a number, link or name tag the request does not have,
// talk about sending it, and gaps beyond the first four. Sentences that do something they asked for get first pick of the gaps.
export function tidy(t, ask, now) {
  const need = rules(ask, now).rules.filter((r) => ['wording', 'point', 'tag', 'hashtag'].includes(r.kind)), paras = t.replace(/^```\w*\n?|\n?```$/g, '').trim().slice(0, 12000).split(/\n\s*\n/).map((p) => p.trim().split(/(?<=[.!?])\s+(?=[A-Z\[@#"“])/));
  const all = paras.flat(), ok = all.map((x) => honest(x, ask) && !/\b(send|sending|submit|deliver)\b.{0,30}\b(by|before)\b/i.test(x)), use = (x) => need.some((r) => test(r, x.replace(GAP, ' '), now).status === 'done');
  let room = 4; const keep = new Set(); for (const pick of [(x) => use(x), () => true]) all.forEach((x, i) => { const n = gaps(x).length; if (ok[i] && !keep.has(i) && pick(x) && n <= room) { keep.add(i); room -= n; } });
  let i = 0; const text = paras.map((p) => p.filter(() => keep.has(i++)).join(' ')).filter(Boolean).join('\n\n'); return words(text.replace(GAP, ' ')) >= 8 ? text : '';
}
export function honest(t, ask) {
  const own = t.replace(GAP, ' '), known = clean(ask), all = (re) => own.match(re) || [];
  return [...all(/https?:\/\/\S+|\b[\w-]+\.(?:com|org|net|io|app|dev|co)\b/gi), ...all(/[@#][\p{L}\p{N}_]+/gu), ...all(/\d+(?:[.,:]\d+)*/g)].every((x) => known.includes(clean(x)));
}
// `askedAt` is when the request was written, so "by Friday" keeps meaning that Friday.
export async function check({ ask, work, now, askedAt = now, model, forgets = {} }) {
  const { rules: rs, rest } = rules(ask, askedAt), holes = gaps(work).length, full = work; if (holes) work = work.replace(GAP, ' '); // what is still a gap does not count as written
  const items = rs.map((r) => ({ ...r, ...test(r, work, now) })); let ans = null, usedModel = false;
  const open = [...rest, ...items.filter((i) => i.kind === 'point' && i.status !== 'done').map((i) => i.line)];
  if (model && (open.length || items.some((i) => i.status === 'missing'))) { ans = await model({ ask, work, open, missing: items.filter((i) => i.status === 'missing' && i.kind !== 'deadline').map((i) => i.name) }).catch(() => null); usedModel = !!ans; }
  const read = trust(ans, open.join('\n'), work);
  for (const r of read) { const i = items.findIndex((x) => x.kind === 'point' && x.line.includes(r.line.trim())); if (i >= 0) items[i] = { ...items[i], status: r.status, why: r.why }; else items.push(r); }
  if (!usedModel) for (const line of rest) if (!JOB.test(line)) items.push({ kind: 'point', name: short(line).slice(0, 90), line, status: 'unsure', why: 'I cannot judge this one. Have a look yourself.' });
  if (holes) items.push({ kind: 'gaps', name: 'Fill in the gaps', status: 'missing', why: `${holes} ${holes === 1 ? 'gap' : 'gaps'} left in [brackets].` });
  const rank = { missing: 0, unsure: 1, done: 2 }; items.sort((a, b) => rank[a.status] - rank[b.status] || (forgets[b.kind] || 0) - (forgets[a.kind] || 0));
  return { items: items.map(({ kind, name, status, why, when }) => ({ kind, name, status, why, ...(when && { when: when.toISOString() }) })), fix: holes ? null : fix(items, full, now, ans?.fixed), usedModel, empty: !items.length };
}
// A fix may only add what was missing. Anything that breaks a rule, or rewrites the person's words, is thrown away.
export function fix(items, work, now, suggestion) {
  const need = items.filter((i) => i.status === 'missing' && ['tag', 'hashtag', 'wording', 'point'].includes(i.kind)); if (!need.length) return null;
  const gaps = items.filter((i) => i.status === 'missing' && i.kind !== 'deadline'), solves = (t) => gaps.filter((i) => i.kind === 'point' || (i.need || i.kind === 'length' || i.kind === 'link') && test(i, t, now).status !== 'done').length - (t === suggestion ? gaps.filter((i) => i.kind === 'point').length : 0);
  const hard = items.filter((i) => i.need && ['tag', 'hashtag', 'wording'].includes(i.kind)).concat(items.filter((i) => i.kind === 'length'));
  const holds = (t) => hard.every((r) => test(r, t, now).status === 'done' || (r.kind === 'length' && r.status === 'missing'));
  const kept = (t) => { const have = clean(t).split(' '); let p = 0, hit = 0; const o = clean(work).split(' '); for (const x of o) { const q = have.indexOf(x, p); if (q >= 0) { p = q + 1; hit++; } } return hit / o.length >= 0.9 && have.length <= o.length + 12 + need.length * 25; };
  if (typeof suggestion === 'string' && holds(suggestion) && kept(suggestion)) return { text: suggestion.trim(), left: solves(suggestion) };
  const add = need.filter((i) => i.kind === 'tag' || i.kind === 'hashtag').map((i) => i.need); if (!add.length) return null;
  const text = `${work.trim()} ${add.join(' ')}`; return holds(text) || hard.some((r) => r.kind === 'wording' && r.status === 'missing') ? { text, left: solves(text) } : null;
}
