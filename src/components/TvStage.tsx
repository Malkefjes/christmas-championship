import {Stack} from './Stack';
import {useLanguage} from '../language';
import {pricePairs, segment, travelKeys, archiveKeys} from '../../shared/familyShow';
import { cast, Portrait } from './Cast';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  FastForward,
  Pause,
  Play,
  RotateCcw,
  Settings,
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
import { GeoPinController } from './GeoPinController';
import { FamilyPhotos, Scene, Recall, MysteryStage, DoubleDown, Suspense } from './Show';
import { SnowCanvas } from './SnowCanvas';

const ALL_ROUNDS: Array<{ id: RoundType; short: string }> = [
  { id: 'song_blitz', short: 'Christmas Songs' },
  { id: 'higher_lower', short: 'Higher or Lower' },
  { id: 'geoguessr', short: 'Where in the World?' },
  { id: 'memory', short: 'Picture Perfect' },
  { id: 'mystery', short: 'The Final Countdown' },
  { id: 'guess_price', short: 'What’s the Price?' },
];

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;



interface TvStageProps {
  state: ServerStateSnapshot;
  connected: boolean;
  send: (msg: ClientMessage) => void;
}

export function TvStage({ state, connected, send }: TvStageProps) {
  const {tr,locale}=useLanguage();
  const part=segment(state);
  const [photos,setPhotos]=useState<Record<string,string>>({});
  const [slide,setSlide]=useState(0);
  const closingPhotos=[photos.christmas,photos.bestefar].filter(Boolean);
  const [closing,setClosing]=useState(false);
  function advanceGreeting(){
    if(slide+1<closingPhotos.length) setSlide(slide+1);
    else setClosing(false);
  }
  function loadPhotos(files:FileList|null){
    if(!files?.length) return;
    const next:Record<string,string>={};
    for(const file of Array.from(files)){
      const key=file.name.replace(/\.[^.]+$/,'').toLowerCase();
      if(['christmas','bestefar','homecoming',...archiveKeys,...travelKeys].includes(key) && !next[key]) next[key]=URL.createObjectURL(file);
    }
    if(!Object.keys(next).length && files.length===1 && files[0].type.startsWith("image/")) next.bestefar=URL.createObjectURL(files[0]);
    for(const url of Object.values(next)) {const image=new Image(); image.src=url}
    setPhotos(next);
  }
  useEffect(()=>()=>Object.values(photos).forEach(url=>URL.revokeObjectURL(url)),[photos]);
  useEffect(()=>{
    if(state.phase!=='lobby'||!connected) return;
    const patch={
      costumePhoto:Boolean(photos.costumes),
      roadTrip:travelKeys.every(key=>Boolean(photos[key])),
      familyArchives:archiveKeys.every(key=>Boolean(photos[key]))
    };
    if(patch.costumePhoto!==Boolean(state.config.costumePhoto) ||
      patch.roadTrip!==Boolean(state.config.roadTrip) || patch.familyArchives!==Boolean(state.config.familyArchives))
      send({type:'host_update_config',patch});
  },[photos,state.phase,connected,send]);
  useEffect(()=>{setClosing(false)},[state.phase]);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [previewId,newPreview]=useState(0);
  const [browse,setBrowse]=useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const lastSoundIdRef = useRef<number>(0);
  const lastTickSecRef = useRef<number>(-1);
  const songAudioRef = useRef<HTMLAudioElement | null>(null);
  const songFadeRafRef = useRef<number | null>(null);
  const songPreview=useRef(0);
  const activeSongUrlRef = useRef<string | null>(null);
  const listening = state.currentQuestion?.type === 'song_blitz' && !state.currentQuestion.options.length;
  const { secondsLeft, progress } = useCountdown(
    state.timerEndsAt,
    state.timerDurationMs,
    state.preparing ? state.timerDurationMs : state.pausedRemainingMs
  );

  const t = (key: string, fallback = key) => state.i18n[key] ?? fallback;

  // Private photos are browser-local and disappear on reload.
  const photoKey = state.phase==='question' && state.currentQuestion?.type==='memory' &&
    state.currentQuestion.id.startsWith('family-') && (state.currentQuestion.studying || state.currentQuestion.rapid)
    ? state.currentQuestion.id.slice(7) : '';
  const missingPhoto = Boolean(photoKey && !photos[photoKey] && !state.hostPractice && !state.tvSoloMode);
  useEffect(()=>{
    if(connected && missingPhoto && !state.paused) send({type:'host_pause'});
  },[connected,missingPhoto,state.paused,send]);

  // The TV keeps its loopback socket even when the laptop loses internet.
  useEffect(()=>{
    if (!state.isCloudHosted || state.paused || state.hostPractice || state.tvSoloMode || state.phase !== 'question') return;
    const pause = () => send({type:'host_pause'});
    window.addEventListener('offline', pause);
    return () => window.removeEventListener('offline', pause);
  },[state.isCloudHosted,state.paused,state.phase,state.hostPractice,state.tvSoloMode,send]);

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

  // Sync mute & pause state to SoundEngine
  useEffect(() => {
    soundEngine.setEnabled(state.config.soundEnabled);
  }, [state.config.soundEnabled]);

  useEffect(() => {
    soundEngine.setPaused(state.paused);
  }, [state.paused]);

  // Keep one continuous arrangement through the standings and the next intro.
  const interlude = ['lobby','round_intro','leaderboard'].includes(state.phase) ||
    (state.phase==='reveal' && state.currentRoundType!=='song_blitz');
  useEffect(() => {
    if (!interlude) return;
    soundEngine.startLobbyMusic();
    return () => soundEngine.stopLobbyMusic();
  }, [interlude]);

  useEffect(() => {
    if (!audioUnlocked || !state.config.soundEnabled || state.paused) return;
    if (state.phase==='suspense' || state.phase==='countdown' || state.phase==='podium')
      return soundEngine.thinkingMusic(state.phase);
    if (state.phase==='question' && state.currentRoundType && state.currentRoundType!=='song_blitz')
      return soundEngine.thinkingMusic(part.travel?'travel':state.currentRoundType,state.questionIndex);
  }, [audioUnlocked,state.config.soundEnabled,state.paused,state.phase,state.currentRoundType,state.questionIndex,part.travel]);

  // Play server sound cues
  useEffect(() => {
    if (!state.soundCue) return;
    if (state.soundCue.id !== lastSoundIdRef.current) {
      lastSoundIdRef.current = state.soundCue.id;
      // The ring bell is already part of each lobby announcement.
      if(state.phase!=='lobby'||state.soundCue.cue!=='join')soundEngine.playCue(state.soundCue.cue);
    }
  }, [state.soundCue,state.phase]);

  // Play real Christmas Songs audio clips on TV speakers with smooth fade-in / fade-out
  useEffect(() => {
    const cancelFade = () => {
      if (songFadeRafRef.current !== null) {
        cancelAnimationFrame(songFadeRafRef.current);
        songFadeRafRef.current = null;
      }
    };

    const fadeVolume = (
      audio: HTMLAudioElement,
      target: number,
      durationMs: number,
      onDone?: () => void
    ) => {
      cancelFade();
      const startVol = audio.volume;
      const startTime = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - startTime) / Math.max(durationMs, 1));
        const eased = t * t * (3 - 2 * t); // smoothstep
        audio.volume = Math.max(0, Math.min(1, startVol + (target - startVol) * eased));
        if (t < 1) {
          songFadeRafRef.current = requestAnimationFrame(step);
        } else {
          songFadeRafRef.current = null;
          onDone?.();
        }
      };
      songFadeRafRef.current = requestAnimationFrame(step);
    };

    const fadeOutAndStop = (audio: HTMLAudioElement, clearRef: boolean) => {
      const startVol = audio.volume;
      const startTime = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - startTime) / 420);
        const eased = t * t * (3 - 2 * t);
        audio.volume = Math.max(0, startVol * (1 - eased));
        if (t < 1) {
          requestAnimationFrame(step);
        } else {
          audio.pause();
          if (clearRef) {
            audio.src = '';
            if (songAudioRef.current === audio) {
              songAudioRef.current = null;
              activeSongUrlRef.current = null;
            }
          }
        }
      };
      requestAnimationFrame(step);
    };

    const songUrl =
      state.phase === 'question' && state.currentQuestion?.type === 'song_blitz'
        ? state.currentQuestion.audioUrl
        : state.phase === 'reveal' && state.revealData?.roundType === 'song_blitz'
        ? state.revealData.songBlitz?.audioUrl ?? null
        : null;

    const startSec =
      state.phase === 'question' && state.currentQuestion?.type === 'song_blitz'
        ? state.currentQuestion.startSec
        : 0;

    if (!songUrl || !state.config.soundEnabled) {
      if (songAudioRef.current) {
        fadeOutAndStop(songAudioRef.current, true);
      }
      return;
    }

    if (state.paused) {
      cancelFade();
      songAudioRef.current?.pause();
      return;
    }

    // Keep playing seamlessly from question -> reveal (or fade back in on Resume!)
    if (songPreview.current===previewId && activeSongUrlRef.current === songUrl && songAudioRef.current) {
      const current = songAudioRef.current;
      if (current.paused) {
        current.volume = 0;
        current.play().catch(() => {});
        fadeVolume(current, 0.85, 480);
      } else if (current.volume < 0.82) {
        fadeVolume(current, 0.85, 480);
      }
      return;
    }

    // Fade out previous track cleanly before starting new track
    if (songAudioRef.current) {
      const prev = songAudioRef.current;
      fadeOutAndStop(prev, false);
    }

    const audio = new Audio(songUrl);
    soundEngine.connectSong(audio);
    audio.volume = 0;
    audio.loop = true;
    audio.addEventListener(
      'loadedmetadata',
      () => {
        if (startSec > 0 && startSec < audio.duration) {
          audio.currentTime = startSec;
        }
      },
      { once: true }
    );
    songPreview.current=previewId;
    songAudioRef.current = audio;
    activeSongUrlRef.current = songUrl;

    audio.play().then(() => {
      if (songAudioRef.current === audio) fadeVolume(audio, 0.85, 320);
    }).catch(() => {});
  }, [state.phase, state.currentQuestion, state.revealData, state.config.soundEnabled, state.paused,previewId,audioUnlocked]);

  useEffect(() => {
    return () => {
      if (songFadeRafRef.current !== null) {
        cancelAnimationFrame(songFadeRafRef.current);
      }
      if (songAudioRef.current) {
        songAudioRef.current.pause();
        songAudioRef.current = null;
      }
    };
  }, []);

  // Countdown heartbeat ticks during last 5 seconds
  useEffect(() => {
    if (state.paused) return;
    if (state.currentRoundType === 'song_blitz') return;
    if ((state.phase === 'question' || state.phase === 'betting') && secondsLeft > 0 && secondsLeft <= 5) {
      if (lastTickSecRef.current !== secondsLeft) {
        lastTickSecRef.current = secondsLeft;
        soundEngine.playTick(secondsLeft <= 2);
      }
    } else if (secondsLeft > 5 || secondsLeft === 0) {
      lastTickSecRef.current = -1;
    }
  }, [secondsLeft, state.phase, state.currentRoundType]);

  // Keep cloud free-tier container awake while TV stage is open
  useEffect(() => {
    if (!state.isCloudHosted) return;
    const id = setInterval(() => {
      fetch('/api/health').catch(() => {});
    }, 4 * 60 * 1000);
    return () => clearInterval(id);
  }, [state.isCloudHosted]);

  // Temporary text review. Only use the isolated rehearsal or TV solo preview.
  const reviewTarget=useRef<{round:RoundType;index:number} | null>(null);
  useEffect(()=>{
    const target=reviewTarget.current;
    if (!target || state.phase!=='question' || state.currentRoundType!==target.round || state.questionIndex!==target.index) return;
    reviewTarget.current=null;
    if (listening || (state.currentQuestion?.type==='memory' && state.currentQuestion.studying))
      send({type:'host_skip_timer'});
  },[state,send,listening]);
  const reviewQuestions=state.config.enabledRounds.flatMap((round,r)=>
    Array.from({length:state.showLengths[round]??0},(_,index)=>({round,r,index})));
  const atStart=state.phase==='lobby';
  const pending=state.phase==='round_intro' || (state.phase==='leaderboard' && state.currentRoundType==='guess_price');
  const nextText=reviewQuestions.find(q=>atStart || q.r>state.roundIndex ||
    (q.r===state.roundIndex && q.index>=state.questionIndex+(pending?0:1)));
  const reviewButton=(state.hostPractice || state.tvSoloMode) && nextText && !closing && (
    <button className="flex items-center gap-1.5 rounded-full border border-amber-200/60 px-3.5 py-2 text-sm font-bold text-amber-100 hover:text-white"
      title="Tekstsjekk uten poengtavle. Nullstiller øvingspoengene."
      disabled={!connected}
      onClick={()=>{
        reviewTarget.current=nextText;
        newPreview(n=>n+1);
        send({type:'tv_preview',round:nextText.round,index:nextText.index});
      }}>
      <FastForward size={16}/>{atStart?'Sjekk spørsmål':'Neste spørsmål'}
    </button>
  );

  // Temporary TV test menu. A jump starts a fresh score with the current seats.
  const pausedByMenu=useRef(false);
  function toggleTestMenu(){
    if(!browse){
      pausedByMenu.current=state.phase==='question' && !state.paused;
      if(pausedByMenu.current)send({type:'host_pause'});
    }else if(pausedByMenu.current && state.paused)send({type:'host_toggle_pause'});
    setBrowse(!browse);
  }
  function jump(round:RoundType,index:number,intro=false){
    pausedByMenu.current=false;
    reviewTarget.current=null;
    newPreview(n=>n+1);
    setBrowse(false);
    send({type:'tv_preview',round,index,intro});
  }
  const testButton=<button className="rounded-full border border-amber-200/50 px-3 py-2 text-sm font-bold text-amber-100"
    onClick={toggleTestMenu} title="Testmeny (Q)">Testmeny</button>;
  const simulatedCount=state.players.filter(p=>p.simulated).length;
  const priceRound = state.currentRoundType==='guess_price';
  const beforeTeams = state.config.enabledRounds[state.roundIndex+1]==='guess_price';
  const individualPodium = beforeTeams && state.phase==='podium';
  // Keyboard shortcuts for host (Space / ArrowRight = Next, P = Pause/Resume)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if(state.stack) return;
      if(e.code==='KeyB' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && !showSettings && !browse && !closing){
        send({type:'stack_host',action:'open'});
        return;
      }
      if (closing) {
        if(e.key==='Escape') setClosing(false);
        if(e.code==='Space'||e.code==='ArrowRight'){e.preventDefault();if(!e.repeat) advanceGreeting()}
        return;
      }
      if (e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLInputElement && e.target.type !== 'file')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (state.phase==='lobby' && e.code==='KeyS' && !browse && !e.repeat) {
        setShowSettings(!showSettings);
        return;
      }
      if (e.code==='KeyQ' && !showSettings && !e.repeat) {
        toggleTestMenu();
        return;
      }
      if (state.phase==='podium' && !individualPodium && !browse) return;
      if (browse || showSettings) { if(e.key==='Escape'){if(browse)toggleTestMenu();setShowSettings(false)} return; }
      if (e.code === 'KeyP' && state.phase !== 'lobby') {
        if (missingPhoto || e.repeat) return;
        e.preventDefault();
        send({ type: 'host_toggle_pause' });
        return;
      }
      if (e.code === 'Space' || e.code === 'ArrowRight') {
        if (e.repeat) return;
        e.preventDefault();
        if (state.paused) {
          if (missingPhoto) return;
          send({ type: 'host_toggle_pause' });
        } else if (state.phase === 'lobby') {
          soundEngine.unlock();
          send({ type: 'host_start_game' });
        } else {
          send({ type: 'host_next' });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [send, state.stack, missingPhoto, state.phase, state.paused,state.hostPractice,state.tvSoloMode,state.players.length,individualPodium,browse,showSettings,closing,slide,photos]);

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

  if(state.stack) return <Stack state={state} connected={connected} send={send}/>;
  const race = !state.tvSoloMode && state.players.length > 0 &&
    !state.standingsHidden && !['lobby','countdown','podium','leaderboard','round_intro'].includes(state.phase);

  return (
    <div data-phase={state.phase} className="tv-show relative flex min-h-screen flex-col overflow-hidden text-[#f7f4ec]">
      <SnowCanvas phase={state.phase} />
      {closing && <button className="closing" key={slide} aria-label={tr("Next")} onClick={advanceGreeting}>
        <img src={closingPhotos[slide]} alt={closingPhotos[slide]===photos.christmas?tr("Christmas together"):'Bestefar'}/>
        {slide===closingPhotos.length-1 && <span>God jul, alle sammen.</span>}
      </button>}

      {/* Top Broadcast Header */}
      <header className="relative z-20 flex items-center justify-between px-8 py-5">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {race ? <ScoreRace state={state}/> : <h1 className="brand font-display text-2xl font-extrabold tracking-tight gold-shimmer">
            {t('app.title', 'The Christmas Championship')}
          </h1>}
          {state.saveFailed && <span role="alert" className="text-rose-300">{tr("Unable to save game")}</span>}
          {state.config.rehearsal && <span className="rounded-full bg-amber-200 px-3 py-1 text-sm font-bold text-emerald-950">{tr("Rehearsal")}</span>}
          {!connected && (
            <span className="rounded-full bg-rose-500/20 px-2.5 py-0.5 text-xs font-bold text-rose-300">
              {tr("Reconnecting…")}
            </span>
          )}
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2.5">
          {!state.paused && <>{reviewButton}{testButton}</>}
          <button
            onClick={() => {
              const wasUnlocked = audioUnlocked;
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
            className={`flex items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-semibold transition ${
              state.config.soundEnabled && audioUnlocked
                ? 'border-[#f0c46c]/35 bg-[#f0c46c]/15 text-[#f0c46c]'
                : !audioUnlocked && state.config.soundEnabled
                ? 'gold-glow animate-pulse border-[#f0c46c] bg-[#f0c46c]/20 text-[#fff0c2]'
                : 'border-white/10 bg-white/5 text-white/55 hover:bg-white/10'
            }`}
            title={tr("Toggle Audio & Lobby Music")}
          >
            {state.config.soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            {!audioUnlocked && state.config.soundEnabled && (
              <span className="text-xs font-bold">{tr("Music")}</span>
            )}
          </button>

          {state.phase === 'lobby' ? (
            <button
              onClick={() => setShowSettings(true)}
              className="setup-trigger flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/60 transition hover:border-[#f0c46c]/40 hover:text-[#f0c46c]"
              title={tr("Game Settings")}
            >
              <Settings className="h-4 w-4" />
            </button>
          ) : (
            <>
              {!['podium','suspense','countdown'].includes(state.phase) && (
                <button
                  onClick={() => send({ type: 'host_toggle_pause' })}
                  className={`flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition ${
                    state.paused
                      ? 'border-[#f0c46c] bg-[#f0c46c] text-[#06110e]'
                      : 'border-white/10 bg-white/5 text-white/75 hover:border-[#f0c46c]/40 hover:text-[#f0c46c]'
                  }`}
                  title={tr("Pause / Resume (P)")}
                >
                  {state.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                  {state.paused ? tr("Resume") : 'Pause'}
                </button>
              )}
              <button
                onClick={() => { if ((state.phase === 'podium' && !individualPodium) || window.confirm(tr("End the show and reset all scores?"))) send({ type:'host_restart_game' }); }}
                className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3.5 py-2 text-xs font-semibold text-white/65 transition hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-200"
                title={tr("Return to Lobby")}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {tr("Lobby")}
              </button>
            </>
          )}
        </div>
      </header>

      {/* Active Countdown Bar */}
      {(state.phase === 'question' || state.phase === 'betting') &&
        !listening && (state.timerEndsAt || state.pausedRemainingMs !== null) && (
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
      <FamilyPhotos.Provider value={photos}>
      <main key={state.phase} className="relative z-10 flex flex-1 flex-col justify-center px-8 py-6">
        {state.phase === 'lobby' && (
          <div className="opening">
            <div className="masthead"><span>{tr("The Christmas")}</span><strong>{tr("Championship")}</strong></div>
            <LobbyView state={state} send={send} audioUnlocked={audioUnlocked} />
          </div>
        )}

        {state.phase === 'round_intro' && state.currentRoundType && (
          <RoundIntroView photos={photos} state={state} t={t} send={send} />
        )}

        {state.phase === 'question' && state.currentQuestion && (
          <QuestionStageView
            key={state.currentQuestion.id+previewId}
            state={state}
            secondsLeft={secondsLeft}
            t={t}
            send={send}
          />
        )}

        {state.phase === 'betting' && state.betBoard && state.currentQuestion?.type === 'bet_room' && (
          <BettingStageView
            state={state}
            secondsLeft={secondsLeft}
            t={t}
            send={send}
          />
        )}

        {state.phase === 'suspense' && <Suspense state={state}/>}
        {state.phase === 'reveal' && state.revealData && (
          <RevealStageView state={state} />
        )}

        {state.phase === 'leaderboard' && <LeaderboardView state={state} t={t} />}

        {state.phase === 'countdown' && priceRound && <div className="team-countdown text-center">
          <PriceTeams state={state}/>
          <h2 className="font-display gold-shimmer">{tr('Who takes the title?')}</h2>
        </div>}
        {state.phase === 'countdown' && !priceRound && <div className="mx-auto w-full max-w-2xl space-y-4 text-center">
          <h2 className="font-display mb-8 text-5xl font-bold gold-shimmer">{tr("The final standings")}</h2>
          {state.players.filter(p=>p.rank>2).reverse().map((p,i,all)=>
            <div key={p.id} className="glass-panel animate-pop-in flex justify-between rounded-2xl px-8 py-4 text-2xl font-bold" style={{ animationDelay: (i*4200/all.length)+'ms',animationFillMode:'both' }}>
              <span className="text-amber-200">#{p.rank}</span>{p.name}<span>{p.score.toLocaleString(locale)}</span>
            </div>)}
          <div className="animate-pop-in pt-4 text-3xl font-bold" style={{animationDelay:'4300ms',animationFillMode:'both'}}>{tr("And the winner is…")}</div>
        </div>}
        {individualPodium && <SoloVictory state={state} send={send}/>}
        {state.phase === 'podium' && !individualPodium && <>
            {priceRound ? <TeamVictory state={state}/> : <PodiumView state={state} t={t} send={send} />}
            {closingPhotos.length>0 && <button className="studio-link mx-auto mt-3" onClick={()=>{setSlide(0);setClosing(true)}}>{tr("Christmas greeting")}</button>}</>}
      </main>
      </FamilyPhotos.Provider>

      {/* Clean Pause Overlay */}
      {state.paused && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-6 bg-[#040c0a]/80 backdrop-blur-md animate-pop-in">
          <div className="font-display text-6xl font-extrabold tracking-tight text-white">
            {missingPhoto ? tr("Missing photo") : state.recovering ? tr("Show restored") : tr("Paused")}
          </div>
          {reviewButton}{testButton}
          {!state.tvSoloMode && !state.hostPractice && <div className="flex items-center gap-8">
            {state.qrDataUrl ? <img src={state.qrDataUrl} alt={tr("Join QR Code")} className="h-[29vh] rounded-2xl"/> :
              <span>{tr("Connecting phones…")}</span>}
            <div className="space-y-4">
              <strong className="text-2xl">{tr("Scan again and choose your name")}</strong>
              <div className="flex gap-3">{state.players.map(p=>
                <div key={p.id} className="flex flex-col items-center gap-1" style={{opacity:p.connected?1:0.4}}>
                  <Portrait name={p.name} size="8vh"/>{p.name}
                </div>)}</div>
              <div className="font-bold text-amber-200">{state.players.filter(p=>p.connected).length} / {state.players.length}</div>
              <label className={missingPhoto ? "block cursor-pointer text-2xl text-amber-200 underline" : "block cursor-pointer text-sm underline"}>
                {tr("Reload family photos")} {Object.keys(photos).length || ''}
                <input hidden type="file" multiple accept="image/*" onChange={e=>loadPhotos(e.target.files)}/>
              </label>
            </div>
          </div>}
          {(state.recovering || missingPhoto) && <button className="text-white/70" onClick={()=>{
            if(window.confirm(tr("End the show and reset all scores?"))) send({type:'host_restart_game'});
          }}>{tr("Return to Lobby")}</button>}
          <button
            onClick={() => send({ type: 'host_toggle_pause' })}
            disabled={missingPhoto}
            className="gold-glow disabled:opacity-40 flex items-center gap-2.5 rounded-2xl bg-gradient-to-r from-[#f5d27e] to-[#d99b38] px-10 py-4 text-xl font-extrabold text-[#06110e] transition hover:brightness-110 active:scale-95"
          >
            <Play className="h-5 w-5" />
            {tr("Resume")}
          </button>
        </div>
      )}

      {browse && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/70 p-5 backdrop-blur-md">
        <section role="dialog" aria-label="Testmeny" className="question-picker glass-panel max-h-[92vh] overflow-auto rounded-3xl p-8">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-4xl">Testmeny</h2>
            <button aria-label={tr("Close")} onClick={toggleTestMenu}><X/></button>
          </div>
          {atStart && !state.hostPractice && <div className="mb-5 flex items-center gap-3">
            {state.players.length<cast.length && <button className="rounded-xl bg-amber-200 px-4 py-3 font-bold text-slate-950"
              onClick={()=>send({type:'tv_fill',enabled:true})}>Fyll ledige plasser</button>}
            {simulatedCount>0 && <button className="rounded-xl bg-white/10 px-4 py-3 font-bold" onClick={()=>send({type:'tv_fill',enabled:false})}>Fjern øvingsspillere ({simulatedCount})</button>}
            <span>{state.players.filter(p=>p.connected).length} / 6</span>
          </div>}
          {atStart && state.players.filter(p=>!p.connected).map(p=><button key={p.id} className="mb-4 mr-3" onClick={()=>send({type:'host_kick_player',playerId:p.id})}>Fjern {p.name} (frakoblet)</button>)}
          <p className="mb-5 text-amber-100">Velg en runde eller et spørsmål. Spillerne blir med videre, og poengene nullstilles.</p>
          {state.config.enabledRounds.flatMap(round=>{
            const count=state.showLengths[round]??0;
            const bonus=round==='memory' && state.config.roadTrip ? travelKeys.length : 0;
            const title=round==='memory' && state.config.familyArchives?tr("The Family Archives"):t('round.'+round+'.title');
            const rows=[{label:title,start:bonus,length:count-bonus}];
            if(round==='guess_price' && count>3){
              rows[0].length-=3;
              rows.push({label:'De tre siste prisene',start:count-3,length:3});
            }
            if(bonus) rows.unshift({label:tr("Where the hell is Brian?"),start:0,length:bonus});
            return rows.map(({label,start,length})=><div className="picker-row" key={round+start}>
              <button className="section-jump" onClick={()=>jump(round,start,true)}>{label}</button>
              <div>{Array.from({length},(_,i)=>
                <button key={i} aria-label={label+' '+(i+1)} onClick={()=>jump(round,start+i)}>{round==='guess_price'?start+i+1:i+1}</button>)}</div>
            </div>);
          })}
          {['lobby','round_intro','leaderboard'].includes(state.phase) && state.players.some(p=>p.connected) &&
            <button className="rounded-xl bg-white/10 px-4 py-3 font-bold" onClick={()=>{setBrowse(false);send({type:'stack_host',action:'open'})}}>Gavekaos</button>}
        </section>
      </div>}
      {/* Discreet Host Settings Modal (hidden from home screen until clicked) */}
      {showSettings && state.phase === 'lobby' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="glass-panel max-h-[92vh] overflow-auto w-full max-w-2xl space-y-6 rounded-3xl p-7 animate-pop-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-extrabold text-white">{tr("Game Settings")}</h3>
              <button
                onClick={() => setShowSettings(false)}
                className="rounded-full p-2 text-white/60 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <button className="studio-link w-full" onClick={()=>send({type:'host_update_config',patch:{rehearsal:!state.config.rehearsal}})}>
          {state.config.rehearsal ? tr("Switch to Christmas night") : tr("Short rehearsal")}
        </button>
            <a className="studio-link block text-center" href={state.hostPractice?'/':'/host'}>{state.hostPractice?tr('Back to live lobby'):tr('Practise hosting with six simulated players')}</a>
            <label className="block text-sm text-amber-100">
              {tr("Family photos · Select all files in private-family")}
              <input className="mt-2 block w-full file:mr-3 file:rounded-lg file:bg-white/10 file:p-2" type="file" multiple accept="image/jpeg,image/png,image/webp"
                onChange={e=>{loadPhotos(e.target.files);e.target.value=''}}/>
            </label>
            {Object.keys(photos).length>0 && <div className="flex flex-wrap gap-4">
              {state.config.roadTrip && <span>{tr("Brian · 4")}</span>}
              {state.config.familyArchives ? <span>{tr("Family Archives · 5")}</span> : photos.costumes && <span>{tr("Picture Perfect · 1")}</span>}
              {closingPhotos.length>0 && <button onClick={()=>{setSlide(0);setClosing(true)}}>{tr("Preview greeting (")}{closingPhotos.length})</button>}
              <button onClick={()=>setPhotos({})}>{tr("Remove photos")}</button>
            </div>}
            <div>
              <div className="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-[#f0c46c]">
                {tr("Rounds (")}{state.config.enabledRounds.length})
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {ALL_ROUNDS.map((r) => {
                  const active = state.config.enabledRounds.includes(r.id);
                  return (
                    <button
                      key={r.id}
                      onClick={() => toggleRound(r.id)}
                      className={`flex items-center gap-2.5 rounded-2xl border px-3.5 py-3 text-left transition ${
                        active
                          ? 'border-[#f0c46c]/70 bg-[#f0c46c]/15 text-white'
                          : 'border-white/10 bg-black/25 text-white/40 hover:border-white/25'
                      }`}
                    >
                      <span className="text-sm font-bold">{t('round.'+r.id+'.title', r.short)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-white/75">
                <span>{tr("Timer")}</span>
                {[1,1.3,1.6].map(n=><button key={n} className={state.config.timerMultiplier===n?'text-amber-200':'text-white/50'} onClick={()=>send({type:'host_update_config',patch:{timerMultiplier:n}})}>{n.toLocaleString(locale)}×</button>)}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-white/10 pt-4 text-xs text-white/55">
              <span>
                {tr("Host Remote PIN:")}{' '}
                <strong className="font-mono-num text-[#f0c46c]">2512</strong>
              </span>
              {state.customPackCount > 0 && (
                <span className="text-emerald-300">
                  {state.customPackCount} {tr("custom items active")}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Stage Footer: Lock-In Bar (only during answering/betting) + Clean Next Button */}
      {state.phase !== 'lobby' && state.phase !== 'podium' && (
        <footer className="relative z-20 flex items-center justify-between gap-6 px-8 py-4">
          {/* Show live lock-in chips ONLY while players are actively answering or betting */}
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            {!race && (state.phase === 'question' || state.phase === 'betting') &&
              (state.currentRoundType==='guess_price' && !state.tvSoloMode ? <PriceTeams state={state} compact/> : state.players.map((p) => (
                <div
                  key={p.id}
                  className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-bold transition-all duration-300 ${
                    p.hasSubmitted
                      ? 'scale-105 border-[#f0c46c] bg-[#f0c46c]/20 text-white shadow-[0_0_16px_rgba(240,196,108,0.35)]'
                      : 'border-white/10 bg-white/5 text-white/55'
                  }`}
                >
                  <Portrait name={p.name} size="1.55em"/><span>{p.name}</span>
                  <span className={`ml-0.5 text-xs ${p.hasSubmitted ? 'text-emerald-300' : 'text-white/30'}`}>
                    {p.hasSubmitted ? '✓' : '•••'}
                  </span>
                </div>
              )))}
          </div>

          {/* Host Action Controls */}
          <div className="flex items-center gap-3">
            {!listening && !state.answersClosed && (state.phase === 'question' || state.phase === 'betting') && (
              <button
                onClick={() => send({ type: 'host_skip_timer' })}
                className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-white/20"
              >
                <FastForward className="h-4 w-4 text-[#f0c46c]" />
                {state.currentQuestion?.type==='guess_price' ? tr('Show guesses') : state.currentQuestion?.type==='memory' && state.currentQuestion.studying ? tr("Ask question") :
                 state.currentQuestion?.type==='mystery' && state.currentQuestion.clues.length<4 ? tr("Next clue") :
                 t('controls.skip_timer', 'End Timer')}
              </button>
            )}

            {(state.answersClosed || state.phase==='suspense' || state.phase==='countdown' || state.phase === 'round_intro' ||
              state.phase === 'reveal' ||
              state.phase === 'leaderboard') && (
              <button
                onClick={() => send({ type: 'host_next' })}
                className="gold-glow flex items-center gap-2 rounded-2xl bg-gradient-to-r from-[#f2cb74] to-[#d99b38] px-7 py-3 text-base font-extrabold text-[#06110e] transition hover:brightness-110 active:scale-95"
              >
                {state.answersClosed ? tr(state.currentRoundType==='guess_price'?'Show guesses':'Show answer') : state.phase==='suspense' ? tr('Show answer') : state.phase==='countdown'
                  ? tr("Reveal Podium")
                  : t('controls.next', 'Next')}
                <ChevronRight className="h-5 w-5" />
                <span className="ml-1 rounded bg-[#06110e]/15 px-1.5 py-0.5 text-[10px] font-mono-num">
                  {tr("SPACE")}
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

function CastSpotlight({state,send,audioUnlocked}:{audioUnlocked:boolean;state:ServerStateSnapshot;send:(msg:ClientMessage)=>void}){
  const {tr}=useLanguage();
  const [active,setActive]=useState('');
  const [paused,setPaused]=useState(false);
  const roster=state.players.filter(p=>p.connected);
  const seats=roster.map(p=>p.id).join('|');
  const seen=useRef(new Set(roster.map(p=>p.id)));
  const [queue,setQueue]=useState<{id:string}[]>([]);
  useEffect(()=>{for(const c of cast)void soundEngine.preloadEntrance(c.name)},[]);
  useEffect(()=>{
    const ids=seats.split('|').filter(Boolean);
    const joined=ids.filter(id=>!seen.current.has(id)).map(id=>({id}));
    for(const {id} of joined)seen.current.add(id);
    setQueue(old=>[...old.filter(item=>ids.includes(item.id)),...joined]);
  },[seats]);
  const entrance=queue.find(item=>roster.some(p=>p.id===item.id));
  const featured=entrance?.id??roster.find(p=>p.id===active)?.id??roster[0]?.id;
  const name=roster.find(p=>p.id===entrance?.id)?.name;
  const clip=cast.find(c=>c.name.toLowerCase()===name?.toLowerCase())?.name;
  const soundOn=state.config.soundEnabled;
  useEffect(()=>{
    const ids=seats.split('|');
    if(!entrance && !paused && ids.length>1){
      const timer=setTimeout(()=>setActive(ids[(ids.indexOf(featured)+1)%ids.length]),4400);
      return ()=>clearTimeout(timer);
    }
  },[featured,seats,paused,entrance]);
  useEffect(()=>{
    // A later arrival must never restart the clip already in progress.
    if(!entrance || (clip && soundOn && !audioUnlocked))return;
    const stop=soundOn && clip?soundEngine.announce(clip):undefined;
    const timer=setTimeout(()=>{
      setActive(entrance.id);
      setQueue(old=>old.filter(item=>item!==entrance));
    },1950);
    return ()=>{clearTimeout(timer);stop?.()};
  },[entrance,clip,audioUnlocked,soundOn]);

  return <div className="lineup">
    <div className="entrances" data-announcing={!!entrance}>
      <div className="lineup-count">{state.players.filter(p=>p.connected).length} / {cast.length}</div>
      {roster.length>1 && <button className="lineup-pause" onClick={()=>setPaused(p=>!p)} aria-label={paused?'Fortsett presentasjonen':'Pause presentasjonen'}>
        {paused?<Play size={16}/>:<Pause size={16}/>}
      </button>}
      <div className="stage-light left-beam"/><div className="stage-light right-beam"/>
      {!roster.length && <div className="stage-floor vacant-stage"/>}
      {roster.map(person=><div key={person.id} className="entrant" data-active={featured===person.id}
        aria-hidden={featured!==person.id} style={{'--accent':person.color} as React.CSSProperties}>
        <div className="stage-halo"/>
        <div className="stage-floor"/>
        <div className="stage-portrait"><Portrait name={person.name} size="100%"/></div>
        <strong>{person.name}</strong>
      </div>)}
    </div>
    <div className="seat-list">
      {roster.map(player=><span key={player.id} data-ready="true" data-active={featured===player.id}>
        <button title={'Presenter '+player.name} onClick={()=>setQueue(old=>[...old,{id:player.id}])} aria-pressed={featured===player.id}>{player.name}</button>
        <button className="remove-seat" title={tr("Remove ")+player.name} onClick={()=>send({type:'host_kick_player',playerId:player.id})}><X size={14}/></button>
      </span>)}
    </div>
  </div>
}

function LobbyView({
  audioUnlocked,
  state,
  send,
}: {
  audioUnlocked:boolean;
  state: ServerStateSnapshot;
  send: (msg: ClientMessage) => void;
}) {
  const {tr}=useLanguage();
  const shortUrl = state.joinUrl.replace(/^https?:\/\//, '');

  return (
    <div className="lobby-grid mx-auto grid w-full grid-cols-12 items-center gap-8 animate-pop-in">
      {/* Left: Pure QR Join Card */}
      <div className="join-card glass-panel gold-glow col-span-5 flex flex-col items-center rounded-[2rem] p-9 text-center">
        {state.hostPractice ? <a className="font-display text-3xl font-extrabold text-amber-200 underline underline-offset-8" href="/">{tr('Open live lobby')}</a> :
        !state.qrDataUrl ? <h2 className="font-display text-3xl font-extrabold">{tr('Connecting phones…')}</h2> :
        <><h2 className="font-display text-3xl font-extrabold text-white">{tr("Scan to Join")}</h2>

        <div className="my-6 rounded-3xl border-4 border-[#f0c46c]/70 bg-[#f7f4ec] p-4 shadow-2xl">
          <img src={state.qrDataUrl} alt={tr("Join QR Code")} className="h-64 w-64" />
        </div>

        <a
          href={state.isCloudHosted ? state.joinUrl : "/play"}
          target="_blank"
          rel="noreferrer"
          className="font-mono-num text-sm font-bold tracking-tight text-[#f0c46c]/90 hover:text-[#fff0c2] hover:underline break-all"
          title={tr("Open a player controller tab")}
        >
          {shortUrl}
        </a></>}
      </div>

      <div className="roster col-span-7 flex flex-col justify-between">
        <CastSpotlight state={state} send={send} audioUnlocked={audioUnlocked}/>
        {state.players.some(p=>p.connected) && <button className="font-bold text-amber-100" onClick={()=>{
          soundEngine.unlock();
          send({type:'stack_host',action:'open'});
        }}>{state.players.filter(p=>p.connected).length===1 || state.hostPractice?'Prøv Gavekaos':'Gavekaos'}</button>}
        <button
          onClick={() => {
            soundEngine.unlock();
            send({ type: 'host_start_game' });
          }}
          className="gold-glow flex w-full items-center justify-center rounded-2xl bg-gradient-to-r from-[#f5d27e] via-[#e6b14c] to-[#d6952e] py-4.5 text-xl font-extrabold text-[#06110e] transition hover:brightness-110 active:scale-[0.99]"
        >
          {state.config.rehearsal ? tr("START REHEARSAL") : tr("START CHAMPIONSHIP")}
        </button>

      </div>
    </div>
  );
}

/* =========================== ROUND INTRO =========================== */

function ScoreRace({state}:{state:ServerStateSnapshot}) {
  const {locale}=useLanguage();
  const {phase}=state;
  const players=state.priceTeams.length ? state.priceTeams.map(t=>({
    id:t.ids[0],name:t.name,score:t.points,hasSubmitted:t.locked,
    faces:t.ids.map(id=>state.players.find(p=>p.id===id)!.name)
  })).sort((a,b)=>b.score-a.score) : state.players.map(p=>({...p,faces:[p.name]}));
  const best=Math.max(0,...players.map(p=>p.score));
  const answering=phase==='question' || phase==='betting';
  // Keep each portrait mounted in a stable order as it moves to its new slot.
  const entrants=[...players].sort((a,b)=>a.id.localeCompare(b.id));
  return <div className="score-race" aria-live="polite">
    {entrants.map(p=>{
      const slot=players.findIndex(other=>other.id===p.id);
      const leading=best>0 && p.score===best;
      return <div key={p.id} className="racer" data-leading={leading}
        data-locked={answering && p.hasSubmitted}
        style={{width:100/players.length+'%', transform:'translateX('+slot*100+'%)', zIndex:players.length-slot}}>
        <div className="race-face">{p.faces.map(name=><Portrait key={name} name={name} size="2.85em"/>)}</div>
        <div className="race-stats">
          <strong>{p.name}</strong>
          <span className="font-mono-num">{p.score.toLocaleString(locale)}</span>
        </div>
      </div>
    })}
  </div>;
}

function PriceTeams({state,compact=false}:{state:ServerStateSnapshot;compact?:boolean}){
  const {locale}=useLanguage();
  const ranking=state.phase==='leaderboard';
  const teams=state.tvSoloMode && state.phase==='round_intro'
    ? pricePairs.map(names=>({name:names.join(' & '),ids:names,points:0,locked:false}))
    : [...state.priceTeams];
  if(ranking) teams.sort((a,b)=>b.points-a.points);
  return <div className={'price-teams '+(compact?'compact':'')}>
    {teams.map((team,i)=><div key={team.name} className={'price-team '+(ranking && team.points===teams[0].points?'gold-glow ring-2 ring-amber-200':'')} style={{animationDelay:compact?'0s':state.phase==='round_intro'?(.5+i*1.25)+'s':i*.32+'s'}}>
      <div className="flex justify-center">{team.ids.map(id=><Portrait key={id} name={state.players.find(p=>p.id===id)?.name??id} size={compact?'2em':'min(7.4vw,12vh)'}/>)}</div>
      <strong>{team.name}</strong>
      {compact && <span className={team.locked?'text-emerald-300':'text-white/50'}>{team.locked?'✓':team.ids.filter(id=>state.players.some(p=>p.id===id&&p.hasSubmitted)).length+'/'+team.ids.length}</span>}
      {ranking && <b className="font-mono-num text-amber-200">{team.points.toLocaleString(locale)}</b>}
    </div>)}
  </div>
}

function RoundIntroView({
  photos, state,
  t,
  send,
}: {
  photos:Record<string,string>;
  state: ServerStateSnapshot;
  t: (k: string, f?: string) => string;
  send: (msg: ClientMessage) => void;
}) {
  const {tr}=useLanguage();
  const round = state.currentRoundType!;
  const part=segment(state);

  return (
    <div className="round-title mx-auto flex max-w-4xl flex-col items-center gap-10 text-center animate-pop-in">
      <h2 className="font-display text-7xl font-extrabold tracking-tight text-white">
        {part.title ?? t(`round.${round}.title`)}
      </h2>
      {round==='guess_price' && <>
        <img className="jury" src="/cast/jury.png" alt={tr("The jury")} style={{maxHeight:'19vh',objectFit:'contain'}}/>
        <p className="text-2xl font-bold text-amber-200">{tr("Everyone starts at zero")}</p>
        <PriceTeams state={state}/>
      </>}
      {part.travel && <Portrait name="Brian" size="24vh"/>}
      {part.homecoming && photos.homecoming && <figure className="flex items-center gap-6">
        <img src={photos.homecoming} className="max-h-[31vh] rounded-2xl" alt={tr("Brian and the BMW")}/>
        <figcaption className="font-display text-3xl italic text-amber-100">{tr("Brian has returned home.")}</figcaption>
      </figure>}
      {!part.travel && t(`round.${round}.rule`, '') && <p className="text-2xl font-semibold text-amber-100">{t(`round.${round}.rule`)}</p>}

      <button
        onClick={() => send({ type: 'host_next' })}
        className="gold-glow rounded-2xl bg-gradient-to-r from-[#f5d27e] to-[#d99b38] px-14 py-4 text-xl font-extrabold tracking-wider text-[#06110e] transition hover:brightness-110 active:scale-95"
      >
        START
      </button>
    </div>
  );
}

/* =========================== ACTIVE QUESTION STAGE =========================== */

function SongMeter(){
  const node=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const bars=Array.from(node.current!.children) as HTMLElement[];
    if(matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame=0;
    const render=()=>{
      const bins=soundEngine.readSong();
      if(bins) bars.forEach((bar,i)=>{
        const band=bars.length/2-Math.min(i+1,bars.length-i);
        const low=Math.floor(1.56**band);
        const high=Math.floor(1.56**(band+1));
        let peak=0;
        for(let k=low;k<=high;k++) peak=Math.max(peak,bins[k]);
        bar.style.transform='scaleY('+(0.055+.945*(peak/255)**2)+')';
      });
      frame=requestAnimationFrame(render);
    };
    render();
    return ()=>cancelAnimationFrame(frame);
  },[]);
  return <div ref={node} aria-hidden="true" className="song-meter">
    {Array.from({length:26},(_,i)=><span key={i} style={{height:(24+70*Math.sin(Math.PI*i/25))+'%'}}/>)}
  </div>
}

function QuestionStageView({
  state,
  secondsLeft,
  t,
  send,
}: {
  state: ServerStateSnapshot;
  secondsLeft: number;
  t: (k: string, f?: string) => string;
  send: (msg: ClientMessage) => void;
}) {
  const {tr}=useLanguage();
  const q = state.currentQuestion!;
  const shop = ['number-1','number-3','number-4','number-2'].indexOf(q.id);
  const product = q.id==='number-13' ? 0 : shop>=0 ? shop : [5,6,7,8,9,10,11,12,0].indexOf(Number(q.id.match(/^number-(\d+)$/)?.[1]));
  const cols=shop>=0?2:3;
  const lockedCount = state.players.filter((p) => p.hasSubmitted).length;
  const solo = state.tvSoloMode;
  const [double,setDouble] = useState(false);
  const submit = solo ? (payload: unknown)=>send({type:'tv_submit_answer',payload}) : undefined;
  const [soloPrice, setSoloPrice] = useState('');
  const [soloBetVal, setSoloBetVal] = useState('');
  const [soloYear, setSoloYear] = useState(
    q.type === 'timeline' ? Math.round((q.minYear + q.maxYear) / 2) : 2000
  );

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 animate-pop-in">
      {/* Top Question Meta + Timer Pill */}
      <div className={q.type==='memory' && q.studying && q.id.startsWith('family-') ? 'absolute right-6 top-4 z-10' : 'flex items-center justify-between'}>
        <div className="flex items-center gap-3">
          {'category' in q && !['song_blitz','higher_lower','guess_price','mystery'].includes(q.type) && (
            <span className="rounded-full border border-[#f0c46c]/35 bg-[#f0c46c]/15 px-4 py-1 text-xs font-extrabold uppercase tracking-[0.2em] text-[#f0c46c]">
              {q.category}
            </span>
          )}
          {q.type === 'bet_room' && q.isFinaleQuestion && (
            <span className="crimson-glow rounded-full border border-rose-400/60 bg-rose-600/30 px-4 py-1 text-xs font-extrabold uppercase tracking-[0.2em] text-rose-100">
              {t('phase.finale_badge', 'GRAND FINALE')}
            </span>
          )}
        </div>

        <div className="flex items-center gap-4">
          {state.answersClosed ? <strong className="text-amber-200">{tr('Answers locked')}</strong> : q.type==='song_blitz' && !q.options.length ? null : q.type==='guess_price' ? (!solo && <strong className="text-amber-100">{tr('Teams ready')} · {state.priceTeams.filter(t=>t.locked).length}/{state.priceTeams.length}</strong>) : <>
          <div hidden={q.type==='song_blitz' || (q.type==='memory' && q.studying)} className="text-sm font-semibold text-white/70">
            {tr("Locked in:")}{' '}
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
          </div></>}
        </div>
      </div>

      {q.type==='memory' && q.rapid && <div className="grid grid-cols-[2fr_3fr] items-center gap-8">
        <Scene q={q}/><Recall q={q} submit={submit}/>
      </div>}
      {q.type === 'memory' && !q.rapid && (q.studying ? <Scene q={q}/> : <Recall q={q} submit={submit}/>)}
      {q.type === 'mystery' && <MysteryStage q={q} submit={submit}/>}
      {q.type === 'higher_lower' && <>
        <h2 className="font-display text-center text-4xl font-extrabold">{q.prompt}</h2>
        <div className="grid grid-cols-2 gap-6">
          {(['left','right'] as const).map(side=>
            <button key={side} disabled={!solo} onClick={()=>submit?.({choice:side,double})} className={'matchup '+side}>
              {q[side].mediaUrl && <img className="mx-auto mb-3 h-36 rounded-xl" src={q[side].mediaUrl!} alt=""/>}
              <strong>{q[side].title}</strong><span>{q[side].subtitle}</span>
            </button>)}
        </div>
        {solo && !state.players[0]?.doubleUsed && <DoubleDown active={double} toggle={()=>setDouble(!double)}/>}
      </>}

      {q.type === 'song_blitz' && (
        <div className={(solo ? '' : 'song-listening ')+'mx-auto flex w-full max-w-5xl flex-col items-center gap-7'}>
          <SongMeter/>
          <h2 className={'font-display text-center font-extrabold text-white '+(solo?'text-4xl':'text-6xl')}>
            {q.prompt}
          </h2>
          {solo && q.options.length > 0 && (
            <div className="grid w-full grid-cols-2 gap-4">
              {q.options.map((opt, idx) => (
                <button key={idx}
                  onClick={() => send({type:'tv_submit_answer',payload:{questionId:q.id,optionIndex:idx}})}
                  className="glass-panel flex items-center gap-4 rounded-2xl px-6 py-5 transition hover:border-[#f0c46c] hover:bg-[#f0c46c]/15 active:scale-[0.98]">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#f0c46c]/45 bg-[#f0c46c]/15 font-mono-num text-lg font-black text-[#f0c46c]">
                    {OPTION_LETTERS[idx]}
                  </span>
                  <span className="font-display text-2xl font-bold text-white">{opt}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {q.type === 'guess_price' && (
        <div className="glass-panel grid grid-cols-12 gap-7 rounded-3xl p-6">
          {product>=0 ? <div className="col-span-5 self-center">
            {q.id==='number-13' ? <img src="/cast/horse.png" className="product-art object-contain" alt="Kihlstrømpa"/> :
            <div className="product-art" style={{backgroundImage:shop>=0?"url('/cast/shop.png')":"url('/cast/market.png')",backgroundSize:cols*100+'% '+cols*100+'%',backgroundPosition:(product%cols)*100/(cols-1)+'% '+Math.floor(product/cols)*100/(cols-1)+'%'}}/>}
            {['number-11','number-13'].includes(q.id) && <p className="text-center text-white/60">{tr("Illustration")}</p>}
          </div> : q.mediaUrl && <div className="col-span-7"><MediaCard mediaUrl={q.mediaUrl} alt={q.title} className="h-[410px] w-full"/></div>}
          <div className={product>=0?'col-span-7 self-center space-y-6 text-center':q.mediaUrl?'col-span-5':'col-span-12 mx-auto max-w-4xl space-y-8 py-6 text-center'}>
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
              <p className="text-3xl leading-snug text-white/90">{q.description}</p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-black/35 p-4 text-center">
              {solo ? (
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    placeholder={`${tr('Estimate')} (${q.currencySymbol.trim()})…`}
                    value={soloPrice}
                    onChange={(e) => setSoloPrice(e.target.value)}
                    onKeyDown={(e) => {
                      const val = Number(soloPrice);
                      if (e.key === 'Enter' && val > 0) {
                        send({ type: 'tv_submit_answer', payload: { price: val } });
                      }
                    }}
                    className="w-full rounded-xl border border-[#f0c46c]/40 bg-black/50 px-3 py-2 text-center font-mono-num text-xl font-bold text-[#f0c46c] outline-none"
                  />
                  <button
                    onClick={() => {
                      const val = Number(soloPrice);
                      if (val > 0) send({ type: 'tv_submit_answer', payload: { price: val } });
                    }}
                    className="rounded-xl bg-[#f0c46c] px-4 py-2 text-sm font-extrabold text-[#06110e]"
                  >
                    {tr("Go")}
                  </button>
                </div>
              ) : (
                <>
                  <div className="text-xl font-bold text-amber-200">
                    {product>=0?tr("Guess in whole kroner"):tr("Enter Your Estimate on Your Phone")+' '+q.currencySymbol.trim()}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {q.type === 'geoguessr' && (
        <div className={solo?'grid grid-cols-2 gap-4':'flex flex-col items-center gap-4'}>
          <div className="relative h-[min(52vh,510px)] w-full max-w-5xl overflow-hidden rounded-3xl border-2 border-[#f0c46c]/35 shadow-2xl">
            <MediaCard
              mediaUrl={q.mediaUrl}
              fallbackIcon={q.fallbackIcon}
              fallbackSubtitle={q.fallbackSubtitle}
              alt={tr("Mystery Destination")}
              className="landmark h-full w-full rounded-none border-none"
            />

          </div>
          {solo && <GeoPinController playerName="TV" playerColor="#f0c46c" onLockIn={(lat,lng)=>submit?.({lat,lng})}/>}
        </div>
      )}

      {q.type === 'callout' && (
        <div className="glass-panel gold-glow mx-auto flex min-h-[360px] w-full max-w-4xl flex-col items-center justify-center rounded-3xl p-12 text-center">
          <h2 className="font-display text-5xl font-extrabold leading-tight text-white">
            {q.prompt}
          </h2>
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
              {tr("What Year Did This Happen?")}
            </div>
            <h2 className="font-display text-4xl font-extrabold text-white">{q.title}</h2>
            <p className="text-lg text-white/75">{q.subtitle}</p>
            <div className="mt-4 flex items-center justify-between rounded-2xl border border-[#f0c46c]/30 bg-black/35 px-5 py-4 font-mono-num text-xl font-bold text-[#f0c46c]">
              {solo ? (
                <div className="flex w-full items-center gap-3">
                  <input
                    type="range"
                    min={q.minYear}
                    max={q.maxYear}
                    value={soloYear}
                    onChange={(e) => setSoloYear(Number(e.target.value))}
                    className="gold-slider flex-1"
                  />
                  <span className="w-16 text-center">{soloYear}</span>
                  <button
                    onClick={() => send({ type: 'tv_submit_answer', payload: { year: soloYear } })}
                    className="rounded-xl bg-[#f0c46c] px-4 py-1.5 text-sm font-extrabold text-[#06110e]"
                  >
                    {tr("Lock")}
                  </button>
                </div>
              ) : (
                <>
                  <span>{q.minYear}</span>
                  <span className="text-white/40">━━━━ ? ━━━━</span>
                  <span>{q.maxYear}</span>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {q.type === 'bet_room' && (
        <div className="glass-panel gold-glow mx-auto flex min-h-[360px] w-full max-w-4xl flex-col items-center justify-center rounded-3xl p-12 text-center">
          <div className="mb-3 rounded-full border border-[#f0c46c]/40 bg-[#f0c46c]/15 px-4 py-1 text-xs font-extrabold uppercase tracking-widest text-[#f0c46c]">
            {tr("Step 1 of 2 · Secret Estimate")}
          </div>
          <h2 className="font-display text-4xl font-extrabold leading-tight text-white">
            {q.prompt}
          </h2>
          {solo ? (
            <div className="mt-6 flex w-full max-w-sm items-center gap-2">
              <input
                type="number"
                placeholder={`${tr('Guess')} (${q.unit})…`}
                value={soloBetVal}
                onChange={(e) => setSoloBetVal(e.target.value)}
                onKeyDown={(e) => {
                  const val = Number(soloBetVal);
                  if (e.key === 'Enter' && soloBetVal.trim() !== '' && Number.isFinite(val)) {
                    send({ type: 'tv_submit_answer', payload: { value: val } });
                  }
                }}
                className="w-full rounded-xl border border-[#f0c46c]/45 bg-black/50 px-4 py-3 text-center font-mono-num text-2xl font-black text-[#f0c46c] outline-none"
              />
              <button
                onClick={() => {
                  const val = Number(soloBetVal);
                  if (soloBetVal.trim() !== '' && Number.isFinite(val)) {
                    send({ type: 'tv_submit_answer', payload: { value: val } });
                  }
                }}
                className="rounded-xl bg-[#f0c46c] px-5 py-3 text-base font-extrabold text-[#06110e]"
              >
                {tr("Go")}
              </button>
            </div>
          ) : (
            <p className="mt-6 text-lg font-semibold text-white/75">
              {tr('Enter your guess on your phone')} ({q.unit})
            </p>
          )}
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
  send,
}: {
  state: ServerStateSnapshot;
  secondsLeft: number;
  t: (k: string, f?: string) => string;
  send: (msg: ClientMessage) => void;
}) {
  const {tr}=useLanguage();
  const board = state.betBoard!;
  const q = state.currentQuestion!;
  const promptText = q.type === 'bet_room' ? q.prompt : '';
  const solo = state.tvSoloMode;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 animate-pop-in">
      <div className="flex items-center justify-between">
        <div>
          <div className="mb-1 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.22em] text-[#f0c46c]">
            <span>{t('phase.betting_title', 'Place Your Bets')}</span>
            {board.isFinaleQuestion && (
              <span className="rounded-full bg-rose-600 px-3 py-0.5 text-white">
                {tr("FINALE · BONUS RISK UNLOCKED")}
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
            {tr('Highest guess without going over wins.')}
          </span>
          <span className="rounded-full bg-[#f0c46c]/15 px-3.5 py-1 font-mono-num text-xs font-bold text-[#f0c46c]">
            {tr('Two chips')} ({board.chipValues[0]} {tr('pts')})
          </span>
        </div>

        <div
          className="grid gap-3.5"
          style={{ gridTemplateColumns: `repeat(${Math.min(board.slots.length, 8)}, minmax(0, 1fr))` }}
        >
          {board.slots.map((slot) => (
            <div
              key={slot.slotId}
              onClick={() =>
                solo &&
                send({
                  type: 'tv_submit_bets',
                  bets: [
                    { slotId: slot.slotId, amount: board.chipValues[0] },
                    { slotId: slot.slotId, amount: board.chipValues[1] },
                  ],
                })
              }
              className={`flex flex-col items-center justify-between rounded-2xl border-2 p-4 text-center transition ${
                solo ? 'cursor-pointer hover:scale-[1.03] hover:border-[#f0c46c]' : ''
              } ${
                slot.isLowerThanAll
                  ? 'border-emerald-400/50 bg-emerald-950/50'
                  : 'border-[#f0c46c]/40 bg-gradient-to-b from-[#133529] to-[#081a14]'
              }`}
            >
              <div className="mb-3 rounded-full bg-[#f0c46c] px-3 py-0.5 font-mono-num text-xs font-black text-[#06110e]">
                {tr("PAYS")} {slot.odds}:1
              </div>
              <div className="font-mono-num text-xl font-extrabold text-white break-words">
                {slot.isLowerThanAll ? tr("LOWER THAN ALL") : slot.label}
              </div>
              <div className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-white/45">
                {slot.isLowerThanAll ? tr("Safety Net") : tr("Anonymous Guess")}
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
  const {tr,locale}=useLanguage();
  const rev = state.revealData!;
  const guesses=state.priceTeams.flatMap(team=>{
    const members=rev.results.filter(r=>team.ids.includes(r.playerId));
    const r=members[0];
    return r?[{...r,name:team.name,priceGuess:r.teamBid?.price??r.priceGuess,members}]:[];
  });
  const miss=(price?:number)=>price===undefined?Infinity:Math.abs(price-(rev.guessPrice?.actualPrice??0));
  guesses.sort((a,b)=>miss(a.priceGuess)-miss(b.priceGuess));
  const q = state.currentQuestion;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 animate-pop-in">
      {rev.solution && <div className="space-y-5">
        <div className="text-center text-4xl font-bold text-emerald-300">{rev.solution}</div>
        <div className={q?.type==='memory'?'grid grid-cols-2 items-center gap-6':''}>
          {q?.type==='memory' && <Scene q={q}/>}
          <RankedRevealList results={rev.results} columns={q?.type==='memory'?1:2}/>
        </div>
      </div>}
      {/* Round 1: Higher / Lower Reveal — Big Correct Answer Headline + Green vs Red Cards */}
      {rev.roundType === 'higher_lower' && rev.higherLower && q?.type === 'higher_lower' && (
        <div className="flex flex-col gap-6">
          <div className="text-center">
            <div className="text-sm font-extrabold uppercase tracking-[0.22em] text-emerald-300">
              {tr("Correct answer")}
            </div>
            <div className="font-display mt-1 text-5xl font-extrabold text-white">
              {rev.higherLower.winner === 'left'
                ? `${q.left.title} (${rev.higherLower.leftDisplay})`
                : rev.higherLower.winner === 'right'
                ? `${q.right.title} (${rev.higherLower.rightDisplay})`
                : `Tie (${rev.higherLower.leftDisplay})`}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-7">
            {(['left', 'right'] as const).map((side) => {
              const isWinner = rev.higherLower!.winner === side || rev.higherLower!.winner === 'tie';
              const opt = side === 'left' ? q.left : q.right;
              const displayVal =
                side === 'left' ? rev.higherLower!.leftDisplay : rev.higherLower!.rightDisplay;
              const pickers = rev.results.filter((r) => r.choice === side);

              return (
                <div
                  key={side}
                  className={`flex flex-col items-center justify-between rounded-3xl border-[3px] p-7 text-center backdrop-blur-md transition ${
                    isWinner
                      ? 'scale-[1.02] border-emerald-400 bg-gradient-to-b from-emerald-500/30 via-emerald-900/55 to-emerald-950/85 shadow-[0_0_55px_rgba(16,185,129,0.45)]'
                      : 'border-rose-500/60 bg-gradient-to-b from-rose-700/20 via-rose-950/55 to-[#17060a]/85 opacity-82'
                  }`}
                >
                  <div>
                    <div
                      className={`mb-3 inline-flex items-center gap-2 rounded-full px-5 py-1.5 text-sm font-black uppercase tracking-[0.2em] ${
                        isWinner
                          ? 'bg-emerald-400 text-[#041a11] shadow-[0_0_20px_rgba(52,211,153,0.6)]'
                          : 'bg-rose-500/80 text-white'
                      }`}
                    >
                      {isWinner ? tr("✓ CORRECT · HIGHER") : tr("✕ INCORRECT · LOWER")}
                    </div>
                    <div className={`font-display text-3xl font-extrabold ${isWinner ? 'text-white' : 'text-white/90'}`}>{opt.title}</div>
                    <div
                      className={`my-4 font-mono-num text-5xl font-black ${
                        isWinner ? 'text-emerald-300 drop-shadow-[0_0_20px_rgba(52,211,153,0.5)]' : 'text-rose-300/75'
                      }`}
                    >
                      {displayVal}
                    </div>
                  </div>

                  <div className="flex flex-wrap justify-center gap-2.5 pt-2">
                    {pickers.length === 0 ? (
                      <span className="text-sm text-white/40">{tr("No one picked this")}</span>
                    ) : (
                      pickers.map((p) => {
                        const pts = p.pointsEarned + p.bonusPoints;
                        return (
                          <span
                            key={p.playerId}
                            className={`flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-bold ${
                              isWinner
                                ? 'border-emerald-300/70 bg-emerald-500/30 text-white'
                                : 'border-rose-400/50 bg-rose-500/20 text-rose-100'
                            }`}
                          >
                            <Portrait name={p.name} size="1.55em"/><span>{p.name}</span>
                            {isWinner ? (
                              <span className="font-mono-num font-black text-emerald-200">
                                +{pts}
                              </span>
                            ) : (
                              <span className="font-mono-num font-black text-rose-300">{pts < 0 ? pts : "✕"}</span>
                            )}
                          </span>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Round: Christmas Song Blitz Reveal */}
      {rev.roundType === 'song_blitz' && rev.songBlitz && (
        <div className="flex flex-col gap-6">
          <div className="text-center">
            <div className="text-sm font-extrabold uppercase tracking-[0.22em] text-emerald-300">
              {tr("Correct answer")}
            </div>
            <div className="font-display mt-1 text-5xl font-extrabold text-white">
              {rev.songBlitz.correctOption}
            </div>
            <div className="mt-1.5 text-lg font-semibold text-[#f0c46c]">
              {rev.songBlitz.songTitle}{rev.songBlitz.artist !== rev.songBlitz.correctOption && ' — '+rev.songBlitz.artist} ({rev.songBlitz.year})
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            {rev.songBlitz.options.map((opt, idx) => {
              const isCorrect = idx === rev.songBlitz!.correctIndex;
              const pickers = rev.results.filter((r) => r.optionIndex === idx);
              const hasWrongPickers = !isCorrect && pickers.length > 0;

              return (
                <div
                  key={idx}
                  className={`flex flex-col justify-between gap-3 rounded-3xl border-[3px] p-5 transition ${
                    isCorrect
                      ? 'border-emerald-400 bg-gradient-to-b from-emerald-500/30 via-emerald-900/55 to-emerald-950/85 shadow-[0_0_45px_rgba(16,185,129,0.4)]'
                      : hasWrongPickers
                      ? 'border-rose-500/60 bg-gradient-to-b from-rose-700/20 via-rose-950/55 to-[#17060a]/85 opacity-82'
                      : 'border-white/10 bg-black/25 opacity-40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-mono-num text-base font-black ${
                          isCorrect
                            ? 'bg-emerald-400 text-[#041a11]'
                            : hasWrongPickers
                            ? 'bg-rose-500/80 text-white'
                            : 'bg-white/10 text-white/50'
                        }`}
                      >
                        {OPTION_LETTERS[idx]}
                      </span>
                      <span className="font-display text-2xl font-extrabold text-white">{opt}</span>
                    </div>
                    {isCorrect && (
                      <span className="rounded-full bg-emerald-400 px-3 py-1 text-xs font-black uppercase tracking-wider text-[#041a11]">
                        {tr("✓ CORRECT")}
                      </span>
                    )}
                  </div>

                  {pickers.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {pickers.map((p) => {
                        const pts = p.pointsEarned + p.bonusPoints;
                        return (
                          <span
                            key={p.playerId}
                            className={`flex items-center gap-2 rounded-full border px-3.5 py-1 text-sm font-bold ${
                              isCorrect
                                ? 'border-emerald-300/70 bg-emerald-500/30 text-white'
                                : 'border-rose-400/50 bg-rose-500/20 text-rose-100'
                            }`}
                          >
                            <Portrait name={p.name} size="1.55em"/><span>{p.name}</span>
                            {isCorrect ? (
                              <span className="font-mono-num font-black text-emerald-200">
                                +{pts}
                              </span>
                            ) : (
                              <span className="font-mono-num font-black text-rose-300">✕</span>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Round 2: Guess the Price Reveal — Hero Price + Visual Scale + Clear Ranked List */}
      {rev.roundType === 'guess_price' && rev.guessPrice && (
        <div className="flex flex-col gap-5">
          <div className="text-center">
            <div className="text-sm font-extrabold uppercase tracking-[0.22em] text-emerald-300">
              {q?.type==='guess_price'?q.locationOrBrand+" · ":tr("Correct answer ·")} {rev.guessPrice.title}
            </div>
            <div className="font-mono-num mt-1 text-6xl font-black gold-shimmer">
              {formatCurrency(rev.guessPrice.actualPrice, rev.guessPrice.currencySymbol, locale)}
            </div>
          </div>

          <PriceScaleReveal
            actualPrice={rev.guessPrice.actualPrice}
            currencySymbol={rev.guessPrice.currencySymbol}
            results={guesses}
          />
          <div className="flex flex-wrap justify-center gap-4">
            {guesses.map(r=><div key={r.playerId} className={'glass-panel rounded-2xl p-4 text-center grow '+(r.priceGuess && miss(r.priceGuess)===miss(guesses[0].priceGuess)?'ring-2 ring-amber-200':'')}>
              <strong className="text-xl">{r.name}</strong>
              {r.teamBid?.split ? <div className="my-2 text-base">
                {r.members.map(m=><div key={m.playerId} className={m.priceGuess===r.priceGuess?'text-amber-200 font-bold':'text-white/70'}>
                  {m.name} · {m.priceGuess?formatCurrency(m.priceGuess,rev.guessPrice!.currencySymbol,locale):'—'}
                </div>)}
              </div> : <div className="font-mono-num text-2xl my-2">{r.priceGuess?formatCurrency(r.priceGuess,rev.guessPrice!.currencySymbol,locale):'—'}</div>}
              {r.teamBid && <div className="text-sm">{tr(r.teamBid.split?'Half credit':'Full credit')}</div>}
              <strong className="text-emerald-300">+{(r.pointsEarned+r.bonusPoints).toLocaleString(locale)}</strong>
            </div>)}
          </div>
        </div>
      )}

      {/* Round 3: GeoGuessr Map Reveal — Big Map Left + Clean Ranked Distances Right */}
      {rev.roundType === 'geoguessr' && rev.geoguessr && (
        <div className="flex flex-col gap-5">
          <div className="text-center">
            <div className="text-sm font-extrabold uppercase tracking-[0.22em] text-emerald-300">
              {tr("Correct answer")}
            </div>
            <div className="font-display mt-1 text-4xl font-extrabold text-white">
              {rev.geoguessr.title}, <span className="text-[#f0c46c]">{rev.geoguessr.country}</span>
            </div>
          </div>

          <div className="grid grid-cols-12 items-start gap-6">
            <div className="col-span-7">
              <GeoMapReveal
                targetLat={rev.geoguessr.lat}
                targetLng={rev.geoguessr.lng}
                targetTitle={rev.geoguessr.title}
                targetCountry={rev.geoguessr.country}
                results={rev.results}
              />
            </div>

            <div className="col-span-5">
              <RankedRevealList results={rev.results} columns={1} />
            </div>
          </div>
        </div>
      )}

      {/* Round 4: Call Out the Room — Clean Consensus Bars */}
      {rev.roundType === 'callout' && rev.callout && (
        <div className="glass-panel mx-auto w-full max-w-4xl rounded-3xl p-8">
          {q?.type === 'callout' && (
            <h3 className="font-display mb-7 text-center text-3xl font-extrabold text-white">
              {q.prompt}
            </h3>
          )}

          <div className="space-y-4">
            {rev.callout.tallies.map((tally) => {
              const target = state.players.find((p) => p.id === tally.playerId);
              if (!target) return null;
              const isWinner = rev.callout!.winnerIds.includes(tally.playerId);
              const maxVotes = Math.max(...rev.callout!.tallies.map((x) => x.votes), 1);
              const barPct = Math.max(22, (tally.votes / maxVotes) * 100);

              return (
                <div key={tally.playerId} className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl font-extrabold text-white">{target.name}</span>
                    </div>
                    <span className="font-mono-num text-lg font-extrabold text-[#f0c46c]">
                      {tally.votes} {tally.votes === 1 ? 'vote' : 'votes'}
                    </span>
                  </div>

                  <div className="h-12 w-full overflow-hidden rounded-2xl bg-black/35">
                    <div
                      className={`flex h-full items-center gap-2 rounded-2xl px-4 transition-all duration-700 ${
                        isWinner
                          ? 'bg-gradient-to-r from-[#d99b38] to-[#f5d27e] text-[#06110e]'
                          : 'bg-white/15 text-white'
                      }`}
                      style={{ width: `${barPct}%` }}
                    >
                      {tally.voterIds.map((vid) => {
                        const v = state.players.find((p) => p.id === vid);
                        return v ? (
                          <span
                            key={vid}
                            className="rounded-full bg-black/20 px-3 py-0.5 text-xs font-bold whitespace-nowrap"
                          >
                            {v.name}
                          </span>
                        ) : null;
                      })}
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
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
          <div className="text-center">
            <div className="text-sm font-extrabold uppercase tracking-[0.22em] text-emerald-300">
              {tr("Correct answer ·")} {rev.timeline.title}
            </div>
            <div className="font-mono-num mt-1 text-7xl font-black gold-shimmer">
              {rev.timeline.actualYear}
            </div>
          </div>
          <RankedRevealList results={rev.results} columns={1} />
        </div>
      )}

      {/* Round 5: Bet on the Room Reveal */}
      {rev.roundType === 'bet_room' && rev.betRoom && (
        <div className="flex flex-col gap-5">
          <div className="text-center">
            <div className="text-sm font-extrabold uppercase tracking-[0.22em] text-emerald-300">
              {tr("Correct answer")}
            </div>
            <div className="font-mono-num mt-1 text-6xl font-black gold-shimmer">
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
                      ? 'scale-105 border-emerald-400 bg-emerald-500/25 shadow-[0_0_32px_rgba(16,185,129,0.45)]'
                      : 'border-rose-500/30 bg-rose-950/25 opacity-55'
                  }`}
                >
                  <div
                    className={`mb-1.5 rounded-full px-2.5 py-0.5 font-mono-num text-xs font-black ${
                      isWin ? 'bg-emerald-400 text-[#041a11]' : 'bg-rose-500/30 text-rose-200'
                    }`}
                  >
                    {isWin ? `${tr('✓ WINS')} ${slot.odds}:1` : `${slot.odds}:1`}
                  </div>
                  <div className="font-mono-num text-lg font-extrabold text-white">
                    {slot.isLowerThanAll ? tr("LOWER") : slot.label}
                  </div>
                  {authors.length > 0 && (
                    <div className={`mt-1.5 text-xs font-bold ${isWin ? 'text-emerald-200' : 'text-white/55'}`}>
                      {authors.map((a) => a!.name).join(', ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <RankedRevealList results={rev.results} columns={2} />
        </div>
      )}
    </div>
  );
}

function RankedRevealList({
  results,
  columns = 1,
}: {
  results: NonNullable<ServerStateSnapshot['revealData']>['results'];
  columns?: 1 | 2;
}) {
  const {tr,locale}=useLanguage();
  const bestNet = Math.max(...results.map((r) => r.pointsEarned + r.bonusPoints), 0);

  return (
    <div className={columns === 2 ? 'grid grid-cols-2 gap-3' : 'flex flex-col gap-2.5'}>
      {results.map((r, idx) => {
        const net = r.pointsEarned + r.bonusPoints;
        const isTopWinner = net > 0 && net === bestNet;

        return (
          <div
            key={r.playerId}
            className={`flex items-center justify-between rounded-2xl border px-4 py-3 transition ${
              isTopWinner
                ? 'border-[#f0c46c] bg-gradient-to-r from-[#f0c46c]/22 to-emerald-950/50 shadow-[0_0_24px_rgba(240,196,108,0.25)]'
                : 'border-white/10 bg-black/30'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono-num text-sm font-black ${
                  isTopWinner
                    ? 'bg-[#f0c46c] text-[#06110e]'
                    : 'bg-white/10 text-white/55'
                }`}
              >
                #{results.findIndex(item=>item.pointsEarned+item.bonusPoints===net)+1}
              </div>
              <div className="min-w-0">
                <div className="truncate text-base font-extrabold text-white"><Portrait name={r.name} size="1.6em"/> {r.name}</div>
                <div className="truncate text-xs font-medium text-white/60">{r.detailText}</div>
              </div>
            </div>

            <div
              className={`ml-3 shrink-0 font-mono-num text-xl font-black ${
                isTopWinner
                  ? 'text-[#f0c46c]'
                  : net > 0
                  ? 'text-emerald-300'
                  : net < 0
                  ? 'text-rose-400'
                  : 'text-white/30'
              }`}
            >
              {net > 0 ? `+${net.toLocaleString(locale)}` : net}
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
  const {tr,locale}=useLanguage();
  if(state.currentRoundType==='guess_price') return <div className="mx-auto flex flex-col gap-8 text-center">
    <h2 className="font-display text-6xl font-bold text-amber-100">{tr("Three prices left")}</h2>
    <PriceTeams state={state}/>
    <p className="text-2xl font-semibold">{tr("Three prices. Standings sealed.")}</p>
  </div>
  const maxScore = Math.max(...state.players.map((p) => p.score), 1);

  return (
    <div className="mx-auto w-full max-w-4xl animate-pop-in">
      <div className="mb-6 text-center">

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
                    #{p.rank}
                  </div>
                  <div>
                    <div className="flex items-center gap-2 text-2xl font-extrabold text-white">
                      <Portrait name={p.name} size="1.55em"/><span>{p.name}</span>
                      {p.streak >= 2 && (
                        <span className="rounded-full bg-orange-500/20 px-2.5 py-0.5 text-xs font-bold text-orange-300">
                          {p.streak}x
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
                    {p.score.toLocaleString(locale)}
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

function SoloVictory({state,send}:{state:ServerStateSnapshot;send:(msg:ClientMessage)=>void}){
  const {tr,locale}=useLanguage();
  const winners=state.individualWinners;
  return <section className="victory">
    <h2>{tr(winners.length===1?'Individual champion':'Individual champions')}</h2>
    <div className="champions">{winners.map(p=><Portrait name={p.name} key={p.id} size="min(14vw,24vh)"/>)}</div>
    <strong className="font-display gold-shimmer">{winners.map(p=>p.name).join(' & ')}</strong>
    <b>{winners[0]?.score.toLocaleString(locale)} {tr('pts')}</b>
    <button className="gold-glow" onClick={()=>send({type:'host_next'})}>{tr('Reveal teams')}</button>
  </section>;
}

function TeamVictory({state}:{state:ServerStateSnapshot}){
  const {tr,locale}=useLanguage();
  const sorted=[...state.priceTeams].sort((a,b)=>b.points-a.points);
  const winners=sorted.filter(t=>t.points===sorted[0].points);
  const runners=sorted.filter(t=>t.points<sorted[0].points);
  return <section className="victory">
    <h2>{tr(winners.length===1?'Team champions':'Team tie')}</h2>
    <div className="champions">{winners.flatMap(t=>t.ids).map(id=>
      <Portrait key={id} name={state.players.find(p=>p.id===id)!.name} size="min(13vw,21vh)"/>)}</div>
    <strong className="font-display gold-shimmer">{winners.map(t=>t.name).join(' · ')}</strong>
    <b>{sorted[0]?.points.toLocaleString(locale)} {tr('pts')}</b>
    <div className="runners">{runners.map(t=>
      <div key={t.name}><span>#{sorted.findIndex(other=>other.points===t.points)+1}</span> {t.name} · {t.points.toLocaleString(locale)}</div>)}</div>
    {state.individualWinners.length>0 && <p>{tr(state.individualWinners.length===1?'Individual champion':'Individual champions')} · {state.individualWinners.map(p=>p.name).join(' & ')}</p>}
  </section>;
}

function PodiumView({
  state,
  t,
  send,
}: {
  state: ServerStateSnapshot;
  t: (k: string, f?: string) => string;
  send: (msg: ClientMessage) => void;
}) {
  const {tr,locale}=useLanguage();
  const top3 = useMemo(() => state.players.slice(0, 3), [state.players]);
  const [first, second, third] = top3;
  const joint = state.players.filter(p=>p.rank===1);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-7 animate-pop-in">
      <div className="text-center">
        <div className="mb-1 text-xs font-extrabold uppercase tracking-[0.25em] text-[#f0c46c]">
          {tr("Champion")}
        </div>
        <h2 className="font-display text-6xl font-extrabold gold-shimmer">
          {joint.length>1 ? joint.map(p=>p.name).join(' & ') + tr(" tie") : first ? first.name+' '+tr('Wins') : t('podium.title', 'Champion')}
        </h2>
      </div>

      {/* 3-Tier Olympic Podium */}
      <div className="flex w-full max-w-3xl items-end justify-center gap-5 pt-4">
        {/* 2nd Place */}
        {second && (
          <div className="flex w-1/3 flex-col items-center">
            <Portrait name={second.name} size="9vh"/><div className="text-2xl font-extrabold text-white">{second.name}</div>
            <div className="mb-3 font-mono-num text-lg font-bold text-slate-300">
              {second.score.toLocaleString(locale)} {tr("pts")}
            </div>
            <div className="flex h-[9vh] w-full flex-col items-center justify-center rounded-t-3xl border-t-4 border-slate-300 bg-gradient-to-b from-slate-300/25 to-slate-800/40">
              <span className="font-display text-4xl font-black text-slate-200">{second.rank===1 ? tr("1st") : tr("2nd")}</span>
            </div>
          </div>
        )}

        {/* 1st Place */}
        {first && (
          <div className="flex w-1/3 flex-col items-center">
            <Portrait name={first.name} size="9vh"/><div className="text-3xl font-black text-[#fff0c2]">{first.name}</div>
            <div className="mb-3 font-mono-num text-xl font-black text-[#f0c46c]">
              {first.score.toLocaleString(locale)} {tr("pts")}
            </div>
            <div className="gold-glow flex h-44 w-full flex-col items-center justify-center rounded-t-3xl border-t-4 border-[#f0c46c] bg-gradient-to-b from-[#f0c46c]/35 to-[#6e4e13]/40">
              <span className="font-display text-5xl font-black text-[#fff0c2]">{tr("1st")}</span>
            </div>
          </div>
        )}

        {/* 3rd Place */}
        {third && (
          <div className="flex w-1/3 flex-col items-center">
            <Portrait name={third.name} size="9vh"/><div className="text-2xl font-extrabold text-white">{third.name}</div>
            <div className="mb-3 font-mono-num text-lg font-bold text-amber-300">
              {third.score.toLocaleString(locale)} {tr("pts")}
            </div>
            <div className="flex h-[7vh] w-full flex-col items-center justify-center rounded-t-3xl border-t-4 border-amber-600 bg-gradient-to-b from-amber-600/25 to-amber-950/40">
              <span className="font-display text-4xl font-black text-amber-300">{third.rank===1 ? tr("1st") : third.rank===2 ? tr("2nd") : tr("3rd")}</span>
            </div>
          </div>
        )}
      </div>

      {/* Data-Driven Championship Awards */}
      {state.awards.length > 0 && (
        <div className="w-full">
          <div className="mb-3 text-center text-xs font-extrabold uppercase tracking-[0.25em] text-[#f0c46c]">
            {t('podium.awards_title', 'Awards')}
          </div>
          <div className="grid grid-cols-4 gap-4">
            {state.awards.map((aw) => (
              <div
                key={aw.id}
                className="glass-panel flex flex-col items-center rounded-2xl p-4 text-center"
              >
                <div className="font-display text-lg font-extrabold text-[#f0c46c]">{aw.title}</div>
                <div className="mb-2 text-xs text-white/55">{aw.subtitle}</div>
                <div className="text-base font-bold text-white">{aw.playerName}</div>
                <div className="mt-1 font-mono-num text-xs font-bold text-emerald-300">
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
