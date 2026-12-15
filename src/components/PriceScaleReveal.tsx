import type { PlayerRevealResult } from '../../shared/types';
import { formatCurrency } from '../../shared/scoring';

interface PriceScaleRevealProps {
  actualPrice: number;
  currencySymbol: string;
  results: PlayerRevealResult[];
}

export function PriceScaleReveal({
  actualPrice,
  currencySymbol,
  results,
}: PriceScaleRevealProps) {
  const validGuesses = results.filter((r) => typeof r.priceGuess === 'number' && r.priceGuess > 0);
  const allValues = [actualPrice, ...validGuesses.map((r) => r.priceGuess!)];
  const minVal = Math.min(...allValues) * 0.72;
  const maxVal = Math.max(...allValues) * 1.32;

  const logMin = Math.log(Math.max(minVal, 1));
  const logMax = Math.log(Math.max(maxVal, minVal + 1));

  const toPct = (val: number) => {
    if (logMax <= logMin) return 50;
    const raw = ((Math.log(Math.max(val, 1)) - logMin) / (logMax - logMin)) * 100;
    return Math.max(4, Math.min(96, raw));
  };

  const actualPct = toPct(actualPrice);
  const sortedGuesses = [...validGuesses].sort((a, b) => a.priceGuess! - b.priceGuess!);

  return (
    <div className="glass-panel rounded-3xl p-6">
      <div className="mb-3 flex items-center justify-between text-xs font-semibold uppercase tracking-widest text-[#f0c46c]/80">
        <span>Room Estimates vs. Actual Price</span>
        <span>Logarithmic Scale</span>
      </div>

      <div className="relative my-4 h-44 w-full">
        {/* Horizontal golden track */}
        <div className="absolute top-1/2 left-3 right-3 h-2 -translate-y-1/2 rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#f0c46c]/20 via-[#f0c46c]/55 to-[#f0c46c]/20"
            style={{ width: '100%' }}
          />
        </div>

        {/* Actual Price Marker */}
        <div
          className="absolute top-1/2 z-20 -translate-x-1/2 -translate-y-1/2"
          style={{ left: `${actualPct}%` }}
        >
          <div className="flex flex-col items-center">
            <div className="mb-2 rounded-full border-2 border-[#06110e] bg-gradient-to-r from-[#f7d88b] to-[#d99b38] px-3.5 py-1 text-sm font-extrabold text-[#06110e] shadow-[0_0_25px_rgba(240,196,108,0.75)] whitespace-nowrap font-mono-num">
              ACTUAL: {formatCurrency(actualPrice, currencySymbol)}
            </div>
            <div className="h-14 w-1 rounded-full bg-[#f0c46c] shadow-[0_0_16px_#f0c46c]" />
          </div>
        </div>

        {/* Player Markers staggered above/below */}
        {sortedGuesses.map((r, idx) => {
          const pct = toPct(r.priceGuess!);
          const isTop = idx % 2 === 0;
          return (
            <div
              key={r.playerId}
              className="absolute z-10 -translate-x-1/2 transition-all duration-700"
              style={{
                left: `${pct}%`,
                top: isTop ? '14%' : '62%',
              }}
            >
              <div
                className="flex items-center gap-1.5 rounded-full border bg-[#071712]/95 px-2.5 py-1 text-xs font-bold shadow-lg whitespace-nowrap"
                style={{ borderColor: r.color }}
              >
                <span>{r.avatar}</span>
                <span>{r.name}</span>
                <span className="font-mono-num text-[#f0c46c]">
                  {formatCurrency(r.priceGuess!, currencySymbol)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
