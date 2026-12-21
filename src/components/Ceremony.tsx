import type {ReactNode} from 'react';
import {useLanguage} from '../language';
import type {ServerStateSnapshot as State} from '../../shared/types';
import {Contestant} from './Opening';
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

export function Podium({state,children}:{state:State;children:ReactNode}){
  const {tr}=useLanguage();
  const team=state.currentRoundType==='guess_price';
  // Keep tied teams on separate steps of identical height. Solo ties share a step.
  const pairs=state.priceTeams.map(t=>t.ids.flatMap(id=>state.players.filter(p=>p.id===id)));
  const groups=[2,1,3].flatMap(rank=>team
    ? pairs.filter(pair=>pair[0]?.rank===rank)
    : [state.players.filter(p=>p.rank===rank)]).filter(group=>group.length);
  const count=groups.flat().length;
  return <section className="theatre winners-stage" aria-live="polite">
    <div className="show-beams"><i/><i/></div><div className="gold-dust"/>
    <h2 className="font-display">{tr(team?'Team championship':'Individual championship')}</h2>
    <div className="podium-steps">
      {groups.map(group=><figure key={group[0].id} data-place={group[0].rank}
        style={{flexGrow:team?1:group.length,maxWidth:team?'36%':group.length*29+'%'}}>
        <div className="podium-winners" style={{height:'min(35vh,'+110/(team?2*groups.length:count)+'vw)'}}>
          {group.map(p=><Contestant key={p.id} name={p.name}/>)}
        </div>
        <figcaption>
          <strong className="font-display">{group[0].rank}</strong>
          {team ? <span>{group.map(p=>p.name).join(' & ')}</span>
            : group.map(p=><span key={p.id}>{p.name}</span>)}
        </figcaption>
      </figure>)}
    </div>
    {children}
  </section>;
}
