import {useEffect,useState} from 'react';
import {useLanguage} from '../language';
import type {ServerStateSnapshot as State} from '../../shared/types';

export function DiscussionClock({state}:{state:State}){
  const {tr}=useLanguage();
  const left=state.discussionMs??0;
  const [seconds,setSeconds]=useState(Math.ceil(left/1000));
  useEffect(()=>{
    const until=Date.now()+left;
    const tick=()=>setSeconds(Math.max(0,Math.ceil((until-Date.now())/1000)));
    tick();
    if(state.paused || !left)return;
    const id=setInterval(tick,200);
    return ()=>clearInterval(id);
  },[left,state.paused,state.stepId]);
  if(state.discussionMs===undefined || state.priceTeams.every(t=>t.locked))return null;
  return <strong className={'tabular-nums '+(seconds>15?'text-amber-100':'text-orange-300')}>
    {seconds?Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):tr('Extra time')}
  </strong>;
}
