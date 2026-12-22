import type {PlayerRevealResult,RevealData} from '../../shared/types';
import {formatCurrency} from '../../shared/scoring';
import {useLanguage} from '../language';

const tones={
  gold:'bg-amber-300 text-amber-950 shadow-[0_0_38px_#ffc54540]',
  green:'bg-emerald-400 text-emerald-950',
  amber:'bg-orange-300 text-orange-950',
  red:'bg-rose-600 text-white',
  neutral:'bg-slate-700 text-white'
};
function Banner({label,value,tone}:{label:string;value:string;tone:keyof typeof tones}){
  return <div role="status" className={'w-full rounded-3xl px-3 py-5 '+tones[tone]}>
    <div className="text-sm font-black uppercase tracking-widest">{label}</div>
    <h2 className="mt-1 font-display text-[clamp(1.6rem,8vw,2.6rem)] font-black leading-tight tabular-nums">{value}</h2>
  </div>;
}

export function MapResult({result:r,reveal}:{result:PlayerRevealResult;reveal:RevealData}){
  const {tr,locale}=useLanguage();
  const geo=reveal.geoguessr!;
  const km=r.distanceKm;
  const pins=reveal.results.flatMap(p=>p.distanceKm===undefined?[]:[p.distanceKm]);
  const place=km===undefined?0:1+pins.filter(d=>d<km).length;
  const tie=pins.filter(d=>d===km).length>1;
  // Distance bands follow the scoring curve. Rank is for this pin only.
  const distance=km===undefined?'':km<=1?Math.round(km*1000)+tr(' m away'):
    km.toLocaleString(locale,{maximumFractionDigits:km<10?2:km<100?1:0})+tr(' km away');
  return <>
    {km===undefined?<Banner tone="neutral" label={tr('Time is up')} value={tr('No pin dropped')}/>:
      <Banner tone={r.pinpoint?'gold':km<=250?'green':km<=2000?'amber':'red'}
        label={tr(r.pinpoint?'PINPOINT':km<=20?'Very close':km<=250?'Close guess':km<=2000?'Some way off':'Far away')}
        value={distance}/>}
    <div><strong className="block text-xl">{geo.title}</strong>
      <div className="text-white/75">{geo.country}</div></div>
    {place>0 && pins.length>1 && <strong className="text-amber-100">
      {tie && tr('Tied')+' '}{place}{tr(' place out of ')}{pins.length}{tr(' on this map')}
    </strong>}
  </>;
}

export function PriceResult({result:r,reveal,team}:{result:PlayerRevealResult;reveal:RevealData;team?:string}){
  const {tr,locale}=useLanguage();
  const price=reveal.guessPrice!;
  const money=(value:number)=>formatCurrency(value,price.currencySymbol,locale);
  const counted=r.teamBid?.price??r.priceGuess;
  const delta=counted===undefined?undefined:counted-price.actualPrice;
  const error=Math.abs(delta??0)/price.actualPrice;
  return <>
    <Banner tone={delta===undefined?'neutral':!delta?'gold':error<=0.1?'green':error<=0.35?'amber':'red'}
      label={tr(team?'Team result':'Your bid')}
      value={delta===undefined?tr('No guess locked in'):delta===0?tr('Exact price'):money(Math.abs(delta))+' '+tr(delta>0?'too high':'too low')}/>
    <dl className="grid w-full grid-cols-[1fr_auto] gap-x-2 gap-y-1 text-left [&_dd]:text-right [&_dd]:font-bold">
      <dt>{tr('Actual price')}</dt><dd className="text-emerald-200">{money(price.actualPrice)}</dd>
      <dt>{tr('Your bid')}</dt><dd>{r.priceGuess===undefined?tr('No guess locked in'):money(r.priceGuess)}</dd>
      {r.teamBid?.split && <><dt>{tr('Counted bid')} · {r.teamBid.name}</dt><dd>{money(r.teamBid.price)}</dd></>}
    </dl>
    {r.teamBid && <strong className="text-amber-100">{tr(r.teamBid.split?'Half credit':'Full credit')}</strong>}
  </>;
}
