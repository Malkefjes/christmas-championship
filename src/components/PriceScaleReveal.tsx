import {useLanguage} from '../language';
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
  const {tr,locale}=useLanguage();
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
    <div className="glass-panel rounded-3xl px-6 py-4">
      <div className="relative my-2 h-32 w-full">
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
              {tr("ACTUAL:")} {formatCurrency(actualPrice, currencySymbol, locale)}
            </div>
            <div className="h-14 w-1 rounded-full bg-[#f0c46c] shadow-[0_0_16px_#f0c46c]" />
          </div>
        </div>

        {/* Stack coincident estimates without hiding names in the ranked list below. */}
        {sortedGuesses.map((r, idx) => (
          <div key={r.playerId} title={r.name + ' · ' + formatCurrency(r.priceGuess!, currencySymbol, locale)}
            className="absolute h-3.5 w-3.5 -translate-x-1/2 rounded-full border border-white"
            style={{left:toPct(r.priceGuess!)+'%', top:(58+idx*5)+'%',backgroundColor:r.color}} />
        ))}
      </div>
    </div>
  );
}
