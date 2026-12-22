import {scoreGeoGuessr,scoreSongBlitz,scoreGuessPrice} from '../shared/scoring.js';
import assert from 'node:assert/strict';
import { loadContent } from '../server/contentLoader.js';
import { MediaManager } from '../server/media.js';
import { GameEngine } from '../server/gameEngine.js';

const media = new MediaManager();
const content = loadContent(media);
const english=loadContent(new MediaManager(),'en');
assert.equal(content.i18n.locale,'nb-NO');
assert.equal(english.i18n['app.title'],'The Christmas Championship');
for(const pack of ['defaultPack','rehearsalPack'] as const){
  for(const round of ['song_blitz','higher_lower','guess_price','geoguessr','memory','mystery'] as const){
    const identity=(q:any)=>[q.id,q.correctIndex,q.actualPrice,q.left?.value,q.right?.value,q.lat,q.lng,q.artist,q.songTitle];
    assert.deepEqual(content[pack][round].map(identity),english[pack][round].map(identity));
  }
}
assert.equal(content.defaultPack.geoguessr.length,7);
assert.deepEqual([0,4000,4001,8000,8001,12000].map(ms=>scoreSongBlitz(true,ms,12000).total),[120,120,110,110,100,100]);
assert.deepEqual([0,1,1.001,5,50,250,750,2000,2500,3000].map(km=>scoreGeoGuessr(km).total),[90,90,80,75,70,60,40,20,10,0]);
assert.deepEqual([0,5,10,20,35,50,65].map(p=>scoreGuessPrice(100+p,100).total),[100,90,80,60,40,20,0]);
for(let i=1;i<=800;i++){
  const price=scoreGuessPrice(1000+i,1000).total;
  assert.equal(price%2,0);
  assert.equal(price,scoreGuessPrice(1000-i,1000).total);
  assert(price<=scoreGuessPrice(999+i,1000).total);
  assert(scoreGeoGuessr(i*4).total<=scoreGeoGuessr((i-1)*4).total);
}
assert.equal(content.defaultPack.song_blitz.length,7);
assert.equal(content.defaultPack.song_blitz.at(-1)?.songTitle,'Feliz Navidad');
for (const song of content.defaultPack.song_blitz) {
  assert.equal(song.prompt,'Hvem synger?');
  assert.equal(song.options[song.correctIndex],song.artist);
}
assert.deepEqual(content.defaultPack.guess_price.map(q=>q.actualPrice),[129,999,1320,134300,2650,3390000,30000,4099,499990,600000000,31000000]);
const ids = new Set<string>();
for (const pack of [content.defaultPack, content.rehearsalPack]) {
  for (const q of [...pack.song_blitz, ...pack.memory, ...pack.mystery, ...pack.higher_lower, ...pack.guess_price, ...pack.geoguessr]) {
    assert(!ids.has(q.id), q.id);
    ids.add(q.id);
    if (q.type === 'memory' || q.type === 'song_blitz') {
      assert(q.options[q.correctIndex] && new Set(q.options).size===4, q.id);
    }
    if (q.type === 'mystery') assert(q.clues.length===4 && q.answers.length, q.id);
    if (q.type === 'higher_lower') assert(q.left.value!==q.right.value, q.id);
    if (q.type === 'guess_price') assert(q.actualPrice>0, q.id);
  }
}
for(const id of media.getAllIds()) {
  const item=await media.resolve(id);
  assert(item && item.contentType.startsWith('image/') && item.buffer.length>1000,id);
}
for(const id of media.getAllAudioIds()) {
  const item=await media.resolveAudio(id);
  assert(item && item.buffer.toString('ascii',4,8)==='ftyp' && item.buffer.length>100000,id);
}
const rosterNames=['Julie','Brian','Svenni','Jessica','Malin','Silje'];
for(let count=0;count<=6;count++){
  const lobby=new GameEngine(content,'https://example.org/play','',true,'demo',()=>{});
  const phones=rosterNames.slice(0,count).map(name=>lobby.joinPlayer(name,'','').player);
  const sleeping=count<6 ? lobby.joinPlayer(rosterNames[count],'','').player : undefined;
  if(sleeping)lobby.setPlayerDisconnected(sleeping.id);
  for(const passive of [false,true]){
    lobby.fillSeats(true,passive);
    const seats=lobby.getSnapshot().players;
    assert.equal(seats.length,6);
    assert.equal(new Set(seats.filter(p=>p.connected).map(p=>p.name)).size,6);
    assert.equal(seats.filter(p=>p.simulated && p.standIn===passive).length,6-count);
    assert(phones.every(phone=>seats.some(p=>p.id===phone.id && !p.simulated)));
  }
  if(sleeping){
    assert.equal(lobby.reconnectByToken(sleeping.token)?.simulated,false);
    lobby.setPlayerDisconnected(sleeping.id);
    lobby.fillSeats(true,false,sleeping.name);
  }
  lobby.startGame();
  assert.equal(lobby.getSnapshot().players.length,Math.min(count+1,6));
  if(sleeping)assert.equal(lobby.reconnectByToken(sleeping.token),null);
  lobby.restartToLobby();
  assert.equal(lobby.getSnapshot().players.length,count);
}
{
  const lobby=new GameEngine(content,'https://example.org/play','',true,'demo',()=>{});
  lobby.fillSeats(true,true);
  const julie=lobby.joinPlayer('Julie','','').player;
  assert.equal(lobby.getSnapshot().players.length,6);
  lobby.preview('guess_price',0);
  assert.deepEqual(lobby.getSnapshot().players.map(p=>p.name),['Julie']);
  lobby.submitAnswer(julie.id,{questionId:lobby.getSnapshot().currentQuestion!.id,price:129});
  lobby.hostNext();
  assert.equal(lobby.getSnapshot().phase,'suspense');
  lobby.hostNext();
  assert.equal(lobby.getSnapshot().revealData!.results[0].pointsEarned,100);
  lobby.restartToLobby();
}
console.log('Verified 0-6 phones, sleeping seats, mixed fill and solo price play.');

const pins=new GameEngine(content,'https://example.org/play','',true,'demo',()=>{});
pins.updateConfig({enabledRounds:['geoguessr']});
const competitors=['Malin','Julie','Jessica','Svenni'].map(name=>pins.joinPlayer(name,'','').player);
pins.startGame();
for(const offsets of [[0,0,.005,.02],[.02,.03,.04,.06]]){
  pins.hostNext();
  const target=content.defaultPack.geoguessr[pins.getSnapshot().questionIndex];
  for(const p of competitors)pins.phoneReady(p.id,pins.stepId,'question_ready');
  competitors.forEach((p,i)=>pins.submitAnswer(p.id,{lat:target.lat+offsets[i],lng:target.lng}));
  pins.hostSkipTimer();
  const snapshot=pins.getSnapshot();
  const rows=snapshot.revealData!.results;
  assert.deepEqual(rows.map(r=>r.pointsEarned+r.bonusPoints),offsets[0]?[88,77,76,75]:[100,100,90,78]);
  assert.equal(rows.filter(r=>r.pinpoint).length,offsets[0]?0:3);
  assert.equal(snapshot.soundCue?.cue,offsets[0]?'reveal_drama':'pinpoint');
}
pins.restartToLobby();
const game=new GameEngine(content,'https://example.org/play','',true,'demo',()=>{});
game.updateConfig({rehearsal:true,enabledRounds:['geoguessr','memory','mystery']});
game.startGame();
game.hostNext();
game.togglePause();
assert(game.getSnapshot().paused);
game.togglePause();
const geo=game.getSnapshot().currentQuestion;
assert(geo?.type==='geoguessr' && game.getSnapshot().timerDurationMs===40000);
game.tvSubmitAnswer(content.rehearsalPack.geoguessr[0]);
game.hostSkipTimer();
assert.equal(game.getSnapshot().players[0].score,90);
assert.equal(game.getSnapshot().soundCue?.cue,'pinpoint');
game.hostNext();
game.hostNext();
game.hostNext();
game.tvSubmitAnswer({optionIndex:1});
assert(!game.getSnapshot().players[0].hasSubmitted);
game.hostSkipTimer();
game.tvSubmitAnswer({optionIndex:1});
game.hostSkipTimer();
assert.equal(game.getSnapshot().players[0].score,190);
game.hostNext();
game.hostNext();
game.hostNext();
game.hostSkipTimer();
game.hostSkipTimer();
game.hostSkipTimer();
game.tvSubmitAnswer({answer:'Julekalender',step:0});
game.hostSkipTimer();
assert.equal(game.getSnapshot().revealData?.results[0].pointsEarned,500);
game.restartToLobby();
game.preview('memory',0);
assert.equal(game.getSnapshot().config.rehearsal,false);
assert.equal(game.getSnapshot().currentQuestion?.id,content.defaultPack.memory[0].id);
game.togglePause();
game.preview('mystery',2);
assert.equal(game.getSnapshot().currentQuestion?.id,content.defaultPack.mystery[2].id);
assert.equal(game.getSnapshot().paused,false);
game.restartToLobby();
game.updateConfig({enabledRounds:['song_blitz']});
game.preview('song_blitz',3);
const bieber = {questionId:'sb-04',optionIndex:3};
assert.equal(game.getSnapshot().timerDurationMs,2000);
const intro = game.getSnapshot().currentQuestion;
assert.ok(intro?.type==='song_blitz' && !intro.options.length);
game.tvSubmitAnswer(bieber);
game.hostSkipTimer();
assert.equal(game.getSnapshot().timerDurationMs,12000);
game.tvSubmitAnswer({...bieber,optionIndex:1});
game.tvSubmitAnswer(bieber);
game.hostSkipTimer();
assert.equal(game.getSnapshot().players[0].score,0);
game.preview('song_blitz',3);
game.hostSkipTimer();
game.tvSubmitAnswer(bieber);
game.hostSkipTimer();
assert.equal(game.getSnapshot().players[0].score,120);
game.restartToLobby();
game.updateConfig({enabledRounds:['memory'],costumePhoto:true});
game.preview('memory',0);
assert.equal(game.getSnapshot().currentQuestion?.id,'family-costumes');
game.hostSkipTimer();
game.tvSubmitAnswer({optionIndex:2});
game.hostSkipTimer();
assert.equal(game.getSnapshot().players[0].score,100);
game.restartToLobby();
game.updateConfig({roadTrip:true,familyArchives:true});
game.preview('memory',0);
assert.equal(game.getSnapshot().showLengths.memory,9);
for (const answer of [1,3,0,2]) {
  const stop=game.getSnapshot().currentQuestion;
  assert(stop?.type==='memory' && stop.heading==='Hvor i all verden er Brian?' && stop.options.length===4);
  assert.equal(game.getSnapshot().timerDurationMs,8000);
  game.tvSubmitAnswer({optionIndex:answer});
  game.hostSkipTimer();
  assert.equal(game.getSnapshot().revealData?.results[0].pointsEarned,100);
  game.hostNext();
}
assert.equal(game.getSnapshot().phase,'round_intro');
game.hostNext();
for (const [key,answer] of [['costumes',2],['band',0],['golf',3],['cowboy',1],['party',2]] as const){
  const scene=game.getSnapshot().currentQuestion;
  assert.equal(scene?.id,'family-'+key);
  assert(scene?.type==='memory' && scene.heading==='Familiearkivet');
  assert.equal(game.getSnapshot().timerDurationMs,10000);
  game.hostSkipTimer();
  game.tvSubmitAnswer({optionIndex:answer});
  game.hostSkipTimer();
  assert.equal(game.getSnapshot().revealData?.results[0].pointsEarned,100);
  game.hostNext();
}
assert.equal(game.getSnapshot().players[0].score,900);
game.restartToLobby();
console.log('Verified 4 travel stops and 5 archive reveals.');
console.log('Verified',ids.size,'unique questions,',media.getAllIds().length,'images and',media.getAllAudioIds().length,'audio containers. Pause, maps, memory, one-tap songs and finale passed.');

assert.equal(scoreGuessPrice(80,100).total,scoreGuessPrice(120,100).total);
const teams=new GameEngine(content,'https://example.org/play','',true,'demo',()=>{});
teams.updateConfig({enabledRounds:['guess_price']});
const [a,b,c]=['Malin','Silje','Julie'].map(name=>teams.joinPlayer(name,'','').player);
teams.startGame();
teams.hostNext();
const questionId=teams.getSnapshot().currentQuestion!.id;
const actualNow=Date.now;
assert((teams.getSnapshot().discussionMs??0)>119000);
try {
  const start=actualNow();
  Date.now=()=>start+121000;
  assert.equal(teams.getSnapshot().discussionMs,0);
  teams.submitAnswer(a.id,{questionId,draft:'129'});
  assert.equal(teams.getSnapshot(a.id).priceDraft?.value,'129');
}finally {Date.now=actualNow}
teams.togglePause();
const frozen=teams.getSnapshot().discussionMs;
try{
  Date.now=()=>actualNow()+60000;
  assert.equal(teams.getSnapshot().discussionMs,frozen);
}finally{Date.now=actualNow}
teams.submitAnswer(b.id,{questionId,price:129});
assert(!teams.getSnapshot().players.some(p=>p.hasSubmitted));
teams.togglePause();
teams.setPlayerDisconnected(a.id);
assert(teams.getSnapshot().paused);
teams.reconnectByToken(a.token);
assert(teams.getSnapshot().paused);
teams.togglePause();
assert.equal(teams.getSnapshot(a.id).priceDraft?.value,'129');
assert.equal(teams.getSnapshot(b.id).priceDraft,undefined);
assert.equal(teams.getSnapshot(b.id).pricePartner?.draft?.value,'129');
teams.submitAnswer(b.id,{questionId,signal:'higher'});
assert.equal(teams.getSnapshot(a.id).pricePartner?.draft?.signal,'higher');
assert.equal(teams.getSnapshot().pricePartner,undefined);
assert.equal(teams.getSnapshot(c.id).pricePartner,undefined);
assert.equal(teams.getSnapshot(c.id).priceDraft,undefined);
teams.submitAnswer(b.id,{questionId,price:129});
assert(!teams.getSnapshot().priceTeams.find(t=>t.ids.includes(a.id))!.locked);
teams.submitAnswer(a.id,{questionId,price:999});
teams.submitAnswer(a.id,{questionId,price:129});
teams.hostNext();
assert.equal(teams.getSnapshot().phase,'question');
assert.equal(teams.getSnapshot(a.id).priceDraft?.value,'999');
teams.submitAnswer(c.id,{questionId,price:150});
teams.hostNext();
assert.equal(teams.getSnapshot().picks.length,3);
await new Promise(resolve=>setTimeout(resolve,3250));
assert.equal(teams.getSnapshot().phase,'suspense');
teams.hostNext();
const receipts=teams.getSnapshot().revealData!.results;
for(const seat of [a,b]){
  const r=receipts.find(p=>p.playerId===seat.id)!;
  assert.deepEqual([r.pointsEarned,r.bonusPoints-(r.closestBonus??0),r.closestBonus,r.totalScore],[50,0,10,60]);
  assert.equal(r.teamBid?.price,129);
  assert.equal(r.priceGuess,seat===a?999:129);
}
assert.equal(receipts.find(p=>p.playerId===c.id)!.closestBonus,undefined);
teams.hostNext();
const secondId=teams.getSnapshot().currentQuestion!.id;
assert.equal(teams.getSnapshot(a.id).pricePartner?.draft,undefined);
for(const player of [a,b,c])teams.submitAnswer(player.id,{questionId:secondId,price:999});
teams.hostNext();
assert.equal(teams.getSnapshot().picks.length,2);
teams.hostNext();
for(const r of teams.getSnapshot().revealData!.results){
  assert.equal(r.pointsEarned+r.bonusPoints,120);
  if(r.playerId!==c.id)assert.equal(r.totalScore,180);
}
teams.restartToLobby();
// The last price should give two tied teams the podium together, with no second place.
teams.preview('guess_price',content.defaultPack.guess_price.length-1);
const finalPrice=content.defaultPack.guess_price.at(-1)!;
for(const p of [a,b,c])teams.submitAnswer(p.id,{questionId:finalPrice.id,price:finalPrice.actualPrice});
teams.hostNext(); teams.hostNext(); teams.hostNext();
assert.equal(teams.getSnapshot().phase,'podium');
assert(teams.getSnapshot().players.every(p=>p.rank===1));
teams.restartToLobby();
console.log('Verified paired lock, pause, reconnect, private draft, scoring symmetry and host reveal.');


const phones = new GameEngine(content,'https://example.org/play','',true,'demo',()=>{});
phones.updateConfig({enabledRounds:['song_blitz']});
const [fast,slow] = ['Jessica','Julie'].map(name=>phones.joinPlayer(name,'','').player);
phones.startGame();
phones.hostNext();
phones.hostSkipTimer();
const ready = phones.getSnapshot();
const tap = {questionId:ready.currentQuestion!.id,optionIndex:0};
assert(ready.preparing && ready.timerEndsAt === null);
phones.submitAnswer(fast.id,tap);
assert(!phones.getSnapshot().players.some(p=>p.hasSubmitted));
phones.phoneReady(fast.id,ready.stepId,'question_ready');
phones.togglePause();
phones.phoneReady(slow.id,ready.stepId,'question_ready');
phones.togglePause();
assert(phones.getSnapshot().preparing);
phones.setPlayerDisconnected(slow.id);
assert(phones.getSnapshot().paused && phones.getSnapshot().preparing);
phones.reconnectByToken(slow.token);
assert(phones.getSnapshot().paused);
phones.togglePause();
for(const p of [fast,slow])phones.phoneReady(p.id,phones.stepId,'question_ready');
const released = phones.getSnapshot();
assert(!released.preparing && released.timerEndsAt);
assert(released.timerEndsAt - released.serverNow >= 11900);
const realNow = Date.now;
try {
  Date.now = () => released.timerEndsAt! + 501;
  phones.submitAnswer(fast.id,tap);
  assert(!phones.getSnapshot().players.some(p=>p.hasSubmitted));
  Date.now = () => released.timerEndsAt! + 200;
  phones.submitAnswer(fast.id,tap);
  assert(phones.getSnapshot().players.some(p=>p.hasSubmitted));
} finally { Date.now = realNow; }
phones.hostSkipTimer();
phones.hostNext();
phones.hostSkipTimer();
assert(phones.getSnapshot().preparing);
await new Promise(resolve=>setTimeout(resolve,3150));
assert(!phones.getSnapshot().preparing && phones.getSnapshot().timerEndsAt);
phones.restartToLobby();
phones.startGame();
phones.hostNext();
phones.hostSkipTimer();
for(const p of [fast,slow])phones.phoneReady(p.id,phones.stepId,'question_ready');
const deadline=phones.getSnapshot().timerEndsAt!;
try {
  Date.now=()=>deadline-4500;
  phones.submitAnswer(fast.id,tap);
  phones.setPlayerDisconnected(fast.id);
  assert(!phones.getSnapshot().paused && phones.getSnapshot().timerEndsAt===deadline);
  phones.setPlayerDisconnected(slow.id);
  assert(phones.getSnapshot().paused && phones.getSnapshot().pausedRemainingMs===4500);
  Date.now=()=>deadline+30000;
  phones.reconnectByToken(slow.token);
  assert(phones.getSnapshot().paused);
  phones.togglePause();
  assert.equal(phones.getSnapshot().timerEndsAt,Date.now()+4500);
  assert(phones.getSnapshot().players.find(p=>p.id===fast.id)?.hasSubmitted);
  phones.hostSkipTimer();
  assert.equal(phones.getSnapshot().phase,'reveal');
  phones.hostNext();
  assert(phones.getSnapshot().paused && phones.getSnapshot().pausedRemainingMs===2000);
  phones.togglePause();
  assert(!phones.getSnapshot().paused && phones.getSnapshot().timerEndsAt===Date.now()+2000);
}finally{Date.now=realNow;phones.restartToLobby()}
console.log('Verified delayed phone, pause, disconnect, last taps and readiness timeout.');
