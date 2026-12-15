export type RoundType =
  | 'higher_lower'
  | 'guess_price'
  | 'geoguessr'
  | 'callout'
  | 'timeline'
  | 'bet_room';

export type GamePhase =
  | 'lobby'
  | 'round_intro'
  | 'question'
  | 'betting'
  | 'reveal'
  | 'leaderboard'
  | 'podium';

export interface MediaRef {
  /** Local file inside content/photos/ (e.g. "cabin.jpg") */
  localFile?: string;
  /** Wikipedia article title used to resolve & cache an official high-res photo */
  wikiTitle?: string;
  /** Direct image URL if user supplies one */
  url?: string;
  /** Visual fallback icon/gradient theme if offline and uncached */
  fallbackIcon?: string;
  fallbackSubtitle?: string;
}

export interface HigherLowerOption {
  title: string;
  subtitle: string;
  value: number;
  displayValue: string;
  media?: MediaRef;
}

export interface HigherLowerQuestion {
  id: string;
  type: 'higher_lower';
  category: string;
  prompt: string;
  metricLabel: string;
  left: HigherLowerOption;
  right: HigherLowerOption;
  funFact: string;
  isCustom?: boolean;
}

export interface GuessPriceQuestion {
  id: string;
  type: 'guess_price';
  category: 'Real Estate' | 'Luxury & Auction' | 'Weird & Wonderful' | 'Vehicles' | string;
  title: string;
  locationOrBrand: string;
  specs: string[];
  description: string;
  actualPrice: number;
  /** Suggested min/max for slider & quick buttons */
  minHint: number;
  maxHint: number;
  media?: MediaRef;
  funFact: string;
  isCustom?: boolean;
}

export interface GeoGuessrQuestion {
  id: string;
  type: 'geoguessr';
  title: string;
  country: string;
  regionHint?: string;
  lat: number;
  lng: number;
  media?: MediaRef;
  funFact: string;
  isCustom?: boolean;
}

export interface CalloutQuestion {
  id: string;
  type: 'callout';
  category: string;
  prompt: string;
  isCustom?: boolean;
}

export interface TimelineQuestion {
  id: string;
  type: 'timeline';
  category: string;
  title: string;
  subtitle: string;
  actualYear: number;
  minYear: number;
  maxYear: number;
  media?: MediaRef;
  funFact: string;
  isCustom?: boolean;
}

export interface BetRoomQuestion {
  id: string;
  type: 'bet_room';
  category: string;
  prompt: string;
  unit: string;
  actualValue: number;
  displayActual: string;
  funFact: string;
  isCustom?: boolean;
}

export type AnyQuestion =
  | HigherLowerQuestion
  | GuessPriceQuestion
  | GeoGuessrQuestion
  | CalloutQuestion
  | TimelineQuestion
  | BetRoomQuestion;

export interface ContentPack {
  name: string;
  currencySymbol: string;
  higher_lower: HigherLowerQuestion[];
  guess_price: GuessPriceQuestion[];
  geoguessr: GeoGuessrQuestion[];
  callout: CalloutQuestion[];
  timeline: TimelineQuestion[];
  bet_room: BetRoomQuestion[];
}

export interface Player {
  id: string;
  token: string;
  name: string;
  avatar: string;
  color: string;
  score: number;
  previousRank: number;
  streak: number;
  bestStreak: number;
  connected: boolean;
  isHost: boolean;
  joinedAt: number;
}

export interface PublicPlayer {
  id: string;
  name: string;
  avatar: string;
  color: string;
  score: number;
  previousRank: number;
  rank: number;
  streak: number;
  bestStreak: number;
  connected: boolean;
  isHost: boolean;
  hasSubmitted: boolean;
}

export interface GameConfig {
  enabledRounds: RoundType[];
  questionsPerRound: number;
  currencySymbol: string;
  includeCustomPack: boolean;
  soundEnabled: boolean;
  timerMultiplier: number; // 1 = standard, 1.3 = relaxed
}

/** Sanitized question sent during active answering phase (no spoilers!) */
export type ClientQuestion =
  | {
      id: string;
      type: 'higher_lower';
      category: string;
      prompt: string;
      metricLabel: string;
      left: { title: string; subtitle: string; mediaUrl: string | null; fallbackIcon?: string; fallbackSubtitle?: string };
      right: { title: string; subtitle: string; mediaUrl: string | null; fallbackIcon?: string; fallbackSubtitle?: string };
    }
  | {
      id: string;
      type: 'guess_price';
      category: string;
      title: string;
      locationOrBrand: string;
      specs: string[];
      description: string;
      minHint: number;
      maxHint: number;
      currencySymbol: string;
      mediaUrl: string | null;
      fallbackIcon?: string;
      fallbackSubtitle?: string;
    }
  | {
      id: string;
      type: 'geoguessr';
      mediaUrl: string | null;
      fallbackIcon?: string;
      fallbackSubtitle?: string;
    }
  | {
      id: string;
      type: 'callout';
      category: string;
      prompt: string;
    }
  | {
      id: string;
      type: 'timeline';
      category: string;
      title: string;
      subtitle: string;
      minYear: number;
      maxYear: number;
      mediaUrl: string | null;
      fallbackIcon?: string;
      fallbackSubtitle?: string;
    }
  | {
      id: string;
      type: 'bet_room';
      category: string;
      prompt: string;
      unit: string;
      isFinaleQuestion: boolean;
    };

export interface BetSlot {
  slotId: string; // 'lower_than_all' or numeric string
  label: string;
  value: number | null; // null for lower_than_all
  odds: number; // 2, 3, 4, 5
  authorIds: string[]; // hidden during betting, revealed during reveal!
  isLowerThanAll?: boolean;
}

export interface BetBoardState {
  slots: BetSlot[];
  unit: string;
  isFinaleQuestion: boolean;
  chipValues: [number, number]; // Standard: [200, 200]
  maxExtraWager: number; // On finale question, players can add bonus risk
}

export interface PlayerSubmissionPayload {
  higher_lower: { choice: 'left' | 'right' };
  guess_price: { price: number };
  geoguessr: { lat: number; lng: number };
  callout: { targetPlayerId: string };
  timeline: { year: number };
  bet_room_guess: { value: number };
  bet_room_bets: { bets: Array<{ slotId: string; amount: number }> };
}

export interface PlayerRevealResult {
  playerId: string;
  name: string;
  avatar: string;
  color: string;
  pointsEarned: number;
  bonusPoints: number;
  totalScore: number;
  badge?: string;
  detailText: string;
  // Round-specific fields for rich TV charts/maps
  choice?: 'left' | 'right';
  correct?: boolean;
  priceGuess?: number;
  percentError?: number;
  lat?: number;
  lng?: number;
  distanceKm?: number;
  targetPlayerId?: string;
  yearGuess?: number;
  yearDiff?: number;
  betGuess?: number;
  betsPlaced?: Array<{ slotId: string; amount: number; won: boolean; payout: number }>;
}

export interface RevealData {
  roundType: RoundType;
  questionId: string;
  funFact?: string;
  results: PlayerRevealResult[];
  highlightCallout?: {
    bestLabel?: string;
    bestPlayerName?: string;
    wildLabel?: string;
    wildPlayerName?: string;
  };
  // Round-specific reveal payload
  higherLower?: {
    winner: 'left' | 'right' | 'tie';
    leftDisplay: string;
    rightDisplay: string;
    leftValue: number;
    rightValue: number;
    metricLabel: string;
  };
  guessPrice?: {
    actualPrice: number;
    currencySymbol: string;
    title: string;
  };
  geoguessr?: {
    title: string;
    country: string;
    lat: number;
    lng: number;
  };
  callout?: {
    winnerIds: string[];
    tallies: Array<{ playerId: string; votes: number; voterIds: string[] }>;
  };
  timeline?: {
    actualYear: number;
    title: string;
  };
  betRoom?: {
    actualValue: number;
    displayActual: string;
    unit: string;
    winningSlotId: string;
    slots: BetSlot[];
  };
}

export interface TelemetryAward {
  id: string;
  icon: string;
  title: string;
  subtitle: string;
  playerId: string;
  playerName: string;
  playerAvatar: string;
  playerColor: string;
  statValue: string;
}

export interface ServerStateSnapshot {
  roomCode: string;
  joinUrl: string;
  isCloudHosted: boolean;
  qrDataUrl: string;
  phase: GamePhase;
  config: GameConfig;
  customPackCount: number;
  players: PublicPlayer[];
  roundIndex: number; // 0-based index into enabledRounds
  totalRounds: number;
  currentRoundType: RoundType | null;
  questionIndex: number; // 0-based within current round
  totalQuestionsInRound: number;
  timerEndsAt: number | null;
  timerDurationMs: number;
  currentQuestion: ClientQuestion | null;
  betBoard: BetBoardState | null;
  revealData: RevealData | null;
  awards: TelemetryAward[];
  soundCue: { id: number; cue: SoundCueType } | null;
  i18n: Record<string, string>;
}

export type SoundCueType =
  | 'join'
  | 'round_start'
  | 'question_start'
  | 'lock_in'
  | 'bet_phase'
  | 'reveal_good'
  | 'reveal_drama'
  | 'leaderboard'
  | 'podium';

export type ClientMessage =
  | { type: 'register_tv' }
  | { type: 'join_player'; name: string; avatar: string; color: string; token?: string }
  | { type: 'reconnect_player'; token: string }
  | { type: 'authenticate_host'; pin: string }
  | { type: 'host_update_config'; patch: Partial<GameConfig> }
  | { type: 'host_start_game' }
  | { type: 'host_next' }
  | { type: 'host_skip_timer' }
  | { type: 'host_kick_player'; playerId: string }
  | { type: 'host_restart_game' }
  | { type: 'submit_answer'; payload: unknown }
  | { type: 'submit_bets'; bets: Array<{ slotId: string; amount: number }> };

export type ServerMessage =
  | { type: 'state'; state: ServerStateSnapshot }
  | { type: 'player_identity'; playerId: string; token: string; isHost: boolean }
  | { type: 'host_auth_result'; ok: boolean; error?: string }
  | { type: 'error'; message: string };
