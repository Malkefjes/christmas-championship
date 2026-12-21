import {cast} from '../../shared/familyShow';
export {cast};

export function Portrait({name,size='2em'}:{name:string;size?:string}) {
  const slot = [...cast.map(p=>p.name),'Albert','Referee'].findIndex(n=>n.toLowerCase()===name.toLowerCase());
  if(slot<0) return null;
  if(slot===1 || slot===5) return <span className="cast-face" aria-hidden="true" style={{
    width:size,height:size,background:`url('/cast/${slot===1?'brian':'jessica'}.png') center / contain no-repeat`
  }}/>;
  if(slot===3) return <span className="cast-face" aria-hidden="true" style={{
    width:size,height:size,background:"url('/cast/malin.png') center top / 113% auto no-repeat"
  }}/>;
  return <span className="cast-face" aria-hidden="true" style={{
    width:size, height:size,
    backgroundPosition: (slot%4)*100/3+'% '+(slot<4?0:100)+'%'
  }}/>;
}
