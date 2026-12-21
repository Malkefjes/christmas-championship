import assert from 'node:assert/strict';
import WebSocket from 'ws';
import fs from 'node:fs';
import { startServer, makeQrDataUrl } from '../server/index.js';
import type { ClientMessage, ServerMessage, ServerStateSnapshot } from '../shared/types.js';

const hotel=process.argv.includes('--hotel');
const PORT = hotel ? 34000 + process.pid % 10000 : 3456;
let phoneBase='', invitation='';


interface SimClient {
  name: string;
  ws: WebSocket;
  playerId?: string;
  token?: string;
  latestState?: ServerStateSnapshot;
}

function connectWs(tv=false): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = hotel && !tv
      ? new WebSocket('ws://'+phoneBase+'/ws',{origin:'https://'+phoneBase,headers:{cookie:invitation}})
      : new WebSocket('ws://127.0.0.1:'+PORT+'/ws',{origin:'http://127.0.0.1:'+PORT});
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function send(ws: WebSocket, msg: ClientMessage): void {
  ws.send(JSON.stringify(msg));
}

function waitForPhase(
  tv: SimClient,
  targetPhase: ServerStateSnapshot['phase'],
  timeoutMs = 5000
): Promise<ServerStateSnapshot> {
  return new Promise((resolve, reject) => {
    if (tv.latestState?.phase === targetPhase) {
      resolve(tv.latestState);
      return;
    }
    const start = Date.now();
    const interval = setInterval(() => {
      if (tv.latestState?.phase === targetPhase) {
        clearInterval(interval);
        resolve(tv.latestState);
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(interval);
        reject(new Error(`Timed out waiting for phase "${targetPhase}", currently "${tv.latestState?.phase}"`));
      }
    }, 30);
  });
}

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runSimulation() {
  if(hotel) assert(!fs.existsSync('.hotel-tools/show-'+PORT+'.bin'));
  const { server, phoneServer, engine } = await startServer(PORT,hotel?'rehearsal':undefined);
  if(phoneServer){
    const addr=phoneServer.address();
    assert(addr && typeof addr==='object');
    phoneBase='127.0.0.1:'+addr.port;
    const path='/play/rehearsal';
    const link='https://example.org'+path;
    engine.setJoinEndpoint(link,await makeQrDataUrl(link),true);
    const res=await fetch('http://'+phoneBase+path,{redirect:'manual'});
    assert.equal(res.status,302);
    invitation=res.headers.get('set-cookie')!.split(';')[0];
    const local='http://127.0.0.1:'+PORT+'/api/tv-family';
    const headers={'X-TV-Local':'1'};
    assert.equal((await fetch(local)).status,403);
    assert.equal((await fetch(local+'/entrances')).status,403);
    assert.equal((await fetch('http://'+phoneBase+'/api/tv-family/entrances',{headers:{...headers,cookie:invitation}})).status,404);
    if(fs.existsSync('private-family/Entrances.json')){
      const names=await (await fetch(local+'/entrances',{headers})).json();
      assert.deepEqual(names,JSON.parse(fs.readFileSync('private-family/Entrances.json','utf8')));
    }
    const desk=local.replace('tv-family','tv-review');
    assert.equal((await fetch(desk)).status,403);
    assert.equal((await fetch(desk,{headers})).status,200);
    assert.equal((await fetch('http://'+phoneBase+'/api/tv-review',{headers:{...headers,cookie:invitation}})).status,404);
    const photos=await fetch(local,{headers});
    assert.equal(photos.status,200);
    assert.equal(photos.headers.get('cache-control'),'no-store');
    const files=await photos.json() as Record<string,string>;
    if(fs.existsSync('private-family/Bestefar.jpg'))assert(files.bestefar.startsWith('data:image/jpeg;base64,'));
    assert.equal((await fetch('http://'+phoneBase+'/api/tv-family',{headers:{...headers,cookie:invitation}})).status,404);
  }

  const tvWs = await connectWs(true);
  const tv: SimClient = { name: 'TV', ws: tvWs };
  tvWs.on('message', (raw) => {
    const msg = JSON.parse(raw.toString()) as ServerMessage;
    if (msg.type === 'state') tv.latestState = msg.state;
  });
  send(tvWs, { type: 'register_tv' });
  await waitForPhase(tv, 'lobby');

  const family=process.argv.includes('--family');
  const rehearsal = process.argv.includes('--rehearsal');
  send(tvWs, {type:'host_update_config',patch:{rehearsal,includeCustomPack:false,roadTrip:family,familyArchives:family}});
  const roster = ['Svenni','Brian','Julie','Malin','Silje','Jessica'].map((name,i)=>({
    name,avatar:name.slice(0,2),color:['#66baff','#ffc253','#6fe3c0','#ff9466','#c1a6ff','#ff7796'][i]
  }));

  const players: SimClient[] = [];
  for (const r of roster) {
    const ws = await connectWs();
    const client: SimClient = { name: r.name, ws };
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as ServerMessage;
      if (msg.type === 'state') client.latestState = msg.state;
      if (msg.type === 'player_identity') {
        client.playerId = msg.playerId;
        client.token = msg.token;
      }
    });
    send(ws, { type: 'join_player', ...r });
    players.push(client);
  }

  await sleep(200);
  assert.equal(tv.latestState?.players.length, 6, 'All 6 players should be in lobby');

  assert(tv.latestState?.qrDataUrl);
  assert(players.every(p=>p.latestState?.qrDataUrl===''));
  // Test player disconnect & seamless token reconnect on Jessica's phone
  const gfToken = players[5].token!;
  players[5].ws.close();
  await sleep(100);
  const gfWs2 = await connectWs();
  players[5].ws = gfWs2;
  gfWs2.on('message', (raw) => {
    const msg = JSON.parse(raw.toString()) as ServerMessage;
    if (msg.type === 'state') players[5].latestState = msg.state;
  });
  send(gfWs2, { type: 'reconnect_player', token: gfToken });
  await sleep(150);
  assert.equal(
    tv.latestState?.players.find((p) => p.name === 'Jessica')?.connected,
    true,
    'Jessica should seamlessly reconnect via token'
  );

  // Start the Championship from the TV without a seventh player.
  send(tvWs, { type: 'host_start_game' });

  for (let roundIdx = 0; roundIdx < 4; roundIdx++) {
    const intro = await waitForPhase(tv, 'round_intro');
    const roundType = intro.currentRoundType!;
    assert.equal(roundType,['song_blitz','geoguessr','memory','guess_price'][roundIdx]);
    if(roundType==='guess_price'){
      assert(intro.players.every(p=>p.score===0));
      assert(intro.individualWinners.length>0);
      assert(intro.priceTeams.every(t=>t.points===0));
    }
    console.log(`▶ Round ${roundIdx + 1}: ${roundType}`);

    send(tvWs, { type: 'host_next' });

    let roundDone = false;
    while (!roundDone) {
      const qState = await waitForPhase(tv, 'question');
      const q = qState.currentQuestion!;
      assert.equal(q.type, roundType);
      assert.equal(qState.totalQuestionsInRound, rehearsal ? 1 : [7,7,family?9:5,11][roundIdx]);
      if (q.type === 'song_blitz') {
        assert.equal(q.options.length,0);
        send(tvWs,{type:'host_skip_timer'});
        await sleep(160);
        const open=tv.latestState?.currentQuestion;
        assert.ok(open?.type==='song_blitz' && open.options.length===4);
      }
      if (q.type === 'memory' && q.rapid) {
        assert.equal(qState.timerDurationMs,8000);
        assert.equal(q.options.length,4);
        assert.equal(q.studying,false);
      } else if (q.type === 'memory') {
        assert.ok(q.studying && !q.options.length && !q.prompt);
        send(tvWs, {type:'host_skip_timer'});
        await sleep(160);
        const hidden=tv.latestState?.currentQuestion;
        assert.ok(hidden?.type==='memory' && !hidden.studying && !hidden.rows.length && hidden.options.length===4);
      }
      if (q.type === 'mystery') {
        assert.equal(q.clues.length,1);
        send(tvWs,{type:'host_skip_timer'});
        await sleep(150);
        const next=tv.latestState?.currentQuestion;
        assert.ok(next?.type==='mystery' && next.reward===1500 && next.clues.length===2);
      }

      if(q.type==='guess_price'){
        assert.equal(qState.timerEndsAt,null);
        assert.deepEqual(qState.priceTeams.map(t=>t.name),['Jessica & Svenni','Silje & Malin','Brian & Julie']);
        assert.equal(qState.priceDraft,undefined);
        const otherTeam=players[1].latestState;
        for (const draft of ['1','12','129']) send(players[5].ws,{type:'submit_answer',payload:{questionId:q.id,draft}});

        await sleep(120);
        assert.equal(players[0].latestState?.pricePartner?.draft?.value,'129');
        assert.equal(players[1].latestState,otherTeam,'No traffic for unrelated teams while typing');
        assert.equal(players[1].latestState?.priceDraft,undefined);
        assert.equal(tv.latestState?.priceDraft,undefined);
      }
      if (q.type !== 'guess_price') {
        const {stepId, preparing} = tv.latestState!;
        assert.ok(preparing);
        for (const p of players.slice(0,5)) send(p.ws,{type:'question_ready',stepId});
        send(players[5].ws,{type:'question_ready',stepId:stepId-1});
        if (stepId === 2) {
          await sleep(650);
          assert.equal(tv.latestState?.timerEndsAt,null);
        }
        send(players[5].ws,{type:'question_ready',stepId});
        await sleep(120);
        assert.equal(tv.latestState?.preparing,false);
        assert.ok(tv.latestState?.timerEndsAt);
        for (const p of players) send(p.ws,{type:'answer_shown',stepId});
      }
      // All 6 players submit valid answers for the round type
      players.forEach((p, idx) => {
        if(q.type==='memory') send(p.ws,{type:'submit_answer',payload:{optionIndex:idx%4}});
        else if(q.type==='mystery') send(p.ws,{type:'submit_answer',payload:{answer:rehearsal?'Advent calendar':'pass'}});
        else if (q.type === 'higher_lower') {
          send(p.ws, { type: 'submit_answer', payload: { double: idx === 0, choice: idx % 2 === 0 ? 'left' : 'right' } });
        } else if (q.type === 'song_blitz') {
          send(p.ws, {
            type: 'submit_answer',
            payload: { optionIndex: idx % 4, questionId:q.id },
          });
        } else if (q.type === 'guess_price') {
          const guess = Math.round(q.minHint + ((q.maxHint - q.minHint) * (idx + 1)) / 9);
          send(p.ws, { type: 'submit_answer', payload: { price: guess,questionId:q.id } });
        } else if (q.type === 'geoguessr') {
          send(p.ws, {
            type: 'submit_answer',
            payload: { lat: 35 + idx * 4, lng: -10 + idx * 12 },
          });
        } else if (q.type === 'callout') {
          // 4 vote for Erik, 3 vote for Dad
          const targetId = idx < 4 ? players[0].playerId! : players[1].playerId!;
          send(p.ws, { type: 'submit_answer', payload: { targetPlayerId: targetId } });
        } else if (q.type === 'timeline') {
          send(p.ws, { type: 'submit_answer', payload: { year: 1985 + idx * 5 } });
        } else if (q.type === 'bet_room') {
          send(p.ws, { type: 'submit_answer', payload: { value: (idx + 1) * 150 } });
        }
      });

      if (q.type === 'bet_room') {
        const betState = await waitForPhase(tv, 'betting');
        assert.ok(betState.betBoard && betState.betBoard.slots.length >= 2);
        const slots = betState.betBoard.slots;
        players.forEach((p, idx) => {
          const chosenSlot = slots[idx % slots.length];
          send(p.ws, {
            type: 'submit_bets',
            bets: [
              { slotId: chosenSlot.slotId, amount: betState.betBoard!.chipValues[0] },
              { slotId: slots[0].slotId, amount: betState.betBoard!.chipValues[1] },
            ],
          });
        });
      }

      if(q.type==='guess_price'){
        await sleep(800);
        assert.equal(tv.latestState?.phase,'question');
        assert(tv.latestState?.priceTeams.every(t=>t.locked));
        send(tvWs,{type:'host_next'});
        const suspense=await waitForPhase(tv,'suspense');
        assert.equal(suspense.picks.length,6);
        send(tvWs,{type:'host_next'});
      } else {
        await sleep(850);
        assert(tv.latestState?.answersClosed);
        assert.equal(tv.latestState?.revealData,null);
        send(tvWs,{type:'host_next'});
      }
      const revState = await waitForPhase(tv, 'reveal');
      assert.ok(revState.revealData, `Reveal data should exist for ${roundType}`);
      assert.equal(revState.revealData.results.length, 6);

      if(q.type==='guess_price') for(const team of revState.priceTeams){
        const members=revState.revealData.results.filter(r=>team.ids.includes(r.playerId));
        assert.equal(members.length,2);
        assert.notEqual(members[0].priceGuess,members[1].priceGuess);
        assert.deepEqual(members[0].teamBid,members[1].teamBid);
        assert(members[0].teamBid?.split);
        assert.equal(members[0].pointsEarned+members[0].bonusPoints,members[1].pointsEarned+members[1].bonusPoints);
      }
      if(q.type==='higher_lower') {
        const doubled=revState.revealData.results.filter(r=>r.badge===(revState.i18n.locale==='nb-NO'?'DOBLE POENG':'DOUBLE DOWN'));
        assert.equal(doubled.length,qState.questionIndex===0?1:0);
      }
      if(q.type==='mystery' && rehearsal) assert.equal(revState.revealData.results[0].pointsEarned,1500);
      if (revState.questionIndex + 1 >= revState.totalQuestionsInRound) {
        roundDone = true;
      }
      send(tvWs, { type: 'host_next' });
      if(q.type==='guess_price' && !roundDone) assert(!revState.standingsHidden);
      if(q.type==='guess_price' && roundDone){
        assert(revState.standingsHidden && revState.players.every(p=>!p.score && !p.rank));
        assert(revState.priceTeams.every(t=>!t.points));
        assert(revState.revealData.results.every(r=>!r.totalScore));
      }
      if(q.type==='memory' && q.rapid && qState.questionIndex===3){
        await waitForPhase(tv,'round_intro');
        send(tvWs,{type:'host_next'});
      }
    }

    if (roundIdx === 3) break;
    if(roundIdx===2){
      const individual=await waitForPhase(tv,'podium');
      assert(!individual.standingsHidden && individual.players.every(p=>p.rank>0));
      assert.equal(individual.players.length,6);
      assert(individual.individualWinners.length && individual.individualWinners[0].score>0);
      console.log('Individual winners:',individual.individualWinners.map(p=>p.name));
      send(tvWs,{type:'host_next'});
      continue;
    }
    const lbState = await waitForPhase(tv, 'leaderboard');
    assert.equal(lbState.players.length, 6);
    console.log(
      `  Leader after ${roundType}: ${lbState.players[0].name} (${lbState.players[0].score} pts)`
    );
    send(tvWs, { type: 'host_next' });
  }

  const podiumState = await waitForPhase(tv,'podium');
  assert(!podiumState.standingsHidden);
  assert.equal(podiumState.priceTeams.length,3);
  assert(podiumState.priceTeams.every(team=>team.ids.length===2));
  for(const team of podiumState.priceTeams) {
    const rank = 1+podiumState.priceTeams.filter(t=>t.points>team.points).length;
    assert(podiumState.players.filter(p=>team.ids.includes(p.id)).every(p=>p.rank===rank && p.score===team.points));
  }
  console.log('Team podium',podiumState.priceTeams);
  console.log('\n🏆 PODIUM REACHED!');
  podiumState.players.forEach(p => {
    console.log(`  #${p.rank} ${p.name} — ${p.score} pts`);
  });
  console.log(`🏅 Telemetry Awards generated: ${podiumState.awards.map((a) => `${a.title} (${a.playerName})`).join(', ')}`);

  assert.ok(podiumState.players[0].score > 0, 'Winner must have positive score');
  assert.ok(podiumState.awards.length >= 3, 'Should generate at least 3 telemetry awards');

  engine.restartToLobby();
  // Cleanup
  tvWs.close();
  players.forEach((p) => p.ws.close());
  await new Promise<void>((resolve) => server.close(() => resolve()));
  console.log('\n✅ BOTH CHAMPIONSHIPS + 6-PLAYER SIMULATION PASSED!\n');
}

runSimulation().catch((err) => {
  console.error('❌ Simulation failed:', err);
  process.exit(1);
});
