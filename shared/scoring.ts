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

/**
 * Round 2: Guess the Price
 * Uses logarithmic error |ln(guess / actual)| so a 20% error on a €45 item
 * is scored identically to a 20% error on a €4.5M château.
 */
export function scoreGuessPrice(
  guess: number,
  actual: number
): { base: number; bonus: number; total: number; percentError: number; badge?: string } {
  if (guess <= 0 || actual <= 0) {
    return { base: 0, bonus: 0, total: 0, percentError: 100 };
  }
  const ratio = guess / actual;
  const logError = Math.abs(Math.log(ratio));
  const percentError = Math.abs((guess - actual) / actual) * 100;

  // Exponential decay on log-error:
  // 0% error -> 1000, 10% -> ~840, 25% -> ~660, 50% -> ~430, 2x off -> ~280
  const base = Math.round(1000 * Math.exp(-1.85 * logError));
  let bonus = 0;
  let badge: string | undefined;

  if (percentError <= 2) {
    bonus = 300;
    badge = 'BULLSEYE';
  } else if (percentError <= 8) {
    bonus = 150;
    badge = 'SHARP EYE';
  }

  return { base, bonus, total: base + bonus, percentError, badge };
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
 * Classic GeoGuessr exponential curve tuned for global/continental play.
 */
export function scoreGeoGuessr(
  distanceKm: number
): { base: number; bonus: number; total: number; badge?: string } {
  const base = Math.round(1200 * Math.exp(-distanceKm / 1750));
  let bonus = 0;
  let badge: string | undefined;

  if (distanceKm <= 50) {
    bonus = 300;
    badge = 'PINPOINT SNIPER';
  } else if (distanceKm <= 250) {
    bonus = 150;
    badge = 'LOCAL GUIDE';
  } else if (distanceKm <= 750) {
    badge = 'ON TARGET';
  }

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

export function formatCurrency(amount: number, symbol = '€'): string {
  const rounded = Math.round(amount);
  const formatted = rounded.toLocaleString('en-US');
  return `${symbol}${formatted}`;
}

export function formatNumberWithUnit(val: number, unit: string): string {
  const formatted = Number.isInteger(val)
    ? val.toLocaleString('en-US')
    : val.toLocaleString('en-US', { maximumFractionDigits: 1 });
  return unit ? `${formatted} ${unit}` : formatted;
}
