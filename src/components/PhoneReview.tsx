import {useEffect,useState} from 'react';
import type {ServerStateSnapshot} from '../../shared/types';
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
  return <Language.Provider value={state.i18n.locale??'nb-NO'}>
    <PlayerController state={state} connected={view!=='phone-offline'} nameTaken={view==='phone-taken'}
      identity={playerId?{playerId,token:'',isHost:false}:null} hostAuthError={null}
      send={ignore} joinAsPlayer={ignore}/>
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
