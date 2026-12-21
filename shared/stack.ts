// The server owns the boards. Both displays animate between the same beats.
export const COLS=7, ROWS=14;
export type Grid=number[][];
export type Pose={x:number};
export type Board=Pose & {
  id:string; grid:Grid; locked:boolean; out:boolean; score:number;
  cleared:number; chain:number; lastGain:number; eliminatedAt?:number;
};
export interface StackGame {
  wave:number;
  level:number;
  stage:'ready'|'moving'|'settled'|'winner';
  boards:Board[];
  startedAt:number;
  duration:number;
  frozenMs?:number;
  seed:number;
  suddenDeath:boolean;
}
export const centre=(size=2)=>({x:Math.floor((COLS-size)/2)});
export const emptyGrid=():Grid=>Array.from({length:COLS},()=>[]);
export function newStack(ids:string[],wave:number):StackGame {
  return {wave,level:1,stage:'ready',startedAt:0,duration:0,seed:wave,suddenDeath:false,
    boards:ids.map(id=>({id,...centre(),grid:[[0,2],[1],[],[],[3],[0,1],[2]],out:false,locked:false,score:0,cleared:0,chain:0,lastGain:0}))};
}
function roll(n:number){
  let v=Math.imul(n^0x9e3779b9,0x45d9f3b);
  v=Math.imul(v^(v>>>16),0x45d9f3b);
  return (v^(v>>>16))>>>0;
}
export function gift(g:StackGame,offset=0){
  const level=g.level+offset;
  const sizes=level<12?[2,1,2,1,1,2,2,1,3,1,2]:level<40?[1,2,2,3,1,2,1,2]:[3,2,3,2,1];
  return {size:sizes[(level-1)%sizes.length],colour:roll(g.seed*173+level)%4};
}
export function landing(grid:Grid,size:number,x:number){
  return Math.max(...grid.slice(x,x+size).map(c=>c.length));
}
export function pack(grid:Grid,x:number,{size,colour}:ReturnType<typeof gift>){
  const y=landing(grid,size,x);
  for(const col of grid.slice(x,x+size)){
    while(col.length<y)col.push(-1);
    for(let i=0;i<size;i++)col.push(colour);
  }
  let cleared=0;
  for(let row=y+size-1;row>=y;row--){
    if(grid.every(c=>c[row]>=0)){
      for(const c of grid)c.splice(row,1);
      cleared++;
    }
  }
  for(const c of grid)while(c.at(-1)===-1)c.pop();
  return {cleared,chain:cleared,points:cleared*100};
}
export function beginWave(g:StackGame,wave:number){
  if(g.stage!=='ready'&&g.stage!=='settled')return;
  if(g.stage==='settled')g.level++;
  g.wave=wave;g.startedAt=Date.now();g.stage='moving';
  g.duration=Math.max(1750,5100-75*(g.level-1));
  for(const b of g.boards) if(!b.out)Object.assign(b,centre(gift(g).size),{locked:false,lastGain:0,chain:0});
}
export function move(g:StackGame,id:string,wave:number,p:Pose,lock:boolean){
  const b=g.boards.find(b=>b.id===id);
  if(!b||b.out||b.locked||g.stage!=='moving'||g.wave!==wave||g.frozenMs!==undefined||!Number.isInteger(p.x)||p.x<0||p.x+gift(g).size>COLS)return false;
  b.x=p.x;b.locked=lock;
  return true;
}
export function settle(g:StackGame){
  if(g.stage!=='moving'||g.frozenMs!==undefined)return;
  const active=g.boards.filter(b=>!b.out);
  for(const b of active){
    const {points,chain,cleared}=pack(b.grid,b.x,gift(g));
    b.lastGain=points;b.score+=points;b.chain=chain;b.cleared+=cleared;b.locked=true;
    if(b.grid.some(col=>col.length>ROWS)){b.out=true;b.eliminatedAt=g.level}
  }
  let alive=active.filter(b=>!b.out);
  if(!alive.length){
    const best=Math.max(...active.map(b=>b.score));
    alive=active.filter(b=>b.score===best);
    for(const b of alive){
      b.out=false;delete b.eliminatedAt;
      if(alive.length>1)b.grid=emptyGrid();
    }
    g.suddenDeath=alive.length>1;
  }
  g.stage=alive.length===1?'winner':'settled';
  g.startedAt=Date.now();g.duration=750;
}
export function botPose(g:StackGame,b:Board,seat:number):Pose {
  // Deterministic practice opponents with different levels of skill.
  let best=-Infinity,answer=centre();
  for(let x=0;x<=COLS-gift(g).size;x++){
    const p={x};
    const grid=b.grid.map(c=>[...c]);
    const result=pack(grid,x,gift(g));
    const height=Math.max(...grid.map(c=>c.length));
    const noise=roll(g.level*991+seat*107+x*4)%100;
    const value=result.points*.35-height*6-grid.reduce((n,c)=>n+c.length*c.length,0)*.3+noise*(7-seat)*.12;
    if(value>best){best=value;answer=p}
  }
  return answer;
}
