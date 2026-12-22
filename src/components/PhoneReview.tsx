import {useEffect,useState} from 'react';
import type {ClientMessage,ServerStateSnapshot} from '../../shared/types';
import {changePlan,validPrice,type BidAction} from '../../shared/bidding';
import type {ReviewItem} from '../../shared/review';
import {Language} from '../language';
import {PlayerController} from './PlayerController';

const ignore=()=>{};
export function PhoneScreen({view}:{view:string}){
  const [data,setData]=useState<{state:ServerStateSnapshot;playerId?:string}>();
  const [failed,fail]=useState(false);
  useEffect(()=>{
    const ctrl=new AbortController();
    fetch('/api/tv-review/phone/'+encodeURIComponent(view),{signal:ctrl.signal,headers:{'X-TV-Local':'1'}})
      .then(r=>{if(!r.ok)throw Error();return r.json()}).then(setData)
      .catch(()=>{if(!ctrl.signal.aborted)fail(true)});
    return ()=>ctrl.abort();
  },[view]);
  if(!data)return <p className="p-6 text-white">{failed?'Kunne ikke åpne mobilvisningen':'Laster …'}</p>;
  const {state,playerId}=data;
  // Keep rehearsal taps in this iframe. A new preview restores its fixture.
  function preview(msg:ClientMessage){
    if(msg.type!=='submit_answer'||!state.pricePartner)return;
    const action=msg.payload as BidAction;
    const copy=structuredClone(state);
    const me=copy.players.find(p=>p.id===playerId);
    const partner=copy.pricePartner!;
    if(!me || me.hasSubmitted)return;
    const plan=changePlan(partner.plan,action,me.name);
    if(plan && !partner.locked){
      partner.plan=plan;
      if(partner.draft)delete partner.draft.signal;
      if(copy.priceDraft)delete copy.priceDraft.signal;
    }else if(action.draft!==undefined)copy.priceDraft={value:action.draft};
    else if(action.signal)copy.priceDraft={value:copy.priceDraft?.value??'',signal:action.signal};
    else if(validPrice(action.price)){
      copy.priceDraft={value:String(action.price)};
      me.hasSubmitted=true;
    }else return;
    setData({state:copy,playerId});
  }
  return <Language.Provider value={state.i18n.locale??'nb-NO'}>
    <PlayerController state={state} connected={view!=='phone-offline'} nameTaken={view==='phone-taken'}
      identity={playerId?{playerId,token:'',isHost:false}:null} hostAuthError={null}
      send={state.pricePartner?preview:ignore} joinAsPlayer={ignore}/>
  </Language.Provider>;
}

export function PhoneReview({views}:{views:NonNullable<ReviewItem['phones']>}){
  const [index,pick]=useState(0);
  const [small,toggle]=useState(false);
  const [height,resize]=useState(innerHeight);
  useEffect(()=>{
    const change=()=>resize(innerHeight);
    window.addEventListener('resize',change);
    return ()=>window.removeEventListener('resize',change);
  },[]);
  const [w,h]=small?[375,667]:[390,844];
  const scale=Math.min(1,Math.max(420,height-250)/h);
  return <div className="phone-review">
    <div style={{width:w*scale,height:h*scale,flexShrink:0}}>
      <iframe title={views[index].title} src={'/review?phone='+views[index].key}
        style={{width:w,height:h,transform:'scale('+scale+')',transformOrigin:'top left',borderRadius:28,boxShadow:'0 0 0 4px #486360'}}/>
    </div>
    <div className="flex flex-col gap-2">
      <small>Visning {index+1} / {views.length}</small>
      {views.map((v,i)=><button key={v.key} aria-pressed={index===i} onClick={()=>pick(i)}>{v.title}</button>)}
      <button className="mt-3 text-amber-200" onClick={()=>toggle(!small)}>{small?'Vis stor mobil':'Vis liten mobil'}</button>
    </div>
  </div>;
}
