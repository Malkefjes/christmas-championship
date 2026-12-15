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
  SoundCueType,
  TelemetryAward,
  TimelineQuestion,
} from '../shared/types.js';
import {
  buildBetBoard,
  formatCurrency,
  formatNumberWithUnit,
  haversineKm,
  resolveWinningBetSlot,
  scoreCallout,
  scoreGeoGuessr,
  scoreGuessPrice,
  scoreHigherLower,
  scoreTimeline,
} from '../shared/scoring.js';
import type { LoadedContent } from './contentLoader.js';

const BASE_TIMERS_MS: Record<RoundType | 'betting', number> = {
  higher_lower: 15_000,
  guess_price: 26_000,
  geoguessr: 34_000,
  callout: 22_000,
  timeline: 22_000,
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
    enabledRounds: ['higher_lower', 'guess_price', 'geoguessr', 'callout', 'bet_room'],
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
  private qrDataUrl = '';
  private hostPin: string;

  private roundQueues = new Map<RoundType, AnyQuestion[]>();
  private roundIndex = 0;
  private questionIndex = 0;
  private currentQuestionRaw: AnyQuestion | null = null;
  private questionStartedAt = 0;
  private timerEndsAt: number | null = null;
  private timerDurationMs = 0;
  private activeTimerHandle: ReturnType<typeof setTimeout> | null = null;
  private earlyEndHandle: ReturnType<typeof setTimeout> | null = null;

  private submissions = new Map<string, StoredSubmission>();
  private betSubmissions = new Map<string, Array<{ slotId: string; amount: number }>>();
  private betBoard: BetBoardState | null = null;
  private revealData: RevealData | null = null;
  private awards: TelemetryAward[] = [];
  private soundCueCounter = 0;
  private soundCue: { id: number; cue: SoundCueType } | null = null;

  private onStateChange: () => void;

  constructor(
    content: LoadedContent,
    joinUrl: string,
    qrDataUrl: string,
    isCloudHosted: boolean,
    hostPin: string,
    onStateChange: () => void
  ) {
    this.content = content;
    this.joinUrl = joinUrl;
    this.isCloudHosted = isCloudHosted;
    this.qrDataUrl = qrDataUrl;
    this.hostPin = hostPin;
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

    const id = crypto.randomUUID().slice(0, 8);
    const token = crypto.randomBytes(12).toString('hex');
    const player: Player = {
      id,
      token,
      name: cleanName,
      avatar: avatar || '🎄',
      color: color || '#f0c46c',
      score: 0,
      previousRank: this.players.size + 1,
      streak: 0,
      bestStreak: 0,
      connected: true,
      isHost: false,
      joinedAt: Date.now(),
    };
    this.players.set(id, player);
    this.telemetry.set(id, createEmptyTelemetry());
    this.emitSound('join');
    this.broadcast();
    return { player, isReconnect: false };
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
    this.broadcast();
  }

  kickPlayer(playerId: string): void {
    this.players.delete(playerId);
    this.telemetry.delete(playerId);
    this.submissions.delete(playerId);
    this.betSubmissions.delete(playerId);
    this.broadcast();
  }

  updateConfig(patch: Partial<GameConfig>): void {
    if (patch.enabledRounds) {
      const valid = patch.enabledRounds.filter((r) =>
        ['higher_lower', 'guess_price', 'geoguessr', 'callout', 'timeline', 'bet_room'].includes(r)
      );
      if (valid.length > 0) {
        this.config.enabledRounds = valid;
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

  startGame(): void {
    if (this.players.size === 0) return;
    this.clearTimers();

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
    this.roundIndex = 0;
    this.questionIndex = 0;
    this.currentQuestionRaw = null;
    this.betBoard = null;
    this.revealData = null;
    this.awards = [];

    this.enterRoundIntro();
  }

  restartToLobby(): void {
    this.clearTimers();
    this.phase = 'lobby';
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
    if (this.phase === 'question') {
      this.finishQuestionPhase();
    } else if (this.phase === 'betting') {
      this.finishBettingPhase();
    }
  }

  hostNext(): void {
    if (this.phase === 'lobby') {
      this.startGame();
      return;
    }
    if (this.phase === 'round_intro') {
      this.startQuestion();
      return;
    }
    if (this.phase === 'question') {
      this.finishQuestionPhase();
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
        this.startQuestion();
      } else {
        this.enterLeaderboard();
      }
      return;
    }
    if (this.phase === 'leaderboard') {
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

  submitAnswer(playerId: string, payload: unknown): void {
    if (this.phase !== 'question' || !this.currentQuestionRaw) return;
    if (!this.players.has(playerId)) return;
    if (this.submissions.has(playerId)) return;

    const now = Date.now();
    this.submissions.set(playerId, {
      playerId,
      submittedAt: now,
      payload,
    });

    const tel = this.telemetry.get(playerId);
    if (tel) {
      tel.lockInMsTotal += Math.max(0, now - this.questionStartedAt);
      tel.lockInCount += 1;
    }

    this.emitSound('lock_in');
    this.broadcast();
    this.checkAllSubmitted('question');
  }

  submitBets(playerId: string, bets: Array<{ slotId: string; amount: number }>): void {
    if (this.phase !== 'betting' || !this.betBoard) return;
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
          this.finishQuestionPhase();
        } else if (mode === 'betting' && this.phase === 'betting') {
          this.finishBettingPhase();
        }
      }, 650);
    }
  }

  private buildRoundQueues(): void {
    this.roundQueues.clear();
    const count = this.config.questionsPerRound;

    for (const roundType of this.config.enabledRounds) {
      const defaults = [...(this.content.defaultPack[roundType] ?? [])] as AnyQuestion[];
      const customs =
        this.config.includeCustomPack && this.content.customPack?.[roundType]
          ? [...(this.content.customPack[roundType] as AnyQuestion[])].map((q) => ({
              ...q,
              isCustom: true,
            }))
          : [];

      // Prioritize custom family questions first, then fill with shuffled default pack
      const picked = [...shuffle(customs), ...shuffle(defaults)].slice(0, count);
      this.roundQueues.set(roundType, picked);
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
      if (raw) raw.previousRank = i + 1;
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

    this.phase = 'question';
    this.currentQuestionRaw = q;
    this.submissions.clear();
    this.betSubmissions.clear();
    this.betBoard = null;
    this.revealData = null;
    this.questionStartedAt = Date.now();

    const duration = Math.round(BASE_TIMERS_MS[roundType] * this.config.timerMultiplier);
    this.timerDurationMs = duration;
    this.timerEndsAt = this.questionStartedAt + duration;

    this.activeTimerHandle = setTimeout(() => {
      this.finishQuestionPhase();
    }, duration);

    this.emitSound('question_start');
    this.broadcast();
  }

  private finishQuestionPhase(): void {
    if (this.phase !== 'question' || !this.currentQuestionRaw) return;
    this.clearTimers();

    if (this.currentQuestionRaw.type === 'bet_room') {
      this.enterBettingPhase(this.currentQuestionRaw);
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
    this.timerEndsAt = Date.now() + duration;

    this.activeTimerHandle = setTimeout(() => {
      this.finishBettingPhase();
    }, duration);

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

      const scored = scoreHigherLower(correct, elapsed, this.timerDurationMs, p.streak);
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
        badge: correct && p.streak >= 3 ? `${p.streak}x STREAK` : undefined,
        detailText: !choice
          ? 'No answer'
          : correct
          ? `Correct in ${(elapsed / 1000).toFixed(1)}s`
          : `Picked ${choice === 'left' ? q.left.title : q.right.title}`,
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
            bestLabel: 'Fastest Correct',
            bestPlayerName: `${fastestWinner.name} (${(fastestWinner.ms / 1000).toFixed(1)}s)`,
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

  private evalGuessPrice(q: GuessPriceQuestion): RevealData {
    const symbol = this.config.currencySymbol;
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
          detailText: 'No guess locked in',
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
        totalScore: p.score + scored.total,
        priceGuess: rawPrice,
        percentError: Math.round(scored.percentError),
        badge: scored.badge,
        detailText: `${formatCurrency(rawPrice, symbol)} (${Math.round(scored.percentError)}% off)`,
      });

      p.score += scored.total;
    }

    // Closest player crown (+150 bonus) when 2+ players guessed
    const guessedCount = results.filter((r) => r.priceGuess !== undefined).length;
    if (bestPlayer && guessedCount >= 2) {
      const winnerRow = results.find((r) => r.playerId === bestPlayer!.id);
      const winnerPlayer = this.players.get(bestPlayer.id);
      if (winnerRow && winnerPlayer) {
        winnerRow.bonusPoints += 150;
        winnerPlayer.score += 150;
        winnerRow.totalScore = winnerPlayer.score;
        winnerRow.badge = winnerRow.badge ?? 'CLOSEST';
      }
    }

    results.sort((a, b) => b.pointsEarned + b.bonusPoints - (a.pointsEarned + a.bonusPoints));

    return {
      roundType: 'guess_price',
      questionId: q.id,
      funFact: q.funFact,
      results,
      highlightCallout: {
        bestLabel: 'Closest Guess',
        bestPlayerName: bestPlayer ? `${bestPlayer.name} (${Math.round(bestPlayer.pct)}% off)` : undefined,
        wildLabel: worstPlayer && guessedCount >= 2 ? 'Wildest Estimate' : undefined,
        wildPlayerName:
          worstPlayer && guessedCount >= 2
            ? `${worstPlayer.name} (${formatCurrency(worstPlayer.guess, symbol)})`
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
          detailText: 'No pin dropped',
        });
        continue;
      }

      const km = Math.round(haversineKm(lat, lng, q.lat, q.lng));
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
        badge: scored.badge,
        detailText: `${km.toLocaleString('en-US')} km away`,
      });
    }

    const pinCount = results.filter((r) => r.distanceKm !== undefined).length;
    if (best && pinCount >= 2) {
      const row = results.find((r) => r.playerId === best!.id);
      const pl = this.players.get(best.id);
      if (row && pl) {
        row.bonusPoints += 150;
        pl.score += 150;
        row.totalScore = pl.score;
        row.badge = row.badge ?? 'CLOSEST PIN';
      }
    }

    results.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));

    return {
      roundType: 'geoguessr',
      questionId: q.id,
      funFact: q.funFact,
      results,
      highlightCallout: {
        bestLabel: 'Geo Sniper',
        bestPlayerName: best ? `${best.name} (${best.km.toLocaleString('en-US')} km)` : undefined,
        wildLabel: furthest && pinCount >= 2 ? 'Lost at Sea' : undefined,
        wildPlayerName:
          furthest && pinCount >= 2
            ? `${furthest.name} (${furthest.km.toLocaleString('en-US')} km)`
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
        badge: scored.badge,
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
            bestLabel: 'Room Consensus',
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
          detailText: 'No year locked',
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
        badge: scored.badge,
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
            bestLabel: 'Closest Year',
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

      let detailText = 'No winning bets';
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
              bestLabel: 'Biggest Payout',
              bestPlayerName: `${biggestWinner.name} (+${biggestWinner.net.toLocaleString('en-US')} pts)`,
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
      const fresh = sorted.find((c) => !awardedIds.has(c.p.id));
      const chosen = fresh ?? sorted[0];
      awardedIds.add(chosen.p.id);
      return { p: chosen.p, statValue: chosen.statValue };
    };

    // 1. Geo Sniper
    const geoCandidates = players
      .map((p) => {
        const km = this.telemetry.get(p.id)?.bestGeoKm ?? Infinity;
        return km < Infinity
          ? { p, metric: km, statValue: `${km.toLocaleString('en-US')} km` }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    const bestGeo = pickBest(geoCandidates, true);
    if (bestGeo) {
      awards.push({
        id: 'geo_sniper',
        icon: '🎯',
        title: 'Geo Sniper',
        subtitle: 'Closest map pin drop',
        playerId: bestGeo.p.id,
        playerName: bestGeo.p.name,
        playerAvatar: bestGeo.p.avatar,
        playerColor: bestGeo.p.color,
        statValue: bestGeo.statValue,
      });
    }

    // 2. High Roller
    const betCandidates = players
      .map((p) => {
        const won = this.telemetry.get(p.id)?.betTotalWon ?? 0;
        return won > 0
          ? { p, metric: won, statValue: `+${won.toLocaleString('en-US')} pts` }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    const bestBet = pickBest(betCandidates, false);
    if (bestBet) {
      awards.push({
        id: 'high_roller',
        icon: '🎰',
        title: 'High Roller',
        subtitle: 'Biggest betting winnings',
        playerId: bestBet.p.id,
        playerName: bestBet.p.name,
        playerAvatar: bestBet.p.avatar,
        playerColor: bestBet.p.color,
        statValue: bestBet.statValue,
      });
    }

    // 3. Mind Reader
    const mindCandidates = players
      .map((p) => {
        const hits = this.telemetry.get(p.id)?.calloutMajorityHits ?? 0;
        return hits > 0
          ? { p, metric: hits, statValue: `${hits} ${hits === 1 ? 'hit' : 'hits'}` }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    const bestMind = pickBest(mindCandidates, false);
    if (bestMind) {
      awards.push({
        id: 'mind_reader',
        icon: '🔮',
        title: 'Mind Reader',
        subtitle: 'Most room consensus hits',
        playerId: bestMind.p.id,
        playerName: bestMind.p.name,
        playerAvatar: bestMind.p.avatar,
        playerColor: bestMind.p.color,
        statValue: bestMind.statValue,
      });
    }

    // 4. Speed Demon
    const speedCandidates = players
      .map((p) => {
        const tel = this.telemetry.get(p.id);
        if (!tel || tel.lockInCount < 3) return null;
        const avg = tel.lockInMsTotal / tel.lockInCount;
        return { p, metric: avg, statValue: `${(avg / 1000).toFixed(1)}s avg` };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    const fastest = pickBest(speedCandidates, true);
    if (fastest) {
      awards.push({
        id: 'speed_demon',
        icon: '⚡',
        title: 'Speed Demon',
        subtitle: 'Fastest average lock-in',
        playerId: fastest.p.id,
        playerName: fastest.p.name,
        playerAvatar: fastest.p.avatar,
        playerColor: fastest.p.color,
        statValue: fastest.statValue,
      });
    }

    // 5. Wildest Price Guesser fallback if < 4 awards
    if (awards.length < 4) {
      const wildCandidates = players
        .map((p) => {
          const pct = this.telemetry.get(p.id)?.worstPriceErrorPct ?? 0;
          return pct > 0 ? { p, metric: pct, statValue: `${Math.round(pct)}% off` } : null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      const wildest = pickBest(wildCandidates, false);
      if (wildest) {
        awards.push({
          id: 'wild_guesser',
          icon: '💸',
          title: 'Bold Appraiser',
          subtitle: 'Most ambitious price guess',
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
      rank: index + 1,
      streak: p.streak,
      bestStreak: p.bestStreak,
      connected: p.connected,
      isHost: p.isHost,
      hasSubmitted: submittedSet.has(p.id),
    }));
  }

  private sanitizeQuestionForClient(q: AnyQuestion | null): ClientQuestion | null {
    if (!q) return null;
    const m = this.content.mediaUrlMap;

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
          currencySymbol: this.config.currencySymbol,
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

  getSnapshot(): ServerStateSnapshot {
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

    return {
      roomCode: this.roomCode,
      joinUrl: this.joinUrl,
      isCloudHosted: this.isCloudHosted,
      qrDataUrl: this.qrDataUrl,
      phase: this.phase,
      config: { ...this.config },
      customPackCount: this.content.customItemCount,
      players: this.getRankedPlayers(),
      roundIndex: this.roundIndex,
      totalRounds: this.config.enabledRounds.length,
      currentRoundType: roundType,
      questionIndex: this.questionIndex,
      totalQuestionsInRound: queue.length,
      timerEndsAt: this.timerEndsAt,
      timerDurationMs: this.timerDurationMs,
      currentQuestion: this.sanitizeQuestionForClient(this.currentQuestionRaw),
      betBoard: sanitizedBetBoard,
      revealData: this.revealData,
      awards: this.awards,
      soundCue: this.soundCue,
      i18n: this.content.i18n,
    };
  }

  private emitSound(cue: SoundCueType): void {
    this.soundCueCounter += 1;
    this.soundCue = { id: this.soundCueCounter, cue };
  }

  private clearTimers(): void {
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
    betTotalWon: 0,
  };
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
