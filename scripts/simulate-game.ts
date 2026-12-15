import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer } from '../server/index.js';
import type { ClientMessage, ServerMessage, ServerStateSnapshot } from '../shared/types.js';

const PORT = 3456;

interface SimClient {
  name: string;
  ws: WebSocket;
  playerId?: string;
  token?: string;
  latestState?: ServerStateSnapshot;
}

function connectWs(): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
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
  const { server } = await startServer(PORT);

  const tvWs = await connectWs();
  const tv: SimClient = { name: 'TV', ws: tvWs };
  tvWs.on('message', (raw) => {
    const msg = JSON.parse(raw.toString()) as ServerMessage;
    if (msg.type === 'state') tv.latestState = msg.state;
  });
  send(tvWs, { type: 'register_tv' });
  await waitForPhase(tv, 'lobby');

  // Enable ALL 6 rounds, 2 questions each for crisp full-pipeline verification
  send(tvWs, {
    type: 'host_update_config',
    patch: {
      enabledRounds: ['higher_lower', 'guess_price', 'geoguessr', 'callout', 'timeline', 'bet_room'],
      questionsPerRound: 2,
    },
  });

  // Join 7 family members!
  const roster = [
    { name: 'Erik', avatar: '👑', color: '#f0c46c' },
    { name: 'Dad', avatar: '🦌', color: '#34d399' },
    { name: 'Sister', avatar: '🦊', color: '#fb7185' },
    { name: 'Cousin A', avatar: '🐧', color: '#60a5fa' },
    { name: 'Cousin B', avatar: '🦉', color: '#c084fc' },
    { name: 'Aunt', avatar: '🎄', color: '#fb923c' },
    { name: 'Girlfriend', avatar: '⭐', color: '#2dd4bf' },
  ];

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
  assert.equal(tv.latestState?.players.length, 7, 'All 7 players should be in lobby');

  // Test Couch Host Remote PIN auth on Erik's phone
  send(players[0].ws, { type: 'authenticate_host', pin: '2512' });
  await sleep(100);
  const erikInState = tv.latestState?.players.find((p) => p.name === 'Erik');
  assert.equal(erikInState?.isHost, true, 'Erik should authenticate as Couch Host');

  // Test player disconnect & seamless token reconnect on Girlfriend's phone
  const gfToken = players[6].token!;
  players[6].ws.close();
  await sleep(100);
  const gfWs2 = await connectWs();
  players[6].ws = gfWs2;
  gfWs2.on('message', (raw) => {
    const msg = JSON.parse(raw.toString()) as ServerMessage;
    if (msg.type === 'state') players[6].latestState = msg.state;
  });
  send(gfWs2, { type: 'reconnect_player', token: gfToken });
  await sleep(150);
  assert.equal(
    tv.latestState?.players.find((p) => p.name === 'Girlfriend')?.connected,
    true,
    'Girlfriend should seamlessly reconnect via token'
  );

  // Start the Championship from Erik's Couch Host Remote!
  send(players[0].ws, { type: 'host_start_game' });

  for (let roundIdx = 0; roundIdx < 6; roundIdx++) {
    const intro = await waitForPhase(tv, 'round_intro');
    const roundType = intro.currentRoundType!;
    console.log(`▶ Round ${roundIdx + 1}: ${roundType}`);

    send(players[0].ws, { type: 'host_next' });

    for (let qIdx = 0; qIdx < 2; qIdx++) {
      const qState = await waitForPhase(tv, 'question');
      const q = qState.currentQuestion!;
      assert.equal(q.type, roundType);

      // All 7 players submit valid answers for the round type
      players.forEach((p, idx) => {
        if (q.type === 'higher_lower') {
          send(p.ws, { type: 'submit_answer', payload: { choice: idx % 2 === 0 ? 'left' : 'right' } });
        } else if (q.type === 'guess_price') {
          const guess = Math.round(q.minHint + ((q.maxHint - q.minHint) * (idx + 1)) / 9);
          send(p.ws, { type: 'submit_answer', payload: { price: guess } });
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

      const revState = await waitForPhase(tv, 'reveal');
      assert.ok(revState.revealData, `Reveal data should exist for ${roundType}`);
      assert.equal(revState.revealData.results.length, 7);

      send(tvWs, { type: 'host_next' });
    }

    const lbState = await waitForPhase(tv, 'leaderboard');
    assert.equal(lbState.players.length, 7);
    console.log(
      `  Leader after ${roundType}: ${lbState.players[0].name} (${lbState.players[0].score} pts)`
    );
    send(tvWs, { type: 'host_next' });
  }

  const podiumState = await waitForPhase(tv, 'podium');
  console.log('\n🏆 PODIUM REACHED!');
  podiumState.players.slice(0, 3).forEach((p, i) => {
    console.log(`  #${i + 1} ${p.avatar} ${p.name} — ${p.score} pts`);
  });
  console.log(`🏅 Telemetry Awards generated: ${podiumState.awards.map((a) => `${a.title} (${a.playerName})`).join(', ')}`);

  assert.ok(podiumState.players[0].score > 0, 'Winner must have positive score');
  assert.ok(podiumState.awards.length >= 3, 'Should generate at least 3 telemetry awards');

  // Cleanup
  tvWs.close();
  players.forEach((p) => p.ws.close());
  await new Promise<void>((resolve) => server.close(() => resolve()));
  console.log('\n✅ ALL 6 ROUNDS + 7-PLAYER SIMULATION PASSED!\n');
}

runSimulation().catch((err) => {
  console.error('❌ Simulation failed:', err);
  process.exit(1);
});
