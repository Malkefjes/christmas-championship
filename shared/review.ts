import type {RoundType} from './types.js';

export type Decision='open'|'approved'|'fix';
export interface ReviewItem {
  id:string;
  group:string;
  title:string;
  task:string;
  answer?:string;
  options?:string[];
  source?:string;
  phones?:{key:string;title:string}[];
  preview?:{round?:RoundType;index?:number;intro?:boolean};
  version:string;
  missing:string[];
}
export interface Mark {status:Decision;note:string;version:string;updated:string}
export type ReviewRow=ReviewItem & {mark?:Mark};
