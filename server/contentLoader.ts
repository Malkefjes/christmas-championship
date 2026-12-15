import fs from 'node:fs';
import path from 'node:path';
import type { ContentPack } from '../shared/types.js';
import type { MediaManager } from './media.js';

const CONTENT_DIR = path.resolve(process.cwd(), 'content');

export interface LoadedContent {
  defaultPack: ContentPack;
  customPack: Partial<ContentPack> | null;
  customItemCount: number;
  i18n: Record<string, string>;
  mediaUrlMap: Map<string, string | null>;
}

export function loadContent(mediaManager: MediaManager, lang = 'en'): LoadedContent {
  mediaManager.clear();
  const mediaUrlMap = new Map<string, string | null>();

  const i18nPath = path.join(CONTENT_DIR, 'i18n', `${lang}.json`);
  const fallbackI18nPath = path.join(CONTENT_DIR, 'i18n', 'en.json');
  const i18n: Record<string, string> = fs.existsSync(i18nPath)
    ? JSON.parse(fs.readFileSync(i18nPath, 'utf8'))
    : JSON.parse(fs.readFileSync(fallbackI18nPath, 'utf8'));

  const defaultPackPath = path.join(CONTENT_DIR, 'packs', 'default.json');
  const defaultPack = JSON.parse(fs.readFileSync(defaultPackPath, 'utf8')) as ContentPack;

  let customPack: Partial<ContentPack> | null = null;
  let customItemCount = 0;
  const customPackPath = path.join(CONTENT_DIR, 'packs', 'custom.json');
  if (fs.existsSync(customPackPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(customPackPath, 'utf8')) as Partial<ContentPack>;
      customPack = parsed;
      customItemCount =
        (parsed.higher_lower?.length ?? 0) +
        (parsed.guess_price?.length ?? 0) +
        (parsed.geoguessr?.length ?? 0) +
        (parsed.callout?.length ?? 0) +
        (parsed.timeline?.length ?? 0) +
        (parsed.bet_room?.length ?? 0);
    } catch (err) {
      console.warn('Warning: Could not parse content/packs/custom.json:', err);
    }
  }

  const registerPackMedia = (pack: Partial<ContentPack>) => {
    for (const q of pack.higher_lower ?? []) {
      mediaUrlMap.set(`${q.id}_left`, mediaManager.register(`${q.id}_left`, q.left.media));
      mediaUrlMap.set(`${q.id}_right`, mediaManager.register(`${q.id}_right`, q.right.media));
    }
    for (const q of pack.guess_price ?? []) {
      mediaUrlMap.set(q.id, mediaManager.register(q.id, q.media));
    }
    for (const q of pack.geoguessr ?? []) {
      mediaUrlMap.set(q.id, mediaManager.register(q.id, q.media));
    }
    for (const q of pack.timeline ?? []) {
      mediaUrlMap.set(q.id, mediaManager.register(q.id, q.media));
    }
  };

  registerPackMedia(defaultPack);
  if (customPack) {
    registerPackMedia(customPack);
  }

  return {
    defaultPack,
    customPack,
    customItemCount,
    i18n,
    mediaUrlMap,
  };
}
