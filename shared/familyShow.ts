import type { ServerStateSnapshot } from './types.js';

export const pricePairs = [['Jessica','Svenni'],['Silje','Malin'],['Brian','Julie']];
export const travelKeys=['india','border','parade','safari'];
export const archiveKeys=['costumes','band','golf','cowboy','party'];

export function segment(state:ServerStateSnapshot) {
  const memory = state.currentRoundType==='memory' && !state.config.rehearsal;
  const offset = memory && state.config.roadTrip ? travelKeys.length : 0;
  const travel = state.questionIndex < offset;
  const archive = memory && !travel && state.config.familyArchives;
  return {
    travel,
    homecoming: offset>0 && state.questionIndex===offset && state.phase==='round_intro',
    title:travel?(state.i18n['family.travel']??'Where the hell is Brian?'):archive?(state.i18n['family.archive']??'The Family Archives'):undefined,
    number:state.questionIndex+1-(travel?0:offset),
    total:travel?offset:state.totalQuestionsInRound-offset
  };
}

export const cast = [
  { name: 'Svenni', color: '#66baff' },
  { name: 'Brian', color: '#ffc253' },
  { name: 'Julie', color: '#6fe3c0' },
  { name: 'Malin', color: '#ff9466' },
  { name: 'Silje', color: '#c1a6ff' },
  { name: 'Jessica', color: '#ff7796' },
];

