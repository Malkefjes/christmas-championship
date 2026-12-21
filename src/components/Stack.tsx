import {useEffect,useRef,useState,type CSSProperties} from 'react';
import {ArrowLeft,ArrowRight,ArrowDownToLine,Pause,Play} from 'lucide-react';
import type {ClientMessage, ServerStateSnapshot} from '../../shared/types';
import {COLS,ROWS,landing,gift,type Board,type StackGame,type Pose} from '../../shared/stack';
import {Portrait} from './Cast';
import './stack.css';

type Props={state:ServerStateSnapshot;send:(msg:ClientMessage)=>void;phone?:string;connected:boolean};
type Command='left'|'right'|number|'drop';
function Gift({colour}:{colour:number}){
  return <i className={'parcel hue-'+colour}><i/></i>
}
function Preview({game}:{game:StackGame}){
  const {size,colour}=gift(game,1);
  return <span className="light-preview">Neste <Gift colour={colour}/> {size}×{size}</span>
}

function Field({board:b,game:g,name,self,pose,online,elapsed,onTap}:{
  board:Board;game:StackGame;name:string;self:boolean;pose?:Pose & {locked:boolean};online:boolean;elapsed:number;onTap?:(x:number)=>void;
}){
  const placed=pose??b;
  const locked=placed.locked;
  const {size,colour}=gift(g);
  const x=placed.x,y=landing(b.grid,size,x);
  const rows=Array.from({length:size},(_,i)=>y+i).filter(row=>b.grid.every((c,j)=>j>=x&&j<x+size||c[row]>=0));
  const initial=useRef({wave:g.wave,delay:elapsed});
  if(initial.current.wave!==g.wave)initial.current={wave:g.wave,delay:elapsed};
  const pos=(x:number,y:number):CSSProperties=>({left:x*100/COLS+'%',bottom:y*100/ROWS+'%'});
  return <div className={'lights-player'+(self?' my-lights':'')+(b.out?' lights-out':'')}>
    <div className="lights-name"><Portrait name={name} size="1.9em"/>{name}</div>
    <div className="lights-board" onPointerDown={e=>{
      const rect=e.currentTarget.getBoundingClientRect();
      onTap?.(Math.round((e.clientX-rect.left)/rect.width*COLS-size/2));
    }}>
      <div className="danger-line"/>
      {b.grid.map((col,x)=>col.map((c,y)=>c>=0 && <div key={x+'-'+y+'-'+c} className="light-cell" style={pos(x,y)}>
        <Gift colour={c}/>
      </div>))}
      {!b.out && (g.stage==='moving'||g.stage==='ready') && <>
        {rows.map(row=><div className="full-shelf" key={row} style={pos(0,row)}/>)}
        <div key={g.wave} className="light-cell" style={{...pos(x,y),width:size*100/COLS+'%',height:size*100/ROWS+'%'}}>
          {!locked && <span className="landing-light"/>}
          <div className={locked?'light-fixed':'light-drop'} style={{
            '--travel': Math.min(0,y+size-ROWS)*100/size+'%',
            animationDuration:g.duration+'ms',animationDelay:-initial.current.delay+'ms',
            animationPlayState:g.frozenMs===undefined?'running':'paused',
            transform:g.stage==='ready'?'translateY(var(--travel))':undefined,
            animationName:g.stage==='ready'?'none':undefined
          } as CSSProperties}><Gift colour={colour}/></div>
        </div>
      </>}
      {g.stage==='settled' && b.lastGain>0 && !b.out && <div className="chain-glow">+{b.lastGain}</div>}
      {(!online||b.out) && <div className="lights-label">{b.out?'Ute':'Frakoblet'}</div>}
    </div>
    <div className="lights-score">{b.score.toLocaleString('nb-NO')} poeng</div>
  </div>
}

export function Stack({state,send,phone,connected}:Props){
  const g=state.stack!;
  const seat=phone??(state.hostPractice?g.boards[0].id:undefined);
  const me=g.boards.find(t=>t.id===seat);
  const alive=g.boards.filter(t=>!t.out);
  const winner=g.stage==='winner'?alive[0]:undefined;
  const paused=g.frozenMs!==undefined;
  const running=g.stage==='moving'||g.stage==='settled';
  const [optimistic,setOptimistic]=useState<(Pose & {wave:number;locked:boolean})>();
  const local=optimistic?.wave===g.wave ? optimistic:undefined;
  const latest=useRef(optimistic);
  useEffect(()=>{
    if(!connected || paused || !running){setOptimistic(undefined);latest.current=undefined}
  },[connected,paused,running]);
  const canMove=connected && g.stage==='moving' && !paused && me && !me.out && !me.locked && !local?.locked;
  const input=(cmd:Command)=>{
    if(!canMove)return;
    const prev=latest.current?.wave===g.wave?latest.current:me;
    if(prev.locked)return;
    const target=typeof cmd==='number'?cmd:prev.x+(cmd==='left'?-1:cmd==='right'?1:0);
    const x=Math.max(0,Math.min(COLS-gift(g).size,target));
    const next={wave:g.wave,x,locked:cmd==='drop'};
    latest.current=next;setOptimistic(next);
    send({type:'stack_move',wave:g.wave,x,lock:next.locked});
  };
  const host=(action:Extract<ClientMessage,{type:'stack_host'}>['action'])=>send({type:'stack_host',action,wave:g.wave});
  const exit=()=>{if(!running||window.confirm('Avslutte Gavekaos?'))host('close')};
  useEffect(()=>{
    function key(e:KeyboardEvent){
      const cmd=({ArrowLeft:'left',ArrowRight:'right',ArrowDown:'drop',Space:'drop'} as Record<string,Command>)[e.code];
      if(cmd)e.preventDefault();
      if(e.repeat && cmd!=='left' && cmd!=='right')return;
      if(!phone && e.code==='Escape')exit();
      else if(!phone && e.code==='KeyP')host('pause');
      else if(!phone && e.code==='Space' && !running)host(winner?'close':'next');
      else if(cmd)input(cmd);
    }
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  });
  const player=(t:Board)=>t.id.startsWith('bot-')?{name:t.id.slice(4),connected:true}:state.players.find(p=>p.id===t.id);
  const watching=!!phone&&(!me||me.out);
  const boards=phone&&me?[me]:g.boards.filter(t=>!t.out || (g.stage==='settled' && t.eliminatedAt===g.level));
  const controls=[['left','Venstre',ArrowLeft],['right','Høyre',ArrowRight],['drop','Slipp',ArrowDownToLine]] as const;
  const elapsed=g.frozenMs??Math.max(0,state.serverNow-g.startedAt);
  const gauge=useRef({wave:g.wave,elapsed});
  if(gauge.current.wave!==g.wave)gauge.current={wave:g.wave,elapsed};
  return <div className={'light-stage '+(phone?'light-phone':'light-tv')}>
    <div className="lights-header">
      <h1>{!connected?'Kobler til …':paused?'Pause':g.suddenDeath?'Omspill':phone&&running?'Trekk '+g.level:'Gavekaos'}</h1>
      {!winner && <Preview game={g}/>}
      {!phone && running && <strong>{alive.length} igjen</strong>}
    </div>
    <div className="light-meter">{g.stage==='moving'&&<div key={g.wave} style={{animationDuration:g.duration+'ms',
      animationDelay:-gauge.current.elapsed+'ms',animationPlayState:paused?'paused':'running'}}/>}</div>
    {winner ? <div className="lights-win">
      <Portrait name={player(winner)?.name??''} size="min(38vh,66vw)"/>
      <h1>{player(winner)?.name}</h1>Vinner av Gavekaos
      <strong>{winner.cleared} rader · {winner.score} poeng</strong>
    </div> : watching ? <div className="lights-win">
      {me && <Portrait name={player(me)?.name??''} size="36vw"/>}
      {me?'Du er ute':'Tilskuer'} · {alive.length} igjen
      <strong>Følg finalen på TV-en</strong>
    </div> : <div className="lights-line" style={{'--players':boards.length} as CSSProperties}>
      {boards.map(t=><Field key={t.id} board={t} game={g} name={player(t)?.name??''}
        elapsed={elapsed} onTap={t.id===seat?input:undefined} self={t.id===seat} online={!!player(t)?.connected} pose={t.id===seat?local:undefined}/>)}
    </div>}
    {phone ? <div className="light-actions">
      {!winner && !watching && (g.stage==='ready'?<strong>Flytt pakken og slipp den. Hele rader forsvinner.</strong>:
        controls.map(([cmd,label,Icon])=><button key={cmd} disabled={!canMove} onPointerDown={e=>{e.preventDefault();input(cmd)}} onClick={e=>{if(!e.detail)input(cmd)}}>
          <Icon/>{label}</button>))}
    </div> : <div className="light-actions">
      <button onClick={exit}>Tilbake</button>
      {g.stage==='ready' && <strong>Fyll en rad for å fjerne den. Unngå toppen. Siste spiller igjen vinner.</strong>}
      {running && state.hostPractice && <strong>← → Flytt　 ↓ Slipp</strong>}
      {running && <button onClick={()=>host('pause')}>{paused?<Play/>:<Pause/>}{paused?'Fortsett':'Pause'}</button>}
      {winner && <button onClick={()=>host('restart')}>Spill igjen</button>}
      {!running && <button className="light-start" onClick={()=>host(winner?'close':'next')}>{winner?'Tilbake til showet':'Start'} · Mellomrom</button>}
    </div>}
  </div>
}
