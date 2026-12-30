// Forging core: finds changeable details, makes exactly one change, adapts to what the player misses.
import { createHash } from 'node:crypto';
const MON=['January','February','March','April','May','June','July','August','September','October','November','December'];
const DAY=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const COL=['red','blue','green','yellow','black','white','brown','grey','orange','purple'];
const DIR=['left','right','north','south','east','west'];
const OPP={left:'right',right:'left',north:'south',south:'north',east:'west',west:'east'};
const cap=(s,m)=>m[0]===m[0].toUpperCase()?s[0].toUpperCase()+s.slice(1):s;
const pick=(a,r)=>a[Math.floor(r()*a.length)];
export function rng(seed){let h=createHash('sha256').update(String(seed)).digest().readUInt32LE(0);return()=>{h=(h+0x6D2B79F5)|0;let t=Math.imul(h^h>>>15,1|h);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const list=(k,arr)=>({re:new RegExp(`\\b(${arr.join('|')})\\b`,'gi'),sub:(m,r)=>{const o=arr.filter(x=>x.toLowerCase()!==m.toLowerCase());return cap(pick(o,r),m)}});
const KINDS={
  time:{re:/\b([01]?\d|2[0-3]):([0-5]\d)\b/g,sub:(m,r)=>{const[h,mi]=m.split(':');const nm=(+mi+pick([10,15,20,30,45],r))%60;return `${h}:${String(nm).padStart(2,'0')}`}},
  month:{...list('month',MON.filter(m=>m!=='May')),flags:'g'},
  day:list('day',DAY),
  colour:list('colour',COL),
  direction:{re:new RegExp(`\\b(${DIR.join('|')})\\b`,'gi'),sub:m=>cap(OPP[m.toLowerCase()],m)},
  number:{re:/(?<![\d:.,\/-])\b\d{1,4}\b(?![:\d\/]|[.,]\d|-\d)/g,sub:(m,r)=>{const n=+m;const y=m.length===4&&n>=1900&&n<2100;const d=y?pick([-2,-1,1,2],r):n<10?pick([1,2],r):pick([-3,-2,2,3,5],r);return String(Math.max(1,n+d)===n?n+1:Math.max(1,n+d)).padStart(m[0]==='0'?m.length:0,'0')}},
};
export function details(text,names=[]){
  const out=[];
  for(const[kind,k]of Object.entries(KINDS))for(const m of text.matchAll(k.re))out.push({kind,start:m.index,end:m.index+m[0].length,was:m[0]});
  const N=[...new Set(names)].sort((a,b)=>b.length-a.length);
  if(N.length>1)for(const m of text.matchAll(new RegExp(`\\b(${N.map(x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')})\\b`,'g')))out.push({kind:'name',start:m.index,end:m.index+m[0].length,was:m[0],names:N});
  out.sort((a,b)=>a.start-b.start||b.end-a.end);
  return out.filter((d,i)=>!out.slice(0,i).some(o=>d.start<o.end));
}
export const newNotebook=()=>({seen:{},missed:{}});
export const missRate=(nb,k)=>((nb.missed[k]||0)+1)/((nb.seen[k]||0)+2);
export function record(nb,kind,caught){nb.seen[kind]=(nb.seen[kind]||0)+1;if(!caught)nb.missed[kind]=(nb.missed[kind]||0)+1;return nb}
export const hash=t=>createHash('sha256').update(t).digest('hex');
// choose(): optional model hook. It may only return an index and a replacement; code checks both.
const FITS={time:/^([01]?\d|2[0-3]):[0-5]\d$/,number:/^\d{1,4}$/,colour:/^[a-z]{3,12}$/i};
export function fits(d,now){
  if(typeof now!=='string'||now.toLowerCase()===d.was.toLowerCase())return false;
  if(d.kind==='month')return MON.includes(now); if(d.kind==='day')return DAY.includes(now);
  if(d.kind==='direction')return DIR.includes(now.toLowerCase()); if(d.kind==='name')return d.names.includes(now);
  return FITS[d.kind].test(now);
}
export function valid(orig,forged,d){
  if(orig===forged)return false;
  const pre=orig.slice(0,d.start),post=orig.slice(d.end);
  return forged.startsWith(pre)&&forged.endsWith(post)&&forged.length>=pre.length+post.length&&!/\n/.test(forged.slice(pre.length,forged.length-post.length));
}
export const candidates=files=>files.flatMap(f=>details(f.text,f.names).map(d=>({f,d})));
export function forge(files,nb,seed,{proposal}={}){
  const r=rng(seed);
  const pool=candidates(files);
  if(!pool.length)return null;
  let c;
  if(proposal&&pool[proposal.index]&&typeof proposal.now==='string'&&fits(pool[proposal.index].d,proposal.now))c={...pool[proposal.index],now:proposal.now,proposed:true};
  if(c){const t=c.f.text.slice(0,c.d.start)+c.now+c.f.text.slice(c.d.end);if(!valid(c.f.text,t,c.d))c=null}
  if(!c){
    const kinds=[...new Set(pool.map(p=>p.d.kind))];const w=kinds.map(k=>missRate(nb,k)**2);
    let x=r()*w.reduce((a,b)=>a+b,0),i=0;while((x-=w[i])>0&&i<w.length-1)i++;
    const p=pick(pool.filter(q=>q.d.kind===kinds[i]),r);
    const now=p.d.kind==='name'?pick(p.d.names.filter(n=>n!==p.d.was),r):KINDS[p.d.kind].sub(p.d.was,r);
    c={...p,now};
  }
  const forged=c.f.text.slice(0,c.d.start)+c.now+c.f.text.slice(c.d.end);
  return{file:c.f.name,kind:c.d.kind,start:c.d.start,was:c.d.was,now:c.now,forged,originalHash:hash(c.f.text),forgedHash:hash(forged),proposed:!!c.proposed,ok:valid(c.f.text,forged,c.d)};
}
// The player clicks a word in the forged copy: right if the click overlaps the changed span.
export const judge=(f,a,b)=>a<f.start+f.now.length&&b>f.start;
