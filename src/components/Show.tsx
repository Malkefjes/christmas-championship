import {useLanguage} from '../language';
import { createContext, useContext, useState } from 'react';
import type { ClientQuestion, ServerStateSnapshot } from '../../shared/types';

type Memory = Extract<ClientQuestion, {type:'memory'}>;
type Mystery = Extract<ClientQuestion, {type:'mystery'}>;
type Submit = (payload: unknown) => void;

export const FamilyPhotos = createContext<Record<string,string>>({});

export function Scene({q}:{q:Memory}) {
  const {tr}=useLanguage();
  const photo=useContext(FamilyPhotos)[q.id.slice(7)];
  if(q.id.startsWith('family-')) return photo
    ? <img className={'mx-auto rounded-2xl object-contain shadow-2xl '+(q.studying?'max-h-[65vh]':'max-h-[54vh]')} alt={q.heading} src={photo}/>
    : <p>{tr("Missing photo")}</p>;
  if(q.style==='bags') return <div className="mx-auto w-full max-w-5xl text-center">
    <h3 className="mb-6 font-display text-4xl font-bold">{q.heading}</h3>
    <svg viewBox="0 0 960 320" role="img" aria-label={q.heading}>
      <defs>
        <pattern id="belt" width="19" height="24" patternUnits="userSpaceOnUse"><rect width="16" height="24" fill="#52635f"/></pattern>
        <linearGradient id="gloss"><stop stopColor="#fff" stopOpacity=".2"/><stop offset=".3" stopColor="#fff" stopOpacity="0"/><stop offset="1" stopOpacity=".32"/></linearGradient>
      </defs>
      <rect y="265" width="960" height="34" fill="url(#belt)" rx="10"/>
      {q.rows.map((row,i)=>{
        const [airport,color]=row.split('|');
        const h=[166,193,154,202,180][i];
        return <g key={row} transform={'translate('+(22+i*190)+' 250)'} opacity={q.highlight===undefined||i===q.highlight?1:.25}>
          <rect x="46" y="-236" width="62" height="112" rx="9" fill="none" stroke="#abb9b6" strokeWidth="9"/>
          {[21,115].map(x=><rect key={x} x={x} y="-6" width="19" height="22" fill="#121519" rx="6"/>)}
          <rect width="155" height={h} y={-h} rx="21" fill={color}/>
          {[22,49,76,103,130].map(x=><rect key={x} x={x} y={-h+17} width="7" height={h-34} rx="4" fill="black" opacity=".16"/>)}
          <rect width="155" height={h} y={-h} rx="21" fill="url(#gloss)"/>
          <g transform={'translate(77 '+(-h+60)+') rotate('+(i%2?-8:9)+')'}>
            <rect x="-57" y="-29" width="114" height="65" rx="4" fill="#fff9e8"/>
            <text textAnchor="middle" y="7" fontSize="34" fontWeight="900" fill="#192828">{airport}</text>
            <path d="M-43 22H43" stroke="#192828" strokeWidth="10" strokeDasharray="2 4 1 3 5 1"/>
          </g>
        </g>
      })}
    </svg>
  </div>;
  if(q.mediaUrl) return <img className="mx-auto max-h-[52vh] rounded-2xl object-contain" alt={q.heading} src={q.mediaUrl}/>;
  return <div className={'scene '+q.style}>
    <h3>{q.heading}</h3>
    {q.rows.map((row,i)=>{
      const [label,value] = row.split('|');
      return <div key={i} className={q.highlight===i?'highlight':''}><b>{label}</b><span>{value}</span></div>
    })}
  </div>;
}

export function Recall({q,submit}:{q:Memory;submit?:Submit}) {
  return <div className="my-auto text-center">
    <h2 className="font-display mb-6 text-2xl font-bold md:text-4xl">{q.prompt}</h2>
    <div className="grid gap-3 md:grid-cols-2">{q.options.map((answer,i)=>
      <button key={i} disabled={!submit} onClick={()=>submit?.({optionIndex:i})}
        className="glass-panel rounded-2xl p-5 text-xl font-bold enabled:hover:border-amber-300 md:text-3xl">
        <span className="mr-4 text-amber-200">{'ABCD'[i]}</span>{answer}
      </button>)}</div>
  </div>;
}

export function MysteryStage({q,submit}:{q:Mystery;submit?:Submit}) {
  const {tr}=useLanguage();
  const [answer,setAnswer]=useState('');
  return <div className="mx-auto my-auto w-full max-w-5xl space-y-3">
    <div className="text-center text-xs font-bold uppercase tracking-widest text-amber-200 md:text-xl">{q.category} {tr("· Clue")} {q.clues.length} / 4</div>
    {q.clues.map((clue,i)=><div key={i} className={'animate-pop-in rounded-2xl border p-4 text-center font-semibold md:text-3xl '+(i===q.clues.length-1?'border-amber-200/70 bg-amber-200/10':'border-white/10 text-white/65')}>{clue}</div>)}
    {submit && <form className="flex flex-wrap justify-center gap-2 pt-3" onSubmit={e=>{e.preventDefault(); if(answer.trim()) submit({answer})}}>
      <input aria-label={tr("Your answer")} value={answer} onChange={e=>setAnswer(e.target.value)} maxLength={80} autoComplete="off" placeholder={tr("Your one guess")} className="min-w-0 flex-1 rounded-xl border border-white/25 bg-black/30 p-3 text-xl"/>
      <button disabled={!answer.trim()} className="rounded-xl bg-amber-200 px-6 py-3 font-bold text-emerald-950 disabled:opacity-40">{tr("Lock in")}</button>
    </form>}
  </div>
}

export function DoubleDown({active,toggle}:{active:boolean;toggle:()=>void}) {
  const {tr}=useLanguage();
  return <button aria-pressed={active} onClick={toggle} className={'mx-auto rounded-full border border-amber-200 px-6 py-3 font-bold '+(active?'bg-amber-200 text-emerald-950':'text-amber-200')}>
    {active?tr("Double points selected"):tr("Double points · once per round")}
  </button>
}

export function Suspense({state}:{state:ServerStateSnapshot}) {
  const q=state.currentQuestion;
  const {tr}=useLanguage();
  return <div className="mx-auto w-full max-w-6xl space-y-8 text-center">
    {q?.type==='guess_price' && <img className="jury" src="/cast/jury.png" alt={tr("The jury")}/>}
    <h2 className="font-display text-4xl font-bold">{q?.type==='higher_lower'?q.prompt:q?.type==='guess_price'?q.title:''}</h2>
    {q?.type==='higher_lower'? <div className="grid grid-cols-2 gap-6">
      {(['left','right'] as const).map(side=><section key={side} className="glass-panel rounded-3xl p-6">
        <h3 className="mb-5 text-3xl font-bold text-amber-200">{q[side].title}</h3>
        {state.picks.filter(p=>p.pick===side).map((p,i)=><div key={i} className="animate-pop-in text-2xl font-bold">{p.name}{p.doubled && <strong className="ml-3 text-amber-200">2×</strong>}</div>)}
      </section>)}
    </div>:<div className="flex flex-wrap justify-center gap-4">{state.picks.map((p,i)=>
      <div key={i} className="glass-panel animate-pop-in rounded-2xl p-5 text-2xl" style={{animationDelay:i*90+'ms',animationFillMode:'both'}}>{p.name}<div className="mt-2 font-bold text-amber-200">{p.pick}</div></div>)}</div>}
  </div>
}
