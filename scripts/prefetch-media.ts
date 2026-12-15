import { MediaManager } from '../server/media.js';
import { loadContent } from '../server/contentLoader.js';

async function main() {
  const media = new MediaManager();
  loadContent(media, 'en');
  const ids = media.getAllIds();
  console.log(`Prefetching ${ids.length} media assets into content/cache/...`);

  let ok = 0;
  let failed = 0;
  for (const id of ids) {
    const res = await media.resolve(id);
    if (res) {
      ok += 1;
      console.log(`  [OK]   ${id} (${Math.round(res.buffer.length / 1024)} KB)`);
    } else {
      failed += 1;
      console.log(`  [MISS] ${id} (will show styled fallback card)`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  console.log(`\nDone! Cached ${ok}/${ids.length} images (${failed} fallbacks).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
