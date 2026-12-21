import type {MemoryQuestion} from '../shared/types.js';

function picture(key:string,prompt:string,options:string[],correctIndex:number,rapid=false):MemoryQuestion {
  return {type:'memory',style:'photo',id:'family-'+key,heading:rapid?'Where the hell is Brian?':'The Family Archives',
    prompt, options, correctIndex, rows:[], rapid};
}

export const roadTrip=[
  picture('india','Which country is Brian driving through?', ['Italy','India','Morocco','Mexico'],1,true),
  picture('border','Which country is Brian trying to enter?', ['Canada','Mexico','Brazil','USA'],3,true),
  picture('parade','Who put on a parade for Brian?', ['North Korea','China','South Korea','Japan'],0,true),
  picture('safari','Where’s the monkey sitting on Brian’s BMW?', ['On the roof','In the driver’s seat','On the bonnet','In the boot'],2,true),
];

export const archives=[
  picture('costumes','What colour was the cross around Erik’s neck?', ['Silver','Black','Gold','White'],2),
  picture('band','Which instrument was behind our two rock stars?', ['Guitar','Keyboard','Drums','Saxophone'],0),
  picture('golf','Who was wearing a golf glove?', ['Erik','Both of them','Neither of them','Julie'],3),
  picture('cowboy','What was on the left behind Erik in the cowboy hat?', ['A trampoline','A greenhouse','A hot tub','A swing set'],1),
  picture('party','Who was holding the red cup?', ['Svenni','Julie','Malin','Brian'],2),
];
