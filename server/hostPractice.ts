import type {AnyQuestion} from '../shared/types.js';
import {cast,pricePairs} from '../shared/familyShow.js';

// Starting bids per pair, in the order of the TV introduction.
const offers:Record<string,number[]>={
  'number-1':[149,99,129], 'number-5':[999,799,1199],
  'number-7':[1050,1300,1500], 'number-8':[16500,28500,39000], 'number-9':[115000,149000,135000],
  'number-10':[4499,3999,5200], 'number-11':[3750000,3100000,3400000],
  'number-12':[610000000,1100000000,550000000],
  'number-3':[2999,2400,2200], 'number-4':[480000,550000,499990], 'number-2':[32000000,50000000,28500000]
};

export function practiceAnswers(q:AnyQuestion,index:number,step:number){
  const answers:{seat:number;fraction:number;payload:unknown}[]=[];
  if(q.type==='guess_price'){
    pricePairs.forEach((pair,i)=>{
      const [seat,partner]=pair.map(name=>cast.findIndex(p=>p.name===name));
      const price=offers[q.id]?.[i]??Math.max(1,Math.round(q.actualPrice*[1.2,.85,1.05][i]));
      const fraction=.32+.28*((i+index)%3);
      answers.push({seat,fraction,payload:{questionId:q.id,price}});
      const second=(i+index)%3===1 ? Math.round(price*1.25) : price;
      answers.push({seat:partner,fraction:fraction+.08,payload:{questionId:q.id,price:second}});
    });
    return answers;
  }
  for(let seat=0;seat<6;seat++){
    const order=(seat*5+index*3+Math.floor(index/2))%6;
    const fraction=.25+.1*order;
    const right=(seat+index*5+Math.floor(index/3))%6 < (index%2?4:5);
    switch(q.type){
      case 'song_blitz':
        if (step) answers.push({seat,fraction,payload:{
          questionId:q.id, optionIndex:right?q.correctIndex:['sb-04','sb-01'].includes(q.id)?1:(q.correctIndex+1+seat%3)%4
        }}); break;
      case 'higher_lower':
        answers.push({seat,fraction,payload:{choice:(q.left.value>q.right.value)===right?'left':'right',double:index===seat}});break;
      case 'geoguessr': {
        const error=[.002,.05,.25,1.4,4,12][(seat+index)%6];
        answers.push({seat,fraction,payload:{lat:q.lat+error*(seat%2?1:-1),lng:q.lng+error*(seat%3-1)}});break;
      }
      case 'memory':
        if(step) answers.push({seat,fraction,payload:{optionIndex:right?q.correctIndex:(q.correctIndex+1+seat%3)%4}});
        break;
      case 'mystery':
        if(order%4===step) answers.push({seat,fraction,payload:{answer:right?q.answers[0]:['Avatar','Oslo','Santa Tell Me'][index]??'Pass'}});
        break;
    }
  }
  return answers;
}
