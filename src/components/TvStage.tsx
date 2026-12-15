import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  ChevronRight,
  Crown,
  FastForward,
  Flame,
  Globe,
  RotateCcw,
  Sparkles,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { ClientMessage, RoundType, ServerStateSnapshot } from '../../shared/types';
import { formatCurrency } from '../../shared/scoring';
import { soundEngine } from '../audio/SoundEngine';
import { useCountdown } from '../hooks/useGameSocket';
import { MediaCard } from './MediaCard';
import { GeoMapReveal } from './GeoMapReveal';
import { PriceScaleReveal } from './PriceScaleReveal';
import { SnowCanvas } from './SnowCanvas';

const ALL_ROUNDS: Array<{ id: RoundType; icon: string; short: string }> = [
  { id: 'higher_lower', icon: '⚡', short: 'Higher / Lower' },
  { id: 'guess_price', icon: '🏷️', short: 'Guess the Price' },
  { id: 'geoguessr', icon: '🌍', short: 'GeoGuessr' },
  { id: 'callout', icon: '👉', short: 'Call Out Room' },
  { id: 'timeline', icon: '⏳', short: 'Timeline Slider' },
  { id: 'bet_room', icon: '🎰', short: 'Bet on Room' },
];

const CURRENCIES = ['€', '$', '£', 'kr'];

interface TvStageProps {
  state: ServerStateSnapshot;
  connected: boolean;
  send: (msg: ClientMessage) => void;
}

export function TvStage({ state, connected, send }: TvStageProps) {
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const lastSoundIdRef = useRef<number>(0);
  const lastTickSecRef = useRef<number>(-1);
  const { secondsLeft, progress } = useCountdown(state.timerEndsAt, state.timerDurationMs);

  const t = (key: string, fallback = key) => state.i18n[key] ?? fallback;

  // Unlock browser Web Audio on first user interaction
  useEffect(() => {
    const handleUnlock = () => {
      if (soundEngine.unlock()) {
        setAudioUnlocked(true);
      }
    };
    window.addEventListener('pointerdown', handleUnlock, { passive: true });
    window.addEventListener('keydown', handleUnlock);
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
    };
  }, []);

  // Sync mute state
  useEffect(() => {
    soundEngine.setEnabled(state.config.soundEnabled);
  }, [state.config.soundEnabled]);

  // Play cozy 16-bit SNES chiptune lobby music while players are joining
  useEffect(() => {
    if (state.phase === 'lobby') {
      soundEngine.startLobbyMusic();
    } else {
      soundEngine.stopLobbyMusic();
    }
    return () => {
      soundEngine.stopLobbyMusic();
    };
  }, [state.phase]);

  // Play server sound cues
  useEffect(() => {
    if (!state.soundCue) return;
    if (state.soundCue.id !== lastSoundIdRef.current) {
      lastSoundIdRef.current = state.soundCue.id;
      soundEngine.playCue(state.soundCue.cue);
    }
  }, [state.soundCue]);

  // Countdown heartbeat ticks during last 5 seconds
  useEffect(() => {
    if ((state.phase === 'question' || state.phase === 'betting') && secondsLeft > 0 && secondsLeft <= 5) {
      if (lastTickSecRef.current !== secondsLeft) {
        lastTickSecRef.current = secondsLeft;
        soundEngine.playTick(secondsLeft <= 2);
      }
    } else if (secondsLeft > 5 || secondsLeft === 0) {
      lastTickSecRef.current = -1;
    }
  }, [secondsLeft, state.phase]);

  // Keep cloud free-tier container awake while TV stage is open
  useEffect(() => {
    if (!state.isCloudHosted) return;
    const id = setInterval(() => {
      fetch('/api/health').catch(() => {});
    }, 4 * 60 * 1000);
    return () => clearInterval(id);
  }, [state.isCloudHosted]);

  // Keyboard shortcuts for host (Space / ArrowRight = Next)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space' || e.code === 'ArrowRight') {
        e.preventDefault();
        if (state.phase === 'lobby' && state.players.length > 0) {
          send({ type: 'host_start_game' });
        } else if (state.phase !== 'lobby') {
          send({ type: 'host_next' });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [send, state.phase, state.players.length]);

  const toggleRound = (id: RoundType) => {
    const current = state.config.enabledRounds;
    if (current.includes(id)) {
      if (current.length <= 1) return;
      send({
        type: 'host_update_config',
        patch: { enabledRounds: current.filter((r) => r !== id) },
      });
    } else {
      // Preserve canonical order from ALL_ROUNDS
      const next = ALL_ROUNDS.map((r) => r.id).filter((r) => current.includes(r) || r === id);
      send({ type: 'host_update_config', patch: { enabledRounds: next } });
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden text-[#f7f4ec]">
      <SnowCanvas count={38} />

      {/* Top Broadcast Header */}
      <header className="relative z-20 flex items-center justify-between border-b border-[#f0c46c]/15 bg-[#05100d]/70 px-8 py-4 backdrop-blur-md">
        <div className="flex items-center gap-4">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#f0c46c]/40 bg-gradient-to-br from-[#f0c46c]/25 to-[#b07d24]/20 text-2xl shadow-lg">
            🎄
          </div>
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight gold-shimmer">
              {t('app.title', 'The Christmas Championship')}
            </h1>
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.2em] text-[#f0c46c]/70">
              <span>{t('app.subtitle', 'Live Living-Room Game Show')}</span>
              {!connected && <span className="text-rose-400">· Reconnecting…</span>}
            </div>
          </div>
        </div>

        {/* Center progress indicator during active show */}
        {state.phase !== 'lobby' && state.phase !== 'podium' && state.currentRoundType && (
          <div className="flex items-center gap-3 rounded-full border border-[#f0c46c]/25 bg-[#0a211a]/90 px-5 py-2 text-sm font-bold">
            <span className="text-[#f0c46c]">
              ROUND {state.roundIndex + 1}/{state.totalRounds}
            </span>
            <span className="text-white/30">•</span>
            <span>{t(`round.${state.currentRoundType}.title`)}</span>
            {state.totalQuestionsInRound > 0 && state.phase !== 'round_intro' && state.phase !== 'leaderboard' && (
              <>
                <span className="text-white/30">•</span>
                <span className="font-mono-num text-[#f0c46c]/90">
                  Q{state.questionIndex + 1}/{state.totalQuestionsInRound}
                </span>
              </>
            )}
          </div>
        )}

        {/* Right Controls */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-sm font-semibold">
            <Users className="h-4 w-4 text-[#f0c46c]" />
            <span className="font-mono-num">{state.players.length}</span>
          </div>

          <button
            onClick={() => {
              const wasUnlocked = soundEngine.isUnlocked();
              soundEngine.unlock();
              setAudioUnlocked(true);
              if (wasUnlocked) {
                send({
                  type: 'host_update_config',
                  patch: { soundEnabled: !state.config.soundEnabled },
                });
              } else {
                send({
                  type: 'host_update_config',
                  patch: { soundEnabled: true },
                });
              }
            }}
            className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition ${
              state.config.soundEnabled && audioUnlocked
                ? 'border-[#f0c46c]/40 bg-[#f0c46c]/15 text-[#f0c46c]'
                : !audioUnlocked && state.config.soundEnabled
                ? 'gold-glow animate-pulse border-[#f0c46c] bg-[#f0c46c]/25 text-[#fff0c2]'
                : 'border-white/15 bg-white/5 text-white/70 hover:bg-white/10'
            }`}
            title="Toggle Studio Audio & Lobby Music"
          >
            {state.config.soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            {!audioUnlocked && state.config.soundEnabled && (
              <span className="text-xs font-extrabold">🎵 Play Lobby Music</span>
            )}
          </button>

          {state.phase !== 'lobby' && (
            <button
              onClick={() => send({ type: 'host_restart_game' })}
              className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-semibold text-white/70 transition hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-200"
              title="Return to Lobby"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Lobby
            </button>
          )}
        </div>
      </header>

      {/* Active Countdown Bar */}
      {(state.phase === 'question' || state.phase === 'betting') && state.timerEndsAt && (
        <div className="relative z-20 h-2 w-full bg-white/5">
          <div
            className={`h-full transition-[width] duration-100 ease-linear ${
              secondsLeft <= 5
                ? 'bg-gradient-to-r from-rose-600 to-amber-400'
                : 'bg-gradient-to-r from-emerald-400 via-[#f0c46c] to-amber-300'
            }`}
            style={{ width: `${progress * 100}%` }}
          />
        </div>
      )}

      {/* Main Stage Body */}
      <main className="relative z-10 flex flex-1 flex-col justify-center px-8 py-6">
        {state.phase === 'lobby' && (
          <LobbyView
            state={state}
            t={t}
            toggleRound={toggleRound}
            send={send}
          />
        )}

        {state.phase === 'round_intro' && state.currentRoundType && (
          <RoundIntroView state={state} t={t} send={send} />
        )}

        {state.phase === 'question' && state.currentQuestion && (
          <QuestionStageView
            state={state}
            secondsLeft={secondsLeft}
            t={t}
          />
        )}

        {state.phase === 'betting' && state.betBoard && state.currentQuestion?.type === 'bet_room' && (
          <BettingStageView
            state={state}
            secondsLeft={secondsLeft}
            t={t}
          />
        )}

        {state.phase === 'reveal' && state.revealData && (
          <RevealStageView state={state} />
        )}

        {state.phase === 'leaderboard' && <LeaderboardView state={state} t={t} />}

        {state.phase === 'podium' && <PodiumView state={state} t={t} send={send} />}
      </main>

      {/* Bottom Stage Footer: Live Player Lock-In Bar + Host Pace Controls */}
      {state.phase !== 'lobby' && (
        <footer className="relative z-20 flex items-center justify-between gap-6 border-t border-[#f0c46c]/15 bg-[#05100d]/85 px-8 py-3.5 backdrop-blur-md">
          {/* Live Player Roster / Lock-In Chips */}
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            {state.players.map((p) => {
              const showLock = state.phase === 'question' || state.phase === 'betting';
              return (
                <div
                  key={p.id}
                  className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-bold transition-all duration-300 ${
                    showLock && p.hasSubmitted
                      ? 'scale-105 border-[#f0c46c] bg-[#f0c46c]/20 text-white shadow-[0_0_16px_rgba(240,196,108,0.35)]'
                      : 'border-white/10 bg-white/5 text-white/75'
                  }`}
                >
                  <span>{p.avatar}</span>
                  <span>{p.name}</span>
                  {showLock ? (
                    <span
                      className={`ml-0.5 text-xs ${
                        p.hasSubmitted ? 'text-emerald-300' : 'text-white/30'
                      }`}
                    >
                      {p.hasSubmitted ? '✓' : '•••'}
                    </span>
                  ) : (
                    <span className="font-mono-num text-xs text-[#f0c46c]">
                      {p.score.toLocaleString('en-US')}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Host Action Controls */}
          <div className="flex items-center gap-3">
            {(state.phase === 'question' || state.phase === 'betting') && (
              <button
                onClick={() => send({ type: 'host_skip_timer' })}
                className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-white/20"
              >
                <FastForward className="h-4 w-4 text-[#f0c46c]" />
                {t('controls.skip_timer', 'End Timer')}
              </button>
            )}

            {(state.phase === 'round_intro' ||
              state.phase === 'reveal' ||
              state.phase === 'leaderboard') && (
              <button
                onClick={() => send({ type: 'host_next' })}
                className="gold-glow flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#f2cb74] to-[#d99b38] px-6 py-2.5 text-base font-extrabold text-[#06110e] transition hover:brightness-110 active:scale-95"
              >
                {state.phase === 'leaderboard' && state.roundIndex + 1 >= state.totalRounds
                  ? 'Reveal Podium'
                  : t('controls.next', 'Next')}
                <ChevronRight className="h-5 w-5" />
                <span className="ml-1 rounded bg-[#06110e]/15 px-1.5 py-0.5 text-[10px] font-mono-num">
                  SPACE
                </span>
              </button>
            )}
          </div>
        </footer>
      )}
    </div>
  );
}

/* =========================== LOBBY =========================== */

function LobbyView({
  state,
  t,
  toggleRound,
  send,
}: {
  state: ServerStateSnapshot;
  t: (k: string, f?: string) => string;
  toggleRound: (id: RoundType) => void;
  send: (msg: ClientMessage) => void;
}) {
  return (
    <div className="mx-auto grid w-full max-w-7xl grid-cols-12 gap-7 animate-pop-in">
      {/* Left: QR Code Join Card */}
      <div className="glass-panel gold-glow col-span-4 flex flex-col items-center justify-between rounded-3xl p-7 text-center">
        <div>
          <div
            className={`mb-2 inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-bold uppercase tracking-widest ${
              state.isCloudHosted
                ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                : 'border-[#f0c46c]/35 bg-[#f0c46c]/10 text-[#f0c46c]'
            }`}
          >
            {state.isCloudHosted ? (
              <>
                <Globe className="h-3.5 w-3.5" />
                Live HTTPS · Wi-Fi &amp; 5G Ready
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                Same Wi-Fi · Zero App Needed
              </>
            )}
          </div>
          <h2 className="font-display text-3xl font-extrabold text-white">
            {t('lobby.scan_to_join', 'Scan to Join')}
          </h2>
        </div>

        <div className="my-5 rounded-3xl border-4 border-[#f0c46c]/70 bg-[#f7f4ec] p-3.5 shadow-2xl">
          <img src={state.qrDataUrl} alt="Join QR Code" className="h-56 w-56 rounded-xl" />
        </div>

        <div className="w-full space-y-2">
          <div className="rounded-xl border border-white/10 bg-black/35 px-3.5 py-2.5 font-mono-num text-xs font-bold text-[#f0c46c] break-all">
            {state.joinUrl}
          </div>
          <p className="text-xs text-white/55">
            Couch Host Remote: tap 👑 on your phone &amp; enter PIN <span className="font-mono-num text-[#f0c46c]">2512</span>
          </p>
        </div>
      </div>

      {/* Right: Roster + Show Configurator */}
      <div className="col-span-8 flex flex-col justify-between gap-6">
        {/* Player Stage Roster */}
        <div className="glass-panel flex-1 rounded-3xl p-7">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h3 className="font-display text-2xl font-bold text-white">Contestants on Stage</h3>
              <p className="text-sm text-white/60">
                {state.players.length === 0
                  ? t('lobby.waiting_players', 'Waiting for players to scan the QR code...')
                  : `${state.players.length} ${state.players.length === 1 ? 'player' : 'players'} ready for kickoff`}
              </p>
            </div>
            {state.customPackCount > 0 && (
              <div className="rounded-full border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-bold text-emerald-200">
                ✨ {state.customPackCount} Custom Family Items Loaded
              </div>
            )}
          </div>

          {state.players.length === 0 ? (
            <div className="flex h-44 flex-col items-center justify-center rounded-2xl border border-dashed border-[#f0c46c]/25 bg-black/20 text-center">
              <div className="mb-2 text-4xl animate-float">📱✨</div>
              <div className="text-lg font-semibold text-white/80">
                Scan the QR code with your phone camera to take a seat!
              </div>
              <div className="mt-1 text-xs text-white/45">
                Works great for 2–12 players · Built for 7-player Christmas chaos
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3.5">
              {state.players.map((p) => (
                <div
                  key={p.id}
                  className="group relative flex items-center gap-3 rounded-2xl border bg-black/30 p-3.5 transition animate-pop-in"
                  style={{ borderColor: `${p.color}66` }}
                >
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-xl text-2xl shadow-inner"
                    style={{ backgroundColor: `${p.color}25`, border: `1px solid ${p.color}66` }}
                  >
                    {p.avatar}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 truncate text-lg font-extrabold text-white">
                      <span className="truncate">{p.name}</span>
                      {p.isHost && <span title="Couch Host">👑</span>}
                    </div>
                    <div className="text-xs font-semibold text-emerald-300/80">
                      {p.connected ? 'Ready' : 'Reconnecting…'}
                    </div>
                  </div>
                  <button
                    onClick={() => send({ type: 'host_kick_player', playerId: p.id })}
                    className="opacity-0 transition group-hover:opacity-100 rounded-lg p-1 text-white/40 hover:bg-rose-500/20 hover:text-rose-300"
                    title="Remove player"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Championship Configuration Bar */}
        <div className="glass-panel rounded-3xl p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs font-bold uppercase tracking-[0.2em] text-[#f0c46c]">
              {t('lobby.round_lineup', 'Round Lineup')} ({state.config.enabledRounds.length} Rounds)
            </div>

            <div className="flex items-center gap-4">
              {/* Questions / Round */}
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white/70">
                <span>Q / Round:</span>
                {[3, 4, 5].map((n) => (
                  <button
                    key={n}
                    onClick={() => send({ type: 'host_update_config', patch: { questionsPerRound: n } })}
                    className={`rounded-lg px-2.5 py-1 font-mono-num font-bold transition ${
                      state.config.questionsPerRound === n
                        ? 'bg-[#f0c46c] text-[#06110e]'
                        : 'bg-white/10 text-white/70 hover:bg-white/20'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>

              {/* Currency */}
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white/70">
                <span>Currency:</span>
                {CURRENCIES.map((sym) => (
                  <button
                    key={sym}
                    onClick={() => send({ type: 'host_update_config', patch: { currencySymbol: sym } })}
                    className={`rounded-lg px-2.5 py-1 font-bold transition ${
                      state.config.currencySymbol === sym
                        ? 'bg-[#f0c46c] text-[#06110e]'
                        : 'bg-white/10 text-white/70 hover:bg-white/20'
                    }`}
                  >
                    {sym}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mb-5 grid grid-cols-6 gap-2.5">
            {ALL_ROUNDS.map((r) => {
              const active = state.config.enabledRounds.includes(r.id);
              return (
                <button
                  key={r.id}
                  onClick={() => toggleRound(r.id)}
                  className={`flex flex-col items-center gap-1 rounded-2xl border p-3 text-center transition ${
                    active
                      ? 'border-[#f0c46c]/70 bg-[#f0c46c]/15 text-white shadow-lg'
                      : 'border-white/10 bg-black/25 text-white/40 hover:border-white/25'
                  }`}
                >
                  <span className="text-2xl">{r.icon}</span>
                  <span className="text-xs font-bold leading-tight">{r.short}</span>
                </button>
              );
            })}
          </div>

          <button
            disabled={state.players.length === 0}
            onClick={() => {
              soundEngine.unlock();
              send({ type: 'host_start_game' });
            }}
            className="gold-glow flex w-full items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-[#f5d27e] via-[#e6b14c] to-[#d6952e] py-4 text-xl font-extrabold text-[#06110e] transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trophy className="h-6 w-6" />
            {t('lobby.start_show', 'Start the Championship')}
          </button>
        </div>
      </div>
    </div>
  );
}

/* =========================== ROUND INTRO =========================== */

function RoundIntroView({
  state,
  t,
  send,
}: {
  state: ServerStateSnapshot;
  t: (k: string, f?: string) => string;
  send: (msg: ClientMessage) => void;
}) {
  const round = state.currentRoundType!;
  const meta = ALL_ROUNDS.find((r) => r.id === round);
  const isFinale = state.roundIndex === state.totalRounds - 1;

  return (
    <div className="mx-auto flex max-w-4xl flex-col items-center text-center animate-pop-in">
      <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#f0c46c]/45 bg-[#f0c46c]/15 px-5 py-1.5 text-sm font-extrabold uppercase tracking-[0.25em] text-[#f0c46c]">
        {isFinale ? '🏆 GRAND FINALE · ' : ''}ROUND {state.roundIndex + 1} OF {state.totalRounds}
      </div>

      <div className="mb-5 text-8xl animate-float">{meta?.icon ?? '✨'}</div>

      <h2 className="font-display mb-4 text-6xl font-extrabold tracking-tight text-white">
        {t(`round.${round}.title`)}
      </h2>

      <p className="mb-8 text-2xl font-medium text-[#f0c46c]/90">
        {t(`round.${round}.tagline`)}
      </p>

      <div className="glass-panel mb-8 max-w-2xl rounded-3xl px-8 py-6 text-lg leading-relaxed text-white/90">
        {t(`round.${round}.rule`)}
      </div>

      <button
        onClick={() => send({ type: 'host_next' })}
        className="gold-glow flex items-center gap-2.5 rounded-2xl bg-gradient-to-r from-[#f5d27e] to-[#d99b38] px-10 py-4 text-xl font-extrabold text-[#06110e] transition hover:brightness-110"
      >
        Launch Round {state.roundIndex + 1}
        <ChevronRight className="h-6 w-6" />
      </button>
    </div>
  );
}

/* =========================== ACTIVE QUESTION STAGE =========================== */

function QuestionStageView({
  state,
  secondsLeft,
  t,
}: {
  state: ServerStateSnapshot;
  secondsLeft: number;
  t: (k: string, f?: string) => string;
}) {
  const q = state.currentQuestion!;
  const lockedCount = state.players.filter((p) => p.hasSubmitted).length;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 animate-pop-in">
      {/* Top Question Meta + Timer Pill */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          {'category' in q && (
            <span className="rounded-full border border-[#f0c46c]/35 bg-[#f0c46c]/15 px-4 py-1 text-xs font-extrabold uppercase tracking-[0.2em] text-[#f0c46c]">
              {q.category}
            </span>
          )}
          {q.type === 'bet_room' && q.isFinaleQuestion && (
            <span className="crimson-glow rounded-full border border-rose-400/60 bg-rose-600/30 px-4 py-1 text-xs font-extrabold uppercase tracking-[0.2em] text-rose-100">
              🔥 {t('phase.finale_badge', 'GRAND FINALE · HIGH STAKES')}
            </span>
          )}
        </div>

        <div className="flex items-center gap-4">
          <div className="text-sm font-semibold text-white/70">
            Locked in:{' '}
            <span className="font-mono-num text-[#f0c46c]">
              {lockedCount}/{state.players.length}
            </span>
          </div>
          <div
            className={`flex h-14 w-14 items-center justify-center rounded-2xl border-2 font-mono-num text-2xl font-extrabold shadow-lg transition-transform ${
              secondsLeft <= 5
                ? 'scale-110 border-rose-400 bg-rose-600/30 text-rose-100'
                : 'border-[#f0c46c]/60 bg-[#0b231c] text-[#f0c46c]'
            }`}
          >
            {secondsLeft}
          </div>
        </div>
      </div>

      {/* Round-Specific Stage */}
      {q.type === 'higher_lower' && (
        <div className="flex flex-col gap-5">
          <h2 className="font-display text-center text-4xl font-extrabold text-white">
            {q.prompt}
          </h2>
          <div className="grid grid-cols-11 items-center gap-4">
            <div className="glass-panel col-span-5 flex flex-col gap-4 rounded-3xl p-5">
              <MediaCard
                mediaUrl={q.left.mediaUrl}
                fallbackIcon={q.left.fallbackIcon}
                fallbackSubtitle={q.left.fallbackSubtitle}
                alt={q.left.title}
                className="h-64 w-full"
              />
              <div className="text-center">
                <div className="mb-1 text-xs font-extrabold uppercase tracking-widest text-emerald-300">
                  LEFT SIDE
                </div>
                <div className="font-display text-3xl font-extrabold text-white">{q.left.title}</div>
                <div className="text-base text-white/65">{q.left.subtitle}</div>
              </div>
            </div>

            <div className="col-span-1 flex justify-center">
              <div className="gold-glow flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#f0c46c] bg-[#071712] font-display text-2xl font-black text-[#f0c46c]">
                VS
              </div>
            </div>

            <div className="glass-panel col-span-5 flex flex-col gap-4 rounded-3xl p-5">
              <MediaCard
                mediaUrl={q.right.mediaUrl}
                fallbackIcon={q.right.fallbackIcon}
                fallbackSubtitle={q.right.fallbackSubtitle}
                alt={q.right.title}
                className="h-64 w-full"
              />
              <div className="text-center">
                <div className="mb-1 text-xs font-extrabold uppercase tracking-widest text-amber-300">
                  RIGHT SIDE
                </div>
                <div className="font-display text-3xl font-extrabold text-white">{q.right.title}</div>
                <div className="text-base text-white/65">{q.right.subtitle}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {q.type === 'guess_price' && (
        <div className="glass-panel grid grid-cols-12 gap-7 rounded-3xl p-6">
          <div className="col-span-7">
            <MediaCard
              mediaUrl={q.mediaUrl}
              fallbackIcon={q.fallbackIcon}
              fallbackSubtitle={q.fallbackSubtitle}
              alt={q.title}
              className="h-[410px] w-full"
            />
          </div>
          <div className="col-span-5 flex flex-col justify-between py-2">
            <div>
              <div className="mb-2 text-sm font-bold uppercase tracking-[0.2em] text-[#f0c46c]">
                {q.locationOrBrand}
              </div>
              <h2 className="font-display mb-4 text-4xl font-extrabold leading-tight text-white">
                {q.title}
              </h2>
              <div className="mb-5 flex flex-wrap gap-2">
                {q.specs.map((s) => (
                  <span
                    key={s}
                    className="rounded-xl border border-[#f0c46c]/30 bg-[#f0c46c]/10 px-3 py-1.5 text-sm font-bold text-[#f7e7be]"
                  >
                    {s}
                  </span>
                ))}
              </div>
              <p className="text-lg leading-relaxed text-white/80">{q.description}</p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-black/35 p-4 text-center">
              <div className="text-xs font-bold uppercase tracking-widest text-white/50">
                Enter Your Estimate on Your Phone
              </div>
              <div className="mt-1 font-display text-3xl font-extrabold text-[#f0c46c]">
                {q.currencySymbol} ???,???
              </div>
            </div>
          </div>
        </div>
      )}

      {q.type === 'geoguessr' && (
        <div className="flex flex-col items-center gap-4">
          <div className="relative h-[455px] w-full max-w-5xl overflow-hidden rounded-3xl border-2 border-[#f0c46c]/35 shadow-2xl">
            <MediaCard
              mediaUrl={q.mediaUrl}
              fallbackIcon={q.fallbackIcon}
              fallbackSubtitle={q.fallbackSubtitle}
              alt="Mystery Destination"
              className="h-full w-full rounded-none border-none"
            />
            <div className="pointer-events-none absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent p-6">
              <div className="font-display text-3xl font-extrabold text-white drop-shadow">
                Where on Earth is this?
              </div>
              <div className="text-sm font-semibold text-[#f0c46c]">
                Zoom your phone map &amp; drop your pin before time runs out!
              </div>
            </div>
          </div>
        </div>
      )}

      {q.type === 'callout' && (
        <div className="glass-panel gold-glow mx-auto flex min-h-[360px] w-full max-w-4xl flex-col items-center justify-center rounded-3xl p-12 text-center">
          <div className="mb-4 text-6xl">👉</div>
          <h2 className="font-display text-5xl font-extrabold leading-tight text-white">
            {q.prompt}
          </h2>
          <p className="mt-6 text-lg font-semibold text-[#f0c46c]/85">
            Vote on your phone — match the room&apos;s majority to score big!
          </p>
        </div>
      )}

      {q.type === 'timeline' && (
        <div className="glass-panel mx-auto grid w-full max-w-5xl grid-cols-12 items-center gap-7 rounded-3xl p-7">
          <div className="col-span-6">
            <MediaCard
              mediaUrl={q.mediaUrl}
              fallbackIcon={q.fallbackIcon}
              fallbackSubtitle={q.fallbackSubtitle}
              alt={q.title}
              className="h-80 w-full"
            />
          </div>
          <div className="col-span-6 flex flex-col gap-4">
            <div className="text-xs font-bold uppercase tracking-[0.2em] text-[#f0c46c]">
              What Year Did This Happen?
            </div>
            <h2 className="font-display text-4xl font-extrabold text-white">{q.title}</h2>
            <p className="text-lg text-white/75">{q.subtitle}</p>
            <div className="mt-4 flex items-center justify-between rounded-2xl border border-[#f0c46c]/30 bg-black/35 px-5 py-4 font-mono-num text-xl font-bold text-[#f0c46c]">
              <span>{q.minYear}</span>
              <span className="text-white/40">━━━━ ? ━━━━</span>
              <span>{q.maxYear}</span>
            </div>
          </div>
        </div>
      )}

      {q.type === 'bet_room' && (
        <div className="glass-panel gold-glow mx-auto flex min-h-[360px] w-full max-w-4xl flex-col items-center justify-center rounded-3xl p-12 text-center">
          <div className="mb-3 rounded-full border border-[#f0c46c]/40 bg-[#f0c46c]/15 px-4 py-1 text-xs font-extrabold uppercase tracking-widest text-[#f0c46c]">
            Step 1 of 2 · Secret Estimate
          </div>
          <h2 className="font-display text-4xl font-extrabold leading-tight text-white">
            {q.prompt}
          </h2>
          <p className="mt-6 text-lg font-semibold text-white/75">
            Type your best guess (in <span className="text-[#f0c46c]">{q.unit}</span>) on your phone.
            Next, everyone bets on the smartest guess!
          </p>
        </div>
      )}
    </div>
  );
}

/* =========================== BETTING BOARD STAGE (WITS & WAGERS) =========================== */

function BettingStageView({
  state,
  secondsLeft,
  t,
}: {
  state: ServerStateSnapshot;
  secondsLeft: number;
  t: (k: string, f?: string) => string;
}) {
  const board = state.betBoard!;
  const q = state.currentQuestion!;
  const promptText = q.type === 'bet_room' ? q.prompt : '';

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 animate-pop-in">
      <div className="flex items-center justify-between">
        <div>
          <div className="mb-1 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.22em] text-[#f0c46c]">
            <span>🎰 Step 2 of 2 · {t('phase.betting_title', 'Place Your Bets!')}</span>
            {board.isFinaleQuestion && (
              <span className="rounded-full bg-rose-600 px-3 py-0.5 text-white">
                FINALE · BONUS RISK UNLOCKED
              </span>
            )}
          </div>
          <h2 className="font-display text-3xl font-extrabold text-white">{promptText}</h2>
        </div>

        <div
          className={`flex h-16 w-16 items-center justify-center rounded-2xl border-2 font-mono-num text-3xl font-extrabold ${
            secondsLeft <= 5
              ? 'border-rose-400 bg-rose-600/30 text-rose-100'
              : 'border-[#f0c46c]/60 bg-[#0b231c] text-[#f0c46c]'
          }`}
        >
          {secondsLeft}
        </div>
      </div>

      {/* Casino Betting Felt */}
      <div className="glass-panel gold-glow rounded-3xl p-7">
        <div className="mb-5 flex items-center justify-between text-sm font-semibold text-white/75">
          <span>
            Rule: Highest guess <strong className="text-[#f0c46c]">WITHOUT going over</strong> wins!
            (If all guesses are too high, <strong className="text-emerald-300">LOWER THAN ALL</strong> pays 5:1!)
          </span>
          <span className="rounded-full bg-[#f0c46c]/15 px-3.5 py-1 font-mono-num text-xs font-bold text-[#f0c46c]">
            2 Free Chips ({board.chipValues[0]} pts each)
          </span>
        </div>

        <div
          className="grid gap-3.5"
          style={{ gridTemplateColumns: `repeat(${Math.min(board.slots.length, 8)}, minmax(0, 1fr))` }}
        >
          {board.slots.map((slot) => (
            <div
              key={slot.slotId}
              className={`flex flex-col items-center justify-between rounded-2xl border-2 p-4 text-center transition ${
                slot.isLowerThanAll
                  ? 'border-emerald-400/50 bg-emerald-950/50'
                  : 'border-[#f0c46c]/40 bg-gradient-to-b from-[#133529] to-[#081a14]'
              }`}
            >
              <div className="mb-3 rounded-full bg-[#f0c46c] px-3 py-0.5 font-mono-num text-xs font-black text-[#06110e]">
                PAYS {slot.odds}:1
              </div>
              <div className="font-mono-num text-xl font-extrabold text-white break-words">
                {slot.isLowerThanAll ? 'LOWER THAN ALL' : slot.label}
              </div>
              <div className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-white/45">
                {slot.isLowerThanAll ? 'Safety Net' : 'Anonymous Guess'}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* =========================== REVEAL STAGE =========================== */

function RevealStageView({ state }: { state: ServerStateSnapshot }) {
  const rev = state.revealData!;
  const q = state.currentQuestion;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 animate-pop-in">
      {/* Top Callouts Banner */}
      {rev.highlightCallout && (rev.highlightCallout.bestPlayerName || rev.highlightCallout.wildPlayerName) && (
        <div className="flex flex-wrap items-center justify-center gap-4">
          {rev.highlightCallout.bestPlayerName && (
            <div className="flex items-center gap-2 rounded-full border border-[#f0c46c]/60 bg-[#f0c46c]/15 px-5 py-1.5 text-sm font-bold text-[#fff0c2]">
              <span>🏆 {rev.highlightCallout.bestLabel}:</span>
              <span className="text-white">{rev.highlightCallout.bestPlayerName}</span>
            </div>
          )}
          {rev.highlightCallout.wildPlayerName && (
            <div className="flex items-center gap-2 rounded-full border border-rose-400/40 bg-rose-500/15 px-5 py-1.5 text-sm font-bold text-rose-200">
              <span>💥 {rev.highlightCallout.wildLabel}:</span>
              <span className="text-white">{rev.highlightCallout.wildPlayerName}</span>
            </div>
          )}
        </div>
      )}

      {/* Round 1: Higher / Lower Reveal */}
      {rev.roundType === 'higher_lower' && rev.higherLower && q?.type === 'higher_lower' && (
        <div className="grid grid-cols-2 gap-6">
          {(['left', 'right'] as const).map((side) => {
            const isWinner = rev.higherLower!.winner === side || rev.higherLower!.winner === 'tie';
            const opt = side === 'left' ? q.left : q.right;
            const displayVal =
              side === 'left' ? rev.higherLower!.leftDisplay : rev.higherLower!.rightDisplay;
            const pickers = rev.results.filter((r) => r.choice === side);

            return (
              <div
                key={side}
                className={`glass-panel flex flex-col items-center rounded-3xl p-6 text-center transition ${
                  isWinner
                    ? 'border-2 border-emerald-400 bg-emerald-950/40 shadow-[0_0_40px_rgba(16,185,129,0.28)]'
                    : 'opacity-70'
                }`}
              >
                <div className="mb-1 text-xs font-extrabold uppercase tracking-widest text-[#f0c46c]">
                  {isWinner ? '👑 WINNER' : 'LOWER'}
                </div>
                <div className="font-display text-3xl font-extrabold text-white">{opt.title}</div>
                <div className="my-4 font-mono-num text-5xl font-black text-[#f0c46c]">
                  {displayVal}
                </div>
                <div className="mt-2 flex flex-wrap justify-center gap-2">
                  {pickers.map((p) => (
                    <span
                      key={p.playerId}
                      className="flex items-center gap-1.5 rounded-full border bg-black/40 px-3 py-1 text-xs font-bold"
                      style={{ borderColor: p.color }}
                    >
                      <span>{p.avatar}</span>
                      <span>{p.name}</span>
                      {p.pointsEarned + p.bonusPoints > 0 && (
                        <span className="text-emerald-300">+{p.pointsEarned + p.bonusPoints}</span>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Round 2: Guess the Price Reveal */}
      {rev.roundType === 'guess_price' && rev.guessPrice && (
        <div className="flex flex-col gap-5">
          <div className="text-center">
            <div className="text-sm font-bold uppercase tracking-[0.2em] text-[#f0c46c]">
              {rev.guessPrice.title}
            </div>
            <div className="font-mono-num text-6xl font-black gold-shimmer">
              {formatCurrency(rev.guessPrice.actualPrice, rev.guessPrice.currencySymbol)}
            </div>
          </div>

          <PriceScaleReveal
            actualPrice={rev.guessPrice.actualPrice}
            currencySymbol={rev.guessPrice.currencySymbol}
            results={rev.results}
          />

          <CompactResultStrip results={rev.results} />
        </div>
      )}

      {/* Round 3: GeoGuessr Map Reveal */}
      {rev.roundType === 'geoguessr' && rev.geoguessr && (
        <div className="grid grid-cols-12 gap-5">
          <div className="col-span-8 h-[430px]">
            <GeoMapReveal
              targetLat={rev.geoguessr.lat}
              targetLng={rev.geoguessr.lng}
              targetTitle={rev.geoguessr.title}
              targetCountry={rev.geoguessr.country}
              results={rev.results}
            />
          </div>
          <div className="glass-panel col-span-4 flex flex-col justify-between rounded-3xl p-5">
            <div>
              <div className="text-xs font-bold uppercase tracking-widest text-[#f0c46c]">
                Actual Location
              </div>
              <div className="font-display text-3xl font-extrabold text-white">
                {rev.geoguessr.title}
              </div>
              <div className="mb-4 text-base font-semibold text-emerald-300">
                {rev.geoguessr.country}
              </div>

              <div className="space-y-2">
                {rev.results.map((r, idx) => (
                  <div
                    key={r.playerId}
                    className="flex items-center justify-between rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono-num text-xs text-white/45">#{idx + 1}</span>
                      <span>{r.avatar}</span>
                      <span className="truncate font-bold">{r.name}</span>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-mono-num text-xs text-white/70">
                        {r.distanceKm !== undefined ? `${r.distanceKm.toLocaleString()} km` : '—'}
                      </span>
                      <span className="font-mono-num font-extrabold text-[#f0c46c]">
                        +{r.pointsEarned + r.bonusPoints}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Round 4: Call Out the Room Consensus Chart */}
      {rev.roundType === 'callout' && rev.callout && (
        <div className="glass-panel mx-auto w-full max-w-5xl rounded-3xl p-7">
          {q?.type === 'callout' && (
            <h3 className="font-display mb-6 text-center text-3xl font-extrabold text-white">
              {q.prompt}
            </h3>
          )}

          <div className="space-y-4">
            {rev.callout.tallies.map((tally) => {
              const target = state.players.find((p) => p.id === tally.playerId);
              if (!target) return null;
              const isWinner = rev.callout!.winnerIds.includes(tally.playerId);
              const maxVotes = Math.max(...rev.callout!.tallies.map((x) => x.votes), 1);
              const barPct = Math.max(18, (tally.votes / maxVotes) * 100);

              return (
                <div key={tally.playerId} className="space-y-1.5">
                  <div className="flex items-center justify-between text-base font-bold">
                    <div className="flex items-center gap-2.5">
                      <span className="text-2xl">{target.avatar}</span>
                      <span className="text-xl text-white">{target.name}</span>
                      {isWinner && (
                        <span className="rounded-full bg-[#f0c46c] px-2.5 py-0.5 text-xs font-black text-[#06110e]">
                          ROOM PICK
                        </span>
                      )}
                    </div>
                    <span className="font-mono-num text-lg text-[#f0c46c]">
                      {tally.votes} {tally.votes === 1 ? 'vote' : 'votes'}
                    </span>
                  </div>

                  <div className="relative h-12 w-full overflow-hidden rounded-2xl bg-black/35">
                    <div
                      className={`flex h-full items-center gap-2 rounded-2xl px-4 transition-all duration-700 ${
                        isWinner
                          ? 'bg-gradient-to-r from-[#d99b38] to-[#f5d27e] text-[#06110e]'
                          : 'bg-white/15 text-white'
                      }`}
                      style={{ width: `${barPct}%` }}
                    >
                      <span className="text-xs font-bold uppercase opacity-75">Voted by:</span>
                      <div className="flex items-center gap-1.5">
                        {tally.voterIds.map((vid) => {
                          const v = state.players.find((p) => p.id === vid);
                          return v ? (
                            <span
                              key={vid}
                              className="rounded-full bg-black/20 px-2 py-0.5 text-xs font-bold whitespace-nowrap"
                            >
                              {v.avatar} {v.name}
                            </span>
                          ) : null;
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Optional Round: Timeline Slider Reveal */}
      {rev.roundType === 'timeline' && rev.timeline && (
        <div className="flex flex-col gap-5">
          <div className="text-center">
            <div className="text-sm font-bold uppercase tracking-[0.2em] text-[#f0c46c]">
              {rev.timeline.title}
            </div>
            <div className="font-mono-num text-7xl font-black gold-shimmer">
              {rev.timeline.actualYear}
            </div>
          </div>
          <CompactResultStrip results={rev.results} />
        </div>
      )}

      {/* Round 5: Bet on the Room Reveal */}
      {rev.roundType === 'bet_room' && rev.betRoom && (
        <div className="flex flex-col gap-5">
          <div className="text-center">
            <div className="text-xs font-extrabold uppercase tracking-[0.25em] text-[#f0c46c]">
              Official Answer
            </div>
            <div className="font-mono-num text-6xl font-black gold-shimmer">
              {rev.betRoom.displayActual}
            </div>
          </div>

          <div
            className="grid gap-3"
            style={{
              gridTemplateColumns: `repeat(${Math.min(rev.betRoom.slots.length, 8)}, minmax(0, 1fr))`,
            }}
          >
            {rev.betRoom.slots.map((slot) => {
              const isWin = slot.slotId === rev.betRoom!.winningSlotId;
              const authors = slot.authorIds
                .map((id) => state.players.find((p) => p.id === id))
                .filter(Boolean);
              return (
                <div
                  key={slot.slotId}
                  className={`flex flex-col items-center rounded-2xl border-2 p-3.5 text-center transition ${
                    isWin
                      ? 'scale-105 border-[#f0c46c] bg-gradient-to-b from-[#f0c46c]/30 to-emerald-950/80 shadow-[0_0_32px_rgba(240,196,108,0.45)]'
                      : 'border-white/10 bg-black/30 opacity-60'
                  }`}
                >
                  <div
                    className={`mb-1.5 rounded-full px-2.5 py-0.5 font-mono-num text-xs font-black ${
                      isWin ? 'bg-[#f0c46c] text-[#06110e]' : 'bg-white/10 text-white/70'
                    }`}
                  >
                    {isWin ? `🏆 WINS ${slot.odds}:1` : `${slot.odds}:1`}
                  </div>
                  <div className="font-mono-num text-lg font-extrabold text-white">
                    {slot.isLowerThanAll ? 'LOWER THAN ALL' : slot.label}
                  </div>
                  {authors.length > 0 && (
                    <div className="mt-2 flex flex-wrap justify-center gap-1 text-xs font-semibold text-[#f0c46c]">
                      {authors.map((a) => (
                        <span key={a!.id}>
                          {a!.avatar} {a!.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <CompactResultStrip results={rev.results} />
        </div>
      )}

      {/* Fun Fact Footer */}
      {rev.funFact && (
        <div className="mx-auto max-w-4xl rounded-2xl border border-[#f0c46c]/20 bg-[#0b231b]/80 px-6 py-3 text-center text-base text-white/85">
          <span className="mr-2 font-bold text-[#f0c46c]">✨ Did You Know?</span>
          {rev.funFact}
        </div>
      )}
    </div>
  );
}

function CompactResultStrip({ results }: { results: ServerStateSnapshot['revealData'] extends infer R ? R extends { results: infer P } ? P : never : never }) {
  return (
    <div className="grid grid-cols-4 gap-3">
      {results.map((r) => {
        const net = r.pointsEarned + r.bonusPoints;
        return (
          <div
            key={r.playerId}
            className="glass-panel flex items-center justify-between rounded-2xl px-4 py-3"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-bold text-white">
                <span>{r.avatar}</span>
                <span className="truncate">{r.name}</span>
                {r.badge && (
                  <span className="rounded bg-[#f0c46c]/20 px-1.5 py-0.5 text-[10px] font-extrabold text-[#f0c46c]">
                    {r.badge}
                  </span>
                )}
              </div>
              <div className="truncate text-xs text-white/60">{r.detailText}</div>
            </div>
            <div
              className={`ml-2 font-mono-num text-lg font-black ${
                net > 0 ? 'text-emerald-300' : net < 0 ? 'text-rose-400' : 'text-white/40'
              }`}
            >
              {net > 0 ? `+${net}` : net}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* =========================== LEADERBOARD =========================== */

function LeaderboardView({
  state,
  t,
}: {
  state: ServerStateSnapshot;
  t: (k: string, f?: string) => string;
}) {
  const maxScore = Math.max(...state.players.map((p) => p.score), 1);

  return (
    <div className="mx-auto w-full max-w-4xl animate-pop-in">
      <div className="mb-6 text-center">
        <div className="mb-1 text-xs font-extrabold uppercase tracking-[0.25em] text-[#f0c46c]">
          After Round {state.roundIndex + 1} of {state.totalRounds}
        </div>
        <h2 className="font-display text-5xl font-extrabold text-white">
          {t('leaderboard.title', 'Championship Standings')}
        </h2>
      </div>

      <div className="space-y-3">
        {state.players.map((p, idx) => {
          const rankDelta = p.previousRank - p.rank;
          const barWidth = Math.max(8, (p.score / maxScore) * 100);
          return (
            <div
              key={p.id}
              className={`glass-panel relative overflow-hidden rounded-2xl p-4 transition-all ${
                idx === 0 ? 'border-[#f0c46c]/70 gold-glow' : ''
              }`}
            >
              <div
                className="pointer-events-none absolute inset-y-0 left-0 opacity-20 transition-all duration-700"
                style={{ width: `${barWidth}%`, backgroundColor: p.color }}
              />
              <div className="relative z-10 flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div
                    className={`flex h-11 w-11 items-center justify-center rounded-xl font-mono-num text-xl font-black ${
                      idx === 0
                        ? 'bg-gradient-to-br from-[#fff0c2] to-[#d99b38] text-[#06110e]'
                        : idx === 1
                        ? 'bg-slate-300 text-[#06110e]'
                        : idx === 2
                        ? 'bg-amber-700 text-white'
                        : 'bg-white/10 text-white/75'
                    }`}
                  >
                    {idx === 0 ? '👑' : `#${p.rank}`}
                  </div>
                  <div className="text-3xl">{p.avatar}</div>
                  <div>
                    <div className="flex items-center gap-2 text-2xl font-extrabold text-white">
                      <span>{p.name}</span>
                      {p.streak >= 2 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-orange-500/20 px-2.5 py-0.5 text-xs font-bold text-orange-300">
                          <Flame className="h-3.5 w-3.5" /> {p.streak}x
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-5">
                  {rankDelta !== 0 && (
                    <span
                      className={`rounded-full px-2.5 py-1 font-mono-num text-xs font-extrabold ${
                        rankDelta > 0
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {rankDelta > 0 ? `▲ +${rankDelta}` : `▼ ${rankDelta}`}
                    </span>
                  )}
                  <div className="font-mono-num text-3xl font-black text-[#f0c46c]">
                    {p.score.toLocaleString('en-US')}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* =========================== GRAND FINALE PODIUM & AWARDS =========================== */

function PodiumView({
  state,
  t,
  send,
}: {
  state: ServerStateSnapshot;
  t: (k: string, f?: string) => string;
  send: (msg: ClientMessage) => void;
}) {
  const top3 = useMemo(() => state.players.slice(0, 3), [state.players]);
  const [first, second, third] = top3;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-7 animate-pop-in">
      <div className="text-center">
        <div className="mb-1 inline-flex items-center gap-2 rounded-full border border-[#f0c46c]/50 bg-[#f0c46c]/15 px-5 py-1 text-xs font-extrabold uppercase tracking-[0.25em] text-[#f0c46c]">
          <Crown className="h-4 w-4" />
          Official Champion Crowned
        </div>
        <h2 className="font-display text-6xl font-extrabold gold-shimmer">
          {first ? `${first.name} Wins!` : t('podium.title', 'Christmas Champion')}
        </h2>
      </div>

      {/* 3-Tier Olympic Podium */}
      <div className="flex w-full max-w-3xl items-end justify-center gap-5 pt-4">
        {/* 2nd Place */}
        {second && (
          <div className="flex w-1/3 flex-col items-center">
            <div className="mb-2 text-5xl">{second.avatar}</div>
            <div className="text-xl font-extrabold text-white">{second.name}</div>
            <div className="mb-3 font-mono-num text-lg font-bold text-slate-300">
              {second.score.toLocaleString('en-US')} pts
            </div>
            <div className="flex h-32 w-full flex-col items-center justify-center rounded-t-3xl border-t-4 border-slate-300 bg-gradient-to-b from-slate-300/25 to-slate-800/40">
              <span className="font-display text-4xl font-black text-slate-200">2nd</span>
            </div>
          </div>
        )}

        {/* 1st Place */}
        {first && (
          <div className="flex w-1/3 flex-col items-center">
            <div className="mb-1 text-4xl animate-float">👑</div>
            <div className="mb-2 text-6xl">{first.avatar}</div>
            <div className="text-2xl font-black text-[#fff0c2]">{first.name}</div>
            <div className="mb-3 font-mono-num text-xl font-black text-[#f0c46c]">
              {first.score.toLocaleString('en-US')} pts
            </div>
            <div className="gold-glow flex h-44 w-full flex-col items-center justify-center rounded-t-3xl border-t-4 border-[#f0c46c] bg-gradient-to-b from-[#f0c46c]/35 to-[#6e4e13]/40">
              <span className="font-display text-5xl font-black text-[#fff0c2]">1st</span>
            </div>
          </div>
        )}

        {/* 3rd Place */}
        {third && (
          <div className="flex w-1/3 flex-col items-center">
            <div className="mb-2 text-5xl">{third.avatar}</div>
            <div className="text-xl font-extrabold text-white">{third.name}</div>
            <div className="mb-3 font-mono-num text-lg font-bold text-amber-300">
              {third.score.toLocaleString('en-US')} pts
            </div>
            <div className="flex h-24 w-full flex-col items-center justify-center rounded-t-3xl border-t-4 border-amber-600 bg-gradient-to-b from-amber-600/25 to-amber-950/40">
              <span className="font-display text-4xl font-black text-amber-300">3rd</span>
            </div>
          </div>
        )}
      </div>

      {/* Data-Driven Championship Awards */}
      {state.awards.length > 0 && (
        <div className="w-full">
          <div className="mb-3 flex items-center justify-center gap-2 text-xs font-extrabold uppercase tracking-[0.25em] text-[#f0c46c]">
            <Award className="h-4 w-4" />
            {t('podium.awards_title', 'Championship Awards')}
          </div>
          <div className="grid grid-cols-4 gap-4">
            {state.awards.map((aw) => (
              <div
                key={aw.id}
                className="glass-panel flex flex-col items-center rounded-2xl p-4 text-center"
              >
                <div className="mb-1 text-3xl">{aw.icon}</div>
                <div className="font-display text-lg font-extrabold text-[#f0c46c]">{aw.title}</div>
                <div className="mb-2 text-xs text-white/55">{aw.subtitle}</div>
                <div className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-sm font-bold text-white">
                  <span>{aw.playerAvatar}</span>
                  <span>{aw.playerName}</span>
                </div>
                <div className="mt-1.5 font-mono-num text-xs font-bold text-emerald-300">
                  {aw.statValue}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <button
        onClick={() => send({ type: 'host_restart_game' })}
        className="gold-glow mt-2 flex items-center gap-2 rounded-2xl bg-gradient-to-r from-[#f5d27e] to-[#d99b38] px-8 py-3.5 text-lg font-extrabold text-[#06110e] transition hover:brightness-110"
      >
        <RotateCcw className="h-5 w-5" />
        {t('controls.play_again', 'Play Again')}
      </button>
    </div>
  );
}
