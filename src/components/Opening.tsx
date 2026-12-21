import {useEffect,useRef,useState} from 'react';
import type {ClientMessage,ServerStateSnapshot} from '../../shared/types';
import {soundEngine} from '../audio/SoundEngine';
import {useLanguage} from '../language';
import {cast} from './Cast';
import './opening.css';

type Props={
  state:ServerStateSnapshot;
  send:(msg:ClientMessage)=>void;
  audioUnlocked:boolean;
  blocked:boolean;
  onPresenting:(active:boolean)=>void;
  connected:boolean;
};

function Contestant({name}:{name:string}){
  const slot=cast.findIndex(p=>p.name.toLowerCase()===name.toLowerCase());
  if(slot<0)return null;
  if(slot===2)return <span aria-hidden="true" className="stage-figure" style={{background:'url(/julie-stage.png) center / contain no-repeat'}}/>;
  return <span aria-hidden="true" className="stage-figure" style={{
    backgroundImage:slot<3?'url(/players-a.png)':'url(/players-b.png)',
    backgroundPosition:(slot%3)*50+'% center'
  }}/>;
}

export function Opening({state,send,audioUnlocked,blocked,connected,onPresenting}:Props){
  const {tr}=useLanguage();
  const players=state.players.filter(p=>p.connected);
  // Hold the same running order when a phone replaces a stand-in.
  const [order,setOrder]=useState<string[]>([]);
  const full=players.length===cast.length;
  const [started,setStarted]=useState(false);
  const [index,setIndex]=useState(-1);
  const [held,setHeld]=useState(false);
  const finished=index===cast.length;
  useEffect(()=>{
    onPresenting(started && !finished);
    return ()=>onPresenting(false);
  },[started,finished,onPresenting]);
  const lineup=order.map(name=>state.players.find(p=>p.name===name));
  const player=lineup[index];
  const waiting=state.config.soundEnabled && !audioUnlocked;
  const stopped=!started || blocked || held || !connected || !full || waiting || !order.length;
  const elapsed=useRef(0);
  const called=useRef(false);
  const stopVoice=useRef<(()=>void)|undefined>(undefined);

  useEffect(()=>{
    for(const person of cast) void soundEngine.preloadEntrance(person.name);
    for(const src of ['/theatre.png','/players-a.png','/players-b.png','/julie-stage.png']){
      const image=new Image();
      image.src=src;
    }
  },[]);
  useEffect(()=>{
    elapsed.current=0;
    called.current=false;
    return ()=>{stopVoice.current?.();stopVoice.current=undefined};
  },[index]);
  useEffect(()=>{
    if(state.players.length<cast.length){
      setStarted(false);
      if(order.length)setOrder([]);
      setIndex(-1);
      setHeld(false);
    }else if(full && state.players.some(p=>!order.includes(p.name))){
      setOrder(state.players.map(p=>p.name));
      setIndex(-1);
    }
  },[full,state.players,order]);
  useEffect(()=>{
    if(!started || finished || waiting)return;
    soundEngine.setPaused(held || (full && blocked) || !connected || (!full && index>=0));
    return ()=>soundEngine.setPaused(false);
  },[started,held,blocked,full,connected,finished,waiting,index]);
  useEffect(()=>{
    if(stopped || finished)return;
    const began=performance.now();
    const cue=window.setTimeout(()=>{
      if(called.current)return;
      called.current=true;
      if(index===-1)soundEngine.playCue('round_start');
      else if(player){
        const clip=cast.find(p=>p.name.toLowerCase()===player.name.toLowerCase());
        if(clip)stopVoice.current=soundEngine.announce(clip.name);
      }
    },Math.max(0,(index===-1?180:820)-elapsed.current));
    const end=window.setTimeout(()=>setIndex(i=>i+1),Math.max(0,(index===-1?2550:5200)-elapsed.current));
    return ()=>{
      elapsed.current+=performance.now()-began;
      clearTimeout(cue);clearTimeout(end);
    };
  },[index,player?.name,stopped,finished]);
  useEffect(()=>{
    if(!full || !finished)return;
    const cue=setTimeout(()=>soundEngine.playCue('leaderboard'),220);
    return ()=>clearTimeout(cue);
  },[full,finished]);
  useEffect(()=>{
    if(blocked || !connected)return;
    function key(e:KeyboardEvent){
      if(e.ctrlKey||e.metaKey||e.altKey||e.repeat)return;
      if(!started && full){
        if(e.code==='Space'||e.code==='ArrowRight'){e.preventDefault();setStarted(true)}
        return;
      }
      if(!full && order.length)return;
      if((!full || finished) && (e.code==='Space'||e.code==='ArrowRight')){
        e.preventDefault();send({type:'host_start_game'});return;
      }
      if(!full)return;
      if(e.code==='KeyR'){setHeld(false);setIndex(-1)}
      if(finished)return;
      if(e.code==='KeyP'){setHeld(v=>!v);e.preventDefault()}
      if(e.code==='Escape'){setHeld(false);setIndex(cast.length)}
      if(!waiting && (e.code==='Space'||e.code==='ArrowRight')){
        e.preventDefault();setHeld(false);setIndex(i=>Math.min(i+1,cast.length));
      }
    }
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  },[started,blocked,full,finished,waiting,connected,send,order.length]);

  const invitation=<div className="join-only">
    {state.hostPractice ? <h1 className="text-5xl font-display">{state.i18n['app.title']}</h1> : state.qrDataUrl ? <a href={state.isCloudHosted?state.joinUrl:'/play'} target="_blank" rel="noreferrer">
      <img src={state.qrDataUrl} alt={tr('Join QR Code')}/>
    </a>:<strong>{tr('Connecting phones…')}</strong>}
    <div className="seat-lights" aria-label={players.length+' / '+cast.length}>
      {cast.map((p,i)=><i key={p.name} data-lit={i<players.length}/>)}
    </div>
    {full && !started && <button className="premiere" disabled={!connected}
      onClick={()=>setStarted(true)}>{tr('Start introductions')}</button>}
  </div>;

  if(!started)return invitation;
  return <>{!full && invitation}<section hidden={!full} className="theatre" data-hold={stopped} data-open={index>=0}
    data-finale={finished} aria-live="polite">
    <div className="show-beams"><i/><i/></div>
    <div className="gold-dust" />
    {player && <div className="walk-on" key={player.id}>
      <div className="footlight"/>
      <div className="solo-star"><Contestant name={player.name}/></div>
      <h2>{player.name}</h2>
    </div>}
    {finished && <div className="company">
      <h1>{state.i18n['app.title']}</h1>
      <div className="company-row">
        {lineup.map((p,i)=>p && <figure key={p.id} style={{animationDelay:i*.105+'s'}}>
          <Contestant name={p.name}/><figcaption>{p.name}</figcaption>
        </figure>)}
      </div>
      <button className="premiere" onClick={()=>send({type:'host_start_game'})}>
        {state.config.rehearsal?tr('START REHEARSAL'):tr('START CHAMPIONSHIP')}
      </button>
    </div>}
    <div className="velvet left-wing"/><div className="velvet right-wing"/>
    {index===-1 && <div className="overture">
      {waiting?<button className="premiere" onClick={()=>soundEngine.unlock()}>{tr('Start the show')}</button>
        :<h1>{state.i18n['app.title']}</h1>}
    </div>}
    {held && <button className="premiere resume-opening" onClick={()=>setHeld(false)}>{tr('Resume')}</button>}
  </section></>;
}
