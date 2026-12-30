import test from 'node:test';import assert from 'node:assert/strict';
import{forge,details,newNotebook,record,judge,hash,rng}from'./forge.mjs';
export const S=[
{name:'Harbour weekend.txt',names:['Ines','Tomas','Bram'],text:`Saturday\nFerry leaves pier 4 at 09:20. Tomas has the tickets.\nLunch at the blue house, table for 6.\nTurn left at the lighthouse, then 12 minutes on foot.\nInes brings the camera. Bram brings nothing, as usual.\n\nSunday\nLast ferry back 18:45.\n`},
{name:'Gran’s plum cake.txt',names:[],text:`Plum cake, copied from Gran on 14 October 1998\n\n250 g flour\n4 eggs\n9 plums, halved\nBake 45 minutes in the brown tin.\nTurn the tin to the right halfway through.\n`},
{name:'Garden log.txt',names:['Ines','Bram'],text:`3 March  sowed 24 peas along the north wall\n19 April  Bram stepped on 2 of them\n8 June  first white flowers\n30 June  Ines picked 11 pods on a Tuesday\n`}];
test('20,000 forgeries: exactly one change, original never altered',()=>{
  const before=S.map(f=>hash(f.text));let k={};
  for(let i=0;i<20000;i++){const f=forge(S,newNotebook(),i);assert(f.ok);assert.notEqual(f.was,f.now);const o=S.find(s=>s.name===f.file).text;
    assert.equal(f.forged.slice(0,f.start)+f.was+f.forged.slice(f.start+f.now.length),o);k[f.kind]=(k[f.kind]||0)+1}
  assert.deepEqual(S.map(f=>hash(f.text)),before);console.log(k)});
test('adapts: a player who never notices colours sees more of them',()=>{
  const share=b=>{let n=0;for(let s=0;s<400;s++){const nb=newNotebook();for(let i=0;i<30;i++){const f=forge(S,nb,s+'-'+i);if(i>=20&&f.kind==='colour')n++;record(nb,f.kind,b?f.kind!=='colour':rng('p'+s+i)()<.5)}}return n/4000};
  const blind=share(true),even=share(false);console.log({blind,even});assert(blind>even*1.8)});
test('a model proposal outside the allowed detail is refused',()=>{
  for(const p of[{index:999,now:'x'},{index:0,now:''},{index:0,now:'a\nb'},{index:0,now:'z'.repeat(99)},{index:0,now:details(S[0].text,S[0].names)[0].was}]){const f=forge(S,newNotebook(),1,{proposal:p});assert(f.ok);assert.notEqual(f.now,p.now)}});
test('judging a click',()=>{const f=forge(S,newNotebook(),5);assert(judge(f,f.start,f.start+1));assert(!judge(f,f.start+f.now.length,f.start+f.now.length+3));assert(!judge(f,0,f.start))});
test('empty and detail-free files do not crash',()=>{assert.equal(forge([],newNotebook(),1),null);assert.equal(forge([{name:'a',text:'hello there'}],newNotebook(),1),null)});
