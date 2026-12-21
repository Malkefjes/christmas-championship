import fs from 'node:fs';
import path from 'node:path';
import type { ContentPack } from '../shared/types.js';
import type { MediaManager } from './media.js';

const CONTENT_DIR = path.resolve(process.cwd(), 'content');

export interface LoadedContent {
  defaultPack: ContentPack;
  rehearsalPack: ContentPack;
  customPack: Partial<ContentPack> | null;
  customItemCount: number;
  labels: Record<string,string>;
  familyText: Record<string,{prompt:string;options:string[]}>;
  i18n: Record<string, string>;
  mediaUrlMap: Map<string, string | null>;
  audioUrlMap: Map<string, string | null>;
}

export function loadContent(mediaManager: MediaManager, lang = 'nb'): LoadedContent {
  if(['no','nb-no','no-no'].includes(lang.toLowerCase())) lang='nb';
  const suffix=lang==='nb'?'.nb':'';
  mediaManager.clear();
  const mediaUrlMap = new Map<string, string | null>();
  const audioUrlMap = new Map<string, string | null>();

  const i18nPath = path.join(CONTENT_DIR, 'i18n', `${lang}.json`);
  const fallbackI18nPath = path.join(CONTENT_DIR, 'i18n', 'en.json');
  const i18n: Record<string, string> = fs.existsSync(i18nPath)
    ? JSON.parse(fs.readFileSync(i18nPath, 'utf8'))
    : JSON.parse(fs.readFileSync(fallbackI18nPath, 'utf8'));

  const labels:Record<string,string>=lang==='nb' ? JSON.parse(fs.readFileSync(path.join(CONTENT_DIR,'i18n','ui.nb.json'),'utf8')) : {};
  const familyText=lang==='nb'?JSON.parse(fs.readFileSync(path.join(CONTENT_DIR,'packs','family.nb.json'),'utf8')):{};
  const defaultPackPath = path.join(CONTENT_DIR, 'packs', 'championship'+suffix+'.json');
  const defaultPack = JSON.parse(fs.readFileSync(defaultPackPath, 'utf8')) as ContentPack;

  const rehearsalPack = JSON.parse(fs.readFileSync(path.join(CONTENT_DIR, 'packs', 'rehearsal'+suffix+'.json'), 'utf8')) as ContentPack;
  let customPack: Partial<ContentPack> | null = null;
  let customItemCount = 0;
  const customPackPath = path.join(CONTENT_DIR, 'packs', 'custom.json');
  if (fs.existsSync(customPackPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(customPackPath, 'utf8')) as Partial<ContentPack>;
      customPack = parsed;
      customItemCount =
        (parsed.higher_lower?.length ?? 0) +
        (parsed.song_blitz?.length ?? 0) +
        (parsed.guess_price?.length ?? 0) +
        (parsed.geoguessr?.length ?? 0) +
        (parsed.memory?.length ?? 0) + (parsed.mystery?.length ?? 0);
    } catch (err) {
      console.warn('Warning: Could not parse content/packs/custom.json:', err);
    }
  }

  const registerPackMedia = (pack: Partial<ContentPack>) => {
    for (const q of pack.higher_lower ?? []) {
      mediaUrlMap.set(`${q.id}_left`, mediaManager.register(`${q.id}_left`, q.left.media));
      mediaUrlMap.set(`${q.id}_right`, mediaManager.register(`${q.id}_right`, q.right.media));
    }
    for (const q of pack.song_blitz ?? []) {
      audioUrlMap.set(q.id, mediaManager.registerAudio(q.id, q.audio));
    }
    for (const q of pack.guess_price ?? []) {
      mediaUrlMap.set(q.id, mediaManager.register(q.id, q.media));
    }
    for (const q of pack.geoguessr ?? []) {
      mediaUrlMap.set(q.id, mediaManager.register(q.id, q.media));
    }
    for (const q of pack.memory ?? []) {
      mediaUrlMap.set(q.id, mediaManager.register(q.id, q.media));
    }
  };

  registerPackMedia(defaultPack);
  registerPackMedia(rehearsalPack);
  if (customPack) {
    registerPackMedia(customPack);
  }

  return {
    defaultPack, rehearsalPack, labels, familyText,
    customPack,
    customItemCount,
    i18n,
    mediaUrlMap,
    audioUrlMap,
  };
}
