import { useEffect, useRef } from 'react';
import type { GamePhase } from '../../shared/types';

function glow(color:string,core:number){
  const sprite=document.createElement('canvas');
  sprite.width=sprite.height=80;
  const pen=sprite.getContext('2d')!;
  const g=pen.createRadialGradient(40,40,0,40,40,40);
  g.addColorStop(0,'white');
  g.addColorStop(core,color);
  g.addColorStop(.98,'transparent');
  pen.fillStyle=g;
  pen.fillRect(0,0,80,80);
  return sprite;
}

export function SnowCanvas({phase}:{phase:GamePhase}){
  const ref=useRef<HTMLCanvasElement>(null);
  const scene=useRef(phase);
  useEffect(()=>{scene.current=phase},[phase]);
  useEffect(()=>{
    const canvas=ref.current!,ctx=canvas.getContext('2d')!;
    const reduce=matchMedia('(prefers-reduced-motion: reduce)');
    const snow=glow('#f0faff',.52),mist=glow('#dfecff8f',.08),gold=glow('#ffac3a85',.04);
    const flakes=Array.from({length:420},(_,i)=>{
      const depth=i<260?.15+Math.random()*.22:i<399?.4+Math.random()*.35:.85+Math.random()*.15;
      return {x:Math.random(),y:Math.random(),depth,seed:Math.random()*9,drift:Math.random()*1.2};
    });
    const lights=[[90,792,95],[149,801,86],[1390,579,72],[1592,624,80],[1517,441,68],[1313,686,39],[61,86,50],[129,343,38],[103,161,35],[57,522,46],[140,604,38],[1460,297,34],[1577,337,35],[485,697,22],[1107,700,22]];
    let width=0,height=0,frame=0,last=0,time=0,lastPhase=phase,birth=0;
    function resize(){
      width=innerWidth;height=innerHeight;
      const scale=Math.min(devicePixelRatio,1.5);
      canvas.width=width*scale;canvas.height=height*scale;
      ctx.setTransform(scale,0,0,scale,0,0);
    }
    const sparks=Array.from({length:150},(_,i)=>({side:i%2,dx:Math.random()*.55,dy:.4+Math.random()*.8,delay:Math.random()*.45}));
    function draw(now:number){
      frame=requestAnimationFrame(draw);
      if(now-last<1000/45)return;
      const dt=Math.min(.06,(now-last)/1000);
      last=now;
      if(reduce.matches){ctx.clearRect(0,0,width,height);return}
      time+=dt;
      if(lastPhase!==scene.current){birth=time;lastPhase=scene.current}
      const age=time-birth;
      ctx.clearRect(0,0,width,height);
      const scale=Math.max(width/1672,height/941);
      const X=(n:number)=>(n-836)*scale+width/2,Y=(n:number)=>(n-470.5)*scale+height/2;
      ctx.globalCompositeOperation='lighter';
      lights.forEach(([x,y,r],i)=>{
        ctx.globalAlpha=.24+.12*Math.sin(time*2+i*2)+.06*Math.sin(time*6+i);
        ctx.drawImage(gold,X(x-r),Y(y-r),2*r*scale,2*r*scale);
      });
      // A curtain of light moving across the sky, anchored to the distant peaks.
      const curtain=ctx.createLinearGradient(0,0,0,height*.37);
      curtain.addColorStop(0,'#3266ff00');curtain.addColorStop(.66,'#28e4b7');curtain.addColorStop(1,'#80ffe900');
      ctx.fillStyle=curtain;
      for(let i=0;i<220;i++){
        const u=i/220;
        const x=X(236+1040*u);
        const y=Y(338-219*u+32*Math.sin(u*9+time*.41)+17*Math.sin(u*15-time*.33));
        ctx.globalAlpha=.054*Math.sin(Math.PI*u)**2*(1+.54*Math.sin(i*.52+time*.81));
        ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+10*scale,y-6*scale);
        ctx.lineTo(x+120*scale,-20);ctx.lineTo(x+65*scale,-20);ctx.fill();
      }
      ctx.globalCompositeOperation='source-over';
      const breeze=.014*Math.cos(time*.42)+.009*Math.sin(time*.81);
      for(const f of flakes){
        const d=f.depth;
        f.x=(f.x+dt*d*(breeze+.016*Math.sin(f.seed+time*f.drift))+1.04)%1.04;
        f.y=(f.y+dt*(.012+d*d*.09+d*.024*f.drift))%1.04;
        const r=(.9+4.2*d*d+(d>.85?7:0))*Math.max(.85,scale);
        ctx.globalAlpha=(.47+.16*Math.sin(time+f.seed))*(d>.85?.68:1);
        ctx.drawImage(d>.85?mist:snow,(f.x-.02)*width-r,(f.y-.02)*height-r,2*r,2*r);
      }
      if((lastPhase==='podium'||lastPhase==='round_intro'||lastPhase==='reveal') && age<3.5){
        const win=lastPhase==='podium';
        sparks.slice(0,win?150:46).forEach((p,i)=>{
          const t=age-p.delay;
          if(t<0)return;
          const x=p.side?1-p.dx*t:p.dx*t;
          const y=.97-p.dy*t*(win?1.42:1)+.44*t*t;
          ctx.globalAlpha=Math.max(0,1-t*.42);
          ctx.fillStyle=i%3?'#ffdb80':'#fff5df';
          ctx.save();ctx.translate(x*width,y*height);ctx.rotate(t*6+i);
          ctx.fillRect(-2,-4,4*Math.cos(i+t*4),8);ctx.restore();
        });
      }
      ctx.globalAlpha=1;
    }
    resize();frame=requestAnimationFrame(draw);
    window.addEventListener('resize',resize);
    return ()=>{cancelAnimationFrame(frame);window.removeEventListener('resize',resize)};
  },[]);
  return <div className="winter" aria-hidden="true"><canvas ref={ref}/></div>;
}
