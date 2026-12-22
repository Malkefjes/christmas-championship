import {useEffect,useState} from 'react';
import {Check,Flag,Play,ChevronRight,ArrowLeft,RotateCcw} from 'lucide-react';
import type {ReviewRow,Decision,Mark} from '../../shared/review';
import type {ClientMessage,ServerStateSnapshot} from '../../shared/types';
import {TvStage} from './TvStage';
import {soundEngine} from '../audio/SoundEngine';
import {cast,pricePairs} from '../../shared/familyShow';
import './review.css';
import {PhoneReview} from './PhoneReview';

// Render the real TV scenes with fixture scores, without sending any scores to the game.
function podiumSnapshot(state:ServerStateSnapshot,team:boolean):ServerStateSnapshot{
  const soloScores=[1724,1812,1937,1866,1661,1785];
  const priceTeams=team?pricePairs.map((pair,i)=>({
    name:pair.join(' & '),points:[872,954,746][i],locked:true,
    ids:pair.map(name=>state.players.find(p=>p.name===name)!.id)
  })):[];
  const players=state.players.map(p=>({...p,score:team
    ?priceTeams.find(t=>t.ids.includes(p.id))!.points
    :soloScores[cast.findIndex(c=>c.name===p.name)]})).sort((a,b)=>b.score-a.score);
  const scores=[...new Set(players.map(p=>p.score))];
  for(const p of players)p.previousRank=p.rank=scores.indexOf(p.score)+1;
  return {...state,phase:'podium',players,priceTeams,paused:false,standingsHidden:false,
    currentQuestion:null,revealData:null,currentRoundType:team?'guess_price':'memory',
    roundIndex:team?1:0,config:{...state.config,enabledRounds:['memory','guess_price']}};
}

const status=(r:ReviewRow)=>!r.mark?'open':r.mark.version!==r.version?'changed':r.mark.status;
const labels={open:'Ikke vurdert',approved:'Godkjent',fix:'Må justeres',changed:'Endret siden sist'};
const headers={'X-TV-Local':'1','Content-Type':'application/json'};
type Props={state:ServerStateSnapshot;send:(m:ClientMessage)=>void;connected:boolean};

export default function ReviewDesk(props:Props){
  const [rows,setRows]=useState<ReviewRow[]>([]);
  const [selected,select]=useState(location.hash.slice(1));
  const [filter,setFilter]=useState<'open'|'all'|'fix'>('open');
  const [drafts,setDrafts]=useState<Record<string,string>>({});
  const [finishedGroup,setFinishedGroup]=useState('');
  const [playing,play]=useState(false);
  const [podium,setPodium]=useState<'solo'|'team'|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [audio,setAudio]=useState(false);
  useEffect(()=>{
    const ctrl=new AbortController();
    fetch('/api/tv-review',{headers,signal:ctrl.signal,cache:'no-store'}).then(async res=>{
      if(!res.ok)throw Error();
      const list:ReviewRow[]=await res.json();
      setRows(list);
      const requested=list.find(r=>r.id===location.hash.slice(1));
      if(requested && status(requested)==='approved')setFilter('all');
      select((requested??list.find(r=>status(r)==='changed'||status(r)==='open')??list.find(r=>status(r)==='fix'))?.id??'');
    }).catch(()=>{if(!ctrl.signal.aborted)setError('Kunne ikke lese gjennomgangen. Start hotellspillet på vertsmaskinen og prøv igjen.')});
    return ()=>ctrl.abort();
  },[]);
  useEffect(()=>{
    if(!Object.keys(drafts).length)return;
    function warn(e:BeforeUnloadEvent){e.preventDefault();e.returnValue=true}
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[drafts]);
  const row=rows.find(r=>r.id===selected);
  function pick(id:string){
    setFinishedGroup('');
    select(id);
    history.replaceState(null,'',location.pathname+(id?'#'+id:''));
  }
  const done=rows.filter(r=>status(r)==='approved').length;
  const fixes=rows.filter(r=>status(r)==='fix').length;
  const visible=(r:ReviewRow,f=filter)=>f==='all'||(f==='fix'?status(r)==='fix':status(r)!=='approved');
  const groups=Array.from(new Set(rows.map(r=>r.group)));
  const navigate=(f:typeof filter)=>{
    setFilter(f);
    pick(rows.find(r=>visible(r,f))?.id??'');
  };
  function next(list:ReviewRow[],current:ReviewRow){
    const i=list.indexOf(current);
    const rest=[...list.slice(i+1),...list.slice(0,i)];
    const candidate=rest.find(r=>visible(r) && (filter==='fix'||status(r)==='open'||status(r)==='changed'));
    pick(candidate?.id??'');
  }
  async function save(r:ReviewRow,decision:Decision){
    setBusy(true);setError('');
    try{
      const res=await fetch('/api/tv-review',{method:'POST',headers,body:JSON.stringify({
        id:r.id,version:r.version,previous:r.mark?.updated,status:decision,note:drafts[r.id]??r.mark?.note??''
      })});
      if(!res.ok)throw Error(res.status===409?'Gjennomgangen er endret i en annen fane. Kopier notatet og last siden på nytt.':'Kunne ikke lagre. Prøv igjen.');
      const mark:Mark=await res.json();
      setRows(rows.map(item=>item===r?{...item,mark}:item));
      setDrafts(old=>{const copy={...old};delete copy[r.id];return copy});
      if(decision==='open'){setFilter('open');pick(r.id)}
      else {
        next(rows,r);
        if(decision==='approved' && status(r)!=='approved' && rows.every(item=>item===r||item.group!==r.group||status(item)==='approved'))
          setFinishedGroup(r.group);
      }
    }catch(e){setError(e instanceof Error?e.message:'Kunne ikke lagre.')}
    finally{setBusy(false)}
  }
  function preview(r:ReviewRow){
    if(!r.preview || !props.connected)return;
    setFinishedGroup('');
    setAudio(soundEngine.unlock());
    props.send({type:'host_restart_game'});
    props.send({type:'host_update_config',patch:{roadTrip:true,familyArchives:true}});
    const {round,index=0,intro}=r.preview;
    if(round)props.send({type:'tv_preview',round,index,intro});
    play(true);
  }
  function back(){play(false);setPodium(null);props.send({type:'host_restart_game'})}
  useEffect(()=>{
    if(!playing)return;
    function key(e:KeyboardEvent){if(e.code==='KeyG'&&!e.repeat&&!e.ctrlKey&&!e.metaKey)back()}
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  },[playing,props.send]);
  useEffect(()=>{
    if(!playing)document.querySelector('.review [aria-current=true]')?.scrollIntoView({block:'nearest'});
  },[selected,playing]);
  if(playing)return <>
    {podium ? <TvStage key={podium} connected={props.connected} initialAudio={audio}
      state={podiumSnapshot(props.state,podium==='team')}
      podiumAction={podium==='solo'?'Vis lagpallen':'Tilbake til gjennomgang'}
      send={m=>{if(m.type==='host_next' && podium==='solo')setPodium('team');else if(m.type==='host_restart_game'||m.type==='host_next')back()}}/>
      : <TvStage {...props} initialAudio={audio}/>}
    <button className="review-back" onClick={back}><ArrowLeft size={16}/> Gjennomgang · G</button>
  </>;
  const groupRows=rows.filter(r=>r.group===row?.group);
  return <div className="review">
    <header><div><small>Julemesterskapet</small><h1>Gjennomgang</h1></div>
      <div className="review-progress"><b>{done} av {rows.length} godkjent</b><progress max={rows.length||1} value={done}/></div>
      <a href="/" target="_blank" rel="noopener">Åpne TV ↗</a>
    </header>
    {error && <p role="alert">{error}</p>}
    <main>
      <aside>
        <nav>{(['open','fix','all'] as const).map((f,i)=><button key={f} aria-pressed={filter===f} disabled={busy} onClick={()=>navigate(f)}>
          {['Gjenstår','Må justeres','Alle'][i]} {[rows.length-done,fixes,rows.length][i]}</button>)}</nav>
        {groups.map(g=>{
          const all=rows.filter(r=>r.group===g);
          const items=all.filter(r=>visible(r));
          if(!items.length)return null;
          return <details key={g} open={g===row?.group || filter==='fix'}>
            <summary>{g}<span>{all.filter(r=>status(r)==='approved').length} / {all.length}</span></summary>
            {items.map(r=><button key={r.id} disabled={busy} aria-current={r===row} data-status={status(r)} onClick={()=>pick(r.id)}>
              <span>{status(r)==='approved'?<Check size={15}/>:status(r)==='fix'?<Flag size={15}/>:status(r)==='changed'?'!':all.indexOf(r)+1}</span>
              {r.title}{drafts[r.id]!==undefined?' *':''}</button>)}
          </details>
        })}
      </aside>
      <section>
        {finishedGroup && <div role="status" className="mb-4 rounded-lg bg-emerald-400/10 px-4 py-2 text-emerald-200">{finishedGroup} er godkjent. Du kan stoppe her.</div>}
        {row ? <>
          <div className="review-meta"><small>{row.group} · {groupRows.indexOf(row)+1} / {groupRows.length}</small><span data-status={status(row)}>{labels[status(row)]}</span></div>
          <h2>{row.title}</h2>
          <p>{row.task}</p>
          {row.options && <ol>{row.options.map((option,i)=><li key={i} data-right={option===row.answer}>{option}{option===row.answer && <Check size={18}/>}</li>)}</ol>}
          {!row.options && row.answer && <div className="review-answer">{row.answer} {row.source && <a href={row.source} target="_blank" rel="noreferrer">Kilde ↗</a>}</div>}
          {row.missing.length>0 && <p role="alert">Mangler {row.missing.join(', ')}. Last inn filene og start på nytt.</p>}
          {row.phones ? <PhoneReview key={'views-'+row.id} views={row.phones}/> : row.preview ? <button className="review-play" disabled={busy||!props.connected||!!row.missing.length} onClick={()=>preview(row)}><Play size={17}/>Prøvespill</button>
          : <a className="review-play" href="/" target="_blank" rel="noopener">Åpne TV for mobiltest ↗</a>}
          {(row.id==='solo'||row.id==='finish') && <button className="review-play ml-2"
            disabled={busy||!props.connected||!cast.every(c=>props.state.players.some(p=>p.name===c.name))}
            onClick={()=>{setAudio(soundEngine.unlock());setPodium('solo');play(true)}}>Vis begge pallene</button>}
          {!row.phones && <p className="review-hint">{row.preview?'Egen øving med seks spillere. Trykk G for å komme tilbake.':'Bruk den vanlige QR-koden. Gå tilbake til denne fanen etter testen.'}</p>}
          <label htmlFor="review-note">Notat {drafts[row.id]!==undefined && '· ikke lagret'}</label>
          <textarea disabled={busy} key={row.id} id="review-note" rows={2} maxLength={2000} placeholder="Hva vil du endre?" value={drafts[row.id]??row.mark?.note??''} onChange={e=>setDrafts({...drafts,[row.id]:e.target.value})}/>
          <footer>
            <button disabled={busy||!!row.missing.length} onClick={()=>save(row,'approved')}><Check size={18}/>Godkjenn</button>
            <button disabled={busy} onClick={()=>save(row,'fix')}><Flag size={16}/>Må justeres</button>
            {status(row)!=='open' || drafts[row.id]!==undefined ?
              <button disabled={busy} onClick={()=>save(row,'open')}><RotateCcw size={15}/>Lagre som åpen</button>
              : <button disabled={busy} onClick={()=>next(rows,row)}>Hopp over<ChevronRight size={16}/></button>}
          </footer>
        </> : rows.length>0 && <>
          <small>{done} av {rows.length} godkjent</small>
          <h2>{done===rows.length?'Klar for jul!':fixes?'Ta en pause.':'Ingen flere her.'}</h2>
          <p>{fixes?fixes+' punkter er merket for justering. Resten kan vente til neste økt.':'Du kan alltid finne igjen godkjente punkter under Alle.'}</p>
          <button className="review-play" onClick={()=>navigate(fixes?'fix':done===rows.length?'all':'open')}>{fixes?'Se justeringer':done===rows.length?'Se alle':'Fortsett'}</button>
        </>}
      </section>
    </main>
  </div>;
}
