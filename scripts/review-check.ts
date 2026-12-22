import {strict as assert} from 'node:assert';
import fs from 'node:fs';
import {once} from 'node:events';
import express from 'express';
import {loadContent} from '../server/contentLoader.js';
import {MediaManager} from '../server/media.js';
import {installReview,reviewItems} from '../server/review.js';
import type {ReviewRow} from '../shared/review.js';

const file='.hotel-tools/review-check-'+process.pid+'.json';
const content=loadContent(new MediaManager());
const rows=reviewItems(content);
assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
assert.equal(rows.filter(r=>r.answer).length,34);
assert.equal(rows.filter(r=>r.source).length,11);
assert.deepEqual(rows.filter(r=>r.id.startsWith('family-')).map(r=>r.preview?.index),[0,1,2,3,4,5,6,7,8]);
const first=rows.find(r=>r.id==='sb-09')!;
async function run(test:(url:string)=>Promise<void>){
  const app=express();
  app.use(express.json());
  installReview(app,content,file);
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address=server.address();
  assert(address && typeof address!=='string');
  try{await test('http://127.0.0.1:'+address.port+'/api/tv-review')}
  finally{server.close()}
}
const get=async(url:string)=>await (await fetch(url)).json() as ReviewRow[];
const post=(url:string,r:ReviewRow,status:string)=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
  id:r.id,status,version:r.version,note:'Sjekk lyd',previous:r.mark?.updated
})});
try{
  await run(async url=>{
    assert((await get(url)).every(r=>!r.mark));
    const previews=rows.flatMap(r=>r.phones??[]);
    assert.equal(new Set(previews.map(p=>p.key)).size,44);
    for(const {key} of previews){
      const res=await fetch(url+'/phone/'+key);
      assert.equal(res.status,200);
      const {state,playerId}=await res.json();
      assert.equal(state.players.length,playerId?6:1);
      if(playerId)assert(state.players.some((p:{id:string})=>p.id===playerId));
      if(key==='phone-close')assert(state.revealData.results.some((r:{pinpoint:boolean})=>r.pinpoint));
      if(key==='phone-partner')assert(state.pricePartner);
      if(key==='phone-proposal')assert(state.pricePartner.plan.amount>0);
      if(key==='phone-pair')assert(state.pricePartner.locked && state.players.find((p:{id:string})=>p.id===playerId).hasSubmitted);
      if(key==='phone-solo'||key==='phone-win')assert.equal(state.phase,'podium');
    }
    assert((await get(url)).every((r,i)=>!r.mark && r.version===rows[i].version));
    assert.equal((await post(url,first,'fix')).status,200);
    assert.equal((await post(url,first,'approved')).status,409);
    const marked=(await get(url)).find(r=>r.id===first.id)!;
    assert.equal(marked.mark?.note,'Sjekk lyd');
    assert.equal((await post(url,marked,'approved')).status,200);
  });
  await run(async url=>{
    const approved=(await get(url)).find(r=>r.id===first.id)!;
    assert.equal(approved.mark?.status,'approved');
    assert.equal(approved.version,approved.mark.version);
    content.defaultPack.song_blitz[0].options[0]+='!';
    const changed=await get(url);
    assert.deepEqual(changed.filter((r,i)=>r.version!==rows[i].version).map(r=>r.id),[first.id]);
    assert.equal((await post(url,approved,'approved')).status,409);
  });
  console.log('Review persistence, notes, stale edits and selective reopening passed.');
}finally{if(fs.existsSync(file))fs.unlinkSync(file)}
