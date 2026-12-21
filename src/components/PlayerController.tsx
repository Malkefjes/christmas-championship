import {Stack} from './Stack';
import { useLayoutEffect } from 'react';
import {useLanguage} from '../language';
import {segment} from '../../shared/familyShow';
import { cast, Portrait } from './Cast';
import { Recall, MysteryStage, DoubleDown } from './Show';
import { useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  FastForward,
  Lock,
  Pause,
  Play,
  Settings,
} from 'lucide-react';
import type {
  PlayerRevealResult, RevealData,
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
  const {tr,locale}=useLanguage();
  const [guest,setGuest] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLORS[0]);
  const [showHostModal, setShowHostModal] = useState(false);
  const [pinInput, setPinInput] = useState('');

  const listening = state.currentQuestion?.type === 'song_blitz' && !state.currentQuestion.options.length;
  const { secondsLeft, progress } = useCountdown(
    state.timerEndsAt,
    state.timerDurationMs,
    state.pausedRemainingMs
  );

  const me = useMemo<PublicPlayer | null>(() => {
    if (!identity) return null;
    return state.players.find((p) => p.id === identity.playerId) ?? null;
  }, [identity, state.players]);

  const [loadedMap, setLoadedMap] = useState<number>();
  const mapPending = state.currentQuestion?.type === 'geoguessr' && loadedMap !== state.stepId;
  const participating = connected && me?.connected && !me.hasSubmitted &&
    state.phase === 'question' && !state.paused && state.stepId !== undefined;
  useLayoutEffect(() => {
    if (!participating) return;
    if (state.preparing) {
      if (mapPending) return;
      // Let the browser lay out the hidden controls before releasing the room.
      let frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => send({type:'question_ready', stepId:state.stepId}));
      });
      return () => cancelAnimationFrame(frame);
    }
    if (state.timerEndsAt && !listening && !mapPending) {
      send({type:'answer_shown',stepId:state.stepId});
    }
  }, [participating, state.preparing, state.stepId, state.timerEndsAt, listening, mapPending, send]);

  const isHost = Boolean(identity?.isHost || me?.isHost);

  useEffect(() => {
    if (isHost && showHostModal) {
      setShowHostModal(false);
      setPinInput('');
    }
  }, [isHost, showHostModal]);

  // If not yet joined -> Registration screen
  if (!identity || !me) {
    const takenName=state.players.some(p=>p.connected && !(p.simulated && state.phase==="lobby" && !state.stack) && p.name.toLowerCase()===name.trim().toLowerCase());
    return (
      <div className="winter-phone flex min-h-screen flex-col justify-center bg-[#06110e] px-5 py-7 text-[#f7f4ec]">
        <div className="mx-auto w-full max-w-md space-y-6 animate-pop-in">
          <div className="text-center">
            <h1 className="font-display text-3xl font-extrabold gold-shimmer">
              {tr("The Christmas Championship")}
            </h1>
            {!connected && (
              <p className="mt-1 text-xs font-semibold uppercase tracking-widest text-rose-300">
                {tr("Connecting…")}
              </p>
            )}
          </div>

          {!guest ? <div className="text-center">
            <h2 className="mb-5 text-xl font-bold">{tr("Who are you?")}</h2>
            <div className="grid grid-cols-2 gap-3">
              {cast.map(person=>{
                const taken=state.players.some(p=>p.connected && !(p.simulated && state.phase==="lobby" && !state.stack) && p.name.toLowerCase()===person.name.toLowerCase());
                return <button key={person.name} disabled={taken || !connected}
                  className="glass-panel flex flex-col items-center gap-1 rounded-3xl py-3 text-lg font-bold active:scale-95 disabled:opacity-40"
                  style={{borderBottomColor:person.color}}
                  onClick={()=>joinAsPlayer(person.name,person.name,person.color)}>
                  <Portrait name={person.name} size="min(13svh,29vw,130px)"/>
                  {person.name}{taken?tr(" · In"):''}
                </button>
              })}
            </div>
            <button className="mt-6 text-sm text-amber-100" onClick={()=>setGuest(true)}>{tr("Join as guest")}</button>
          </div> : <div className="glass-panel space-y-5 rounded-3xl p-6">
            <button className="text-amber-100" onClick={()=>setGuest(false)}>{tr("Back to players")}</button>
            <div>
              <label className="mb-2 block text-xs font-bold uppercase tracking-widest text-[#f0c46c]">
                {tr("Your Name")}
              </label>
              <input
                type="text"
                maxLength={18}
                placeholder={tr("Enter your name...")}
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && connected && name.trim() && !takenName) {
                    joinAsPlayer(name.trim(), name.trim().slice(0, 2).toUpperCase(), color);
                  }
                }}
                className="w-full rounded-2xl border border-[#f0c46c]/35 bg-black/40 px-4 py-3.5 text-lg font-bold text-white placeholder-white/30 outline-none focus:border-[#f0c46c]"
              />
            </div>

            <div>
              <label className="mb-2.5 block text-xs font-bold uppercase tracking-widest text-[#f0c46c]">
                {tr("Color")}
              </label>
              <div className="flex items-center justify-between gap-2">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`h-9 w-9 rounded-full border-2 transition ${
                      color === c ? 'scale-115 border-white shadow-lg' : 'border-transparent opacity-65'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            <button
              disabled={!connected || !name.trim() || takenName}
              onClick={() =>
                joinAsPlayer(name.trim(), name.trim().slice(0, 2).toUpperCase(), color)
              }
              className="gold-glow w-full rounded-2xl bg-gradient-to-r from-[#f5d27e] to-[#d99b38] py-4 text-lg font-extrabold text-[#06110e] transition active:scale-95 disabled:opacity-40"
            >
              {takenName ? tr("Name taken") : tr("Join")}
            </button>
          </div>}
        </div>
      </div>
    );
  }

  if(state.stack) return <Stack state={state} connected={connected} send={send} phone={me.id}/>;
  const team=state.priceTeams.find(t=>t.ids.includes(me.id));
  const secret = state.phase === 'countdown' || state.standingsHidden;
  const myReveal = state.revealData?.results.find((r) => r.playerId === me.id) ?? null;

  return (
    <div className="winter-phone flex min-h-screen flex-col bg-[#06110e] text-[#f7f4ec]">
      {!connected && <div role="status" className="fixed inset-0 z-50 grid place-items-center bg-[#06110e]/90 text-xl font-bold text-amber-200 backdrop-blur-sm">
        {tr("Reconnecting…")}
      </div>}
      {/* Compact Top Player Bar */}
      <header className="flex items-center justify-between border-b border-[#f0c46c]/20 bg-[#05100d]/90 px-4 py-3 backdrop-blur">
        <div className="min-w-0">
          <div className="flex items-center gap-2 truncate text-base font-extrabold text-white">
            <Portrait name={me.name} size="2.6em"/><span className="truncate">{me.name}</span>
            {isHost && (
              <span className="rounded bg-[#f0c46c]/20 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-[#f0c46c]">
                {tr("Host")}
              </span>
            )}
          </div>
          <div className="font-mono-num text-xs font-bold text-[#f0c46c]">
            {team && state.phase==='round_intro' ? tr('Everyone starts at zero') : secret ? tr("Final standings sealed") : '#' + me.rank + ' · ' + me.score.toLocaleString(locale) + tr(" pts")}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {(state.phase === 'question' || state.phase === 'betting') &&
            !listening && (state.timerEndsAt || state.pausedRemainingMs !== null) && (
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

          {!isHost && !state.joinUrl.includes('/play/') && (
            <button
              onClick={() => setShowHostModal(true)}
              className="rounded-xl border border-white/10 bg-white/5 p-2 text-white/45 hover:text-[#f0c46c]"
              title={tr("Host Remote")}
            >
              <Settings className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* Progress strip */}
      {(state.phase === 'question' || state.phase === 'betting') &&
        !listening && (state.timerEndsAt || state.pausedRemainingMs !== null) && (
        <div className="h-1.5 w-full bg-white/5">
          <div
            className="h-full bg-gradient-to-r from-emerald-400 to-[#f0c46c] transition-[width] duration-100"
            style={{ width: `${progress * 100}%` }}
          />
        </div>
      )}

      {/* Main Controller Body */}
      <main inert={!connected || state.paused} className="relative mx-auto flex w-full max-w-md flex-1 flex-col p-4">
        {state.paused && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#06110e]/90 backdrop-blur-sm">
            <div className="font-display text-4xl font-extrabold text-white">{tr("Paused")}</div>
          </div>
        )}
        {state.phase === 'lobby' && (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
            <Portrait name={me.name} size="min(68vw,40vh)"/>
            <h2 className="font-display text-3xl font-extrabold text-white">{me.name}</h2>
            <p className="text-sm text-white/50">{tr("Look up at the TV")}</p>
          </div>
        )}

        {state.phase === 'round_intro' && state.currentRoundType && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center animate-pop-in">
            <h2 className="font-display text-4xl font-extrabold text-white">
              {segment(state).title ?? state.i18n[`round.${state.currentRoundType}.title`] ?? state.currentRoundType}
            </h2>
            {team && <div className="team-phone-intro text-center">
              <div className="flex gap-2 justify-center my-4">{team.ids.map(id=><Portrait key={id} name={state.players.find(p=>p.id===id)!.name} size="28vw"/>)}</div>
              <strong className="text-2xl text-amber-200">{team.name}</strong>
              {team.ids.length>1 && <p className="mt-3">{tr("Shared answer")}</p>}
            </div>}
          </div>
        )}

        {state.phase === 'countdown' && <div className="my-auto text-center text-3xl font-bold text-amber-200">{tr("Eyes on the TV")}</div>}
        {state.phase === 'suspense' && <LockedInScreen subtitle={tr("Watch the TV")} />}
        {state.phase === 'question' && state.currentQuestion && (
          state.answersClosed && !me.hasSubmitted ? <div className="my-auto text-center text-2xl font-bold">{tr('Time is up')}</div> : me.hasSubmitted && !state.pricePartner ? (
            <LockedInScreen subtitle={team && state.priceDraft ? team.name+' · '+Number(state.priceDraft.value).toLocaleString(locale)+' kr':undefined}/>
          ) : (
            <div className="contents" inert={state.preparing} style={{visibility:state.preparing?'hidden':undefined}}>
            {state.preparing && <div className="absolute inset-0 visible flex items-center justify-center text-xl font-bold text-amber-200">{tr("Eyes on the TV")}</div>}
            <ActiveQuestionController
              onMapLoaded={() => setLoadedMap(state.stepId)}
              key={state.currentQuestion.id}
              teamName={team?.name}
              draft={state.priceDraft}
              partner={state.pricePartner}
              question={state.currentQuestion}
              players={state.players}
              me={me}
              onSubmit={(payload) => {
                if (!connected || state.preparing || state.paused || (state.timerEndsAt && Date.now() >= state.timerEndsAt)) return;
                send({type:'submit_answer', stepId:state.stepId, payload});
              }}
            />
            </div>
          )
        )}

        {state.phase === 'betting' && state.betBoard && (
          me.hasSubmitted ? (
            <LockedInScreen subtitle={tr("Bets locked in! Watch the TV reveal...")} />
          ) : (
            <BettingController
              key={`${state.currentQuestion?.id ?? 'bet'}_board`}
              board={state.betBoard}
              playerScore={me.score}
              onSubmit={(bets) => send({ type: 'submit_bets', bets })}
            />
          )
        )}

        {state.phase === 'reveal' && myReveal && state.revealData && (
          <Receipt result={myReveal} reveal={state.revealData} team={team?.name}/>
        )}

        {state.phase === 'leaderboard' && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center animate-pop-in">
            <Portrait name={me.name} size="22vh"/>
            <div className="text-xs font-extrabold uppercase tracking-widest text-[#f0c46c]">
              {tr("Standing")}
            </div>
            <div className="font-display text-6xl font-black text-white">#{me.rank}</div>
            <div className="font-mono-num text-2xl font-bold text-[#f0c46c]">
              {me.score.toLocaleString(locale)} {tr("pts")}
            </div>
          </div>
        )}

        {state.phase === 'podium' && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center animate-pop-in">
            {team && <strong className="text-xl">{team.name}</strong>}
            <h2 className="font-display text-4xl font-extrabold gold-shimmer">
              {me.rank === 1 ? tr(team ? "Team victory" : "Champion") : tr('Finished #')+me.rank}
            </h2>
            <div className="font-mono-num text-2xl font-black text-[#f0c46c]">
              {me.score.toLocaleString(locale)} {tr("pts")}
            </div>
          </div>
        )}
      </main>

      {/* Couch Host Remote Dock (only visible once authenticated with PIN) */}
      {isHost && (
        <div className="border-t border-[#f0c46c]/35 bg-[#081b15]/95 px-4 py-3 backdrop-blur">
          <div className="mx-auto flex max-w-md items-center justify-between gap-2">
            <div className="text-xs font-extrabold uppercase tracking-wider text-[#f0c46c]">
              {tr("Host Remote")}
            </div>
            <div className="flex items-center gap-2">
              {state.phase !== 'lobby' && state.phase !== 'podium' && (
                <button
                  onClick={() => send({ type: 'host_toggle_pause' })}
                  className={`flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-bold active:scale-95 ${
                    state.paused
                      ? 'border-[#f0c46c] bg-[#f0c46c] text-[#06110e]'
                      : 'border-white/15 bg-white/10 text-white'
                  }`}
                >
                  {state.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                  {state.paused ? tr("Resume") : 'Pause'}
                </button>
              )}
              {(state.phase === 'question' || state.phase === 'betting') && !state.paused && (
                <button
                  onClick={() => send({ type: 'host_skip_timer' })}
                  className="flex items-center gap-1 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-bold text-white active:scale-95"
                >
                  <FastForward className="h-3.5 w-3.5 text-[#f0c46c]" />
                  {state.currentQuestion?.type==='guess_price' ? tr('Show guesses') : state.currentQuestion?.type==='memory' && state.currentQuestion.studying ? tr("Ask question") : state.currentQuestion?.type==='mystery' && state.currentQuestion.clues.length<4 ? tr("Next clue") : tr("End Timer")}
                </button>
              )}
              {state.phase === 'lobby' ? (
                <button
                  onClick={() => send({ type: 'host_start_game' })}
                  className="rounded-xl bg-[#f0c46c] px-4 py-2 text-xs font-extrabold text-[#06110e] active:scale-95"
                >
                  START
                </button>
              ) : ['question','betting'].includes(state.phase) || state.paused ? null : (
                <button
                  onClick={() => send({ type: 'host_next' })}
                  className="flex items-center gap-1 rounded-xl bg-[#f0c46c] px-4 py-2 text-xs font-extrabold text-[#06110e] active:scale-95"
                >
                  {tr("Next")}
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
            <h3 className="font-display text-xl font-bold text-white">{tr("Couch Host Remote")}</h3>
            <p className="text-xs text-white/65">
              {tr("Enter the 4-digit Host PIN to pace the show right from the couch.")}
            </p>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder={tr("PIN (default 2512)")}
              className="w-full rounded-xl border border-[#f0c46c]/40 bg-black/40 px-4 py-3 text-center font-mono-num text-xl font-bold tracking-widest text-white outline-none"
            />
            {hostAuthError && <div className="text-xs font-bold text-rose-400">{tr(hostAuthError)}</div>}
            <div className="flex gap-2">
              <button
                onClick={() => setShowHostModal(false)}
                className="flex-1 rounded-xl bg-white/10 py-2.5 text-sm font-bold text-white/75"
              >
                {tr("Cancel")}
              </button>
              <button
                onClick={() => send({ type: 'authenticate_host', pin: pinInput })}
                className="flex-1 rounded-xl bg-[#f0c46c] py-2.5 text-sm font-extrabold text-[#06110e]"
              >
                {tr("Unlock")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function LockedInScreen({ subtitle }: { subtitle?: string }) {
  const {tr}=useLanguage();
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center animate-pop-in">
      <h3 className="font-display text-3xl font-extrabold text-emerald-300">{tr("Locked In")}</h3>
      <p className="text-sm text-white/55">{subtitle ?? tr("Waiting for the rest of the room…")}</p>
    </div>
  );
}

/* =========================== MORPHING CONTROLLERS =========================== */

function ActiveQuestionController({
  teamName, draft, partner, onMapLoaded,
  question,
  players,
  me,
  onSubmit,
}: {
  onMapLoaded: () => void;
  teamName?:string;
  draft?:ServerStateSnapshot['priceDraft'];
  partner?:ServerStateSnapshot['pricePartner'];
  question: ClientQuestion;
  players: PublicPlayer[];
  me: PublicPlayer;
  onSubmit: (payload: unknown) => void;
}) {
  const {tr,locale}=useLanguage();
  // Guess Price state
  const [priceText, updatePrice] = useState(draft?.value??'');
  const setPriceText=(value:string)=>{
    if(!/^\d{0,12}$/.test(value)) return;
    updatePrice(value);
    onSubmit({questionId:question.id,draft:value});
  };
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

  const [double,setDouble]=useState(false);
  if (question.type === 'memory') return question.studying
    ? <div className="my-auto text-center text-3xl font-bold text-amber-200">{tr("Eyes on the TV")}</div> : <Recall q={question} submit={onSubmit}/>;
  if (question.type === 'mystery') return <MysteryStage q={question} submit={onSubmit}/>;
  if (question.type === 'higher_lower') {
    return (
      <div className="flex flex-1 flex-col justify-center gap-4">
        <div className="text-center text-sm font-bold text-[#f0c46c]">{question.prompt}</div>
        {!me.doubleUsed && <DoubleDown active={double} toggle={()=>setDouble(!double)}/>}
        <button
          onClick={() => onSubmit({ double, choice: 'left' })}
          className="glass-panel flex flex-1 flex-col items-center justify-center gap-1 rounded-3xl border-2 border-emerald-400/45 bg-emerald-950/35 p-6 text-center transition active:scale-95"
        >
          <span className="text-xs font-extrabold uppercase tracking-widest text-emerald-300">
            {tr("LEFT SIDE")}
          </span>
          <span className="font-display text-2xl font-extrabold text-white">
            {question.left.title}
          </span>
          <span className="text-xs text-white/65">{question.left.subtitle}</span>
        </button>

        <button
          onClick={() => onSubmit({ double, choice: 'right' })}
          className="glass-panel flex flex-1 flex-col items-center justify-center gap-1 rounded-3xl border-2 border-amber-400/45 bg-amber-950/30 p-6 text-center transition active:scale-95"
        >
          <span className="text-xs font-extrabold uppercase tracking-widest text-amber-300">
            {tr("RIGHT SIDE")}
          </span>
          <span className="font-display text-2xl font-extrabold text-white">
            {question.right.title}
          </span>
          <span className="text-xs text-white/65">{question.right.subtitle}</span>
        </button>
      </div>
    );
  }

  if (question.type === 'song_blitz') {
    const letters = ['A', 'B', 'C', 'D'] as const;
    return (
      <div className="flex flex-1 flex-col justify-between gap-3.5">
        <div className="space-y-2.5">
          <div className="text-center text-sm font-bold text-[#f0c46c]">{question.prompt}</div>

          {question.options.map((opt, idx) => {
            return (
              <button
                key={idx}
                type="button"
                onClick={() => onSubmit({questionId:question.id,optionIndex:idx})}
                className="flex w-full items-center gap-3.5 rounded-2xl border-2 border-white/15 bg-white/5 px-4 py-4 text-left transition active:scale-95 active:bg-amber-200/20"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 font-mono-num text-base font-black text-[#f0c46c]">
                  {letters[idx]}
                </span>
                <span className="font-display text-base font-extrabold text-white">{opt}</span>
              </button>
            );
          })}
        </div>


      </div>
    );
  }

  if (question.type === 'guess_price') {
    const numericPrice = Number.isSafeInteger(Number(priceText)) ? Number(priceText) : 0;
    const signals={higher:'Go higher',lower:'Go lower',agree:'Agree',split:'Split bids'};
    const other=Number(partner?.draft?.value);
    const same=numericPrice>0 && numericPrice===other;
    const hint=same?'Full credit':'Half credit';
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
            {teamName ?? question.category}
          </div>
          <div className="mt-2 text-sm font-bold text-white/80">{question.locationOrBrand}</div>
          <div className="font-display text-xl font-extrabold text-white">{question.title}</div>
          <p className="mt-2 text-sm text-white/80">{question.description}</p>
        </div>

        {partner && <section className="glass-panel rounded-3xl p-3 text-center space-y-2">
          <div className="text-xs text-white/65">{tr('Only your partner sees this')}</div>
          <div className="flex items-center gap-2 text-left">
            <Portrait name={partner.name} size="2.6rem"/>
            <div className="flex-1">
              <div className="text-sm font-bold text-amber-200">{partner.name}{partner.locked?' · '+tr('Partner locked'):''}</div>
              <strong>{other>0?formatCurrency(other,question.currencySymbol,locale):tr('Partner thinking')}</strong>
            </div>
            {!me.hasSubmitted && other>0 && !same && <button className="rounded-xl bg-amber-200/15 text-amber-100 px-3 py-3 text-sm font-bold"
              onClick={()=>setPriceText(String(other))}>{tr('Copy bid')}</button>}
          </div>
          <div aria-live="polite" className="font-bold text-emerald-200">{partner.draft?.signal && partner.name+' · '+tr(signals[partner.draft.signal])}</div>
          {!me.hasSubmitted && !partner.locked && <div className="grid grid-cols-4 gap-1">
            {Object.entries(signals).map(([signal,label])=><button key={signal} aria-pressed={draft?.signal===signal}
              className="rounded-xl bg-white/10 py-2 text-xs font-semibold aria-pressed:bg-amber-200 aria-pressed:text-slate-950"
              onClick={()=>onSubmit({questionId:question.id,signal})}>{tr(label)}</button>)}
          </div>}
        </section>}
        <div className="glass-panel space-y-3 rounded-3xl p-4">
          <div className="rounded-2xl border border-[#f0c46c]/40 bg-black/50 p-3 text-center">
            <div className="text-[11px] font-bold uppercase tracking-widest text-white/45">
              {tr("Team answer")}
            </div>
            <div className="mt-1 font-mono-num text-3xl font-black text-[#f0c46c]">
              {numericPrice > 0
                ? formatCurrency(numericPrice, question.currencySymbol, locale)
                : formatCurrency(0, question.currencySymbol, locale)}
            </div>
          </div>

          {partner && other>0 && numericPrice>0 && <div className="text-center text-sm font-bold text-amber-100">{tr(hint)}</div>}
          {!me.hasSubmitted && <input
            type="text"
            inputMode="numeric"
            placeholder={tr("Guess in whole kroner")}
            value={priceText}
            onChange={(e) => setPriceText(e.target.value)}
            className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3 text-center font-mono-num text-xl font-bold text-white outline-none focus:border-[#f0c46c]"
          />}

          {!partner && <><div className="grid grid-cols-4 gap-2">
            {[
              ...[1, 10, 100, 1000].map(n=>({label:'+'+n,fn:()=>adjust(n)})),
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
              {tr("Clear")}
            </button>
          </div></>}
        </div>

        <button
          disabled={numericPrice <= 0 || me.hasSubmitted}
          onClick={() => onSubmit({ price: numericPrice,questionId:question.id })}
          className="gold-glow w-full rounded-2xl bg-gradient-to-r from-[#f5d27e] to-[#d99b38] py-4 text-lg font-extrabold text-[#06110e] transition active:scale-95 disabled:opacity-40"
        >
          {tr(me.hasSubmitted?"Partner locked":"Lock team answer")}
        </button>
      </div>
    );
  }

  if (question.type === 'geoguessr') {
    return (
      <GeoPinController
        onLoaded={onMapLoaded}
        playerColor={me.color}
        playerName={me.name}
        onLockIn={(lat, lng) => onSubmit({ lat, lng })}
      />
    );
  }

  if (question.type === 'callout') {
    return (
      <div className="flex flex-1 flex-col justify-between gap-4">
        <div className="text-center">
          <div className="text-xs font-bold uppercase tracking-widest text-[#f0c46c]">
            {tr("Match the Room's Majority")}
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
                className={`rounded-2xl border-2 px-4 py-4 text-center transition active:scale-95 ${
                  active
                    ? 'border-[#f0c46c] bg-[#f0c46c]/20 shadow-lg'
                    : 'border-white/10 bg-white/5'
                }`}
              >
                <span className="block truncate text-base font-extrabold text-white">{p.name}</span>
              </button>
            );
          })}
        </div>

        <button
          disabled={!selectedTarget}
          onClick={() => selectedTarget && onSubmit({ targetPlayerId: selectedTarget })}
          className="gold-glow w-full rounded-2xl bg-gradient-to-r from-[#f5d27e] to-[#d99b38] py-4 text-lg font-extrabold text-[#06110e] transition active:scale-95 disabled:opacity-40"
        >
          {tr("LOCK IN VOTE")}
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
            {tr("What Year Did This Happen?")}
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
          {tr("LOCK IN")} {yearVal}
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
          {tr("Step 1 · Enter Secret Estimate")}
        </div>
        <div className="mt-1 font-display text-xl font-extrabold text-white">
          {question.prompt}
        </div>
      </div>

      <div className="glass-panel space-y-4 rounded-3xl p-6 text-center">
        <input
          type="number"
          inputMode="decimal"
          placeholder={`${tr('Number of')} ${question.unit}...`}
          value={betGuessText}
          onChange={(e) => setBetGuessText(e.target.value)}
          className="w-full rounded-2xl border border-[#f0c46c]/45 bg-black/50 px-4 py-4 text-center font-mono-num text-3xl font-black text-[#f0c46c] placeholder-white/25 outline-none"
        />
        <div className="text-xs font-semibold text-white/60">
          {tr("Unit:")} <strong className="text-white">{question.unit}</strong> · {tr('Highest guess without going over wins.')}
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
  const {tr}=useLanguage();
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
          {tr("Place Your 2 Free Chips (")}{2 - chipsPlaced} {tr("left)")}
        </div>
        <div className="text-[11px] text-white/60">
          {tr("Highest guess without going over wins.")}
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
                {slot.isLowerThanAll ? tr("LOWER THAN ALL") : slot.label}
              </span>
              <div className="flex h-6 items-center justify-center gap-1">
                {chips > 0 ? (
                  Array.from({ length: chips }).map((_, i) => (
                    <span
                      key={i}
                      className="rounded-full border border-[#06110e] bg-[#f0c46c] px-2.5 py-0.5 font-mono-num text-[10px] font-black text-[#06110e]"
                    >
                      {board.chipValues[i]}
                    </span>
                  ))
                ) : (
                  <span className="text-[10px] text-white/35">{tr("Tap to bet")}</span>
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
            <span className="text-rose-200">{tr("FINALE BONUS WAGER")}</span>
            <span className="font-mono-num text-[#f0c46c]">+{extraRisk} {tr("pts")}</span>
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
            <span>{tr("Safe (0)")}</span>
            <span>{tr("All-in 50% (")}{maxExtra})</span>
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
            {tr("Reset")}
          </button>
        )}
        <button
          disabled={chipsPlaced === 0}
          onClick={handleLock}
          className="gold-glow flex-1 rounded-2xl bg-gradient-to-r from-[#f5d27e] to-[#d99b38] py-4 text-lg font-extrabold text-[#06110e] active:scale-95 disabled:opacity-40"
        >
          {tr("LOCK IN BETS")}
        </button>
      </div>
    </div>
  );
}


function Receipt({result:r,reveal,team}:{result:PlayerRevealResult;reveal:RevealData;team?:string}){
  const {tr,locale}=useLanguage();
  const price=reveal.guessPrice, geo=reveal.geoguessr, song=reveal.songBlitz;
  const closest=r.closestBonus??0;
  const extra=r.bonusPoints-closest;
  const net=r.pointsEarned+r.bonusPoints;
  const signed=(n:number)=>(n>0?'+':'')+n.toLocaleString(locale);
  const solution=price?formatCurrency(price.actualPrice,price.currencySymbol,locale)
    :geo?geo.title:song?.correctOption??reveal.solution;
  const rows:[string,number][]=[
    [price?'Price accuracy':geo?'Distance score':r.correct===false?'Incorrect answer':'Correct answer',r.pointsEarned]
  ];
  if(song && r.correct) rows.push(['Speed bonus',extra]);
  else if(extra) rows.push([price?(extra===(r.teamBid?.split?150:300)?'Within 2%':'Within 8%'):geo?'Precision bonus':'Bonus',extra]);
  if(closest) rows.push([geo?'Closest map pin drop':'Closest estimate',closest]);
  return <section className="my-auto flex flex-col items-center gap-3 text-center animate-pop-in">
    <Portrait name={r.name} size="min(32vw,17vh)"/>
    {team && <strong className="text-amber-200">{team}</strong>}
    <div className="text-sm text-white/65">{tr(price?'Your bid':geo?'Your pin':'Your answer')}</div>
    <strong className="text-xl">{r.detailText}</strong>
    {solution && (price||geo||!r.correct) && <div className="text-emerald-200">{tr('Correct answer')} · {solution}</div>}
    {price && r.teamBid && <div className="text-amber-100 font-semibold">
      {tr(r.teamBid.split?'Half credit':'Full credit')}
      {r.teamBid.split && <div>{r.teamBid.name} · {formatCurrency(r.teamBid.price,price.currencySymbol,locale)}</div>}
    </div>}
    <dl className="glass-panel w-full rounded-3xl p-5 text-base font-semibold">
      {rows.map(([label,n])=><div key={label} className="flex justify-between gap-2 py-1">
        <dt>{tr(label)}</dt><dd className="font-mono-num">{signed(n)}</dd>
      </div>)}
      <div className="mt-3 flex items-baseline justify-between border-t border-white/15 pt-3">
        <dt>{tr(team?'Team points':'Points')}</dt>
        <dd className={'font-mono-num text-4xl font-black '+(net>0?'text-emerald-300':'text-white')}>{signed(net)}</dd>
      </div>
    </dl>
  </section>
}
