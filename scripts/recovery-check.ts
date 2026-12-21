import assert from 'node:assert/strict';
import fs from 'node:fs';
import {GameEngine} from '../server/gameEngine.js';
import {loadContent} from '../server/contentLoader.js';
import {MediaManager} from '../server/media.js';
import {Recovery} from '../server/recovery.js';

const content=loadContent(new MediaManager());
const file='.hotel-tools/check-'+process.pid+'.bin';
const recovery=new Recovery(file);
const create=()=>new GameEngine(content,'','',false,'demo',()=>{});
function reload(game:GameEngine){
  recovery.write(game);
  game.restartToLobby();
  const next=create();
  recovery.load(next);
  const state=next.getSnapshot();
  assert(state.paused && state.recovering);
  for (const p of state.players) {
    assert(!p.connected);
    assert.equal(next.joinPlayer(p.name,'','').player.id,p.id);
  }
  next.togglePause();
  assert(!next.getSnapshot().paused);
  return next;
}
let game=create();
try {
  const [j,s,m]=['Jessica','Svenni','Malin'].map(n=>game.joinPlayer(n,'','').player);
  game.updateConfig({enabledRounds:['song_blitz']});
  game.startGame();
  game.hostNext();
  game.hostSkipTimer();
  game=reload(game);
  assert(game.getSnapshot().preparing);
  for(const p of [j,s,m]) game.phoneReady(p.id,game.stepId,'question_ready');
  const song=content.defaultPack.song_blitz[0];
  game.submitAnswer(j.id,{questionId:song.id,optionIndex:song.correctIndex});
  game=reload(game);
  assert(game.getSnapshot().timerEndsAt);
  assert(game.getSnapshot().players.find(p=>p.id===j.id)?.hasSubmitted);
  game.hostSkipTimer();
  const score=game.getSnapshot().players.find(p=>p.id===j.id)!.score;
  assert(score>0);
  game=reload(game);
  assert.equal(game.getSnapshot().players.find(p=>p.id===j.id)?.score,score);
  game.restartToLobby();
  game.updateConfig({enabledRounds:['guess_price']});
  game.startGame();
  game.hostNext();
  const questionId=game.getSnapshot().currentQuestion!.id;
  game.submitAnswer(j.id,{questionId,draft:'129'});
  game.submitAnswer(m.id,{questionId,price:199});
  game=reload(game);
  assert.equal(game.getSnapshot(s.id).pricePartner?.draft?.value,'129');
  assert(game.getSnapshot().players.find(p=>p.id===m.id)?.hasSubmitted);
  game.submitAnswer(s.id,{questionId,price:129});
  game.submitAnswer(j.id,{questionId,price:149});
  game.hostNext();
  assert.equal(game.getSnapshot().phase,'suspense');
  game=reload(game);
  assert.equal(game.getSnapshot().phase,'suspense');
  game.hostNext();
  assert.equal(game.getSnapshot().phase,'reveal');
  const scores=game.getSnapshot().players.map(p=>p.score);
  assert(Math.max(...scores)>0);
  game=reload(game);
  assert.deepEqual(game.getSnapshot().players.map(p=>p.score),scores);
  game.restartToLobby();
  recovery.write(game);
  assert(!fs.existsSync(file));
  console.log('Recovery passed for preparation, clock, scores, drafts, locked bids, suspense, reveal and reset.');
} finally {
  game.restartToLobby();
  fs.rmSync(file,{force:true});
}

import {startServer, makeQrDataUrl} from '../server/index.js';
import {once} from 'node:events';
import WebSocket from 'ws';

const port = 34000 + process.pid % 10000;
assert(!fs.existsSync('.hotel-tools/show-'+port+'.bin'));
const first=await startServer(port,'first');
const previous=first.engine.joinPlayer('Jessica','','').player;
first.engine.startGame();
first.engine.hostNext();
const tv=new WebSocket('ws://127.0.0.1:'+port+'/ws',{origin:'http://127.0.0.1:'+port});
await once(tv,'open');
for(const type of ['register_tv','host_pause','host_pause']) tv.send(JSON.stringify({type}));
tv.close();
await once(tv,'close');
assert(first.engine.getSnapshot().paused);
assert(first.engine.getSnapshot().pausedRemainingMs);
first.server.close();
await once(first.server,'close');
first.engine.pauseForOutage();
const second=await startServer(port,'second');
try {
  const link='https://example.org/play/second';
  second.engine.setJoinEndpoint(link,await makeQrDataUrl(link),true);
  assert(second.engine.getSnapshot().recovering && second.engine.getSnapshot().qrDataUrl);
  const address=second.phoneServer!.address();
  assert(address && typeof address==='object');
  const base='127.0.0.1:'+address.port;
  const invite=await fetch('http://'+base+'/play/second',{redirect:'manual'});
  assert.equal(invite.status,302);
  const ws=new WebSocket('ws://'+base+'/ws',{origin:'https://'+base,headers:{cookie:invite.headers.get('set-cookie')!.split(';')[0]}});
  await once(ws,'open');
  const denied=new Promise<string>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Expected an unknown player rejection')),3000);
    ws.on('message',raw=>{
      const msg=JSON.parse(raw.toString());
      if(msg.type==='error'){clearTimeout(timer);resolve(msg.message)}
    });
  });
  ws.send(JSON.stringify({type:'join_player',name:'Guest',avatar:'',color:''}));
  assert.equal(await denied,'UNKNOWN_PLAYER');
  assert.equal(second.engine.getSnapshot().players.length,1);
  const identity = new Promise<string>((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('Phone reconnect timeout')),3000);
    ws.on('message',raw=>{
      const msg=JSON.parse(raw.toString());
      if(msg.type==='player_identity'){clearTimeout(timeout); resolve(msg.playerId)}
    });
  });
  ws.send(JSON.stringify({type:'join_player',name:'Jessica',avatar:'',color:''}));
  assert.equal(await identity,previous.id);
  ws.close();
  await once(ws,'close');
  second.engine.restartToLobby();
  second.engine.kickPlayer(previous.id);
  const phone=()=>new WebSocket('ws://'+base+'/ws',{origin:'https://'+base,headers:{cookie:invite.headers.get('set-cookie')!.split(';')[0]}});
  const a=phone(),b=phone();
  await Promise.all([once(a,'open'),once(b,'open')]);
  function reply(socket:WebSocket,request:object){
    return new Promise<{type:string;message?:string;token:string;playerId:string}>((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('Missing seat reply')),2500);
      const handle=(raw:WebSocket.RawData)=>{
        const msg=JSON.parse(raw.toString());
        if(msg.type==='state')return;
        socket.off('message',handle);clearTimeout(timeout);resolve(msg);
      };
      socket.on('message',handle);
      socket.send(JSON.stringify(request));
    });
  }
  const pick=(name:string)=>({type:'join_player',name,avatar:name,color:''});
  const claims=await Promise.all([reply(a,pick('Jessica')),reply(b,pick(' jEsSiCa '))]);
  const winner=claims.findIndex(c=>c.type==='player_identity');
  assert(winner>=0);
  assert.equal(claims[1-winner].message,'NAME_TAKEN');
  const [owner,other]=winner===0?[a,b]:[b,a];
  owner.send(JSON.stringify(pick('Brian')));
  owner.close();
  await once(owner,'close');
  await new Promise(r=>setTimeout(r,60));
  assert.equal(second.engine.getSnapshot().players.length,1);
  const reclaimed=await reply(other,pick('Jessica'));
  assert.equal(reclaimed.playerId,claims[winner].playerId);
  assert.notEqual(reclaimed.token,claims[winner].token);
  const stale=phone();
  await once(stale,'open');
  assert.equal((await reply(stale,{type:'reconnect_player',token:claims[winner].token})).message,'SESSION_EXPIRED');
  assert.equal(second.engine.getSnapshot().players.length,1);
  stale.close();other.close();
  console.log('Concurrent name selection, double tap and stale reconnect passed.');
  console.log('Hotel server restart and rejoining via the replacement invitation passed.');
} finally {
  second.engine.restartToLobby();
  second.server.close();
}
