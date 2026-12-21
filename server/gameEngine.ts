import {type StackGame, type Pose, newStack, beginWave, move, settle, botPose} from '../shared/stack.js';
import {practiceAnswers} from './hostPractice.js';
import {pricePairs,cast} from '../shared/familyShow.js';
import { archives, roadTrip } from './family.js';
import crypto from 'node:crypto';
import type {
  AnyQuestion,
  BetBoardState,
  BetRoomQuestion,
  CalloutQuestion,
  ClientQuestion,
  GameConfig,
  GamePhase,
  GeoGuessrQuestion,
  GuessPriceQuestion,
  HigherLowerQuestion,
  Player,
  PlayerRevealResult,
  PublicPlayer,
  RevealData,
  RoundType,
  ServerStateSnapshot,
  SongBlitzQuestion,
  SoundCueType,
  TelemetryAward,
  TimelineQuestion,
} from '../shared/types.js';
import {
  buildBetBoard,
  formatCurrency,
  formatNumberWithUnit,
  haversineKm,
  matchArtistGuess,
  resolveWinningBetSlot,
  scoreCallout,
  scoreGeoGuessr,
  scoreGuessPrice,
  scoreHigherLower,
  scoreSongBlitz,
  scoreTimeline,
} from '../shared/scoring.js';
import type { LoadedContent } from './contentLoader.js';

const QUESTION_LEAD_IN_MS = 1_800;

const BASE_TIMERS_MS: Record<RoundType | 'betting', number> = {
  higher_lower: 12_000,
  song_blitz: 10_000,
  guess_price: 0,
  geoguessr: 40_000,
  callout: 22_000,
  timeline: 22_000,
  memory: 10_000,
  mystery: 11_000,
  bet_room: 26_000,
  betting: 30_000,
};

interface PlayerTelemetry {
  lockInMsTotal: number;
  lockInCount: number;
  bestGeoKm: number;
  bestPriceErrorPct: number;
  worstPriceErrorPct: number;
  calloutMajorityHits: number;
  songBlitzHits: number;
  betTotalWon: number;
}

interface StoredSubmission {
  playerId: string;
  submittedAt: number;
  payload: unknown;
}

export class GameEngine {
  private players = new Map<string, Player>();
  private telemetry = new Map<string, PlayerTelemetry>();
  private phase: GamePhase = 'lobby';
  private config: GameConfig = {
    enabledRounds: ['song_blitz', 'geoguessr', 'memory', 'guess_price'],
    rehearsal: false,
    questionsPerRound: 4,
    currencySymbol: '€',
    includeCustomPack: true,
    soundEnabled: true,
    timerMultiplier: 1,
  };

  private content: LoadedContent;
  private roomCode = 'XMAS';
  private joinUrl = '';
  private isCloudHosted = false;
  private tvSoloPlayerId: string | null = null;
  private qrDataUrl = '';
  private hostPin: string;

  private roundQueues = new Map<RoundType, AnyQuestion[]>();
  private roundIndex = 0;
  private questionIndex = 0;
  private currentQuestionRaw: AnyQuestion | null = null;
  private step = 0;
  private doubled = new Set<string>();
  stepId = 0;
  private pendingPhones: Set<string> | null = null;
  private graceMs = 0;
  private displayOffsets = new Map<string, number>();
  private questionStartedAt = 0;
  private timerEndsAt: number | null = null;
  private timerDurationMs = 0;
  private paused = false;
  private pausedRemainingMs: number | null = null;
  private activeTimerHandle: ReturnType<typeof setTimeout> | null = null;
  private earlyEndHandle: ReturnType<typeof setTimeout> | null = null;

  private priceDrafts = new Map<string,NonNullable<ServerStateSnapshot['priceDraft']>>();
  private individualWinners: PublicPlayer[] = [];

  private priceTeams() {
    const remaining = new Set(this.players.values());
    const groups: Player[][] = [];
    for (const pair of pricePairs) {
      const members = pair.flatMap(name=>[...remaining].filter(p=>p.name.toLowerCase()===name.toLowerCase()));
      if (members.length) groups.push(members);
      members.forEach(p=>remaining.delete(p));
    }
    // During phone tests a guest can occupy a missing cast member's seat.
    const testing=[...this.players.values()].some(p=>p.simulated);
    for (const guest of remaining) {
      const open=testing && groups.find(group=>group.length===1);
      if(open) open.push(guest);
      else groups.push([guest]);
    }
    return groups.map(group=>({
      ids:group.map(p=>p.id), name:group.map(p=>p.name).join(' & '),
      locked:group.every(p=>this.submissions.has(p.id)),
      points:group[0].score
    }));
  }

  private submissions = new Map<string, StoredSubmission>();
  private betSubmissions = new Map<string, Array<{ slotId: string; amount: number }>>();
  private betBoard: BetBoardState | null = null;
  private revealData: RevealData | null = null;
  private awards: TelemetryAward[] = [];
  private soundCueCounter = 0;
  private soundCue: { id: number; cue: SoundCueType } | null = null;

  private stack?:StackGame;
  get stacking(){return !!this.stack}
  private wave=0;

  stackHost(action:string,wave?:number) {
    const g=this.stack;
    if(action==='open' && !g && !this.paused && ['lobby','round_intro','leaderboard'].includes(this.phase)){
      const ids=[...this.players.values()].filter(p=>p.connected).map(p=>p.id);
      if(ids.length===1 && this.phase==='lobby'){
        const name=this.players.get(ids[0])!.name.toLowerCase();
        ids.push(...cast.filter(c=>c.name.toLowerCase()!==name).slice(0,5).map(c=>'bot-'+c.name));
      }
      if(ids.length<2 || ids.length>6) return;
      this.stack=newStack(ids,++this.wave);
    } else if(!g) return;
    else if(action==='close'){
      this.cancelPractice();
      this.stack=undefined;
    } else if(action==='restart' && g.stage==='winner' && wave===g.wave){
      this.stack=newStack(g.boards.map(t=>t.id),++this.wave);
    } else if(action==='next' && g.stage==='ready' && wave===g.wave){
      beginWave(g,++this.wave);
      this.emitSound('question_start');
      this.scheduleStack(g);
    } else if(action==='pause' && (g.stage==='moving'||g.stage==='settled')){
      if(g.frozenMs===undefined){
        this.cancelPractice();
        g.frozenMs=Date.now()-g.startedAt;
      }else{
        g.startedAt=Date.now()-g.frozenMs;
        delete g.frozenMs;
        this.scheduleStack(g);
      }
    } else return;
    this.broadcast();
  }

  stackMove(id:string|undefined,wave:number,p:Pose,lock:boolean) {
    const g=this.stack;
    const seat=id??(this.hostPractice?g?.boards[0].id:undefined);
    if(!g||!seat||!move(g,seat,wave,p,lock))return;
    this.onStateChange(lock?[seat]:[],true);
    if(lock && g.boards.every(b=>b.out||b.locked)) this.scheduleStack(g);
  }

  private scheduleStack(g:StackGame){
    this.cancelPractice();
    const elapsed=Date.now()-g.startedAt;
    const wave=g.wave;
    const moving=g.stage==='moving';
    const complete=g.boards.every(b=>b.out||b.locked);
    const end=moving?(complete?Math.min(1750,g.duration):g.duration+300):g.duration;
    if(moving) g.boards.forEach((b,index)=>{
      const automated=this.hostPractice ? index!==0 : b.id.startsWith('bot-') || this.players.get(b.id)?.simulated;
      if(!automated||b.out||b.locked)return;
      const pose=botPose(g,b,index);
      const at=g.duration*(.4+index*.09);
      this.practiceTimers.push(setTimeout(()=>this.stackMove(b.id,wave,pose,false),Math.max(0,at-650-elapsed)));
      this.practiceTimers.push(setTimeout(()=>this.stackMove(b.id,wave,pose,true),Math.max(0,at-elapsed)));
    });
    this.practiceTimers.push(setTimeout(()=>{
      if(this.stack!==g || wave!==g.wave || g.frozenMs!==undefined)return;
      if(moving){
        settle(g);
        if(g.stage==='winner')this.emitSound('podium');
        else if(g.boards.some(b=>b.eliminatedAt===g.level))this.emitSound('reveal_drama');
        else if(g.boards.some(b=>!b.out&&b.chain))this.emitSound('reveal_good');
        else this.emitSound('lock_in');
      }else beginWave(g,++this.wave);
      if(g.stage!=='winner')this.scheduleStack(g);
      this.broadcast();
    },Math.max(0,end-elapsed)));
  }

  private answersClosed = false;
  private recovering = false;
  private saveFailed = false;

  // Explicit allowlist. Never persist host permissions, connection secrets or live handles.
  checkpoint() {
    if (this.hostPractice || this.tvSoloPlayerId || this.phase === 'lobby') return null;
    const remaining = this.timerEndsAt === null ? this.pausedRemainingMs
      : Math.max(500, Math.min(this.timerDurationMs, this.timerEndsAt - Date.now()));
    return {
      version: 1, savedAt: Date.now(), preparing: !!this.pendingPhones, remaining,
      roster: [...this.players.values()].map(({token, isHost, connected, ...player}) => player),
      state: {
        answersClosed:this.answersClosed, phase:this.phase, config:this.config, telemetry:this.telemetry, roundQueues:this.roundQueues,
        roundIndex:this.roundIndex, questionIndex:this.questionIndex, currentQuestionRaw:this.currentQuestionRaw,
        step:this.step, stepId:this.stepId, doubled:this.doubled, graceMs:this.graceMs,
        timerDurationMs:this.timerDurationMs, questionStartedAt:this.questionStartedAt,
        priceDrafts:this.priceDrafts, individualWinners:this.individualWinners,
        submissions:this.submissions, betSubmissions:this.betSubmissions, betBoard:this.betBoard,
        revealData:this.revealData, awards:this.awards, displayOffsets:this.displayOffsets,
      }
    };
  }

  restore(save: NonNullable<ReturnType<GameEngine['checkpoint']>>) {
    if (this.phase !== 'lobby' || this.hostPractice || save.version !== 1 ||
        !(save.state.roundQueues instanceof Map) || !(save.state.submissions instanceof Map) ||
        !save.state.roundQueues.has(save.state.config.enabledRounds[save.state.roundIndex])) {
      throw new Error('Incompatible game save');
    }
    const players = new Map(save.roster.map(p => [p.id,{
      ...p, connected:!!p.simulated, isHost:false, token:crypto.randomBytes(12).toString('hex')
    }]));
    Object.assign(this, save.state);
    this.players = players;
    this.paused = this.recovering = true;
    this.pausedRemainingMs = save.remaining;
    if (save.preparing) this.pendingPhones = new Set();
  }

  setSaveFailed(value:boolean) { this.saveFailed = value; }

  pauseForOutage() {
    if(this.stack && this.stack.frozenMs===undefined) return this.stackHost('pause',this.stack.wave);
    if (!this.paused && (this.phase === 'question' || this.phase === 'betting')) this.togglePause();
  }

  get clockRunning() { return this.timerEndsAt !== null; }

  private onStateChange: (draftTeam?: string[], motion?:boolean) => void;

  constructor(
    content: LoadedContent,
    joinUrl: string,
    qrDataUrl: string,
    isCloudHosted: boolean,
    hostPin: string,
    onStateChange: (draftTeam?: string[], motion?:boolean) => void,
    private readonly hostPractice=false
  ) {
    this.content = content;
    this.joinUrl = joinUrl;
    this.isCloudHosted = isCloudHosted;
    this.qrDataUrl = qrDataUrl;
    this.hostPin = hostPin;
    this.onStateChange = ()=>{};
    if(hostPractice) for(const p of cast) this.joinPlayer(p.name,p.name.slice(0,2),p.color);
    this.onStateChange = onStateChange;
    this.config.currencySymbol = content.defaultPack.currencySymbol || '€';
  }

  setJoinEndpoint(joinUrl: string, qrDataUrl: string, isCloudHosted: boolean): void {
    if (this.joinUrl === joinUrl && this.isCloudHosted === isCloudHosted) return;
    this.joinUrl = joinUrl;
    this.qrDataUrl = qrDataUrl;
    this.isCloudHosted = isCloudHosted;
    this.broadcast();
  }

  getHostPin(): string {
    return this.hostPin;
  }

  verifyHostPin(pin: string): boolean {
    return pin.trim() === this.hostPin;
  }

  setPlayerHost(playerId: string, isHost: boolean): void {
    const p = this.players.get(playerId);
    if (!p) return;
    p.isHost = isHost;
    this.broadcast();
  }

  joinPlayer(
    name: string,
    avatar: string,
    color: string,
    existingToken?: string
  ): { player: Player; isReconnect: boolean } {
    const cleanName = name.trim().slice(0, 18) || 'Guest';

    if(this.phase==='lobby' && !this.stack){
      const bots=[...this.players.values()].filter(p=>p.simulated);
      const existing=[...this.players.values()].some(p=>p.token===existingToken || (!p.simulated && p.name.toLowerCase()===cleanName.toLowerCase()));
      const bot=bots.find(p=>p.name.toLowerCase()===cleanName.toLowerCase())
        ?? (!existing && this.players.size>=cast.length ? bots.at(-1) : undefined);
      if(bot){
        this.players.delete(bot.id);
        this.telemetry.delete(bot.id);
      }
    }

    if (existingToken) {
      for (const p of this.players.values()) {
        if (p.token === existingToken) {
          p.connected = true;
          if (this.phase === 'lobby') {
            p.name = cleanName;
            p.avatar = avatar || p.avatar;
            p.color = color || p.color;
          }
          this.broadcast();
          return { player: p, isReconnect: true };
        }
      }
    }

    // Also reconnect by case-insensitive name if disconnected
    for (const p of this.players.values()) {
      if (!p.connected && p.name.toLowerCase() === cleanName.toLowerCase()) {
        p.connected = true;
        this.broadcast();
        return { player: p, isReconnect: true };
      }
    }

    const player=this.addPlayer(cleanName,avatar,color,false);
    this.emitSound('join');
    this.broadcast();
    return { player, isReconnect: false };
  }

  fillSeats(enabled:boolean) {
    if(this.phase!=='lobby' || this.stack || this.hostPractice)return;
    if(enabled){
      for(const member of cast){
        if(this.players.size>=cast.length)break;
        if([...this.players.values()].some(p=>p.name.toLowerCase()===member.name.toLowerCase()))continue;
        this.addPlayer(member.name,member.name,member.color,true);
      }
    }else this.removeStandIns();
    this.broadcast();
  }

  private removeStandIns(){
    for(const p of this.players.values())if(p.simulated){
      this.players.delete(p.id);
      this.telemetry.delete(p.id);
    }
  }

  private addPlayer(cleanName:string,avatar:string,color:string,simulated:boolean){
    const id = crypto.randomUUID().slice(0, 8);
    const token = crypto.randomBytes(12).toString('hex');
    const player: Player = {
      id,
      token,
      name: cleanName,
      avatar: avatar || cleanName.slice(0, 2).toUpperCase(),
      color: color || '#f0c46c',
      score: 0,
      previousRank: this.players.size + 1,
      streak: 0,
      bestStreak: 0,
      connected: true,
      isHost: false,
      simulated, joinedAt: Date.now(),
    };
    this.players.set(id, player);
    this.telemetry.set(id, createEmptyTelemetry());
    return player;
  }

  reconnectByToken(token: string): Player | null {
    for (const p of this.players.values()) {
      if (p.token === token) {
        p.connected = true;
        this.broadcast();
        return p;
      }
    }
    return null;
  }

  setPlayerDisconnected(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    p.connected = false;
    if(this.stack?.boards.some(b=>b.id===playerId && !b.out)) this.pauseForOutage();
    this.releasePhone(playerId);
    this.broadcast();
  }

  kickPlayer(playerId: string): void {
    this.players.delete(playerId);
    this.releasePhone(playerId);
    this.telemetry.delete(playerId);
    this.submissions.delete(playerId);
    this.betSubmissions.delete(playerId);
    this.broadcast();
  }

  updateConfig(patch: Partial<GameConfig>): void {
    if (this.phase !== 'lobby') {
      if (typeof patch.soundEnabled === 'boolean') {
        this.config.soundEnabled = patch.soundEnabled;
        this.broadcast();
      }
      return;
    }
    if (typeof patch.roadTrip === 'boolean') this.config.roadTrip = patch.roadTrip;
    if (typeof patch.familyArchives === 'boolean') this.config.familyArchives = patch.familyArchives;
    if (typeof patch.costumePhoto === 'boolean') this.config.costumePhoto = patch.costumePhoto;
    if (typeof patch.rehearsal === 'boolean') this.config.rehearsal = patch.rehearsal;
    if (patch.enabledRounds) {
      const valid = patch.enabledRounds.filter((r) =>
        ['song_blitz', 'higher_lower', 'guess_price', 'geoguessr', 'memory', 'mystery'].includes(r)
      );
      if (valid.length > 0) {
        this.config.enabledRounds = [...new Set(valid)].sort((a,b)=>Number(a==='guess_price')-Number(b==='guess_price'));
      }
    }
    if (typeof patch.questionsPerRound === 'number') {
      this.config.questionsPerRound = Math.max(2, Math.min(6, Math.round(patch.questionsPerRound)));
    }
    if (typeof patch.currencySymbol === 'string' && patch.currencySymbol.trim()) {
      this.config.currencySymbol = patch.currencySymbol.trim().slice(0, 4);
    }
    if (typeof patch.includeCustomPack === 'boolean') {
      this.config.includeCustomPack = patch.includeCustomPack;
    }
    if (typeof patch.soundEnabled === 'boolean') {
      this.config.soundEnabled = patch.soundEnabled;
    }
    if (typeof patch.timerMultiplier === 'number') {
      this.config.timerMultiplier = Math.max(0.75, Math.min(1.6, patch.timerMultiplier));
    }
    this.broadcast();
  }

  private showLengths() {
    return Object.fromEntries(this.config.enabledRounds.map(round=>[round,
      (round==='memory' && this.config.roadTrip ? roadTrip.length : 0) +
      (round==='memory' && this.config.familyArchives ? archives.length : this.content.defaultPack[round]?.length ?? 0) +
      (this.config.includeCustomPack ? this.content.customPack?.[round]?.length ?? 0 : 0)
    ]));
  }

  preview(round: RoundType,index: number,intro=false): void {
    const roundIndex=this.config.enabledRounds.indexOf(round);
    if (roundIndex<0 || !Number.isInteger(index) || index<0 || index>=this.showLengths()[round]) return;
    if (this.phase!=='lobby') this.restartToLobby(true);
    this.config.rehearsal=false;
    this.startGame({roundIndex,index,intro});
  }

  startGame(from?: {roundIndex:number;index:number;intro:boolean}): void {
    if (this.phase !== 'lobby') return;
    this.doubled.clear();
    this.individualWinners = [];
    this.clearTimers();
    this.resetPauseState();

    // If started directly on TV with zero phone players, enter TV Solo Mode automatically
    if (this.players.size === 0) {
      const { player } = this.joinPlayer('TV', 'TV', '#f0c46c');
      this.tvSoloPlayerId = player.id;
    } else if (this.tvSoloPlayerId && this.players.size > 1) {
      // Remove auto-created solo TV player if real phone players joined
      this.players.delete(this.tvSoloPlayerId);
      this.telemetry.delete(this.tvSoloPlayerId);
      this.tvSoloPlayerId = null;
    }

    // Reset scores & telemetry
    let idx = 1;
    for (const p of this.players.values()) {
      p.score = 0;
      p.streak = 0;
      p.bestStreak = 0;
      p.previousRank = idx++;
      this.telemetry.set(p.id, createEmptyTelemetry());
    }

    this.buildRoundQueues();
    this.roundIndex = from?.roundIndex ?? 0;
    this.questionIndex = from?.index ?? 0;
    this.currentQuestionRaw = null;
    this.betBoard = null;
    this.revealData = null;
    this.awards = [];

    if (from && !from.intro) this.startQuestion();
    else this.enterRoundIntro();
  }

  restartToLobby(keepStandIns=false): void {
    if(!keepStandIns)this.removeStandIns();
    this.stack=undefined;
    this.recovering = false;
    this.clearTimers();
    this.resetPauseState();
    if (this.tvSoloPlayerId) {
      this.players.delete(this.tvSoloPlayerId);
      this.telemetry.delete(this.tvSoloPlayerId);
      this.tvSoloPlayerId = null;
    }
    this.phase = 'lobby';
    this.individualWinners = [];
    this.roundIndex = 0;
    this.questionIndex = 0;
    this.currentQuestionRaw = null;
    this.betBoard = null;
    this.revealData = null;
    this.awards = [];
    this.submissions.clear();
    this.betSubmissions.clear();
    for (const p of this.players.values()) {
      p.score = 0;
      p.streak = 0;
      p.bestStreak = 0;
    }
    this.broadcast();
  }

  hostSkipTimer(): void {
    if (this.recovering) return;
    this.paused = false;
    this.pausedRemainingMs = null;
    if (this.phase === 'question') {
      if (this.activeTimerHandle) clearTimeout(this.activeTimerHandle);
      this.advanceStep();
    } else if (this.phase === 'betting') {
      this.finishBettingPhase();
    }
  }

  togglePause(): void {
    if (this.recovering) {
      this.recovering = false;
      if (this.phase === 'suspense' || this.phase === 'countdown' || this.phase === 'podium') {
        this.paused = false;
        return this.broadcast();
      }
      if (this.pendingPhones) {
        this.pendingPhones = new Set([...this.players.values()]
          .filter(p=>p.connected && !p.simulated && !this.submissions.has(p.id)).map(p=>p.id));
        this.stepId++;
      }
    }
    if (this.phase === 'suspense' || this.phase === 'countdown') return;
    if (this.phase === 'lobby' || this.phase === 'podium') return;

    if (!this.paused) {
      this.paused = true;
      if (this.pendingPhones && this.activeTimerHandle) clearTimeout(this.activeTimerHandle);
      this.cancelPractice();
      if ((this.phase === 'question' || this.phase === 'betting') && this.timerEndsAt !== null) {
        this.pausedRemainingMs = Math.min(
          this.timerDurationMs,
          Math.max(500, this.timerEndsAt - Date.now())
        );
        this.clearTimers();
      } else {
        this.pausedRemainingMs = null;
      }
      this.broadcast();
      return;
    }

    // Resume from pause
    this.paused = false;
    if (this.pendingPhones) return this.waitForPhones();
    const resumeMs = this.pausedRemainingMs;
    this.pausedRemainingMs = null;

    if ((this.phase === 'question' || this.phase === 'betting') && resumeMs !== null) {
      this.timerEndsAt = Date.now() + resumeMs;
      this.questionStartedAt = this.timerEndsAt - this.timerDurationMs;
      const mode = this.phase;
      this.activeTimerHandle = setTimeout(() => {
        if (mode === 'question') {
          this.advanceStep(true);
        } else {
          this.finishBettingPhase();
        }
      }, resumeMs + (mode === 'question' ? this.graceMs : 0));
    }
    this.schedulePractice();
    this.broadcast();
  }

  hostNext(): void {
    if (this.recovering) return this.togglePause();
    if (this.paused) {
      this.paused = false;
      this.pausedRemainingMs = null;
    }
    if (this.phase === 'suspense') return this.evaluateAndReveal();
    if (this.phase === 'countdown') return this.enterPodium();
    if (this.phase === 'lobby') {
      this.startGame();
      return;
    }
    if (this.phase === 'round_intro') {
      this.startQuestion();
      return;
    }
    if (this.phase === 'question') {
      // Space advances a completed team round. The explicit host button can end it early.
      if(this.currentQuestionRaw?.type==='guess_price' && this.priceTeams().some(t=>!t.locked)) return;
      if (this.activeTimerHandle) clearTimeout(this.activeTimerHandle);
      this.advanceStep();
      return;
    }
    if (this.phase === 'betting') {
      this.finishBettingPhase();
      return;
    }
    if (this.phase === 'reveal') {
      const roundType = this.getCurrentRoundType();
      const queue = roundType ? this.roundQueues.get(roundType) ?? [] : [];
      if (this.questionIndex + 1 < queue.length) {
        this.questionIndex += 1;
        if (roundType==='guess_price' && this.questionIndex===queue.length-3) {
          this.submissions.clear();
          return this.enterLeaderboard();
        }
        if(roundType==='memory' && this.config.roadTrip && !this.config.rehearsal && this.questionIndex===roadTrip.length)
          return this.enterRoundIntro();
        this.startQuestion();
      } else {
        if (this.isFinaleQuestion() || this.config.enabledRounds[this.roundIndex+1]==='guess_price') {
          if (this.players.size < 2) return this.enterPodium();
          this.clearTimers();
          this.phase = 'countdown';
          this.emitSound('reveal_drama');
          this.broadcast();
        }
        else this.enterLeaderboard();
      }
      return;
    }
    if (this.phase === 'podium' && this.config.enabledRounds[this.roundIndex+1]==='guess_price') {
      // Only the shared team total counts in the price round.
      for (const p of this.players.values()) {
        p.score = p.streak = p.bestStreak = 0;
        p.previousRank = 1;
      }
      this.awards = [];
      this.roundIndex++;
      this.questionIndex = 0;
      return this.enterRoundIntro();
    }
    if (this.phase === 'leaderboard') {
      if (this.getCurrentRoundType()==='guess_price' && this.questionIndex>0) return this.startQuestion();
      if (this.roundIndex + 1 < this.config.enabledRounds.length) {
        this.roundIndex += 1;
        this.questionIndex = 0;
        this.enterRoundIntro();
      } else {
        this.enterPodium();
      }
      return;
    }
    if (this.phase === 'podium') {
      this.restartToLobby();
    }
  }

  tvSubmitAnswer(payload: unknown): void {
    if (!this.tvSoloPlayerId) return;
    this.submitAnswer(this.tvSoloPlayerId, payload);
  }

  tvSubmitBets(bets: Array<{ slotId: string; amount: number }>): void {
    if (!this.tvSoloPlayerId) return;
    this.submitBets(this.tvSoloPlayerId, bets);
  }

  submitAnswer(playerId: string, payload: unknown): void {
    if (this.paused || this.phase !== 'question' || !this.currentQuestionRaw) return;
    if (!this.players.has(playerId)) return;
    if (this.answersClosed || this.submissions.has(playerId) || this.pendingPhones) return;
    if (this.timerEndsAt && Date.now() >= this.timerEndsAt + this.graceMs) return;

    const q = this.currentQuestionRaw;
    if (q.type === 'guess_price') {
      const input = payload as {questionId?:string;draft?:string;signal?:string;price?:number};
      if (!input || (input.questionId !== q.id && playerId !== this.tvSoloPlayerId)) return;
      const team = this.priceTeams().find(t=>t.ids.includes(playerId));
      if (!team || team.locked) return;
      if (typeof input.draft==='string' && /^\d{0,12}$/.test(input.draft)) {
        this.priceDrafts.set(playerId,{value:input.draft});
        this.onStateChange(team.ids);
        return;
      }
      const signal=input.signal;
      if(team.ids.length===2 && (signal==='higher'||signal==='lower'||signal==='split'||signal==='agree')){
        this.priceDrafts.set(playerId,{value:this.priceDrafts.get(playerId)?.value??'',signal});
        this.onStateChange(team.ids);
        return;
      }
      const price=input.price;
      if (!price || !Number.isSafeInteger(price) || price<1 || price>999999999999) return;
      this.submissions.set(playerId,{playerId,submittedAt:Date.now(),payload:{price}});
      this.priceDrafts.set(playerId,{value:String(price)});
      this.emitSound('lock_in');
      this.broadcast();
      if (this.tvSoloPlayerId) this.holdAnswers();
      return;
    }
    if (q.type === 'song_blitz') {
      const answer = payload as {optionIndex?:number; questionId?:string};
      const index = answer?.optionIndex;
      if (!this.step || answer?.questionId !== q.id || typeof index !== 'number' ||
          !Number.isInteger(index) || index < 0 || index >= q.options.length ||
          !this.timerEndsAt) return;
      payload = {optionIndex:index, elapsed:Math.max(0,Date.now()-this.questionStartedAt-(this.displayOffsets.get(playerId) ?? 0))};
    }
    if (q.type === 'memory' && this.step === 0) return;
    const input = payload as { double?: boolean; choice?: string; answer?: string };
    if (q.type === 'higher_lower') {
      if (!['left','right'].includes(input?.choice ?? '')) return;
      const double = input.double === true && !this.doubled.has(playerId);
      if (double) this.doubled.add(playerId);
      payload = { choice: input.choice, double };
    }
    if (q.type === 'mystery') {
      if (typeof input?.answer !== 'string' || !input.answer.trim()) return;
      payload = { answer: input.answer.trim().slice(0, 80), step: this.step };
    }
    const now = Date.now();
    this.submissions.set(playerId, {
      playerId,
      submittedAt: now - (this.displayOffsets.get(playerId) ?? 0),
      payload,
    });

    const tel = this.telemetry.get(playerId);
    if (tel) {
      tel.lockInMsTotal += Math.max(0, now - this.questionStartedAt - (this.displayOffsets.get(playerId) ?? 0));
      tel.lockInCount += 1;
    }

    this.emitSound('lock_in');
    this.broadcast();
    this.checkAllSubmitted('question');
  }

  submitBets(playerId: string, bets: Array<{ slotId: string; amount: number }>): void {
    if (this.paused || this.phase !== 'betting' || !this.betBoard) return;
    if (!this.players.has(playerId)) return;
    if (this.betSubmissions.has(playerId)) return;

    const validSlotIds = new Set(this.betBoard.slots.map((s) => s.slotId));
    const player = this.players.get(playerId)!;
    const maxFreeTotal = this.betBoard.chipValues[0] + this.betBoard.chipValues[1];
    const maxExtra = this.betBoard.isFinaleQuestion
      ? Math.min(this.betBoard.maxExtraWager, Math.floor(player.score * 0.5))
      : 0;
    const maxAllowedTotal = maxFreeTotal + Math.max(0, maxExtra);

    const sanitized: Array<{ slotId: string; amount: number }> = [];
    let runningTotal = 0;

    for (const b of bets) {
      if (!validSlotIds.has(b.slotId)) continue;
      const amt = Math.max(0, Math.round(Number(b.amount) || 0));
      if (amt <= 0) continue;
      if (runningTotal + amt > maxAllowedTotal) continue;
      runningTotal += amt;
      sanitized.push({ slotId: b.slotId, amount: amt });
    }

    this.betSubmissions.set(playerId, sanitized);
    this.emitSound('lock_in');
    this.broadcast();
    this.checkAllSubmitted('betting');
  }

  private checkAllSubmitted(mode: 'question' | 'betting'): void {
    const activePlayers = Array.from(this.players.values()).filter((p) => p.connected);
    const pool = activePlayers.length > 0 ? activePlayers : Array.from(this.players.values());
    const map = mode === 'question' ? this.submissions : this.betSubmissions;
    const allDone = pool.every((p) => map.has(p.id));
    if (allDone && !this.earlyEndHandle) {
      this.earlyEndHandle = setTimeout(() => {
        this.earlyEndHandle = null;
        if (mode === 'question' && this.phase === 'question') {
          this.holdAnswers();
        } else if (mode === 'betting' && this.phase === 'betting') {
          this.finishBettingPhase();
        }
      }, 650);
    }
  }

  private tr(text:string) {
    return this.content.labels[text] ?? text;
  }

  private get locale() { return this.content.i18n.locale ?? 'en-US'; }

  private seconds(ms:number) {
    return (ms/1000).toLocaleString(this.locale,{minimumFractionDigits:1,maximumFractionDigits:1});
  }

  private buildRoundQueues(): void {
    this.roundQueues.clear();
    const pack = this.config.rehearsal ? this.content.rehearsalPack : this.content.defaultPack;

    for (const roundType of this.config.enabledRounds) {
      const defaults = [...(pack[roundType] ?? [])] as AnyQuestion[];
      const customs:AnyQuestion[] =
        !this.config.rehearsal && this.config.includeCustomPack && this.content.customPack?.[roundType]
          ? [...(this.content.customPack[roundType] as AnyQuestion[])].map((q) => ({
              ...q,
              isCustom: true,
            }))
          : [];

      if(roundType==='memory' && !this.config.rehearsal){
        const localize=(q:typeof archives[number])=>({
          ...q,...this.content.familyText[q.id],
          heading:this.tr(q.heading)
        });
        if(this.config.familyArchives) defaults.splice(0,defaults.length,...archives.map(localize));
        else if(this.config.costumePhoto) defaults[0]=localize(archives[0]);
        if(this.config.roadTrip) customs.unshift(...roadTrip.map(localize));
      }
      this.roundQueues.set(roundType, [...customs, ...defaults]);
    }
  }

  private getCurrentRoundType(): RoundType | null {
    return this.config.enabledRounds[this.roundIndex] ?? null;
  }

  private enterRoundIntro(): void {
    this.clearTimers();
    this.phase = 'round_intro';
    this.currentQuestionRaw = null;
    this.betBoard = null;
    this.revealData = null;
    this.submissions.clear();
    this.betSubmissions.clear();

    // Snapshot previous ranks before round starts
    const ranked = this.getRankedPlayers();
    ranked.forEach((p, i) => {
      const raw = this.players.get(p.id);
      if (raw) raw.previousRank = p.rank;
    });

    this.emitSound('round_start');
    this.broadcast();
  }

  private startQuestion(): void {
    this.clearTimers();
    const roundType = this.getCurrentRoundType();
    if (!roundType) {
      this.enterPodium();
      return;
    }
    const queue = this.roundQueues.get(roundType) ?? [];
    const q = queue[this.questionIndex];
    if (!q) {
      this.enterLeaderboard();
      return;
    }

    this.answersClosed = false;
    this.phase = 'question';
    this.currentQuestionRaw = q;
    this.priceDrafts.clear();
    this.submissions.clear();
    this.betSubmissions.clear();
    this.betBoard = null;
    this.revealData = null;
    const now = Date.now();
    if(q.type==='guess_price') {
      this.stepId++;
      this.graceMs = 0;
      this.displayOffsets.clear();
      this.timerDurationMs=0;
      this.timerEndsAt=null;
      this.questionStartedAt=now;
      this.emitSound('question_start');
      this.schedulePractice();
      this.broadcast();
      return;
    }
    if(q.type==='memory' && q.rapid) {
      this.step = 1;
      return this.beginStep(8000);
    }
    this.step = 0;
    this.beginStep(q.type === 'song_blitz' ? 2000 : BASE_TIMERS_MS[roundType]);
  }

  private beginStep(ms: number): void {
    const song = this.currentQuestionRaw?.type === 'song_blitz';
    const delay = song && !this.step ? ms : Math.round(ms * this.config.timerMultiplier);
    this.stepId++;
    this.timerDurationMs = delay;
    this.timerEndsAt = null;
    this.displayOffsets.clear();
    this.pendingPhones = null;
    const preview = !this.step && (song || this.currentQuestionRaw?.type === 'memory');
    this.graceMs = !preview && !this.hostPractice && !this.tvSoloPlayerId ? 500 : 0;
    if (this.graceMs) {
      this.pendingPhones = new Set([...this.players.values()]
        .filter(p => p.connected && !p.simulated && !this.submissions.has(p.id)).map(p => p.id));
      return this.waitForPhones();
    }
    this.openStep();
  }

  private waitForPhones(): void {
    if (!this.pendingPhones?.size) return this.openStep();
    this.activeTimerHandle = setTimeout(() => this.openStep(), 3000);
    this.broadcast();
  }

  private releasePhone(id: string): void {
    if (this.pendingPhones?.delete(id) && !this.pendingPhones.size && !this.paused) this.openStep();
  }

  phoneReady(id: string, stepId: number, event: 'question_ready' | 'answer_shown'): void {
    if (this.phase !== 'question' || this.paused || stepId !== this.stepId || !this.graceMs) return;
    if (event === 'question_ready') return this.releasePhone(id);
    // Bound compensation for the release message and return trip, once per player.
    if (this.timerEndsAt && !this.displayOffsets.has(id)) {
      this.displayOffsets.set(id, Math.min(this.graceMs, Math.max(0, Date.now() - this.questionStartedAt)));
    }
  }

  private openStep(): void {
    if (this.activeTimerHandle) clearTimeout(this.activeTimerHandle);
    this.pendingPhones = null;
    this.questionStartedAt = Date.now();
    this.timerEndsAt = this.questionStartedAt + this.timerDurationMs;
    this.activeTimerHandle = setTimeout(() => this.advanceStep(true), this.timerDurationMs + this.graceMs);
    if (this.currentQuestionRaw?.type !== 'song_blitz') this.emitSound('question_start');
    this.schedulePractice();
    this.broadcast();
  }

  private holdAnswers(): void {
    this.clearTimers();
    this.answersClosed = true;
    this.broadcast();
  }

  private advanceStep(automatic = false): void {
    const q = this.currentQuestionRaw;
    if (!q || this.phase !== 'question') return;
    if (this.answersClosed || this.earlyEndHandle) return automatic ? this.holdAnswers() : this.finishQuestionPhase();
    if (q.type === 'song_blitz' && !this.step) {
      this.step++;
      return this.beginStep(BASE_TIMERS_MS.song_blitz);
    }
    if (q.type === 'memory' && !this.step) {
      this.step++;
      return this.beginStep(15_000);
    }
    if (q.type === 'mystery' && this.step < q.clues.length - 1) {
      this.step++;
      return this.beginStep(11_000);
    }
    if (automatic) return this.holdAnswers();
    this.finishQuestionPhase();
  }

  private finishQuestionPhase(): void {
    if (this.phase !== 'question' || !this.currentQuestionRaw) return;
    this.clearTimers();

    if (this.currentQuestionRaw.type === 'bet_room') {
      this.enterBettingPhase(this.currentQuestionRaw);
      return;
    }

    if (['guess_price','higher_lower'].includes(this.currentQuestionRaw.type)) {
      this.phase = 'suspense';
      this.emitSound('reveal_drama');
      this.broadcast();
      return;
    }
    this.evaluateAndReveal();
  }

  private enterBettingPhase(q: BetRoomQuestion): void {
    const numericSubs: Array<{ playerId: string; value: number }> = [];
    for (const [playerId, sub] of this.submissions.entries()) {
      const val = Number((sub.payload as { value?: unknown })?.value);
      if (Number.isFinite(val)) {
        numericSubs.push({ playerId, value: val });
      }
    }

    // If nobody submitted a guess, jump straight to reveal
    if (numericSubs.length === 0) {
      this.betBoard = {
        slots: buildBetBoard([], q.unit),
        unit: q.unit,
        isFinaleQuestion: this.isFinaleQuestion(),
        chipValues: this.isFinaleQuestion() ? [300, 300] : [200, 200],
        maxExtraWager: 2500,
      };
      this.finishBettingPhase();
      return;
    }

    const isFinale = this.isFinaleQuestion();
    this.betBoard = {
      slots: buildBetBoard(numericSubs, q.unit),
      unit: q.unit,
      isFinaleQuestion: isFinale,
      chipValues: isFinale ? [300, 300] : [200, 200],
      maxExtraWager: 2500,
    };

    this.phase = 'betting';
    this.betSubmissions.clear();
    const duration = Math.round(BASE_TIMERS_MS.betting * this.config.timerMultiplier);
    this.timerDurationMs = duration;
    this.timerEndsAt = Date.now() + QUESTION_LEAD_IN_MS + duration;

    this.activeTimerHandle = setTimeout(() => {
      this.finishBettingPhase();
    }, QUESTION_LEAD_IN_MS + duration);

    this.emitSound('bet_phase');
    this.broadcast();
  }

  private finishBettingPhase(): void {
    if (this.phase !== 'betting' && this.phase !== 'question') return;
    this.clearTimers();
    this.evaluateAndReveal();
  }

  private isFinaleQuestion(): boolean {
    const isLastRound = this.roundIndex === this.config.enabledRounds.length - 1;
    const roundType = this.getCurrentRoundType();
    const queue = roundType ? this.roundQueues.get(roundType) ?? [] : [];
    const isLastQuestion = this.questionIndex === queue.length - 1;
    return isLastRound && isLastQuestion;
  }

  private evaluateAndReveal(): void {
    const q = this.currentQuestionRaw;
    if (!q) return;

    this.phase = 'reveal';
    this.timerEndsAt = null;

    switch (q.type) {
      case 'higher_lower':
        this.revealData = this.evalHigherLower(q);
        break;
      case 'memory':
      case 'mystery':
        this.revealData = this.evalSpecial(q);
        break;
      case 'song_blitz':
        this.revealData = this.evalSongBlitz(q);
        break;
      case 'guess_price':
        this.revealData = this.evalGuessPrice(q);
        break;
      case 'geoguessr':
        this.revealData = this.evalGeoGuessr(q);
        break;
      case 'callout':
        this.revealData = this.evalCallout(q);
        break;
      case 'timeline':
        this.revealData = this.evalTimeline(q);
        break;
      case 'bet_room':
        this.revealData = this.evalBetRoom(q);
        break;
    }

    this.emitSound(q.type === 'bet_room' || q.type === 'geoguessr' ? 'reveal_drama' : 'reveal_good');
    this.broadcast();
  }

  private evalSpecial(q: Extract<AnyQuestion, { type: 'memory' | 'mystery' }>): RevealData {
    const solution = q.type === 'memory' ? q.options[q.correctIndex] : q.answers[0];
    const results = [...this.players.values()].map(p => {
      const sub = this.submissions.get(p.id)?.payload as { optionIndex?: number; answer?: string; step?: number } | undefined;
      const step = sub?.step ?? 0;
      const guess = q.type === 'memory' ? q.options[sub?.optionIndex ?? -1] : sub?.answer;
      const correct = q.type === 'memory' ? sub?.optionIndex === q.correctIndex :
        !!guess && matchMystery(guess, q.answers);
      const pointsEarned = correct ? (q.type === 'memory' ? (q.rapid ? 250 : 800) : 2000 - step * 500) : 0;
      p.score += pointsEarned;
      return { playerId:p.id, name:p.name, color:p.color, avatar:p.avatar, correct, pointsEarned,
        bonusPoints:0, totalScore:p.score, detailText: guess ? (q.type === 'memory' ? guess : guess + this.tr(' · Clue ') + (step+1)) : this.tr('No answer') };
    });
    results.sort((a,b) => b.pointsEarned - a.pointsEarned);
    return {roundType:q.type, questionId:q.id, solution, results};
  }

  private evalHigherLower(q: HigherLowerQuestion): RevealData {
    const winner: 'left' | 'right' | 'tie' =
      q.left.value > q.right.value ? 'left' : q.right.value > q.left.value ? 'right' : 'tie';

    const results: PlayerRevealResult[] = [];
    let fastestWinner: { name: string; ms: number } | null = null;

    for (const p of this.players.values()) {
      const sub = this.submissions.get(p.id);
      const choice = (sub?.payload as { choice?: 'left' | 'right' } | undefined)?.choice;
      const correct = choice !== undefined && (winner === 'tie' || choice === winner);
      const elapsed = sub ? Math.max(0, sub.submittedAt - this.questionStartedAt) : this.timerDurationMs;

      if (correct) {
        p.streak += 1;
        p.bestStreak = Math.max(p.bestStreak, p.streak);
        if (!fastestWinner || elapsed < fastestWinner.ms) {
          fastestWinner = { name: p.name, ms: elapsed };
        }
      } else {
        p.streak = 0;
      }

      const double = (sub?.payload as {double?: boolean})?.double;
      const base = correct ? (double ? 1000 : 500) : 0;
      const scored = { base, bonus: 0, total: base };
      p.score += scored.total;

      results.push({
        playerId: p.id,
        name: p.name,
        avatar: p.avatar,
        color: p.color,
        pointsEarned: scored.base,
        bonusPoints: scored.bonus,
        totalScore: p.score,
        choice,
        correct,
        badge: double ? this.tr('DOUBLE DOWN') : undefined,
        detailText: !choice
          ? this.tr('No answer')
          : correct
          ? `${this.tr('Correct in ')}${this.seconds(elapsed)} s`
          : `${this.tr('Picked ')}${choice === 'left' ? q.left.title : q.right.title}`,
      });
    }

    results.sort((a, b) => b.pointsEarned + b.bonusPoints - (a.pointsEarned + a.bonusPoints));

    return {
      roundType: 'higher_lower',
      questionId: q.id,
      funFact: q.funFact,
      results,
      highlightCallout: fastestWinner
        ? {
            bestLabel: this.tr('Fastest Correct'),
            bestPlayerName: `${fastestWinner.name} (${this.seconds(fastestWinner.ms)} s)`,
          }
        : undefined,
      higherLower: {
        winner,
        leftDisplay: q.left.displayValue,
        rightDisplay: q.right.displayValue,
        leftValue: q.left.value,
        rightValue: q.right.value,
        metricLabel: q.metricLabel,
      },
    };
  }

  private evalSongBlitz(q: SongBlitzQuestion): RevealData {
    const results: PlayerRevealResult[] = [];
    let fastestWinner: { name: string; ms: number } | null = null;
    for (const p of this.players.values()) {
      const answer = this.submissions.get(p.id)?.payload as {optionIndex:number;elapsed:number} | undefined;
      const optionIndex = answer?.optionIndex;
      const correct = optionIndex === q.correctIndex;
      const elapsed = answer?.elapsed ?? this.timerDurationMs;
      if (correct) {
        const tel = this.telemetry.get(p.id);
        if (tel) tel.songBlitzHits++;
        if (!fastestWinner || elapsed < fastestWinner.ms) fastestWinner = {name:p.name,ms:elapsed};
      }
      // One-second bands at the default pace keep tiny timing differences insignificant.
      const pointsEarned = correct ? 300 : 0;
      const bonusPoints = correct ? 5 * Math.round(10 * Math.max(0, 1 - elapsed / this.timerDurationMs)) : 0;
      p.score += pointsEarned + bonusPoints;
      results.push({
        playerId:p.id, name:p.name, avatar:p.avatar, color:p.color,
        pointsEarned, bonusPoints, totalScore:p.score, optionIndex, correct,
        detailText:optionIndex === undefined ? this.tr('No answer') : q.options[optionIndex],
      });
    }

    results.sort((a, b) => b.pointsEarned + b.bonusPoints - (a.pointsEarned + a.bonusPoints));

    return {
      roundType: 'song_blitz',
      questionId: q.id,
      results,
      highlightCallout: fastestWinner
        ? {
            bestLabel: this.tr('Fastest Ears'),
            bestPlayerName: `${fastestWinner.name} (${this.seconds(fastestWinner.ms)} s)`,
          }
        : undefined,
      songBlitz: {
        correctIndex: q.correctIndex,
        correctOption: q.options[q.correctIndex],
        options: q.options,
        songTitle: q.songTitle,
        artist: q.artist,
        year: q.year,
        audioUrl: this.content.audioUrlMap.get(q.id) ?? null,
      },
    };
  }

  private evalGuessPrice(q: GuessPriceQuestion): RevealData {
    const symbol = q.unit ? ' ' + q.unit : this.config.currencySymbol;
    const results: PlayerRevealResult[] = [];
    let bestPlayer: { id: string; name: string; pct: number } | null = null;
    let worstPlayer: { name: string; pct: number; guess: number } | null = null;

    for (const p of this.players.values()) {
      const sub = this.submissions.get(p.id);
      const rawPrice = Number((sub?.payload as { price?: unknown } | undefined)?.price);
      const valid = Number.isFinite(rawPrice) && rawPrice > 0;

      if (!valid) {
        p.streak = 0;
        results.push({
          playerId: p.id,
          name: p.name,
          avatar: p.avatar,
          color: p.color,
          pointsEarned: 0,
          bonusPoints: 0,
          totalScore: p.score,
          detailText: this.tr('No guess locked in'),
        });
        continue;
      }

      const scored = scoreGuessPrice(rawPrice, q.actualPrice);
      const tel = this.telemetry.get(p.id);
      if (tel) {
        tel.bestPriceErrorPct = Math.min(tel.bestPriceErrorPct, scored.percentError);
        tel.worstPriceErrorPct = Math.max(tel.worstPriceErrorPct, scored.percentError);
      }

      if (!bestPlayer || scored.percentError < bestPlayer.pct) {
        bestPlayer = { id: p.id, name: p.name, pct: scored.percentError };
      }
      if (!worstPlayer || scored.percentError > worstPlayer.pct) {
        worstPlayer = { name: p.name, pct: scored.percentError, guess: rawPrice };
      }

      results.push({
        playerId: p.id,
        name: p.name,
        avatar: p.avatar,
        color: p.color,
        pointsEarned: scored.base,
        bonusPoints: scored.bonus,
        totalScore: p.score,
        priceGuess: rawPrice,
        percentError: Math.round(scored.percentError),
        badge: scored.badge ? this.tr(scored.badge) : undefined,
        detailText: `${formatCurrency(rawPrice, symbol, this.locale)} (${Math.round(scored.percentError)}${this.tr('% off')})`,
      });

    }

    // One award per team, mirrored on both phones. Preserve each person's actual bid.
    const teams=this.priceTeams();
    const distance=(r:PlayerRevealResult)=>r.priceGuess===undefined?Infinity:Math.abs(r.priceGuess-q.actualPrice);
    const closestDistance=Math.min(...results.map(distance));
    const guessedCount=teams.filter(t=>t.ids.some(id=>this.submissions.has(id))).length;
    for(const team of teams){
      const rows=team.ids.map(id=>results.find(r=>r.playerId===id)!);
      const bids=rows.filter(r=>r.priceGuess!==undefined);
      if(!bids.length)continue;
      const best=bids.sort((a,b)=>distance(a)-distance(b))[0];
      const price=best.priceGuess!;
      const split=rows.some(r=>r.priceGuess!==price);
      const divisor=split?2:1;
      const closest=guessedCount>=2 && distance(best)===closestDistance ? 150/divisor : 0;
      const base=Math.round(best.pointsEarned/divisor);
      const bonus=best.bonusPoints/divisor+closest;
      for(const r of rows){
        if(rows.length>1)r.teamBid={price,name:best.name,split};
        r.pointsEarned=base;
        r.bonusPoints=bonus;
        if(closest)r.closestBonus=closest;
        const p=this.players.get(r.playerId)!;
        p.score+=base+bonus;
        r.totalScore=p.score;
      }
    }

    results.sort((a, b) => b.pointsEarned + b.bonusPoints - (a.pointsEarned + a.bonusPoints));

    return {
      roundType: 'guess_price',
      questionId: q.id,
      funFact: q.funFact,
      results,
      highlightCallout: {
        bestLabel: this.tr('Closest Guess'),
        bestPlayerName: bestPlayer ? `${bestPlayer.name} (${Math.round(bestPlayer.pct)}${this.tr('% off')})` : undefined,
        wildLabel: worstPlayer && guessedCount >= 2 ? this.tr('Wildest Estimate') : undefined,
        wildPlayerName:
          worstPlayer && guessedCount >= 2
            ? `${worstPlayer.name} (${formatCurrency(worstPlayer.guess, symbol, this.locale)})`
            : undefined,
      },
      guessPrice: {
        actualPrice: q.actualPrice,
        currencySymbol: symbol,
        title: q.title,
      },
    };
  }

  private evalGeoGuessr(q: GeoGuessrQuestion): RevealData {
    const results: PlayerRevealResult[] = [];
    let best: { id: string; name: string; km: number } | null = null;
    let furthest: { name: string; km: number } | null = null;

    for (const p of this.players.values()) {
      const sub = this.submissions.get(p.id);
      const payload = sub?.payload as { lat?: unknown; lng?: unknown } | undefined;
      const lat = Number(payload?.lat);
      const lng = Number(payload?.lng);
      const valid = Number.isFinite(lat) && Number.isFinite(lng);

      if (!valid) {
        results.push({
          playerId: p.id,
          name: p.name,
          avatar: p.avatar,
          color: p.color,
          pointsEarned: 0,
          bonusPoints: 0,
          totalScore: p.score,
          detailText: this.tr('No pin dropped'),
        });
        continue;
      }

      const km = Math.round(haversineKm(lat, lng, q.lat, q.lng)*1000)/1000;
      const scored = scoreGeoGuessr(km);
      const tel = this.telemetry.get(p.id);
      if (tel) {
        tel.bestGeoKm = Math.min(tel.bestGeoKm, km);
      }

      if (!best || km < best.km) {
        best = { id: p.id, name: p.name, km };
      }
      if (!furthest || km > furthest.km) {
        furthest = { name: p.name, km };
      }

      p.score += scored.total;
      results.push({
        playerId: p.id,
        name: p.name,
        avatar: p.avatar,
        color: p.color,
        pointsEarned: scored.base,
        bonusPoints: scored.bonus,
        totalScore: p.score,
        lat,
        lng,
        distanceKm: km,
        badge: scored.badge ? this.tr(scored.badge) : undefined,
        detailText: km<1 ? Math.round(km*1000)+this.tr(' m away') : km.toLocaleString(this.locale,{maximumFractionDigits:2})+this.tr(' km away'),
      });
    }

    const pinCount = results.filter((r) => r.distanceKm !== undefined).length;
    if (best && pinCount >= 2) {
      for (const row of results.filter(r=>r.distanceKm === best!.km)) {
        const pl = this.players.get(row.playerId)!;
        const bonus = 100;
        row.closestBonus = bonus;
        row.bonusPoints += bonus;
        pl.score += bonus;
        row.totalScore = pl.score;
        row.badge = row.badge ?? this.tr('CLOSEST PIN');
      }
    }

    results.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));

    return {
      roundType: 'geoguessr',
      questionId: q.id,
      funFact: q.funFact,
      results,
      highlightCallout: {
        bestLabel: this.tr('Geo Sniper'),
        bestPlayerName: best ? `${best.name} (${best.km.toLocaleString(this.locale)} km)` : undefined,
        wildLabel: furthest && pinCount >= 2 ? this.tr('Lost at Sea') : undefined,
        wildPlayerName:
          furthest && pinCount >= 2
            ? `${furthest.name} (${furthest.km.toLocaleString(this.locale)} km)`
            : undefined,
      },
      geoguessr: {
        title: q.title,
        country: q.country,
        lat: q.lat,
        lng: q.lng,
      },
    };
  }

  private evalCallout(q: CalloutQuestion): RevealData {
    const votesByTarget = new Map<string, string[]>();
    let totalVoters = 0;

    for (const p of this.players.values()) {
      const sub = this.submissions.get(p.id);
      const targetId = (sub?.payload as { targetPlayerId?: string } | undefined)?.targetPlayerId;
      if (targetId && this.players.has(targetId)) {
        totalVoters += 1;
        const list = votesByTarget.get(targetId) ?? [];
        list.push(p.id);
        votesByTarget.set(targetId, list);
      }
    }

    let maxVotes = 0;
    for (const voters of votesByTarget.values()) {
      if (voters.length > maxVotes) maxVotes = voters.length;
    }

    const winnerIds = Array.from(votesByTarget.entries())
      .filter(([, voters]) => voters.length === maxVotes && maxVotes > 0)
      .map(([id]) => id);

    const results: PlayerRevealResult[] = [];
    for (const p of this.players.values()) {
      const sub = this.submissions.get(p.id);
      const targetId = (sub?.payload as { targetPlayerId?: string } | undefined)?.targetPlayerId;
      const votesForPick = targetId ? (votesByTarget.get(targetId)?.length ?? 0) : 0;
      const scored = scoreCallout(votesForPick, maxVotes, totalVoters);

      if (scored.isMajority) {
        const tel = this.telemetry.get(p.id);
        if (tel) tel.calloutMajorityHits += 1;
      }

      p.score += scored.total;
      const targetName = targetId ? this.players.get(targetId)?.name ?? 'Unknown' : null;
      results.push({
        playerId: p.id,
        name: p.name,
        avatar: p.avatar,
        color: p.color,
        pointsEarned: scored.base,
        bonusPoints: scored.bonus,
        totalScore: p.score,
        targetPlayerId: targetId,
        badge: scored.badge ? this.tr(scored.badge) : undefined,
        detailText: targetName
          ? `Voted ${targetName} (${votesForPick} ${votesForPick === 1 ? 'vote' : 'votes'})`
          : 'Did not vote',
      });
    }

    const tallies = Array.from(this.players.values())
      .map((p) => ({
        playerId: p.id,
        votes: votesByTarget.get(p.id)?.length ?? 0,
        voterIds: votesByTarget.get(p.id) ?? [],
      }))
      .filter((t) => t.votes > 0)
      .sort((a, b) => b.votes - a.votes);

    results.sort((a, b) => b.pointsEarned + b.bonusPoints - (a.pointsEarned + a.bonusPoints));

    const winnerNames = winnerIds
      .map((id) => this.players.get(id)?.name)
      .filter(Boolean)
      .join(' & ');

    return {
      roundType: 'callout',
      questionId: q.id,
      results,
      highlightCallout: winnerNames
        ? {
            bestLabel: this.tr('Room Consensus'),
            bestPlayerName: `${winnerNames} (${maxVotes}/${totalVoters} votes)`,
          }
        : undefined,
      callout: {
        winnerIds,
        tallies,
      },
    };
  }

  private evalTimeline(q: TimelineQuestion): RevealData {
    const results: PlayerRevealResult[] = [];
    let best: { id: string; name: string; diff: number } | null = null;

    for (const p of this.players.values()) {
      const sub = this.submissions.get(p.id);
      const year = Number((sub?.payload as { year?: unknown } | undefined)?.year);
      if (!Number.isFinite(year)) {
        results.push({
          playerId: p.id,
          name: p.name,
          avatar: p.avatar,
          color: p.color,
          pointsEarned: 0,
          bonusPoints: 0,
          totalScore: p.score,
          detailText: this.tr('No year locked'),
        });
        continue;
      }

      const scored = scoreTimeline(year, q.actualYear);
      if (!best || scored.yearDiff < best.diff) {
        best = { id: p.id, name: p.name, diff: scored.yearDiff };
      }

      p.score += scored.total;
      results.push({
        playerId: p.id,
        name: p.name,
        avatar: p.avatar,
        color: p.color,
        pointsEarned: scored.base,
        bonusPoints: scored.bonus,
        totalScore: p.score,
        yearGuess: Math.round(year),
        yearDiff: scored.yearDiff,
        badge: scored.badge ? this.tr(scored.badge) : undefined,
        detailText:
          scored.yearDiff === 0
            ? `Exact year (${Math.round(year)})!`
            : `Guessed ${Math.round(year)} (${scored.yearDiff}y off)`,
      });
    }

    const guessedCount = results.filter((r) => r.yearGuess !== undefined).length;
    if (best && guessedCount >= 2) {
      const row = results.find((r) => r.playerId === best!.id);
      const pl = this.players.get(best.id);
      if (row && pl) {
        row.bonusPoints += 120;
        pl.score += 120;
        row.totalScore = pl.score;
      }
    }

    results.sort((a, b) => (a.yearDiff ?? Infinity) - (b.yearDiff ?? Infinity));

    return {
      roundType: 'timeline',
      questionId: q.id,
      funFact: q.funFact,
      results,
      highlightCallout: best
        ? {
            bestLabel: this.tr('Closest Year'),
            bestPlayerName:
              best.diff === 0 ? `${best.name} (EXACT!)` : `${best.name} (${best.diff}y off)`,
          }
        : undefined,
      timeline: {
        actualYear: q.actualYear,
        title: q.title,
      },
    };
  }

  private evalBetRoom(q: BetRoomQuestion): RevealData {
    const board = this.betBoard!;
    const winningSlotId = resolveWinningBetSlot(board.slots, q.actualValue);
    const winningSlot = board.slots.find((s) => s.slotId === winningSlotId);
    const freePoolMax = board.chipValues[0] + board.chipValues[1];

    const results: PlayerRevealResult[] = [];
    let biggestWinner: { name: string; net: number } | null = null;

    for (const p of this.players.values()) {
      const guessSub = this.submissions.get(p.id);
      const rawGuess = Number((guessSub?.payload as { value?: unknown } | undefined)?.value);
      const betGuess = Number.isFinite(rawGuess) ? rawGuess : undefined;

      const placed = this.betSubmissions.get(p.id) ?? [];
      const totalStaked = placed.reduce((acc, b) => acc + b.amount, 0);
      // Only amount above free chips is risked from the player's own score (finale extra wager)
      const riskedFromScore = Math.max(0, totalStaked - freePoolMax);

      let payoutTotal = 0;
      const evaluatedBets = placed.map((b) => {
        const won = b.slotId === winningSlotId;
        const slot = board.slots.find((s) => s.slotId === b.slotId);
        const payout = won && slot ? Math.round(b.amount * slot.odds) : 0;
        payoutTotal += payout;
        return { slotId: b.slotId, amount: b.amount, won, payout };
      });

      const isAuthor = winningSlot?.authorIds.includes(p.id) ?? false;
      const authorBonus = isAuthor ? 300 : 0;

      // Net change = winnings - riskedFromScore (free chips never subtract from existing score!)
      const netFromBets = payoutTotal - riskedFromScore;
      const netTotal = netFromBets + authorBonus;
      p.score = Math.max(0, p.score + netTotal);

      const tel = this.telemetry.get(p.id);
      if (tel && netFromBets > 0) {
        tel.betTotalWon += netFromBets;
      }

      if (!biggestWinner || netTotal > biggestWinner.net) {
        biggestWinner = { name: p.name, net: netTotal };
      }

      let detailText = this.tr('No winning bets');
      if (netTotal > 0) {
        detailText = isAuthor
          ? `Won +${netTotal} pts (incl. Author Bonus!)`
          : `Cashed in +${netTotal} pts!`;
      } else if (netTotal < 0) {
        detailText = `Lost ${Math.abs(netTotal)} pts on bonus wager`;
      } else if (betGuess !== undefined) {
        detailText = `Guessed ${formatNumberWithUnit(betGuess, q.unit)}`;
      }

      results.push({
        playerId: p.id,
        name: p.name,
        avatar: p.avatar,
        color: p.color,
        pointsEarned: netFromBets,
        bonusPoints: authorBonus,
        totalScore: p.score,
        betGuess,
        betsPlaced: evaluatedBets,
        badge:
          payoutTotal >= 1200
            ? 'JACKPOT'
            : isAuthor
            ? 'WINNING GUESS'
            : payoutTotal > 0
            ? 'CASHED IN'
            : undefined,
        detailText,
      });
    }

    results.sort((a, b) => b.pointsEarned + b.bonusPoints - (a.pointsEarned + a.bonusPoints));

    return {
      roundType: 'bet_room',
      questionId: q.id,
      funFact: q.funFact,
      results,
      highlightCallout:
        biggestWinner && biggestWinner.net > 0
          ? {
              bestLabel: this.tr('Biggest Payout'),
              bestPlayerName: `${biggestWinner.name} (+${biggestWinner.net.toLocaleString(this.locale)} pts)`,
            }
          : undefined,
      betRoom: {
        actualValue: q.actualValue,
        displayActual: q.displayActual,
        unit: q.unit,
        winningSlotId,
        slots: board.slots,
      },
    };
  }

  private enterLeaderboard(): void {
    this.clearTimers();
    this.phase = 'leaderboard';
    this.currentQuestionRaw = null;
    this.betBoard = null;
    this.revealData = null;
    this.emitSound('leaderboard');
    this.broadcast();
  }

  private enterPodium(): void {
    this.clearTimers();
    this.phase = 'podium';
    this.currentQuestionRaw = null;
    this.betBoard = null;
    this.revealData = null;
    if (this.config.enabledRounds[this.roundIndex+1]==='guess_price')
      this.individualWinners = this.getRankedPlayers().filter(p=>p.rank===1);
    this.awards = this.computeTelemetryAwards();
    this.emitSound('podium');
    this.broadcast();
  }

  private computeTelemetryAwards(): TelemetryAward[] {
    const players = Array.from(this.players.values());
    if (players.length === 0) return [];
    const awards: TelemetryAward[] = [];
    const awardedIds = new Set<string>();

    // Prefer spreading awards across distinct family members so everyone gets a spotlight moment!
    const pickBest = (
      candidates: Array<{ p: Player; metric: number; statValue: string }>,
      ascending: boolean
    ): { p: Player; statValue: string } | null => {
      if (candidates.length === 0) return null;
      const sorted = [...candidates].sort((a, b) =>
        ascending ? a.metric - b.metric : b.metric - a.metric
      );
      const fresh = sorted.find((c) => c.metric === sorted[0].metric && !awardedIds.has(c.p.id));
      const chosen = fresh ?? sorted[0];
      awardedIds.add(chosen.p.id);
      return { p: chosen.p, statValue: chosen.statValue };
    };

    // 1. Music Buff (Christmas Songs)
    const musicCandidates = players
      .map((p) => {
        const hits = this.telemetry.get(p.id)?.songBlitzHits ?? 0;
        return hits > 0
          ? { p, metric: hits, statValue: `${hits} ${hits === 1 ? this.tr('hit') : this.tr('hits')}` }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    const bestMusic = pickBest(musicCandidates, false);
    if (bestMusic) {
      awards.push({
        id: 'music_buff',
        icon: 'music_buff',
        title: this.tr('Music Buff'),
        subtitle: this.tr('Most Christmas songs nailed'),
        playerId: bestMusic.p.id,
        playerName: bestMusic.p.name,
        playerAvatar: bestMusic.p.avatar,
        playerColor: bestMusic.p.color,
        statValue: bestMusic.statValue,
      });
    }

    // 2. Geo Sniper (GeoGuessr)
    const geoCandidates = players
      .map((p) => {
        const km = this.telemetry.get(p.id)?.bestGeoKm ?? Infinity;
        return km < Infinity
          ? { p, metric: km, statValue: `${km.toLocaleString(this.locale)} km` }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    const bestGeo = pickBest(geoCandidates, true);
    if (bestGeo) {
      awards.push({
        id: 'geo_sniper',
        icon: 'geo_sniper',
        title: this.tr('Geo Sniper'),
        subtitle: this.tr('Closest map pin drop'),
        playerId: bestGeo.p.id,
        playerName: bestGeo.p.name,
        playerAvatar: bestGeo.p.avatar,
        playerColor: bestGeo.p.color,
        statValue: bestGeo.statValue,
      });
    }

    // 3. Sharp Appraiser (Closest Guess the Price)
    const priceCandidates = players
      .map((p) => {
        const pct = this.telemetry.get(p.id)?.bestPriceErrorPct ?? Infinity;
        return pct < Infinity
          ? { p, metric: pct, statValue: `${Math.round(pct)}${this.tr('% off')}` }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    const bestPrice = pickBest(priceCandidates, true);
    if (bestPrice) {
      awards.push({
        id: 'sharp_appraiser',
        icon: 'sharp_appraiser',
        title: this.tr('Dead Reckoning'),
        subtitle: this.tr('Closest estimate'),
        playerId: bestPrice.p.id,
        playerName: bestPrice.p.name,
        playerAvatar: bestPrice.p.avatar,
        playerColor: bestPrice.p.color,
        statValue: bestPrice.statValue,
      });
    }

    // 4. Speed Demon (Fastest average lock-in)
    const speedCandidates = players
      .map((p) => {
        const tel = this.telemetry.get(p.id);
        if (!tel || tel.lockInCount < 3) return null;
        const avg = tel.lockInMsTotal / tel.lockInCount;
        return { p, metric: avg, statValue: `${this.seconds(avg)}${this.tr('s avg')}` };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    const fastest = pickBest(speedCandidates, true);
    if (fastest) {
      awards.push({
        id: 'speed_demon',
        icon: 'speed_demon',
        title: this.tr('Speed Demon'),
        subtitle: this.tr('Fastest average lock-in'),
        playerId: fastest.p.id,
        playerName: fastest.p.name,
        playerAvatar: fastest.p.avatar,
        playerColor: fastest.p.color,
        statValue: fastest.statValue,
      });
    }

    // Fallback: Bold Appraiser if < 4 awards
    if (awards.length < 4) {
      const wildCandidates = players
        .map((p) => {
          const pct = this.telemetry.get(p.id)?.worstPriceErrorPct ?? 0;
          return pct > 0 ? { p, metric: pct, statValue: `${Math.round(pct)}${this.tr('% off')}` } : null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      const wildest = pickBest(wildCandidates, false);
      if (wildest) {
        awards.push({
          id: 'wild_guesser',
          icon: 'wild_guesser',
          title: this.tr('Bold Appraiser'),
          subtitle: this.tr('Wildest estimate'),
          playerId: wildest.p.id,
          playerName: wildest.p.name,
          playerAvatar: wildest.p.avatar,
          playerColor: wildest.p.color,
          statValue: wildest.statValue,
        });
      }
    }

    return awards.slice(0, 4);
  }

  private getRankedPlayers(): PublicPlayer[] {
    const submittedSet =
      this.phase === 'betting'
        ? new Set(this.betSubmissions.keys())
        : new Set(this.submissions.keys());

    const sorted = Array.from(this.players.values()).sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.joinedAt - b.joinedAt;
    });

    return sorted.map((p, index) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      color: p.color,
      score: p.score,
      previousRank: p.previousRank,
      rank: this.getCurrentRoundType()==='guess_price'
        ? 1 + this.priceTeams().filter(team=>team.points>p.score).length
        : sorted.findIndex(other => other.score === p.score) + 1,
      streak: p.streak,
      bestStreak: p.bestStreak,
      connected: p.connected,
      simulated:p.simulated,
      isHost: p.isHost,
      doubleUsed: this.doubled.has(p.id),
      hasSubmitted: submittedSet.has(p.id),
    }));
  }

  private sanitizeQuestionForClient(q: AnyQuestion | null): ClientQuestion | null {
    if (!q) return null;
    const m = this.content.mediaUrlMap;
    if (q.type === 'memory') {
      const studying = this.step === 0 && this.phase === 'question';
      const visible = studying || this.phase === 'reveal';
      return {type:q.type,id:q.id,style:q.style,heading: q.heading, studying,rapid:q.rapid,
        rows: visible ? q.rows : [], mediaUrl:visible ? m.get(q.id) ?? null : null,
        prompt:studying ? '' : q.prompt, options:studying ? [] : q.options,
        highlight:this.phase === 'reveal' ? q.highlight : undefined};
    }
    if (q.type === 'mystery') return { type:q.type,id:q.id,category:q.category,
      clues:q.clues.slice(0,this.step+1),reward:2000-this.step*500 };

    switch (q.type) {
      case 'higher_lower':
        return {
          id: q.id,
          type: 'higher_lower',
          category: q.category,
          prompt: q.prompt,
          metricLabel: q.metricLabel,
          left: {
            title: q.left.title,
            subtitle: q.left.subtitle,
            mediaUrl: m.get(`${q.id}_left`) ?? null,
            fallbackIcon: q.left.media?.fallbackIcon,
            fallbackSubtitle: q.left.media?.fallbackSubtitle,
          },
          right: {
            title: q.right.title,
            subtitle: q.right.subtitle,
            mediaUrl: m.get(`${q.id}_right`) ?? null,
            fallbackIcon: q.right.media?.fallbackIcon,
            fallbackSubtitle: q.right.media?.fallbackSubtitle,
          },
        };
      case 'song_blitz':
        return {
          id: q.id,
          type: 'song_blitz',
          category: q.category,
          prompt: q.prompt,
          options: this.step ? q.options : [],
          audioUrl: this.content.audioUrlMap.get(q.id) ?? null,
          startSec: q.startSec ?? 0,
        };
      case 'guess_price':
        return {
          id: q.id,
          type: 'guess_price',
          category: q.category,
          title: q.title,
          locationOrBrand: q.locationOrBrand,
          specs: q.specs,
          description: q.description,
          minHint: q.minHint,
          maxHint: q.maxHint,
          currencySymbol: q.unit ? ' ' + q.unit : this.config.currencySymbol,
          mediaUrl: m.get(q.id) ?? null,
          fallbackIcon: q.media?.fallbackIcon,
          fallbackSubtitle: q.media?.fallbackSubtitle,
        };
      case 'geoguessr':
        return {
          id: q.id,
          type: 'geoguessr',
          mediaUrl: m.get(q.id) ?? null,
          fallbackIcon: q.media?.fallbackIcon,
          fallbackSubtitle: q.media?.fallbackSubtitle,
        };
      case 'callout':
        return {
          id: q.id,
          type: 'callout',
          category: q.category,
          prompt: q.prompt,
        };
      case 'timeline':
        return {
          id: q.id,
          type: 'timeline',
          category: q.category,
          title: q.title,
          subtitle: q.subtitle,
          minYear: q.minYear,
          maxYear: q.maxYear,
          mediaUrl: m.get(q.id) ?? null,
          fallbackIcon: q.media?.fallbackIcon,
          fallbackSubtitle: q.media?.fallbackSubtitle,
        };
      case 'bet_room':
        return {
          id: q.id,
          type: 'bet_room',
          category: q.category,
          prompt: q.prompt,
          unit: q.unit,
          isFinaleQuestion: this.isFinaleQuestion(),
        };
    }
  }

  getSnapshot(viewerId?:string): ServerStateSnapshot {
    const roundType = this.getCurrentRoundType();
    const queue = roundType ? this.roundQueues.get(roundType) ?? [] : [];

    // Hide authorIds during betting phase so players guess blindly on anonymous values!
    const sanitizedBetBoard: BetBoardState | null = this.betBoard
      ? {
          ...this.betBoard,
          slots: this.betBoard.slots.map((s) => ({
            ...s,
            authorIds: this.phase === 'reveal' ? s.authorIds : [],
          })),
        }
      : null;

    const price = roundType==='guess_price';
    const sealedBids = price && this.questionIndex>=queue.length-3 &&
      ['question','suspense','reveal','countdown'].includes(this.phase);
    const lastSolo = this.config.enabledRounds[this.roundIndex+1]==='guess_price'
      && this.questionIndex===queue.length-1 && this.phase==='reveal';
    const standingsHidden = sealedBids || lastSolo ||
      (roundType==='mystery' && this.phase!=='podium' && this.phase!=='countdown');
    const players = this.getRankedPlayers();
    const teams = price && this.phase!=='lobby' ? this.priceTeams() : [];
    const partnerId=viewerId && this.phase==='question' ? teams.find(t=>t.ids.includes(viewerId))?.ids.find(id=>id!==viewerId) : undefined;
    return {
      individualWinners:this.individualWinners,
      standingsHidden,
      priceTeams:standingsHidden ? teams.map(t=>({...t,points:0})) : teams,
      pricePartner:partnerId ? {name:this.players.get(partnerId)!.name,locked:this.submissions.has(partnerId),draft:this.priceDrafts.get(partnerId)} : undefined,
      priceDraft:viewerId && this.phase==='question' && roundType==='guess_price' ? this.priceDrafts.get(viewerId) : undefined,
      picks: this.phase !== 'suspense' ? [] : [...this.submissions.values()].flatMap(sub => {
        const input = sub.payload as {choice?:string;price?:number;double?:boolean};
        const q = this.currentQuestionRaw;
        const pick = q?.type === 'guess_price' ? formatCurrency(Number(input.price), q.unit ? ' '+q.unit : this.config.currencySymbol, this.locale) : input.choice ?? '';
        const team=q?.type==='guess_price'?teams.find(t=>t.ids.includes(sub.playerId)):undefined;
        const same=team?.ids.every(id=>(this.submissions.get(id)?.payload as {price?:number})?.price===input.price);
        if(team && same && team.ids[0]!==sub.playerId) return [];
        return [{name:(same?team?.name:undefined) ?? this.players.get(sub.playerId)?.name ?? '', pick, doubled:!!input.double}];
      }).sort((a,b)=>a.pick.localeCompare(b.pick,'en',{numeric:true})),
      roomCode: this.roomCode,
      joinUrl: this.joinUrl,
      isCloudHosted: this.isCloudHosted,
      tvSoloMode: this.tvSoloPlayerId !== null,
      hostPractice:this.hostPractice,
      showLengths: this.showLengths(),
      qrDataUrl: viewerId ? '' : this.qrDataUrl,
      phase: this.phase,
      config: { ...this.config },
      customPackCount: this.content.customItemCount,
      players: standingsHidden ? players.map(p=>({...p,score:0,rank:0,previousRank:0})).sort((a,b)=>a.name.localeCompare(b.name)) : players,
      roundIndex: this.roundIndex,
      totalRounds: this.config.enabledRounds.length,
      currentRoundType: roundType,
      questionIndex: this.questionIndex,
      totalQuestionsInRound: queue.length,
      recovering:this.recovering,
      saveFailed:this.saveFailed,
      serverNow: Date.now(),
      stepId: this.stepId,
      stack:this.stack,
      answersClosed:this.phase==='question' && this.answersClosed,
      preparing: this.pendingPhones !== null,
      timerEndsAt: this.timerEndsAt,
      timerDurationMs: this.timerDurationMs,
      paused: this.paused,
      pausedRemainingMs: this.pausedRemainingMs,
      currentQuestion: this.sanitizeQuestionForClient(this.currentQuestionRaw),
      betBoard: sanitizedBetBoard,
      revealData: standingsHidden && this.revealData ? {...this.revealData,
        results:this.revealData.results.map(r=>({...r,totalScore:0}))} : this.revealData,
      awards: this.awards,
      soundCue: this.soundCue,
      i18n: this.content.i18n,
    };
  }

  private emitSound(cue: SoundCueType): void {
    this.soundCueCounter += 1;
    this.soundCue = { id: this.soundCueCounter, cue };
  }

  private practiceTimers:ReturnType<typeof setTimeout>[]=[];
  private cancelPractice(){
    this.practiceTimers.forEach(clearTimeout);
    this.practiceTimers=[];
  }

  private schedulePractice(){
    this.cancelPractice();
    const q=this.currentQuestionRaw;
    if(!q || this.phase!=='question' || this.paused || this.answersClosed) return;
    const players=[...this.players.values()].filter(p=>this.hostPractice || p.simulated);
    if(!players.length)return;
    const remaining=this.timerEndsAt===null ? 8200 : Math.max(0,this.timerEndsAt-Date.now());
    for(const {seat,fraction,payload} of practiceAnswers(q,this.questionIndex,this.step)){
      const id=players.find(p=>p.name===cast[seat].name)?.id;
      if(!id || this.submissions.has(id)) continue;
      if(q.type==='guess_price' && !this.hostPractice){
        const draft=String((payload as {price:number}).price);
        this.practiceTimers.push(setTimeout(()=>{
          if(this.currentQuestionRaw===q)this.submitAnswer(id,{questionId:q.id,draft});
        },Math.floor(remaining*fraction*.4)));
      }
      this.practiceTimers.push(setTimeout(()=>{
        if(this.currentQuestionRaw===q && this.phase==='question') this.submitAnswer(id,payload);
      },Math.floor(remaining*fraction)));
    }
  }

  private clearTimers(): void {
    this.pendingPhones = null;
    this.cancelPractice();
    if (this.activeTimerHandle) {
      clearTimeout(this.activeTimerHandle);
      this.activeTimerHandle = null;
    }
    if (this.earlyEndHandle) {
      clearTimeout(this.earlyEndHandle);
      this.earlyEndHandle = null;
    }
    this.timerEndsAt = null;
  }

  private resetPauseState(): void {
    this.paused = false;
    this.pausedRemainingMs = null;
  }

  private broadcast(): void {
    this.onStateChange();
  }
}

function createEmptyTelemetry(): PlayerTelemetry {
  return {
    lockInMsTotal: 0,
    lockInCount: 0,
    bestGeoKm: Infinity,
    bestPriceErrorPct: Infinity,
    worstPriceErrorPct: 0,
    calloutMajorityHits: 0,
    songBlitzHits: 0,
    betTotalWon: 0,
  };
}

function matchMystery(input: string, answers: string[]): boolean {
  const clean = (s: string) => s.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g,'');
  const guess = clean(input);
  return answers.some(answer => {
    const target = clean(answer);
    return guess === target || (target.length >= 5 && !guess.includes(target) && matchArtistGuess(guess,[target]));
  });
}
