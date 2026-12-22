import type {LoadedContent} from './contentLoader.js';
import {GameEngine} from './gameEngine.js';
import {cast} from '../shared/familyShow.js';
import {roadTrip,archives} from './family.js';

// One disposable match. Only public player snapshots leave this function.
export function phoneViews(content:LoadedContent){
  const g=new GameEngine(content,'/play/demo','',true,'',()=>{});
  const views=new Map<string,{title:string;playerId?:string;state:ReturnType<GameEngine['getSnapshot']>}>();
  function capture(key:string,title:string,playerId?:string){
    const state=structuredClone(g.getSnapshot(playerId));
    if(state.timerEndsAt){
      state.pausedRemainingMs=Math.ceil(state.timerDurationMs*0.7);
      state.timerEndsAt=null;
    }
    views.set('phone-'+key,{title,playerId,state});
    return state;
  }
  try{
    g.updateConfig({enabledRounds:['song_blitz','geoguessr','memory','guess_price'],roadTrip:true,familyArchives:true});
    const seats=cast.map(person=>{
      const p=g.joinPlayer(person.name,person.name,person.color).player;
      if(person.name==='Svenni'){
        capture('join','Velg spiller · én opptatt');
        capture('taken','To valgte samme navn');
      }
      return p;
    });
    const id=(name:string)=>seats.find(p=>p.name===name)!.id;
    const j=id('Julie'), s=id('Svenni'), m=id('Malin');
    const shot=(key:string,title:string,who=j)=>capture(key,title,who);
    const ready=()=>seats.forEach(p=>g.phoneReady(p.id,g.stepId,'question_ready'));
    const answer=(who:string,payload:object)=>g.submitAnswer(who,{questionId:g.getSnapshot().currentQuestion!.id,...payload});
    const pack=content.defaultPack;
    shot('lobby','Venter på verten');
    g.preview('song_blitz',pack.song_blitz.length-1,true);
    shot('intro','Julelåter · introduksjon');
    g.hostNext();ready();
    shot('listen','Lytt til låten');
    g.hostSkipTimer();shot('loading','Venter på de andre mobilene');ready();
    shot('song','Hvem synger?');
    g.togglePause();shot('pause','Spillet er satt på pause');g.togglePause();ready();
    shot('offline','Mistet forbindelsen');
    const correct=pack.song_blitz.at(-1)!.correctIndex;
    answer(j,{optionIndex:correct});answer(s,{optionIndex:(correct+1)%4});
    shot('locked','Svar låst');
    const expired=shot('timeout','Tiden er ute',m);
    expired.answersClosed=true;
    expired.pausedRemainingMs=null;
    g.hostSkipTimer();
    shot('right','Riktig svar og tidsbonus');shot('wrong','Feil svar',s);shot('miss','Ikke svart',m);
    g.hostNext();shot('standing','Stillingen');
    g.preview('geoguessr',0,true);shot('map-intro','Hvor i verden? · introduksjon');
    g.hostNext();ready();shot('map','Plasser nålen');
    const {lat,lng}=pack.geoguessr[0];
    answer(j,{lat:lat+0.003,lng});answer(s,{lat:lat+2,lng});
    answer(m,{lat:lat+8,lng});answer(id('Brian'),{lat:lat-38,lng});
    answer(id('Jessica'),{lat:lat+0.1,lng});
    g.hostSkipTimer();shot('close','Fulltreffer på kartet');shot('distance','Avstand og poeng',s);
    shot('medium','Et stykke unna',m);shot('far','Langt unna',id('Brian'));shot('no-pin','Ingen markør',id('Silje'));
    g.preview('memory',0,true);shot('brian-intro','Hvor er Brian? · introduksjon');
    g.hostNext();ready();shot('brian','Hvor er Brian? · svar');
    g.preview('memory',roadTrip.length,true);shot('archive-intro','Familiearkivet · introduksjon');
    g.hostNext();ready();shot('study','Se på bildet');
    g.hostSkipTimer();ready();shot('memory','Husker du bildet?');
    answer(j,{optionIndex:archives[0].correctIndex});g.hostSkipTimer();shot('recall','Fasit på bildet');
    g.preview('memory',roadTrip.length+archives.length-1);
    ready();g.hostSkipTimer();ready();answer(j,{optionIndex:archives.at(-1)!.correctIndex});
    g.hostSkipTimer();g.hostNext();shot('solo','Individuell seier');shot('place','Individuell plassering',s);
    g.hostNext();shot('team','Lag og nullstilling');
    g.hostNext();ready();shot('price','Skriv inn pris');
    const price=pack.guess_price[0].actualPrice;
    answer(s,{draft:String(price)});shot('partner','Separate bud');
    shot('extra','Ekstra tid').discussionMs=0;
    answer(j,{mode:'together',revision:0});shot('together','Foreslå felles bud');
    answer(s,{proposal:price,revision:1});answer(s,{signal:'agree',revision:2});shot('proposal','Felles forslag og svar');
    answer(j,{price,revision:2});shot('waiting','Eget bud låst');
    shot('other','Lagkameratens bud låst',s);
    answer(s,{price,revision:2});shot('pair','Begge bud låst');
    answer(m,{price:price+20});answer(id('Silje'),{price:price+50});
    g.hostSkipTimer();shot('suspense','Venter på prisen');g.hostNext();
    shot('same','Poeng for like bud');shot('split','Poeng for ulike bud',id('Silje'));
    g.preview('guess_price',pack.guess_price.length-1);ready();
    for(const who of [s,j])answer(who,{price:pack.guess_price.at(-1)!.actualPrice});
    g.hostSkipTimer();g.hostNext();g.hostNext();
    shot('win','Lagseier');shot('team-place','Lagplassering',m);
    return views;
  }finally{g.restartToLobby()}
}
