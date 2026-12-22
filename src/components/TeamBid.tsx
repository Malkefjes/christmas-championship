import {useState} from 'react';
import type {ClientQuestion,ServerStateSnapshot} from '../../shared/types';
import {validPrice,type BidAction} from '../../shared/bidding';
import {formatCurrency} from '../../shared/scoring';
import {useLanguage} from '../language';
import {Portrait} from './Cast';

type Props={
  question:Extract<ClientQuestion,{type:'guess_price'}>;
  partner:NonNullable<ServerStateSnapshot['pricePartner']>;
  draft?:ServerStateSnapshot['priceDraft'];
  locked:boolean;
  send:(input:BidAction)=>void;
};
const action='w-full rounded-2xl bg-gradient-to-r from-[#f5d27e] to-[#d99b38] py-3 text-lg font-extrabold text-[#06110e] active:scale-[.98] disabled:opacity-40';
const signals={higher:'Go higher',lower:'Go lower',agree:'Agree'} as const;

export function TeamBid({question:q,partner,draft,locked,send}:Props){
  const {tr,locale}=useLanguage();
  const {mode,revision,amount,by}=partner.plan;
  const together=mode==='together';
  const frozen=locked||partner.locked;
  const [own,setOwn]=useState(draft?.value??'');
  const [edit,setEdit]=useState<{revision:number;text:string}>();
  const editing=together && !frozen && (!amount || edit?.revision===revision);
  const text=together?(edit?.revision===revision?edit.text:''):own;
  const value=Number(text);
  const other=Number(partner.draft?.value);
  const money=(n:number)=>formatCurrency(n,q.currencySymbol,locale);
  const submit=(data:Omit<BidAction,'questionId'|'revision'>)=>send({questionId:q.id,revision,...data});
  const signal=partner.draft?.signal;
  const price=together?amount:value;
  const showInput=!locked && (!together||editing);
  const update=(next:string)=>{
    if(!/^\d{0,12}$/.test(next))return;
    if(together)setEdit({revision,text:next});
    else{setOwn(next);submit({draft:next})}
  };
  return <div className="flex flex-1 flex-col gap-3 text-center">
    <div>
      <div className="text-xs font-bold uppercase tracking-widest text-amber-200">{q.locationOrBrand}</div>
      <h2 className="font-display text-xl font-extrabold">{q.title}</h2>
      <p className="mt-1 text-sm text-white/80">{q.description}</p>
    </div>
    {!frozen && <fieldset>
      <legend className="mb-2 w-full font-bold">{tr('Guess separately or together?')}</legend>
      <div className="grid grid-cols-2 gap-1 rounded-2xl border border-white/15 bg-black/30 p-1">
        {(['separate','together'] as const).map(option=><button key={option} aria-pressed={mode===option}
          className="rounded-xl py-2.5 font-bold text-white/75 aria-pressed:bg-amber-200 aria-pressed:text-emerald-950"
          onClick={()=>{if(option!==mode)submit({mode:option})}}>{tr(option==='separate'?'Separately':'Together')}</button>)}
      </div>
      <p className="mt-2 text-sm text-white/80">{tr(together?'Confirm the same price':'Different bids rule')}</p>
    </fieldset>}
    <section className="glass-panel my-auto space-y-3 rounded-3xl p-4">
      <div className="flex items-center gap-2 text-left">
        <Portrait name={partner.name} size="2.5rem"/>
        <div className="min-w-0 flex-1">
          <strong className="text-amber-200">{partner.name}</strong>
          <div aria-live="polite" className="text-sm">{partner.locked?tr('Partner locked'):
            together && signal && signal!=='split'?tr(signals[signal]):
            !together && other>0?tr('Partner drafting'):tr('Partner thinking')}</div>
        </div>
        {!together && other>0 && <strong className="break-words text-right tabular-nums">{money(other)}</strong>}
      </div>
      {together && amount && <div aria-live="polite" className="rounded-2xl bg-black/30 p-3">
        <div className="text-sm text-white/80">{tr('Shared proposal')} {by}</div>
        <div className="font-mono-num text-2xl font-black text-amber-200">{money(amount)}</div>
      </div>}
      {together && amount && !frozen && !editing && <>
        <div className="grid grid-cols-3 gap-1">
          {Object.entries(signals).map(([key,label])=><button key={key} aria-pressed={draft?.signal===key}
            className="rounded-xl bg-white/10 py-3 text-sm font-bold aria-pressed:bg-emerald-300 aria-pressed:text-emerald-950"
            onClick={()=>submit({signal:key as keyof typeof signals})}>{tr(label)}</button>)}
        </div>
        <button className="w-full py-2 font-bold text-amber-200" onClick={()=>setEdit({revision,text:''})}>{tr('Suggest another price')}</button>
      </>}
      {showInput && <label className="block border-t border-white/10 pt-3">
        <span className="text-sm font-bold">{tr(together?'Suggest a price':'Your bid')}</span>
        <input inputMode="numeric" type="text" value={text} placeholder={tr('Guess in whole kroner')}
          className="mt-2 w-full rounded-xl border border-amber-200/40 bg-black/40 px-2 py-3 text-center font-mono-num text-xl font-bold outline-none focus:border-amber-200"
          onChange={e=>update(e.target.value)}/>
      </label>}
      {editing && amount && <button className="w-full py-2 text-amber-200" onClick={()=>setEdit(undefined)}>{tr('Keep proposal')}</button>}
      {!together && locked && <strong className="block text-xl">{tr('Your bid')} · {money(Number(draft?.value))}</strong>}
      {!together && other>0 && value>0 && <div className="text-sm font-semibold text-amber-100">{tr(other===value?'Full credit':'Half credit')}</div>}
    </section>
    {locked?<div role="status" className="rounded-2xl bg-emerald-400/15 p-3 font-bold text-emerald-200">
      {partner.locked?tr('Both bids locked'):tr('Bid locked, waiting for')+' '+partner.name}
    </div>:editing?<button className={action} disabled={!validPrice(value)} onClick={()=>submit({proposal:value})}>
      {tr('Send proposal')}{value>0?' · '+money(value):''}
    </button>:<button className={action} disabled={!validPrice(price)} onClick={()=>submit({price})}>
      {tr(together?'Confirm bid':'Lock team answer')}{price?' · '+money(price):''}
    </button>}
  </div>;
}
