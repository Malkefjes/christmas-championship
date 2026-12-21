import {newStack,beginWave,settle,botPose,move,pack,gift} from '../shared/stack.js';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import WebSocket from 'ws';
import {startServer} from '../server/index.js';
import {cast} from '../shared/familyShow.js';
import type {ClientMessage, ServerStateSnapshot} from '../shared/types.js';
import {setTimeout as delay} from 'node:timers/promises';
import fs from 'node:fs';

const game=newStack(['a','b','c'],1);
beginWave(game,2);
assert.equal(pack(game.boards[2].grid.map(c=>c.slice()),2,gift(game)).cleared,1);
assert.equal(pack([[0],[1],[],[],[0],[1],[2]],2,gift(game)).cleared,1);
assert.equal(pack([[0,2],[1,2],[],[],[0,0],[1,1],[2,1]],2,gift(game)).cleared,2);
assert(!move(game,'a',2,{x:6},true));
game.boards[0].grid[3]=Array.from({length:14},(_,i)=>i%2);
game.boards[1].grid[3]=Array.from({length:14},(_,i)=>i%2);
settle(game);
assert.equal(game.stage,'winner');
assert.equal(game.boards.filter(b=>!b.out)[0].id,'c');
const tie=newStack(['a','b'],1);
beginWave(tie,2);
for(const b of tie.boards)b.grid[3]=Array.from({length:14},(_,i)=>i%2);
settle(tie);
assert(tie.suddenDeath && tie.boards.every(b=>!b.out));
for(let seed=1;seed<=4;seed++){
  const game=newStack(cast.map(p=>p.name),seed);
  let ms=0;
  while(game.stage!=='winner' && game.level<200){
    beginWave(game,game.wave+1);
    ms+=game.duration+1050;
    game.boards.forEach((b,i)=>{if(i&&!b.out)move(game,b.id,game.wave,botPose(game,b,i),true)});
    settle(game);
  }
  assert.equal(game.stage,'winner');
  assert(ms>120000);
  console.log('Rehearsal',seed,game.level,'gifts,',Math.round(ms/1000),'seconds at full clock');
}
const port=45000+process.pid%5000;
assert(!fs.existsSync('.hotel-tools/show-'+port+'.bin'));
const {server,phoneServer,engine}=await startServer(port,'stack-test');
const address=phoneServer!.address();
assert(address && typeof address==='object');
const sockets:WebSocket[]=[];
const phone='127.0.0.1:'+address.port;
const tv='127.0.0.1:'+port;
const invite=await fetch('http://'+phone+'/play/stack-test',{redirect:'manual'});
const cookie=invite.headers.get('set-cookie')!.split(';')[0];
async function connect(host=false){
  const socket=host?new WebSocket('ws://'+tv+'/ws',{origin:'http://'+tv}):
    new WebSocket('ws://'+phone+'/ws',{origin:'https://'+phone,headers:{cookie}});
  const c={socket,send:(msg:ClientMessage)=>socket.send(JSON.stringify(msg)),state:undefined as ServerStateSnapshot|undefined,token:''};
  sockets.push(socket);
  socket.on('message',data=>{
    const msg=JSON.parse(data.toString());
    if(msg.type==='state') c.state=msg.state;
    if(msg.type==='player_identity') c.token=msg.token;
  });
  await once(socket,'open');
  return c;
}
async function wait(condition:()=>unknown){
  for(let i=0;i<200;i++){if(condition())return;await delay(10)}
  assert.fail('Waiting for stack state');
}
try{
  const host=await connect(true);
  host.send({type:'register_tv'});
  const join=async (p:typeof cast[number])=>{
    const c=await connect();
    c.send({type:'join_player',name:p.name,color:p.color,avatar:p.name});
    return c;
  };
  const solo=await join(cast[0]);
  await wait(()=>solo.token && host.state?.players.length===1);
  host.send({type:'stack_host',action:'open'});
  await wait(()=>solo.state?.stack?.boards.length===6);
  assert.equal(solo.state!.stack!.boards.filter(b=>b.id.startsWith('bot-')).length,5);
  host.send({type:'stack_host',action:'close'});
  await wait(()=>!solo.state?.stack);
  host.send({type:'tv_fill',enabled:true});
  await wait(()=>solo.state?.players.filter(p=>p.simulated).length===5);
  const human=solo.state!.players.find(p=>!p.simulated)!;
  assert.equal(human.name,cast[0].name);
  host.send({type:'tv_preview',round:'song_blitz',index:1,intro:true});
  await wait(()=>solo.state?.phase==='round_intro');
  host.send({type:'host_next'});
  await wait(()=>solo.state?.phase==='question');
  host.send({type:'host_skip_timer'});
  await wait(()=>solo.state?.preparing);
  solo.send({type:'question_ready',stepId:solo.state!.stepId});
  await wait(()=>!solo.state?.preparing);
  host.send({type:'tv_preview',round:'guess_price',index:0});
  await wait(()=>solo.state?.currentQuestion?.type==='guess_price');
  await wait(()=>solo.state?.pricePartner?.draft?.value==='149');
  solo.send({type:'submit_answer',stepId:solo.state!.stepId,payload:{questionId:solo.state!.currentQuestion!.id,price:129}});
  await delay(8100);
  assert(host.state!.priceTeams.every(t=>t.locked));
  assert.equal(solo.state!.priceDraft?.value,'129');
  host.send({type:'host_next'});
  await wait(()=>host.state?.phase==='suspense');
  host.send({type:'host_next'});
  await wait(()=>solo.state?.phase==='reveal');
  assert.equal(solo.state!.players.find(p=>p.id===human.id)?.score,725);
  host.send({type:'host_restart_game'});
  await wait(()=>solo.state?.phase==='lobby' && solo.state.players.length===1);
  host.send({type:'tv_fill',enabled:true});
  await wait(()=>solo.state?.players.length===6);
  const second=await join(cast[1]);
  await wait(()=>second.token && solo.state?.players.filter(p=>p.simulated).length===4);
  host.send({type:'tv_fill',enabled:false});
  await wait(()=>solo.state?.players.length===2);
  console.log('Live seat fill, real phone takeover, section jumps, readiness and team bidding passed.');
  const players=[solo,second,...await Promise.all(cast.slice(2).map(join))];
  await wait(()=>players.every(c=>c.token)&&host.state?.players.length===6);
  const stack=()=>host.state?.stack;
  const action=(action:Extract<ClientMessage,{type:'stack_host'}>['action'])=>
    host.send({type:'stack_host',action,wave:stack()?.wave});
  action('open');
  await wait(()=>stack()?.stage==='ready');
  action('next');
  await wait(()=>stack()?.stage==='moving');
  const first=stack()!.wave;
  const input=(n:number,x:number,lock:boolean,wave=first)=>players[n].send({type:'stack_move',wave,x,lock});
  action('pause');
  await wait(()=>stack()?.frozenMs!==undefined);
  input(0,1,true);
  await delay(60);
  assert(stack()?.boards.every(t=>!t.locked));
  action('pause');
  await wait(()=>stack()?.frozenMs===undefined);
  input(0,0,true,first-1);
  input(0,-1,true);
  input(0,1,false);
  await wait(()=>stack()?.boards.some(b=>b.x===1));
  input(0,1,true);
  input(0,0,true);
  await wait(()=>stack()?.boards.some(b=>b.locked && b.x===1));
  const token=players[0].token;
  players[0].socket.close();
  await once(players[0].socket,'close');
  await wait(()=>stack()?.frozenMs!==undefined);
  players[0]=await connect();
  players[0].send({type:'reconnect_player',token});
  await wait(()=>players[0].token===token);
  assert(players[0].state?.stack?.boards.some(b=>b.locked && b.x===1));
  action('pause');
  await wait(()=>stack()?.frozenMs===undefined);
  for(let i=1;i<6;i++)input(i,2,true);
  await wait(()=>players.every(c=>c.state?.stack?.stage==='settled'));
  await wait(()=>stack()?.level===2);
  assert(stack()?.boards.every(b=>!b.locked));
  action('close');
  await wait(()=>players.every(c=>!c.state?.stack));
  assert(host.state?.players.every(p=>p.score===0));
  host.send({type:'host_start_game'});
  await wait(()=>host.state?.phase==='round_intro');
  console.log('Six hotel sockets passed pause, movement, late and duplicate taps, reconnect, new gift and return to show.');
}finally{
  engine.restartToLobby();
  for(const socket of sockets) socket.terminate();
  server.close();
}
