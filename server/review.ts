import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import type {Express} from 'express';
import type {LoadedContent} from './contentLoader.js';
import {archives,roadTrip} from './family.js';
import {phoneViews} from './phoneReview.js';
import {pricePairs} from '../shared/familyShow.js';
import type {ReviewItem,Mark} from '../shared/review.js';

export function reviewItems(content:LoadedContent) {
  const rows:ReviewItem[]=[];
  const pack=content.defaultPack;
  const sources=fs.readFileSync('content/packs/SOURCES.md','utf8');
  const links=[...sources.matchAll(/\[([^\]]+)\]\((https:\/\/[^)]+)\)/g)];
  const photo=(key:string)=>'private-family/'+key[0].toUpperCase()+key.slice(1)+'.jpg';
  // Preserve original review keys across reordering and cuts. Only the preview uses the live position.
  const originalPrices=['number-1','number-5','number-7','number-9','','number-3','number-11','number-8','','number-10','number-4','number-12','number-2'];
  function add(item:Omit<ReviewItem,'version'|'missing'>, data:unknown,files:string[]=[]){
    const slot=item.id==='finish'?originalPrices.length-1:originalPrices.indexOf(item.id);
    const identity=slot<0?item:{...item,group:item.id==='finish'?item.group:slot<6?'Prisene 1–6':'Prisene 7–13',preview:{...item.preview,index:slot}};
    const hash=createHash('sha256').update(JSON.stringify([identity,data]));
    const missing:string[]=[];
    for(const file of files){
      try{
        // Windows and Mac checkouts can use different line endings.
        hash.update(/\.(tsx?|css)$/.test(file)?fs.readFileSync(file,'utf8').replaceAll('\r\n','\n'):fs.readFileSync(file));
      }
      catch{missing.push(path.basename(file)); hash.update('missing:'+file)}
    }
    rows.push({...item,missing,version:hash.digest('hex')});
  }
  // A presentation change warrants checking the scene, not every approved question.
  const sceneFiles:Record<string,string[]>={
    opening:['src/components/Opening.tsx','src/components/opening.css','src/audio/SoundEngine.ts'],
    standing:['src/components/Ceremony.tsx','src/components/ceremony.css'],
    solo:['src/components/Ceremony.tsx','src/components/ceremony.css'],
    finish:['src/components/Ceremony.tsx','src/components/ceremony.css'],
    handset:['src/components/PlayerController.tsx','src/components/GeoPinController.tsx','shared/scoring.ts'],
    bids:['src/components/PriceScaleReveal.tsx','src/components/DiscussionClock.tsx','shared/scoring.ts'],
    resume:['server/recovery.ts','src/hooks/useGameSocket.ts']
  };
  const scene=(id:string,group:string,title:string,task:string,preview?:ReviewItem['preview'],files:string[]=[],data?:unknown)=>
    add({id,group,title,task,preview},data,[...files,...(sceneFiles[id]??[])]);

  const start='Åpningen';
  scene('opening',start,'Fra sceneteppet til første låt','Start presentasjonen. Se alle seks og sjekk at bjella og første låt kommer på riktig tidspunkt.',{},
    ['public/theatre.png','public/players-a.png','public/players-b.png','public/julie-stage.png','private-family/Entrances.json']);
  pack.song_blitz.forEach((q,index)=>add({id:q.id,group:'Julelåter',title:q.songTitle,
    task:q.prompt,options:q.options,answer:q.options[q.correctIndex],preview:{round:q.type,index}},q,['content/cache/audio_'+q.id+'.bin']));
  scene('standing','Julelåter','Stillingen etter låtene','Spill siste låt. Vis fasiten og gå videre. Sjekk stillingen og overgangen til kartet.',{round:'song_blitz',index:pack.song_blitz.length-1});
  pack.geoguessr.forEach((q,index)=>add({id:q.id,group:'Hvor i verden?',title:q.title,task:'Er stedet lett å kjenne igjen fra sofaen? Vis fasiten og sjekk plasseringen av kartnålen.',
    answer:q.country+' · '+q.lat+', '+q.lng,preview:{round:q.type,index}},q,['content/photos/'+q.media?.localFile]));
  [...roadTrip,...archives].forEach((raw,index)=>{
    const q={...raw,...content.familyText[raw.id]};
    add({id:q.id,group:q.rapid?'Hvor er Brian?':'Familiearkivet',title:q.prompt,
      task:q.id==='family-safari'?'Er det tydelig hvilket kontinent vi er på? Sjekk også overgangen til familiearkivet.':q.rapid?'Se etter én tydelig ledetråd. Rekker du å svare?':'Se bildet én gang. Er detaljen synlig, og er bare ett svar riktig?',
      options:q.options,answer:q.options[q.correctIndex],preview:{round:q.type,index}},q,[photo(q.id.slice(7)),...(q.id==='family-safari'?[photo('homecoming')]:[])]);
  });
  scene('solo','Familiearkivet','Fra siste bilde til lagkampen','Fullfør siste bilde. Sjekk pallen, applausen, poenglisten og lagene. Velg «Gå til lagkampen» og sjekk at poengene starter på null.',{round:'memory',index:roadTrip.length+archives.length-1},['public/solo-ovation.mp3'],pricePairs);
  scene('team-intro','Lagkampen','Lagene og juryen','Se at lagene stemmer og at musikken fortsetter. Øv på å forklare like og ulike bud med én setning.',{round:'guess_price',index:0,intro:true},['public/cast/jury.png'],pricePairs);
  const refs=['IKEA BLÅVINGAD','Teknisk Ukeblad','Vinmonopolet','Tesla Model','MATCH','','Emergency passport','The Thief','Bjerke','Dyson Airwrap','Strandgaten','VG on Haaland'];
  pack.guess_price.forEach((q,index)=>{
    const num=Number(q.id.split('-')[1]);
    const art=num===8?'oslo-suite':num===9?'daytona':num<=4?'shop':'market';
    add({id:q.id,group:index<6?'Prisene 1–6':'Prisene 7–'+pack.guess_price.length,title:q.title,
      task:q.locationOrBrand+' · '+q.description,answer:q.actualPrice.toLocaleString('nb-NO')+' kr',
      source:links.find(m=>m[1].startsWith(refs[num-1]))?.[2],preview:{round:q.type,index}},q,['public/cast/'+art+'.png']);
  });
  scene('finish','Avslutningen','Lagpallen og julehilsenen','La alle låse siste bud. Vis budene, fasiten og pallen. Sjekk lagene og applausen. Åpne julehilsenen og gå videre til Bestefar.',{round:'guess_price',index:pack.guess_price.length-1},['public/solo-ovation.mp3',photo('christmas'),photo('bestefar')],pricePairs);
  const views=phoneViews(content);
  function mobile(id:string,title:string,keys:string,files:string[]=[]){
    const phones=keys.split(' ').map(k=>({key:'phone-'+k,title:views.get('phone-'+k)!.title}));
    add({id:'phone-'+id,group:'Mobilvisninger',title,phones,
      task:'Se gjennom alle visningene før du godkjenner. Du kan prøve knappene uten å sende svar.'},
      phones.map(p=>views.get(p.key)!.state.currentQuestion),['src/components/PlayerController.tsx','src/language.ts','src/index.css',...files]);
  }
  mobile('join','Spillervalg og lobby','join taken lobby');
  mobile('songs','Julelåter','intro listen loading song locked timeout');
  mobile('scores','Poeng og stilling','right wrong miss standing');
  mobile('map','Hvor i verden?','map-intro map close distance medium far no-pin',['src/components/GeoPinController.tsx','src/components/EstimateResult.tsx']);
  mobile('photos','Brian og familiearkivet','brian-intro brian archive-intro study memory recall');
  mobile('solo','Solopall og lagbytte','solo place team');
  mobile('prices','Bud og samarbeid','price partner together proposal extra waiting other pair',['src/components/DiscussionClock.tsx','src/components/TeamBid.tsx','shared/bidding.ts']);
  mobile('end','Lagpoeng og lagpall','suspense same split win team-place',['src/components/EstimateResult.tsx']);
  mobile('pause','Pause og nettbrudd','pause offline');
  const field='Med ekte mobiler';
  scene('join',field,'QR og spillerplass','Bruk den vanlige lobbyen. Skann med mobildata. Velg Julie. Sjekk at en annen mobil ikke kan velge Julie. Fyll resten med motspillere.');
  scene('handset',field,'Låt, kart og bilde på mobil','Hopp med Q til én av hver. Sjekk svaralternativene på mobilen, tiden, kartzoom og poengforklaringen. Sjekk at fasiten venter på deg.');
  scene('bids',field,'To på samme lag','Velg '+pricePairs[0].join(' og ')+' på hver sin mobil. Test privat melding, likt bud og delt bud. Sjekk poeng og at dere kan prate ferdig etter to minutter.',undefined,[],pricePairs);
  scene('resume',field,'En mobil sovner','La en mobil miste forbindelsen før den svarer. Sjekk pause og at den kommer tilbake på riktig plass. Prøv også etter at svaret er låst.');
  scene('mac','På tur','Mac før avreise','Start spillet på Mac uten hjelp fra hjemme-PC-en. Sjekk 12 bilder, musikk, kart og en ekte mobil på 5G. Start på nytt og prøv gjenoppretting.');
  scene('hotel','På tur','Generalprøve på hotellet','Test HDMI, lyd, lesbarhet fra sofaen, QR på mobilnett og reservenett. Spill én låt, ett kart, ett bilde og ett bud. Fjern testspillere og gå tilbake til tom lobby.');
  return rows;
}

export function installReview(app:Express,content:LoadedContent,file=path.resolve('private-family','Review.json')){
  // This API is mounted only on the loopback TV listener behind its local request guard.
  let manifest:ReviewItem[]|undefined;
  app.get('/api/tv-review/phone/:key',(req,res)=>{
    const view=phoneViews(content).get(req.params.key);
    if(!view)return res.sendStatus(404);
    res.set('Cache-Control','no-store').json(view);
  });
  const items=()=>manifest??=reviewItems(content);
  const read=():Record<string,Mark>=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{};
  app.get('/api/tv-review',(_req,res)=>{
    const marks=read();
    manifest=reviewItems(content);
    res.json(items().map(item=>({...item,mark:marks[item.id]})));
  });
  app.post('/api/tv-review',(req,res)=>{
    const {id,version,status,note,previous}=req.body??{};
    const item=items().find(row=>row.id===id);
    if(!item || !['approved','open','fix'].includes(status) || typeof note!=='string'||note.length>2000)return res.sendStatus(400);
    const marks=read();
    if(version!==item.version || marks[id]?.updated!==previous)return res.sendStatus(409);
    if(status==='approved' && item.missing.length)return res.sendStatus(422);
    marks[id]={status,note,version,updated:new Date().toISOString()};
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file+'.tmp',JSON.stringify(marks,null,2));
    fs.renameSync(file+'.tmp',file);
    res.json(marks[id]);
  });
}
