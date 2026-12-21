import {useEffect, type ReactNode} from 'react';
import {useLanguage} from '../language';
import type {ServerStateSnapshot as State} from '../../shared/types';
import {soundEngine} from '../audio/SoundEngine';
import {Contestant} from './Opening';
import {cast} from './Cast';
import './ceremony.css';

export function Standings({state}:{state:State}){
  const {tr,locale}=useLanguage();
  return <section className="standings">
    <h2 className="font-display gold-shimmer">{tr('Standings')}</h2>
    <div>{state.players.map((p,i)=><figure key={p.id} data-rank={p.rank} style={{animationDelay:i*.09+'s'}}>
      <div className="standing-portrait"><Contestant name={p.name}/></div>
      <figcaption><small>{p.rank}</small>{p.name}<b>{p.score.toLocaleString(locale)}</b></figcaption>
    </figure>)}</div>
  </section>;
}

export function SoloPodium({state,children}:{state:State;children:ReactNode}){
  const {tr}=useLanguage();
  const groups=[2,1,3].map(rank=>state.players.filter(p=>p.rank===rank)).filter(group=>group.length);
  const count=groups.flat().length;
  return <section className="theatre solo-podium" aria-live="polite">
    <div className="show-beams"><i/><i/></div><div className="gold-dust"/>
    <h2 className="font-display">{tr('Individual championship')}</h2>
    <div className="solo-steps">
      {groups.map(group=><figure key={group[0].rank} data-place={group[0].rank}
        style={{flexGrow:group.length,maxWidth:group.length*29+'%'}}>
        <div className="solo-winners" style={{height:'min(35vh,'+110/count+'vw)'}}>
          {group.map(p=><Contestant key={p.id} name={p.name}/>)}
        </div>
        <figcaption>
          <strong className="font-display">{group[0].rank}</strong>
          {group.map(p=><span key={p.id}>{p.name}</span>)}
        </figcaption>
      </figure>)}
    </div>
    {children}
  </section>;
}

export function Ceremony({state,children}:{state:State;children?:ReactNode}){
  const {tr,locale}=useLanguage();
  const team=state.currentRoundType==='guess_price';
  const medalists=state.phase==='podium'?state.players.filter(p=>p.rank===1):state.medalists??[];
  const rank=medalists[0]?.rank??1;
  const groups=team?state.priceTeams.filter(t=>t.ids.some(id=>medalists.some(p=>p.id===id)))
    .map(t=>t.ids.map(id=>medalists.find(p=>p.id===id)!).filter(Boolean)):medalists.map(p=>[p]);
  const names=groups.flat().map(p=>p.name).join('|');
  const title=rank===3?'Third place':rank===2?'Second place':team?'Team champions':
    medalists.length>1?'Individual champions':'Individual champion';
  useEffect(()=>{
    if(state.paused || !names)return;
    const stops:(()=>void)[]=[];
    const timers=names.split('|').map((name,i)=>{
      const person=cast.find(p=>p.name.toLowerCase()===name.toLowerCase());
      if(!person)return;
      void soundEngine.preloadEntrance(person.name);
      return setTimeout(()=>{
        const stop=soundEngine.announce(person.name);
        if(stop)stops.push(stop);
      },1450+i*2100);
    });
    return ()=>{timers.forEach(clearTimeout);stops.forEach(stop=>stop())};
  },[names,state.paused,rank]);
  return <section className="theatre medals" data-rank={rank} data-hold={state.paused} aria-live="polite">
    <div className="show-beams"><i/><i/></div><div className="gold-dust"/>
    <div className="velvet left-wing"/><div className="velvet right-wing"/>
    <header><span>{tr(team?'Team championship':'Individual championship')}</span>
      <h2 className="font-display">{tr(title)}</h2></header>
    <div className="medal-row" style={{height:'min(44vh,'+105/Math.max(1,medalists.length)+'vw)'}}>
      {groups.map(group=><figure key={group[0].id}>
        {group.map(p=><Contestant key={p.id} name={p.name}/>)}
        <figcaption>{group.map(p=>p.name).join(' & ')}</figcaption>
      </figure>)}
    </div>
    <div className="medal-total">{medalists[0]?.score.toLocaleString(locale)} {tr('pts')}</div>
    <div className="medal-action">{children}</div>
  </section>;
}
