import {createContext,useContext} from 'react';
import labels from '../content/i18n/ui.nb.json';

export const Language=createContext('nb-NO');

export function useLanguage(){
  const locale=useContext(Language);
  const words:Record<string,string>=locale==='nb-NO'?labels:{};
  return {locale, tr:(text:string)=>words[text]??text};
}
