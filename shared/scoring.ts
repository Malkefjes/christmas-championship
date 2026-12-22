import type { BetSlot } from './types.js';

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Round 1: Higher or Lower Blitz
 * Base 350 pts + up to 150 speed bonus + streak bonus (max +150).
 * Keeps Round 1 exciting without creating an insurmountable lead.
 */
export function scoreHigherLower(
  correct: boolean,
  elapsedMs: number,
  durationMs: number,
  streakAfter: number
): { base: number; bonus: number; total: number } {
  if (!correct) return { base: 0, bonus: 0, total: 0 };
  const speedRatio = clamp(1 - elapsedMs / Math.max(durationMs, 1), 0, 1);
  const base = Math.round(350 + speedRatio * 150);
  const bonus = streakAfter >= 2 ? Math.min((streakAfter - 1) * 50, 150) : 0;
  return { base, bonus, total: base + bonus };
}

// The listening lead-in is excluded. Scale both bands with the answer window.
export function scoreSongBlitz(correct:boolean, elapsedMs:number, durationMs:number) {
  const base = correct ? 100 : 0;
  const bonus = !correct ? 0 : elapsedMs <= durationMs/3 ? 20 : elapsedMs <= durationMs*2/3 ? 10 : 0;
  return {base,bonus,total:base+bonus};
}

// Interpolate between familiar scoring milestones. Round only at the end.
function accuracy(error:number, curve:readonly (readonly [number,number])[]) {
  if(error<=curve[0][0])return curve[0][1];
  for(let i=1;i<curve.length;i++){
    const [end,low]=curve[i];
    if(error>end)continue;
    const [start,high]=curve[i-1];
    return high-(high-low)*(error-start)/(end-start);
  }
  return 0;
}

function normalizeArtistText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\bthe\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[n];
}

/**
 * Typo-forgiving fuzzy artist matcher:
 * Ignores case, punctuation, accents, and leading "the",
 * and allows 1–2 edit typos on longer names so phone typing feels fair.
 */
export function matchArtistGuess(guess: string, acceptedNames: string[]): boolean {
  const cleanGuess = normalizeArtistText(guess);
  if (cleanGuess.length < 2) return false;

  for (const rawTarget of acceptedNames) {
    const target = normalizeArtistText(rawTarget);
    if (!target) continue;
    if (cleanGuess === target) return true;

    // If user typed a longer string that includes the exact full artist name (e.g. "mariah carey!")
    if (target.length >= 4 && cleanGuess.includes(target)) return true;

    const maxEdits = target.length <= 3 ? 0 : target.length <= 7 ? 1 : 2;
    if (Math.abs(cleanGuess.length - target.length) <= maxEdits) {
      if (levenshtein(cleanGuess, target) <= maxEdits) return true;
    }
  }
  return false;
}

/**
 * Round 2: Guess the Price
 * Equal misses above and below the price earn equal points.
 */
export function scoreGuessPrice(
  guess: number,
  actual: number
): { base: number; bonus: number; total: number; percentError: number; badge?: string } {
  if (guess <= 0 || actual <= 0) {
    return { base: 0, bonus: 0, total: 0, percentError: 100 };
  }
  const percentError = Math.abs(guess-actual)*100/actual;
  // Even awards keep split bids exactly half, including on the phone receipt.
  const base = 2*Math.round(accuracy(percentError,[[0,100],[10,80],[20,60],[35,40],[50,20],[65,0]])/2);
  const badge = percentError===0 ? 'BULLSEYE' : percentError<=5 ? 'SHARP EYE' : undefined;
  return {base,bonus:0,total:base,percentError,badge};
}

/**
 * Great-circle Haversine distance in kilometers.
 */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Round 3: Living Room GeoGuessr
 * A pinpoint adds 10 to the city score. Closest is awarded once all pins are in.
 */
export function scoreGeoGuessr(
  distanceKm: number
): { base: number; bonus: number; total: number; badge?: string } {
  const base = Math.round(accuracy(distanceKm,[[1,80],[5,75],[50,70],[250,60],[750,40],[2000,20],[3000,0]]));
  const bonus = distanceKm<=1 ? 10 : 0;
  const badge = distanceKm <= 1 ? 'PINPOINT' : distanceKm <= 20 ? 'LOCAL GUIDE' : undefined;
  return { base, bonus, total: base + bonus, badge };
}

/**
 * Round 4: Call Out the Room (Schelling Point / Majority Rules)
 * Rewards predicting the room's focal point consensus.
 */
export function scoreCallout(
  votesForYourPick: number,
  maxVotes: number,
  totalVoters: number
): { base: number; bonus: number; total: number; isMajority: boolean; badge?: string } {
  if (maxVotes <= 0 || votesForYourPick <= 0) {
    return { base: 0, bonus: 0, total: 0, isMajority: false };
  }
  const isMajority = votesForYourPick === maxVotes;
  const ratio = votesForYourPick / maxVotes;
  const base = Math.round(450 * ratio);
  let bonus = 0;
  let badge: string | undefined;

  if (isMajority && votesForYourPick === totalVoters && totalVoters >= 3) {
    bonus = 250;
    badge = 'UNANIMOUS';
  } else if (isMajority) {
    bonus = 150;
    badge = 'MIND READER';
  }

  return { base, bonus, total: base + bonus, isMajority, badge };
}

/**
 * Optional Round: Timeline Slider
 * Rewards exact year snipes while giving smooth partial credit across decades.
 */
export function scoreTimeline(
  guessYear: number,
  actualYear: number
): { base: number; bonus: number; total: number; yearDiff: number; badge?: string } {
  const yearDiff = Math.abs(Math.round(guessYear) - actualYear);
  const base = Math.round(900 * Math.exp(-yearDiff / 5.5));
  let bonus = 0;
  let badge: string | undefined;

  if (yearDiff === 0) {
    bonus = 300;
    badge = 'TIME TRAVELER';
  } else if (yearDiff <= 2) {
    bonus = 120;
    badge = 'CLOSE CALL';
  }

  return { base, bonus, total: base + bonus, yearDiff, badge };
}

/**
 * Round 5: Bet on the Room (Wits & Wagers Game Theory Engine)
 * Groups identical guesses, sorts ascending, assigns dynamic odds:
 * - Median slot = 2:1
 * - Outward slots = 3:1, 4:1, 5:1
 * - Leftmost "LOWER THAN ALL" slot = 5:1 (prevents 0-bidding exploits)
 */
export function buildBetBoard(
  submissions: Array<{ playerId: string; value: number }>,
  unit: string
): BetSlot[] {
  const grouped = new Map<number, string[]>();
  for (const sub of submissions) {
    const cleanVal = Math.round(sub.value * 100) / 100;
    const list = grouped.get(cleanVal) ?? [];
    list.push(sub.playerId);
    grouped.set(cleanVal, list);
  }

  const sortedValues = Array.from(grouped.keys()).sort((a, b) => a - b);
  const count = sortedValues.length;
  const medianIdx = Math.floor((count - 1) / 2);

  const slots: BetSlot[] = [
    {
      slotId: 'lower_than_all',
      label: 'LOWER THAN ALL',
      value: null,
      odds: 5,
      authorIds: [],
      isLowerThanAll: true,
    },
  ];

  sortedValues.forEach((val, idx) => {
    const distFromMedian = Math.abs(idx - medianIdx);
    const odds = clamp(2 + distFromMedian, 2, 5);
    slots.push({
      slotId: `val_${idx}`,
      label: formatNumberWithUnit(val, unit),
      value: val,
      odds,
      authorIds: grouped.get(val) ?? [],
    });
  });

  return slots;
}

/**
 * Finds the winning slot under Wits & Wagers rules:
 * Highest guess that does NOT exceed the actual value.
 * If every guess exceeds the actual value, "LOWER THAN ALL" wins!
 */
export function resolveWinningBetSlot(slots: BetSlot[], actualValue: number): string {
  let winningSlotId = 'lower_than_all';
  let bestVal = -Infinity;

  for (const slot of slots) {
    if (slot.isLowerThanAll || slot.value === null) continue;
    if (slot.value <= actualValue && slot.value > bestVal) {
      bestVal = slot.value;
      winningSlotId = slot.slotId;
    }
  }

  return winningSlotId;
}

export function formatCurrency(amount: number, symbol = '€', locale='en-US'): string {
  const rounded = Math.round(amount);
  const formatted = rounded.toLocaleString(locale);
  return symbol.startsWith(' ') ? formatted + symbol : symbol + formatted;
}

export function formatNumberWithUnit(val: number, unit: string): string {
  const formatted = Number.isInteger(val)
    ? val.toLocaleString('en-US')
    : val.toLocaleString('en-US', { maximumFractionDigits: 1 });
  return unit ? `${formatted} ${unit}` : formatted;
}
