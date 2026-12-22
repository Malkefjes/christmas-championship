export type BidPlan={mode:'separate'|'together'; revision:number; amount?:number; by?:string};
export type BidAction={questionId:string; revision?:number; mode?:BidPlan['mode']; proposal?:number;
  price?:number; draft?:string; signal?:'higher'|'lower'|'agree'|'split'};
export const initialPlan:BidPlan={mode:'separate',revision:0};
export const validPrice=(value:unknown):value is number=>typeof value==='number' && Number.isSafeInteger(value) && value>0 && value<=999999999999;

// A confirmation only applies to the proposal that was visible when tapped.
export function changePlan(plan:BidPlan,input:BidAction,name:string):BidPlan|undefined{
  if(input.revision!==plan.revision)return;
  const revision=plan.revision+1;
  if(input.mode==='separate'||input.mode==='together'){
    if(input.mode!==plan.mode)return {...plan,mode:input.mode,revision};
  }else if(plan.mode==='together' && validPrice(input.proposal)){
    return {...plan,amount:input.proposal,by:name,revision};
  }
}
