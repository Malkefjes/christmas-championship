import fs from 'node:fs';
import path from 'node:path';
import type { MediaRef } from '../shared/types.js';

const CONTENT_DIR = path.resolve(process.cwd(), 'content');
const PHOTOS_DIR = path.join(CONTENT_DIR, 'photos');
const CACHE_DIR = path.join(CONTENT_DIR, 'cache');

export class MediaManager {
  private registry = new Map<string, MediaRef>();
  private inFlight = new Map<string, Promise<{ buffer: Buffer; contentType: string } | null>>();

  constructor() {
    fs.mkdirSync(PHOTOS_DIR, { recursive: true });
    fs.mkdirSync(CACHE_DIR, { recursive: true });
  }

  clear(): void {
    this.registry.clear();
  }

  register(id: string, ref?: MediaRef): string | null {
    if (!ref) return null;
    if (!ref.localFile && !ref.wikiTitle && !ref.url) return null;
    this.registry.set(id, ref);
    return `/media/${encodeURIComponent(id)}`;
  }

  getAllIds(): string[] {
    return Array.from(this.registry.keys());
  }

  async resolve(id: string): Promise<{ buffer: Buffer; contentType: string } | null> {
    const ref = this.registry.get(id);
    if (!ref) return null;

    // 1. User-supplied local file inside content/photos/
    if (ref.localFile) {
      const safeName = path.basename(ref.localFile);
      const localPath = path.join(PHOTOS_DIR, safeName);
      if (fs.existsSync(localPath)) {
        return {
          buffer: fs.readFileSync(localPath),
          contentType: guessContentType(localPath),
        };
      }
    }

    // 2. Check disk cache
    const cached = this.readCache(id);
    if (cached) return cached;

    // 3. Deduplicate concurrent fetches
    const pending = this.inFlight.get(id);
    if (pending) return pending;

    const promise = this.fetchAndCache(id, ref).finally(() => {
      this.inFlight.delete(id);
    });
    this.inFlight.set(id, promise);
    return promise;
  }

  private readCache(id: string): { buffer: Buffer; contentType: string } | null {
    const safeId = sanitizeId(id);
    const metaPath = path.join(CACHE_DIR, `${safeId}.meta.json`);
    const binPath = path.join(CACHE_DIR, `${safeId}.bin`);
    if (fs.existsSync(metaPath) && fs.existsSync(binPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { contentType: string };
        return {
          buffer: fs.readFileSync(binPath),
          contentType: meta.contentType || 'image/jpeg',
        };
      } catch {
        return null;
      }
    }
    return null;
  }

  private writeCache(id: string, buffer: Buffer, contentType: string): void {
    const safeId = sanitizeId(id);
    fs.writeFileSync(path.join(CACHE_DIR, `${safeId}.bin`), buffer);
    fs.writeFileSync(
      path.join(CACHE_DIR, `${safeId}.meta.json`),
      JSON.stringify({ contentType, cachedAt: Date.now() })
    );
  }

  private async fetchAndCache(
    id: string,
    ref: MediaRef
  ): Promise<{ buffer: Buffer; contentType: string } | null> {
    try {
      let imageUrl = ref.url ?? null;

      if (!imageUrl && ref.wikiTitle) {
        const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
          ref.wikiTitle
        )}`;
        const summaryRes = await fetchWithTimeout(summaryUrl, 8000);
        if (summaryRes && summaryRes.ok) {
          const data = (await summaryRes.json()) as {
            originalimage?: { source?: string; width?: number };
            thumbnail?: { source?: string };
          };
          // Use Wikipedia's pre-cached originalimage (when reasonably sized) or exact thumbnail URL
          // to avoid Wikimedia 429 throttling on non-standard thumbnail widths.
          const orig = data.originalimage?.source;
          const origWidth = data.originalimage?.width ?? 0;
          const thumb = data.thumbnail?.source;
          if (orig && origWidth > 0 && origWidth <= 2400 && !orig.endsWith('.svg')) {
            imageUrl = orig;
          } else {
            imageUrl = thumb ?? orig ?? null;
          }
        }
      }

      if (!imageUrl) return null;

      let imgRes = await fetchWithTimeout(imageUrl, 12000);
      if ((!imgRes || !imgRes.ok) && ref.wikiTitle) {
        // Retry once with thumbnail if originalimage failed
        const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
          ref.wikiTitle
        )}`;
        const summaryRes = await fetchWithTimeout(summaryUrl, 7000);
        if (summaryRes?.ok) {
          const data = (await summaryRes.json()) as {
            thumbnail?: { source?: string };
          };
          if (data.thumbnail?.source && data.thumbnail.source !== imageUrl) {
            imgRes = await fetchWithTimeout(data.thumbnail.source, 12000);
          }
        }
      }

      if (!imgRes || !imgRes.ok) return null;

      const buffer = Buffer.from(await imgRes.arrayBuffer());
      const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
      if (buffer.length > 500) {
        this.writeCache(id, buffer, contentType);
        return { buffer, contentType };
      }
      return null;
    } catch {
      return null;
    }
  }
}

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'ChristmasChampionshipGameShow/1.0 (Local Living Room Party App)',
        Accept: 'application/json, image/*',
      },
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function guessContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.svg') return 'image/svg+xml';
  return 'image/jpeg';
}
