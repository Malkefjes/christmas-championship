import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Crown,
  FastForward,
  Lock,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type {
  BetBoardState,
  ClientMessage,
  ClientQuestion,
  PublicPlayer,
  ServerStateSnapshot,
} from '../../shared/types';
import type { PlayerIdentity } from '../hooks/useGameSocket';
import { formatCurrency } from '../../shared/scoring';
import { useCountdown } from '../hooks/useGameSocket';
import { GeoPinController } from './GeoPinController';

const AVATARS = ['🦌', '🎅', '⛄', '🦊', '🦉', '🐧', '🐻‍❄️', '🦁', '🎄', '⭐', '🍾', '👑'];
const COLORS = [
  '#f0c46c',
  '#34d399',
  '#fb7185',
  '#60a5fa',
  '#c084fc',
  '#fb923c',
  '#2dd4bf',
  '#facc15',
];

interface PlayerControllerProps {
  state: ServerStateSnapshot;
  connected: boolean;
  identity: PlayerIdentity | null;
  hostAuthError: string | null;
  send: (msg: ClientMessage) => void;
  joinAsPlayer: (name: string, avatar: string, color: string) => void;
}

export function PlayerController({
  state,
  connected,
  identity,
  hostAuthError,
  send,
  joinAsPlayer,
}: PlayerControllerProps) {
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState(AVATARS[0]);
  const [color, setColor] = useState(COLORS[0]);
  const [showHostModal, setShowHostModal] = useState(false);
  const [pinInput, setPinInput] = useState('');

  const { secondsLeft, progress } = useCountdown(state.timerEndsAt, state.timerDurationMs);

  const me = useMemo<PublicPlayer | null>(() => {
    if (!identity) return null;
    return state.players.find((p) => p.id === identity.playerId) ?? null;
  }, [identity, state.players]);

  const isHost = Boolean(identity?.isHost || me?.isHost);

  useEffect(() => {
    if (isHost && showHostModal) {
      setShowHostModal(false);
      setPinInput('');
    }
  }, [isHost, showHostModal]);

  // If not yet joined -> Registration screen
  if (!identity || !me) {
    return (
      <div className="flex min-h-screen flex-col justify-between bg-[#06110e] px-5 py-7 text-[#f7f4ec]">
        <div className="mx-auto w-full max-w-md space-y-6 animate-pop-in">
          <div className="text-center">
            <div className="mb-2 text-4xl">🎄</div>
            <h1 className="font-display text-3xl font-extrabold gold-shimmer">
              The Christmas Championship
            </h1>
            <p className="mt-1 text-xs font-semibold uppercase tracking-widest text-[#f0c46c]/70">
              {connected ? 'Connected to Living Room TV' : 'Connecting…'}
            </p>
          </div>

          <div className="glass-panel space-y-5 rounded-3xl p-5">
            <div>
              <label className="mb-2 block text-xs font-bold uppercase tracking-widest text-[#f0c46c]">
                Your Name
              </label>
              <input
                type="text"
                maxLength={18}
                placeholder="e.g. Erik, Dad, Sarah..."
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && name.trim()) {
                    joinAsPlayer(name.trim(), avatar, color);
                  }
                }}
                className="w-full rounded-2xl border border-[#f0c46c]/35 bg-black/40 px-4 py-3.5 text-lg font-bold text-white placeholder-white/30 outline-none focus:border-[#f0c46c]"
              />
            </div>

            <div>
              <label className="mb-2 block text-xs font-bold uppercase tracking-widest text-[#f0c46c]">
                Pick Avatar
              </label>
              <div className="grid grid-cols-6 gap-2">
                {AVATARS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setAvatar(em)}
                    className={`flex h-12 items-center justify-center rounded-xl border text-2xl transition active:scale-90 ${
                      avatar === em
                        ? 'border-[#f0c46c] bg-[#f0c46c]/25 scale-105'
                        : 'border-white/10 bg-black/30'
                    }`}
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-2 block text-xs font-bold uppercase tracking-widest text-[#f0c46c]">
                Badge Color
              </label>
              <div className="flex items-center justify-between gap-2">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`h-9 w-9 rounded-full border-2 transition ${
                      color === c ? 'scale-115 border-white shadow-lg' : 'border-transparent opacity-70'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            <button
              disabled={!connected || !name.trim()}
              onClick={() => joinAsPlayer(name.trim(), avatar, color)}
              className="gold-glow w-full rounded-2xl bg-gradient-to-r from-[#f5d27e] to-[#d99b38] py-4 text-lg font-extrabold text-[#06110e] transition active:scale-95 disabled:opacity-40"
            >
              Join the Stage
            </button>
          </div>
        </div>
      </div>
    );
  }

  const myReveal = state.revealData?.results.find((r) => r.playerId === me.id) ?? null;

  return (
    <div className="flex min-h-screen flex-col bg-[#06110e] text-[#f7f4ec]">
      {/* Compact Top Player Bar */}
      <header className="flex items-center justify-between border-b border-[#f0c46c]/20 bg-[#05100d]/90 px-4 py-3 backdrop-blur">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xl"
            style={{ backgroundColor: `${me.color}25`, border: `1px solid ${me.color}` }}
          >
            {me.avatar}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 truncate text-base font-extrabold text-white">
              <span className="truncate">{me.name}</span>
              {isHost && <Crown className="h-4 w-4 shrink-0 text-[#f0c46c]" />}
            </div>
            <div className="font-mono-num text-xs font-bold text-[#f0c46c]">
              #{me.rank} · {me.score.toLocaleString('en-US')} pts
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {(state.phase === 'question' || state.phase === 'betting') && state.timerEndsAt && (
            <div
              className={`rounded-xl border px-3 py-1 font-mono-num text-base font-black ${
                secondsLeft <= 5
                  ? 'border-rose-400 bg-rose-600/30 text-rose-100'
                  : 'border-[#f0c46c]/50 bg-[#0b231c] text-[#f0c46c]'
              }`}
            >
              {secondsLeft}s
            </div>
          )}

          {!isHost && (
            <button
              onClick={() => setShowHostModal(true)}
              className="rounded-xl border border-white/10 bg-white/5 p-2 text-white/50 hover:text-[#f0c46c]"
              title="Unlock Couch Host Remote"
            >
              <Crown className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* Progress strip */}
      {(state.phase === 'question' || state.phase === 'betting') && state.timerEndsAt && (
        <div className="h-1.5 w-full bg-white/5">
          <div
            className="h-full bg-gradient-to-r from-emerald-400 to-[#f0c46c] transition-[width] duration-100"
            style={{ width: `${progress * 100}%` }}
          />
        </div>
      )}

      {/* Main Controller Body */}
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col p-4">
        {state.phase === 'lobby' && (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
            <div className="text-6xl animate-float">{me.avatar}</div>
            <h2 className="font-display text-3xl font-extrabold text-white">You&apos;re on Stage!</h2>
            <p className="text-sm text-white/65">
              Watch the TV screen while the rest of the family joins. Your phone will transform into
              a custom controller for every round.
            </p>
            <div className="rounded-2xl border border-[#f0c46c]/25 bg-[#0b231c]/70 px-5 py-3 text-xs font-bold text-[#f0c46c]">
              {state.players.length} players in the lobby
            </div>
          </div>
        )}

        {state.phase === 'round_intro' && state.currentRoundType && (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center animate-pop-in">
            <div className="rounded-full border border-[#f0c46c]/40 bg-[#f0c46c]/15 px-4 py-1 text-xs font-extrabold uppercase tracking-widest text-[#f0c46c]">
              Round {state.roundIndex + 1} of {state.totalRounds}
            </div>
            <h2 className="font-display text-3xl font-extrabold text-white">
              {state.i18n[`round.${state.currentRoundType}.title`] ?? state.currentRoundType}
            </h2>
            <p className="text-sm text-white/75">
              {state.i18n[`round.${state.currentRoundType}.rule`] ?? ''}
            </p>
            <div className="mt-2 text-xs font-semibold uppercase tracking-widest text-white/45">
              Eyes on the TV…
            </div>
          </div>
        )}

        {state.phase === 'question' && state.currentQuestion && (
          me.hasSubmitted ? (
            <LockedInScreen />
          ) : (
            <ActiveQuestionController
              key={state.currentQuestion.id}
              question={state.currentQuestion}
              players={state.players}
              me={me}
              onSubmit={(payload) => send({ type: 'submit_answer', payload })}
            />
          )
        )}

        {state.phase === 'betting' && state.betBoard && (
          me.hasSubmitted ? (
            <LockedInScreen subtitle="Bets locked in! Watch the TV reveal..." />
          ) : (
            <BettingController
              key={`${state.currentQuestion?.id ?? 'bet'}_board`}
              board={state.betBoard}
              playerScore={me.score}
              onSubmit={(bets) => send({ type: 'submit_bets', bets })}
            />
          )
        )}

        {state.phase === 'reveal' && (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center animate-pop-in">
            {myReveal ? (
              <>
                {myReveal.badge && (
                  <span className="rounded-full bg-[#f0c46c] px-4 py-1 text-xs font-black uppercase tracking-widest text-[#06110e]">
                    ✨ {myReveal.badge}
                  </span>
                )}
                <div
                  className={`font-mono-num text-5xl font-black ${
                    myReveal.pointsEarned + myReveal.bonusPoints > 0
                      ? 'text-emerald-300'
                      : myReveal.pointsEarned + myReveal.bonusPoints < 0
                      ? 'text-rose-400'
                      : 'text-white/50'
                  }`}
                >
                  {myReveal.pointsEarned + myReveal.bonusPoints > 0 ? '+' : ''}
                  {myReveal.pointsEarned + myReveal.bonusPoints} pts
                </div>
                <div className="text-base font-bold text-white">{myReveal.detailText}</div>
                <div className="glass-panel mt-2 w-full rounded-2xl p-4">
                  <div className="text-xs uppercase tracking-widest text-white/50">Your Standing</div>
                  <div className="mt-1 font-mono-num text-2xl font-black text-[#f0c46c]">
                    Rank #{me.rank} · {me.score.toLocaleString('en-US')} pts
                  </div>
                </div>
              </>
            ) : (
              <div className="text-lg font-bold text-white/75">Check the TV for the reveal!</div>
            )}
          </div>
        )}

        {state.phase === 'leaderboard' && (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center animate-pop-in">
            <Trophy className="h-12 w-12 text-[#f0c46c]" />
            <div className="text-xs font-extrabold uppercase tracking-widest text-[#f0c46c]">
              Current Standing
            </div>
            <div className="font-display text-5xl font-black text-white">#{me.rank}</div>
            <div className="font-mono-num text-2xl font-bold text-[#f0c46c]">
              {me.score.toLocaleString('en-US')} pts
            </div>
            <p className="text-sm text-white/60">Eyes on the TV for the next round!</p>
          </div>
        )}

        {state.phase === 'podium' && (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center animate-pop-in">
            <div className="text-6xl">{me.rank === 1 ? '👑' : me.avatar}</div>
            <h2 className="font-display text-4xl font-extrabold gold-shimmer">
              {me.rank === 1 ? 'YOU ARE CHAMPION!' : `Finished #${me.rank}!`}
            </h2>
            <div className="font-mono-num text-2xl font-black text-[#f0c46c]">
              {me.score.toLocaleString('en-US')} pts
            </div>
            <p className="text-sm text-white/65">Check the TV for the Championship Awards!</p>
          </div>
        )}
      </main>

      {/* Couch Host Remote Dock (only visible once authenticated with PIN) */}
      {isHost && (
        <div className="border-t border-[#f0c46c]/35 bg-[#081b15]/95 px-4 py-3 backdrop-blur">
          <div className="mx-auto flex max-w-md items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#f0c46c]">
              <Crown className="h-4 w-4" />
              Host Remote
            </div>
            <div className="flex items-center gap-2">
              {(state.phase === 'question' || state.phase === 'betting') && (
                <button
                  onClick={() => send({ type: 'host_skip_timer' })}
                  className="flex items-center gap-1 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-bold text-white active:scale-95"
                >
                  <FastForward className="h-3.5 w-3.5 text-[#f0c46c]" />
                  End Timer
                </button>
              )}
              {state.phase === 'lobby' ? (
                <button
                  onClick={() => send({ type: 'host_start_game' })}
                  className="flex items-center gap-1 rounded-xl bg-[#f0c46c] px-4 py-2 text-xs font-extrabold text-[#06110e] active:scale-95"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Start Show
                </button>
              ) : (
                <button
                  onClick={() => send({ type: 'host_next' })}
                  className="flex items-center gap-1 rounded-xl bg-[#f0c46c] px-4 py-2 text-xs font-extrabold text-[#06110e] active:scale-95"
                >
                  Next
                  <ChevronRight className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Host PIN Modal */}
      {showHostModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-5 backdrop-blur-sm">
          <div className="glass-panel w-full max-w-xs space-y-4 rounded-3xl p-6 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f0c46c]/15 text-[#f0c46c]">
              <Lock className="h-6 w-6" />
            </div>
            <h3 className="font-display text-xl font-bold text-white">Couch Host Remote</h3>
            <p className="text-xs text-white/65">
              Enter the 4-digit Host PIN to pace the show right from the couch.
            </p>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="PIN (default 2512)"
              className="w-full rounded-xl border border-[#f0c46c]/40 bg-black/40 px-4 py-3 text-center font-mono-num text-xl font-bold tracking-widest text-white outline-none"
            />
            {hostAuthError && <div className="text-xs font-bold text-rose-400">{hostAuthError}</div>}
            <div className="flex gap-2">
              <button
                onClick={() => setShowHostModal(false)}
                className="flex-1 rounded-xl bg-white/10 py-2.5 text-sm font-bold text-white/75"
              >
                Cancel
              </button>
              <button
                onClick={() => send({ type: 'authenticate_host', pin: pinInput })}
                className="flex-1 rounded-xl bg-[#f0c46c] py-2.5 text-sm font-extrabold text-[#06110e]"
              >
                Unlock
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function LockedInScreen({ subtitle = 'Waiting for the rest of the couch...' }: { subtitle?: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center animate-pop-in">
      <div className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-emerald-400/60 bg-emerald-500/20 text-emerald-300 shadow-[0_0_30px_rgba(16,185,129,0.3)]">
        <CheckCircle2 className="h-10 w-10" />
      </div>
      <h3 className="font-display text-3xl font-extrabold text-white">Locked In!</h3>
      <p className="text-sm text-white/65">{subtitle}</p>
    </div>
  );
}

/* =========================== MORPHING CONTROLLERS =========================== */

function ActiveQuestionController({
  question,
  players,
  me,
  onSubmit,
}: {
  question: ClientQuestion;
  players: PublicPlayer[];
  me: PublicPlayer;
  onSubmit: (payload: unknown) => void;
}) {
  // Guess Price state
  const [priceText, setPriceText] = useState('');
  // Timeline state
  const [yearVal, setYearVal] = useState(
    question.type === 'timeline'
      ? Math.round((question.minYear + question.maxYear) / 2)
      : 2000
  );
  // Callout selection
  const [selectedTarget, setSelectedTarget] = useState<string | null>(null);
  // Bet Room numeric guess
  const [betGuessText, setBetGuessText] = useState('');

  if (question.type === 'higher_lower') {
    return (
      <div className="flex flex-1 flex-col justify-center gap-4">
        <div className="text-center text-sm font-bold text-[#f0c46c]">{question.prompt}</div>
        <button
          onClick={() => onSubmit({ choice: 'left' })}
          className="glass-panel flex flex-1 flex-col items-center justify-center gap-1 rounded-3xl border-2 border-emerald-400/45 bg-emerald-950/35 p-6 text-center transition active:scale-95"
        >
          <span className="text-xs font-extrabold uppercase tracking-widest text-emerald-300">
            LEFT SIDE
          </span>
          <span className="font-display text-2xl font-extrabold text-white">
            {question.left.title}
          </span>
          <span className="text-xs text-white/65">{question.left.subtitle}</span>
        </button>

        <button
          onClick={() => onSubmit({ choice: 'right' })}
          className="glass-panel flex flex-1 flex-col items-center justify-center gap-1 rounded-3xl border-2 border-amber-400/45 bg-amber-950/30 p-6 text-center transition active:scale-95"
        >
          <span className="text-xs font-extrabold uppercase tracking-widest text-amber-300">
            RIGHT SIDE
          </span>
          <span className="font-display text-2xl font-extrabold text-white">
            {question.right.title}
          </span>
          <span className="text-xs text-white/65">{question.right.subtitle}</span>
        </button>
      </div>
    );
  }

  if (question.type === 'guess_price') {
    const numericPrice = Number(priceText.replace(/[^0-9]/g, '')) || 0;
    const adjust = (delta: number) => {
      const next = Math.max(0, numericPrice + delta);
      setPriceText(next > 0 ? String(next) : '');
    };
    const scale = (mult: number) => {
      if (numericPrice <= 0) return;
      setPriceText(String(Math.round(numericPrice * mult)));
    };

    return (
      <div className="flex flex-1 flex-col justify-between gap-4">
        <div className="text-center">
          <div className="text-xs font-bold uppercase tracking-widest text-[#f0c46c]">
            {question.category}
          </div>
          <div className="font-display text-xl font-extrabold text-white">{question.title}</div>
        </div>

        <div className="glass-panel space-y-4 rounded-3xl p-5">
          <div className="rounded-2xl border border-[#f0c46c]/40 bg-black/50 p-4 text-center">
            <div className="text-[11px] font-bold uppercase tracking-widest text-white/45">
              Your Price Estimate
            </div>
            <div className="mt-1 font-mono-num text-3xl font-black text-[#f0c46c]">
              {numericPrice > 0
                ? formatCurrency(numericPrice, question.currencySymbol)
                : `${question.currencySymbol}0`}
            </div>
          </div>

          <input
            type="number"
            inputMode="numeric"
            placeholder="Type exact amount..."
            value={priceText}
            onChange={(e) => setPriceText(e.target.value)}
            className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3 text-center font-mono-num text-xl font-bold text-white outline-none focus:border-[#f0c46c]"
          />

          <div className="grid grid-cols-4 gap-2">
            {[
              { label: '+1k', fn: () => adjust(1000) },
              { label: '+10k', fn: () => adjust(10000) },
              { label: '+100k', fn: () => adjust(100000) },
              { label: '+1M', fn: () => adjust(1000000) },
            ].map((b) => (
              <button
                key={b.label}
                type="button"
                onClick={b.fn}
                className="rounded-xl border border-[#f0c46c]/30 bg-[#f0c46c]/10 py-2.5 font-mono-num text-xs font-extrabold text-[#f0c46c] active:scale-95"
              >
                {b.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => scale(10)}
              className="rounded-xl bg-white/10 py-2 font-mono-num text-xs font-bold text-white/80 active:scale-95"
            >
              × 10
            </button>
            <button
              type="button"
              onClick={() => scale(0.1)}
              className="rounded-xl bg-white/10 py-2 font-mono-num text-xs font-bold text-white/80 active:scale-95"
            >
              ÷ 10
            </button>
            <button
              type="button"
              onClick={() => setPriceText('')}
              className="rounded-xl bg-rose-500/20 py-2 text-xs font-bold text-rose-200 active:scale-95"
            >
              Clear
            </button>
          </div>
        </div>

        <button
          disabled={numericPrice <= 0}
          onClick={() => onSubmit({ price: numericPrice })}
          className="gold-glow w-full rounded-2xl bg-gradient-to-r from-[#f5d27e] to-[#d99b38] py-4 text-lg font-extrabold text-[#06110e] transition active:scale-95 disabled:opacity-40"
        >
          LOCK IN ESTIMATE
        </button>
      </div>
    );
  }

  if (question.type === 'geoguessr') {
    return (
      <GeoPinController
        playerColor={me.color}
        playerAvatar={me.avatar}
        onLockIn={(lat, lng) => onSubmit({ lat, lng })}
      />
    );
  }

  if (question.type === 'callout') {
    return (
      <div className="flex flex-1 flex-col justify-between gap-4">
        <div className="text-center">
          <div className="text-xs font-bold uppercase tracking-widest text-[#f0c46c]">
            Match the Room&apos;s Majority
          </div>
          <div className="mt-1 font-display text-xl font-extrabold text-white">
            {question.prompt}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {players.map((p) => {
            const active = selectedTarget === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedTarget(p.id)}
                className={`flex items-center gap-2.5 rounded-2xl border-2 p-3.5 text-left transition active:scale-95 ${
                  active
                    ? 'border-[#f0c46c] bg-[#f0c46c]/20 shadow-lg'
                    : 'border-white/10 bg-white/5'
                }`}
              >
                <span className="text-2xl">{p.avatar}</span>
                <span className="truncate text-base font-extrabold text-white">{p.name}</span>
              </button>
            );
          })}
        </div>

        <button
          disabled={!selectedTarget}
          onClick={() => selectedTarget && onSubmit({ targetPlayerId: selectedTarget })}
          className="gold-glow w-full rounded-2xl bg-gradient-to-r from-[#f5d27e] to-[#d99b38] py-4 text-lg font-extrabold text-[#06110e] transition active:scale-95 disabled:opacity-40"
        >
          LOCK IN VOTE
        </button>
      </div>
    );
  }

  if (question.type === 'timeline') {
    const nudge = (d: number) =>
      setYearVal((y) => Math.max(question.minYear, Math.min(question.maxYear, y + d)));

    return (
      <div className="flex flex-1 flex-col justify-between gap-5">
        <div className="text-center">
          <div className="text-xs font-bold uppercase tracking-widest text-[#f0c46c]">
            What Year Did This Happen?
          </div>
          <div className="mt-1 font-display text-2xl font-extrabold text-white">
            {question.title}
          </div>
        </div>

        <div className="glass-panel space-y-6 rounded-3xl p-6 text-center">
          <div className="font-mono-num text-6xl font-black gold-shimmer">{yearVal}</div>

          <input
            type="range"
            min={question.minYear}
            max={question.maxYear}
            value={yearVal}
            onChange={(e) => setYearVal(Number(e.target.value))}
            className="gold-slider w-full"
          />

          <div className="flex justify-between font-mono-num text-xs text-white/50">
            <span>{question.minYear}</span>
            <span>{question.maxYear}</span>
          </div>

          <div className="grid grid-cols-4 gap-2">
            {[-5, -1, 1, 5].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => nudge(d)}
                className="rounded-xl border border-[#f0c46c]/30 bg-[#f0c46c]/10 py-2.5 font-mono-num text-sm font-extrabold text-[#f0c46c] active:scale-95"
              >
                {d > 0 ? `+${d}` : d}
              </button>
            ))}
          </div>
        </div>

        <button
          onClick={() => onSubmit({ year: yearVal })}
          className="gold-glow w-full rounded-2xl bg-gradient-to-r from-[#f5d27e] to-[#d99b38] py-4 text-lg font-extrabold text-[#06110e] active:scale-95"
        >
          LOCK IN {yearVal}
        </button>
      </div>
    );
  }

  // Bet on the Room — Phase 1 Numeric Estimate
  const numericBetVal = Number(betGuessText);
  const validBetVal = betGuessText.trim() !== '' && Number.isFinite(numericBetVal) && numericBetVal >= 0;

  return (
    <div className="flex flex-1 flex-col justify-between gap-4">
      <div className="text-center">
        <div className="text-xs font-bold uppercase tracking-widest text-[#f0c46c]">
          Step 1 · Enter Secret Estimate
        </div>
        <div className="mt-1 font-display text-xl font-extrabold text-white">
          {question.prompt}
        </div>
      </div>

      <div className="glass-panel space-y-4 rounded-3xl p-6 text-center">
        <input
          type="number"
          inputMode="decimal"
          placeholder={`Number of ${question.unit}...`}
          value={betGuessText}
          onChange={(e) => setBetGuessText(e.target.value)}
          className="w-full rounded-2xl border border-[#f0c46c]/45 bg-black/50 px-4 py-4 text-center font-mono-num text-3xl font-black text-[#f0c46c] placeholder-white/25 outline-none"
        />
        <div className="text-xs font-semibold text-white/60">
          Unit: <strong className="text-white">{question.unit}</strong> · Closest WITHOUT going over
          wins +300 Author Bonus!
        </div>
      </div>

      <button
        disabled={!validBetVal}
        onClick={() => validBetVal && onSubmit({ value: numericBetVal })}
        className="gold-glow w-full rounded-2xl bg-gradient-to-r from-[#f5d27e] to-[#d99b38] py-4 text-lg font-extrabold text-[#06110e] active:scale-95 disabled:opacity-40"
      >
        LOCK IN GUESS
      </button>
    </div>
  );
}

/* =========================== BETTING BOARD CONTROLLER (WITS & WAGERS) =========================== */

function BettingController({
  board,
  playerScore,
  onSubmit,
}: {
  board: BetBoardState;
  playerScore: number;
  onSubmit: (bets: Array<{ slotId: string; amount: number }>) => void;
}) {
  const [chip1Slot, setChip1Slot] = useState<string | null>(null);
  const [chip2Slot, setChip2Slot] = useState<string | null>(null);
  const maxExtra = board.isFinaleQuestion
    ? Math.min(board.maxExtraWager, Math.floor(playerScore * 0.5))
    : 0;
  const [extraRisk, setExtraRisk] = useState(0);

  const handleTapSlot = (slotId: string) => {
    if (!chip1Slot) {
      setChip1Slot(slotId);
    } else if (!chip2Slot) {
      setChip2Slot(slotId);
    } else if (chip2Slot === slotId) {
      setChip2Slot(null);
    } else if (chip1Slot === slotId) {
      setChip1Slot(chip2Slot);
      setChip2Slot(null);
    } else {
      // Replace chip 2
      setChip2Slot(slotId);
    }
  };

  const countChipsOn = (slotId: string) =>
    (chip1Slot === slotId ? 1 : 0) + (chip2Slot === slotId ? 1 : 0);

  const handleLock = () => {
    const bets: Array<{ slotId: string; amount: number }> = [];
    if (chip1Slot) {
      bets.push({ slotId: chip1Slot, amount: board.chipValues[0] + extraRisk });
    }
    if (chip2Slot) {
      bets.push({ slotId: chip2Slot, amount: board.chipValues[1] });
    }
    onSubmit(bets);
  };

  const chipsPlaced = (chip1Slot ? 1 : 0) + (chip2Slot ? 1 : 0);

  return (
    <div className="flex flex-1 flex-col justify-between gap-3">
      <div className="text-center">
        <div className="text-xs font-extrabold uppercase tracking-widest text-[#f0c46c]">
          🎰 Tap Guesses to Drop Your 2 Free Chips ({2 - chipsPlaced} left)
        </div>
        <div className="text-[11px] text-white/60">
          Highest guess WITHOUT going over wins! You can stack both chips on 1 slot.
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 overflow-y-auto py-1">
        {board.slots.map((slot) => {
          const chips = countChipsOn(slot.slotId);
          return (
            <button
              key={slot.slotId}
              type="button"
              onClick={() => handleTapSlot(slot.slotId)}
              className={`relative flex flex-col items-center justify-between rounded-2xl border-2 p-3 text-center transition active:scale-95 ${
                chips > 0
                  ? 'border-[#f0c46c] bg-[#f0c46c]/20 shadow-[0_0_20px_rgba(240,196,108,0.3)]'
                  : slot.isLowerThanAll
                  ? 'border-emerald-400/40 bg-emerald-950/40'
                  : 'border-white/15 bg-white/5'
              }`}
            >
              <span className="rounded-full bg-[#f0c46c] px-2.5 py-0.5 font-mono-num text-[11px] font-black text-[#06110e]">
                {slot.odds}:1
              </span>
              <span className="my-2 font-mono-num text-base font-extrabold text-white">
                {slot.isLowerThanAll ? 'LOWER THAN ALL' : slot.label}
              </span>
              <div className="flex h-6 items-center justify-center gap-1">
                {chips > 0 ? (
                  Array.from({ length: chips }).map((_, i) => (
                    <span
                      key={i}
                      className="rounded-full border border-[#06110e] bg-[#f0c46c] px-2 py-0.5 text-[10px] font-black text-[#06110e]"
                    >
                      🪙 {board.chipValues[i]}
                    </span>
                  ))
                ) : (
                  <span className="text-[10px] text-white/35">Tap to bet</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Grand Finale Optional High-Stakes Extra Risk */}
      {board.isFinaleQuestion && maxExtra >= 100 && (
        <div className="rounded-2xl border border-rose-400/40 bg-rose-950/35 p-3">
          <div className="mb-1 flex items-center justify-between text-xs font-extrabold">
            <span className="text-rose-200">🔥 FINALE BONUS WAGER (Your Own Pts)</span>
            <span className="font-mono-num text-[#f0c46c]">+{extraRisk} pts</span>
          </div>
          <input
            type="range"
            min={0}
            max={maxExtra}
            step={50}
            value={extraRisk}
            onChange={(e) => setExtraRisk(Number(e.target.value))}
            className="gold-slider w-full"
          />
          <div className="mt-1 flex justify-between text-[10px] text-white/55">
            <span>Safe (0)</span>
            <span>All-in 50% ({maxExtra})</span>
          </div>
        </div>
      )}

      <div className="flex gap-2">
        {chipsPlaced > 0 && (
          <button
            type="button"
            onClick={() => {
              setChip1Slot(null);
              setChip2Slot(null);
            }}
            className="rounded-2xl border border-white/15 bg-white/10 px-4 py-4 text-sm font-bold text-white/80"
          >
            Reset
          </button>
        )}
        <button
          disabled={chipsPlaced === 0}
          onClick={handleLock}
          className="gold-glow flex-1 rounded-2xl bg-gradient-to-r from-[#f5d27e] to-[#d99b38] py-4 text-lg font-extrabold text-[#06110e] active:scale-95 disabled:opacity-40"
        >
          LOCK IN BETS
        </button>
      </div>
    </div>
  );
}
