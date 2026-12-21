export type RoundType =
  | 'memory' | 'mystery'
  | 'higher_lower'
  | 'song_blitz'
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
  | 'suspense'
  | 'countdown'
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
  unit?: string;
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

export interface AudioRef {
  /** Local audio file inside content/audio/ if user supplies custom clip */
  localFile?: string;
  /** iTunes Search query (e.g. "Santa Tell Me Ariana Grande") to fetch & cache 30s preview */
  itunesQuery?: string;
  /** Direct preview URL if known */
  url?: string;
}

export interface SongBlitzQuestion {
  id: string;
  type: 'song_blitz';
  category: string;
  prompt: string;
  songTitle: string;
  artist: string;
  year: number;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  /** Seconds into the 30s preview to start playing during the question (default 0) */
  startSec?: number;
  audio: AudioRef;
  isCustom?: boolean;
}

export interface MemoryQuestion {
  rapid?: boolean;
  type: 'memory';
  id: string;
  style: 'chat' | 'ticket' | 'receipt' | 'board' | 'photo' | 'bags';
  heading: string;
  rows: string[];
  highlight?: number;
  media?: MediaRef;
  prompt: string;
  options: string[];
  correctIndex: number;
}
export interface MysteryQuestion {
  type: 'mystery';
  id: string;
  category: string;
  answers: string[];
  clues: string[];
}
export type AnyQuestion =
  | MemoryQuestion | MysteryQuestion
  | HigherLowerQuestion
  | SongBlitzQuestion
  | GuessPriceQuestion
  | GeoGuessrQuestion
  | CalloutQuestion
  | TimelineQuestion
  | BetRoomQuestion;

export interface ContentPack {
  memory: MemoryQuestion[];
  mystery: MysteryQuestion[];
  name: string;
  currencySymbol: string;
  higher_lower: HigherLowerQuestion[];
  song_blitz: SongBlitzQuestion[];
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
  simulated?: boolean;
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
  simulated?: boolean;
  isHost: boolean;
  doubleUsed: boolean;
  hasSubmitted: boolean;
}

export interface GameConfig {
  costumePhoto?: boolean;
  familyArchives?: boolean;
  roadTrip?: boolean;
  rehearsal: boolean;
  enabledRounds: RoundType[];
  questionsPerRound: number;
  currencySymbol: string;
  includeCustomPack: boolean;
  soundEnabled: boolean;
  timerMultiplier: number; // 1 = standard, 1.3 = relaxed
}

/** Sanitized question sent during active answering phase (no spoilers!) */
export type ClientQuestion =
  | (Omit<MemoryQuestion, 'media' | 'correctIndex'> & { studying: boolean; mediaUrl: string | null })
  | (Omit<MysteryQuestion, 'answers'> & { reward: number })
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
      type: 'song_blitz';
      category: string;
      prompt: string;
      options: [] | [string, string, string, string];
      audioUrl: string | null;
      startSec: number;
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
  closestBonus?: number;
  totalScore: number;
  badge?: string;
  detailText: string;
  // Round-specific fields for rich TV charts/maps
  choice?: 'left' | 'right';
  optionIndex?: number;
  correct?: boolean;
  priceGuess?: number;
  teamBid?: {price:number;name:string;split:boolean};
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
  solution?: string;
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
  songBlitz?: {
    correctIndex: number;
    correctOption: string;
    options: [string, string, string, string];
    songTitle: string;
    artist: string;
    year: number;
    audioUrl: string | null;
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
  picks: {name: string; pick: string; doubled: boolean}[];
  roomCode: string;
  joinUrl: string;
  isCloudHosted: boolean;
  tvSoloMode: boolean;
  hostPractice: boolean;
  individualWinners: PublicPlayer[];
  standingsHidden: boolean;
  priceTeams: {ids:string[];name:string;locked:boolean;points:number}[];
  priceDraft?: {value:string;signal?:'higher'|'lower'|'split'|'agree'};
  pricePartner?: {name:string;locked:boolean;draft?:ServerStateSnapshot['priceDraft']};
  showLengths: Partial<Record<RoundType,number>>;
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
  recovering: boolean;
  saveFailed: boolean;
  serverNow: number;
  stepId: number;
  stack?: import('./stack.js').StackGame;
  answersClosed: boolean;
  preparing: boolean;
  timerEndsAt: number | null;
  timerDurationMs: number;
  paused: boolean;
  pausedRemainingMs: number | null;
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
  | { type: 'stack_host'; action:'open'|'next'|'close'|'pause'|'restart'; wave?: number }
  | { type: 'stack_move'; wave:number; x:number; lock:boolean }
  | { type: 'register_tv' }
  | { type: 'join_player'; name: string; avatar: string; color: string; token?: string }
  | { type: 'reconnect_player'; token: string }
  | { type: 'authenticate_host'; pin: string }
  | { type: 'host_update_config'; patch: Partial<GameConfig> }
  | { type: 'host_start_game' }
  | { type: 'tv_fill'; enabled:boolean }
  | { type: 'tv_preview'; round: RoundType; index: number; intro?:boolean }
  | { type: 'host_next' }
  | { type: 'host_skip_timer' }
  | { type: 'host_toggle_pause' | 'host_pause' }
  | { type: 'host_kick_player'; playerId: string }
  | { type: 'host_restart_game' }
  | { type: 'question_ready' | 'answer_shown'; stepId: number }
  | { type: 'submit_answer'; stepId?: number; payload: unknown }
  | { type: 'tv_submit_answer'; payload: unknown }
  | { type: 'tv_submit_bets'; bets: Array<{ slotId: string; amount: number }> }
  | { type: 'submit_bets'; bets: Array<{ slotId: string; amount: number }> };

export type ServerMessage =
  | { type: 'state'; state: ServerStateSnapshot }
  | { type: 'player_identity'; playerId: string; token: string; isHost: boolean }
  | { type: 'host_auth_result'; ok: boolean; error?: string }
  | { type: 'error'; message: string };
