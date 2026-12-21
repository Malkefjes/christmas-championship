import type { RoundType, SoundCueType } from '../../shared/types';

const hz = (midi:number) => 440 * 2 ** ((midi - 69) / 12);

// Lanterns on the water. Six eighth notes per bar, bass followed by the upper voicing.
const harmony = [
  [38,57,62,66,73], [37,57,61,64,69], [35,54,59,62,69], [33,55,61,64,71],
  [31,55,59,62,69], [42,57,62,66,69], [40,55,59,64,67], [33,55,61,64,69],
  [38,54,57,62,64], [42,57,61,66,69], [43,55,59,62,66], [40,55,59,62,64],
  [35,54,59,62,69], [31,55,59,62,69], [33,55,61,64,71], [38,54,57,62,69],
];
const theme = [
  [78,0,76,74,0,69],[73,0,76,81,0,0],[78,0,74,71,0,73],[76,0,0,0,0,69],
  [71,0,74,79,0,78],[76,0,74,69,0,0],[67,71,74,76,0,74],[73,0,0,69,0,0],
  [74,0,76,78,0,81],[85,0,81,78,0,76],[79,0,78,74,0,71],[76,0,0,0,0,0],
  [78,0,76,74,0,69],[71,0,74,79,0,78],[76,0,73,69,0,73],[74,0,0,0,0,0],
];
const tension = [[35,54,59,62,66],[31,55,59,62,66],[40,55,59,62,64],[42,54,58,61,64]];
type Voice='keys'|'chime'|'bow'|'bass'|'sleigh';
const partials:Record<Voice,number[][]>={
  keys:[[1,1,1],[2,.32,.58],[3.01,.13,.35],[4.008,.06,.17]],
  chime:[[1,1,1],[2.004,.25,.67],[3.994,.15,.5],[5.43,.11,.24]],
  bow:[[.998,.45,1],[1.002,.45,1],[2,.17,1],[3,.07,1]],
  bass:[[1,1,1],[2,.37,.7],[3,.14,.43]],
  sleigh:[[1,.48,.6],[1.245,.54,.84],[1.846,.44,.9],[2.08,.25,1],[2.47,.33,.54]],
};

// All presets use the original recordings at their natural speed. The level
// trim comes after compression so its automatic gain can't undo the blend.
export const mixes={
  original:{body:3.2,mid:-2.6,shelf:-3.5,cut:0,trim:1,ring:1,room:1.56,delay:.036},
  warm:{body:2,mid:-3.5,shelf:-5,cut:9000,trim:.66,ring:.60,room:.78,delay:.026},
  velvet:{body:1.4,mid:-4.6,shelf:-7,cut:6800,trim:.52,ring:.39,room:1.04,delay:.018},
  hall:{body:.6,mid:-3,shelf:-5.5,cut:7400,trim:.42,ring:.46,room:1.72,delay:.054},
};
export type Mix=keyof typeof mixes;
const mixKey='christmas.announcer.v1';
function preferredMix():Mix{
  try{
    const key=localStorage.getItem(mixKey);
    if(key && Object.hasOwn(mixes,key))return key as Mix;
  }catch{ /* Private browsing can disable storage. */ }
  return 'velvet';
}

class SoundEngine {
  mix:Mix=preferredMix();
  selectMix(mix:Mix){
    this.mix=mix;
    try{localStorage.setItem(mixKey,mix)}catch{ /* Keep the selection in this tab. */ }
  }
  private ctx?:AudioContext;
  private master?:GainNode;
  private room?:ConvolverNode;
  private enabled=true;
  private paused=false;
  private wantsLobby=false;
  private stopLobby?:()=>void;
  private joinIndex=0;
  private announcer?:GainNode;
  private entrances=new Map<string,Promise<ArrayBuffer|null>>();

  preloadEntrance(name:string){
    if(!this.entrances.has(name)){
      this.entrances.set(name,fetch('/ringside/'+name.toLowerCase()+'.wav?v=david1')
        .then(r=>{if(!r.ok)throw Error();return r.arrayBuffer()})
        .catch(()=>{this.entrances.delete(name);return null}));
    }
    return this.entrances.get(name)!;
  }

  announce(name:string){
    const ctx=this.ctx;
    if(!ctx || !this.enabled)return;
    let stopped=false;
    const mix=mixes[this.mix];
    const voice=ctx.createBufferSource();
    const level=ctx.createGain();
    // Give the call chest resonance without changing its pitch or pace.
    const body=ctx.createBiquadFilter();
    body.type='peaking';
    body.frequency.value=155;
    body.Q.value=.86;
    body.gain.value=mix.body;
    // Tame the PA bite and sibilance while leaving the call's attack intact.
    const presence=ctx.createBiquadFilter();
    presence.type='peaking';
    presence.frequency.value=3250;
    presence.Q.value=1.1;
    presence.gain.value=mix.mid;
    const treble=ctx.createBiquadFilter();
    treble.type='highshelf';
    treble.frequency.value=5400;
    treble.gain.value=mix.shelf;
    voice.connect(body).connect(presence).connect(treble);
    if(mix.cut){
      const soft=ctx.createBiquadFilter();
      soft.type='lowpass';
      soft.frequency.value=mix.cut;
      soft.Q.value=-3;
      treble.connect(soft).connect(level);
    }else treble.connect(level);
    const compressor=ctx.createDynamicsCompressor();
    compressor.threshold.value=-13;
    compressor.ratio.value=4;
    const dry=ctx.createGain();
    dry.gain.value=mix.trim;
    level.connect(compressor).connect(dry).connect(this.announcer!);

    // Keep the first consonant dry, then let a darker reflection reach the hall.
    if(this.room){
      const delay=ctx.createDelay(.1);
      delay.delayTime.value=mix.delay;
      const warmth=ctx.createBiquadFilter();
      warmth.type='lowpass';
      warmth.frequency.value=4100;
      const send=ctx.createGain();
      send.gain.value=mix.room*mix.trim;
      level.connect(delay).connect(warmth).connect(send).connect(this.room);
    }

    const start=ctx.currentTime;
    this.preloadEntrance(name).then(bytes=>{
      if(bytes && !stopped)return ctx.decodeAudioData(bytes.slice(0));
    }).then(buffer=>{
      if(!buffer || stopped || ctx.currentTime-start>.55)return;
      voice.buffer=buffer;
      const at=Math.max(ctx.currentTime,start+.045);
      // The short bell is baked into the first 300 ms of all six recordings.
      level.gain.setValueAtTime(mix.ring,at);
      level.gain.linearRampToValueAtTime(mix.ring,at+.21);
      level.gain.linearRampToValueAtTime(1,at+.34);
      voice.start(at);
    }).catch(()=>this.entrances.delete(name));
    return ()=>{
      stopped=true;
      level.gain.cancelScheduledValues(ctx.currentTime);
      level.gain.setTargetAtTime(0,ctx.currentTime,.008);
      if(voice.buffer)voice.stop(ctx.currentTime+.05);
      setTimeout(()=>{level.disconnect();dry.disconnect()},80);
    };
  }
  private spectrum?:AnalyserNode;
  private frequencies=new Uint8Array(512);

  connectSong(audio:HTMLAudioElement) {
    const ctx=this.ctx;
    if(!ctx) return;
    if(!this.spectrum){
      this.spectrum=ctx.createAnalyser();
      this.spectrum.fftSize=1024;
      this.spectrum.smoothingTimeConstant=.72;
      this.spectrum.maxDecibels=-14;
      this.spectrum.connect(ctx.destination);
    }
    ctx.createMediaElementSource(audio).connect(this.spectrum);
  }

  readSong(){
    if(!this.spectrum) return;
    this.spectrum.getByteFrequencyData(this.frequencies);
    return this.frequencies;
  }

  unlock() {
    if(!this.ctx){
      const AudioCtx=window.AudioContext ?? (window as unknown as {webkitAudioContext:typeof AudioContext}).webkitAudioContext;
      if(!AudioCtx) return false;
      const ctx=this.ctx=new AudioCtx();
      this.master=ctx.createGain();
      const limiter=ctx.createDynamicsCompressor();
      limiter.threshold.value=-13;
      limiter.ratio.value=4;
      // Compress the dry voice independently so each entrance leaves the music level alone.
      this.announcer=ctx.createGain();
      const output=ctx.createDynamicsCompressor();
      output.threshold.value=-1;
      output.knee.value=0;
      output.ratio.value=20;
      output.attack.value=.002;
      this.master.connect(limiter).connect(output);
      this.announcer.connect(output);
      output.connect(ctx.destination);
      // Short stereo hall, generated once on the TV.
      const impulse=ctx.createBuffer(2,Math.round(ctx.sampleRate*1.9),ctx.sampleRate);
      for(let c=0;c<2;c++){
        const channel=impulse.getChannelData(c);
        for(let i=0;i<channel.length;i++) channel[i]=(Math.random()*2-1)*(1-i/channel.length)**3;
      }
      this.room=ctx.createConvolver();
      this.room.buffer=impulse;
      const wet=ctx.createGain();
      wet.gain.value=.23;
      this.room.connect(wet).connect(this.master);
      this.announcer.gain.value=this.master.gain.value=this.enabled?1:0;
    }
    if(!this.paused && this.ctx.state==='suspended') void this.ctx.resume().catch(()=>{});
    if(this.wantsLobby) this.startLobbyMusic();
    return true;
  }

  setPaused(value:boolean){
    this.paused=value;
    if(this.ctx) void (value?this.ctx.suspend():this.ctx.resume()).catch(()=>{});
  }
  setEnabled(value:boolean){
    this.enabled=value;
    if(this.master && this.ctx) this.master.gain.setTargetAtTime(value?1:0,this.ctx.currentTime,.03);
    if(this.announcer && this.ctx) this.announcer.gain.setTargetAtTime(value?1:0,this.ctx.currentTime,.03);
    if(!value) {this.stopLobby?.();this.stopLobby=undefined;}
    else if(this.wantsLobby) this.startLobbyMusic();
  }

  private bus(){
    const bus=this.ctx!.createGain();
    bus.connect(this.master!);
    bus.connect(this.room!);
    return bus;
  }
  private note(bus:AudioNode,voice:Voice,key:number,at:number,length:number,volume:number,pan=0){
    const ctx=this.ctx!;
    const channel=ctx.createStereoPanner();
    channel.pan.value=pan;
    channel.connect(bus);
    for(const [multiple,level,tail] of partials[voice]){
      const source=ctx.createOscillator(),env=ctx.createGain();
      const end=at+length*tail;
      const peak=volume*level;
      source.frequency.value=hz(key)*multiple;
      env.gain.setValueAtTime(0,at);
      if(voice==='bow'){
        env.gain.linearRampToValueAtTime(peak,at+length*.34);
        env.gain.linearRampToValueAtTime(peak*.78,at+length*.69);
        env.gain.linearRampToValueAtTime(0,end);
      } else {
        env.gain.linearRampToValueAtTime(peak,at+Math.min(.008,length*tail*.15));
        env.gain.exponentialRampToValueAtTime(.00001,end);
      }
      source.connect(env).connect(channel);
      source.start(at);source.stop(end+.01);
    }
  }

  private score(mode:'travel'|'lobby'|'podium'|'suspense'|'countdown'|RoundType,offset=0){
    if(!this.ctx || !this.enabled) return;
    const ctx=this.ctx,bus=this.bus();
    const bright=mode==='lobby'||mode==='podium';
    const build=mode==='suspense'||mode==='countdown';
    const urgent=mode==='mystery'||mode==='travel'||build;
    const eighth=mode==='travel'?.205:mode==='suspense'?.25:mode==='countdown'?.265:urgent?.24:bright?.29:.36;
    let tick=0,next=ctx.currentTime+.04;
    const schedule=()=>{
      if(next<ctx.currentTime-.2) next=ctx.currentTime+.04;
      while(next<ctx.currentTime+.21){
        const bar=Math.floor(tick/6),i=tick%6;
        const measure=(bar+offset)%16;
        const chord=mode==='travel'?harmony[(bar*2+offset)%16]:urgent?tension[bar%4]:harmony[measure];
        const at=next;
        if(!i){
          chord.slice(1).forEach((n,j)=>this.note(bus,'bow',n,at+.025*j,eighth*7.5,bright?.042:.023,(j-1.5)*.35));
        }
        if(i===0||i===3) this.note(bus,'bass',chord[0]+(i?12:0),at,1.6,bright?.115:.07);
        const pattern=mode==='memory'?[4,0,2,3,0,1]:mode==='geoguessr'?[1,2,0,4,0,3]:[1,0,3,2,0,4];
        const degree=pattern[i];
        if(degree) this.note(bus,'keys',chord[degree],at,1.45,bright?.065:.045,i%2?.35:-.35);
        if(bright){
          const lead=theme[measure][i];
          const variation=Math.floor(bar/16)%3;
          if(lead && (variation!==1 || i%3===0)){
            this.note(bus,variation===1?'keys':'chime',lead-(variation===1?12:0),at,1.95,.076,.14);
            if(variation===2 || mode==='podium') this.note(bus,'keys',lead-12,at+.02,1.6,.078,-.28);
          }
          if(i===0 || i===3 || (i===5 && bar%2===1)){
            this.note(bus,'sleigh',102,at,.37,.026,-.42);
            this.note(bus,'sleigh',103,at+.046,.23,.018,.42);
          }
        } else if(urgent) {
          this.note(bus,'keys',chord[1+i%4]+12,at,.59,build?.07:.029);
          if(build && bar>0) this.note(bus,'sleigh',96,at+eighth/2,.18,.023);
        } else if(i===5 && bar%2===1) this.note(bus,'chime',chord[3]+12,at,2,.033,.32);
        next+=eighth;
        tick++;
      }
    };
    schedule();
    const id=setInterval(schedule,70);
    return ()=>{
      clearInterval(id);
      bus.gain.setTargetAtTime(0,ctx.currentTime,.075);
      setTimeout(()=>bus.disconnect(),530);
    };
  }

  startLobbyMusic(){
    this.wantsLobby=true;
    this.stopLobby??=this.score('lobby');
  }
  stopLobbyMusic(){
    this.wantsLobby=false;
    this.stopLobby?.();
    this.stopLobby=undefined;
  }
  thinkingMusic(mode:Parameters<SoundEngine['score']>[0],question=0){
    return this.score(mode,(question*3)%16);
  }
  boxingBell(){
    const ctx=this.ctx;
    if(!ctx || !this.enabled)return;
    const bus=this.bus();
    // Slightly detuned pairs beat against each other like a metal ring bell.
    const modes=[
      [574,.048,1.85],[579,.031,1.48],[896,.12,2.65],[901,.062,2.35],
      [1487,.044,1.34],[2016,.032,.86],[2834,.017,.32],[3381,.014,.095]
    ];
    const start=ctx.currentTime+.13;
    for(const [offset,power] of [[0,.97],[.31,.84],[.68,1.06]]){
      const at=start+offset;
      for(const [frequency,level,length] of modes){
        const tone=ctx.createOscillator(),env=ctx.createGain();
        tone.frequency.value=frequency;
        env.gain.setValueAtTime(0,at);
        env.gain.linearRampToValueAtTime(level*power,at+.003);
        env.gain.exponentialRampToValueAtTime(.00001,at+length);
        tone.connect(env).connect(bus);
        tone.start(at);tone.stop(at+length+.01);
      }
    }
    return ()=>{
      bus.gain.setTargetAtTime(0,ctx.currentTime,.012);
      setTimeout(()=>bus.disconnect(),100);
    };
  }

  playTick(urgent=false){
    if(this.enabled && this.ctx && !this.paused) this.note(this.master!,'keys',urgent?78:74,this.ctx.currentTime,.26,.055);
  }
  playCue(cue:SoundCueType){
    if(!this.enabled || !this.ctx || this.paused) return;
    const now=this.ctx.currentTime;
    const bus=this.bus();
    const motif:Record<SoundCueType,number[]>={
      join:[[74,78,81],[78,81,86],[81,86,90]][this.joinIndex%3],
      round_start:[62,69,74,78,81,86],question_start:[69,74],lock_in:[81],
      bet_phase:[66,69,74],reveal_good:[74,78,81,86],reveal_drama:[47,54,59,66],
      leaderboard:[66,69,74,76,78],podium:[62,69,74,78,81,86,90,93]
    };
    if(cue==='join') this.joinIndex++;
    const big=['podium','round_start','leaderboard'].includes(cue);
    motif[cue].forEach((key,i)=>{
      const at=now+i*(big?.115:.065);
      this.note(bus,'chime',key,at,big?2.2:.87,cue==='lock_in'?.041:.085,i*.1-.28);
      if(big) this.note(bus,'keys',key-12,at,2,.1);
    });
    if(big || cue==='reveal_good') {
      [38,57,62,66,73].forEach(key=>this.note(bus,'bow',key,now,big?2.8:1.15,.065));
      this.note(bus,'sleigh',101,now+.1,.65,.04);
    }
    setTimeout(()=>bus.disconnect(),4100);
  }
}
export const soundEngine=new SoundEngine();
