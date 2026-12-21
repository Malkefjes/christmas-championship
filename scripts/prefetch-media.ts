import { MediaManager } from '../server/media.js';
import { loadContent } from '../server/contentLoader.js';

async function main() {
  const media = new MediaManager();
  loadContent(media, 'en');

  const ids = media.getAllIds();
  console.log(`Prefetching ${ids.length} images into content/cache/...`);

  let imgOk = 0;
  let imgFailed = 0;
  for (const id of ids) {
    const res = await media.resolve(id);
    if (res) {
      imgOk += 1;
      console.log(`  [IMG OK]   ${id} (${Math.round(res.buffer.length / 1024)} KB)`);
    } else {
      imgFailed += 1;
      console.log(`  [IMG MISS] ${id}`);
    }
    await new Promise((r) => setTimeout(r, 950));
  }

  const audioIds = media.getAllAudioIds();
  console.log(`\nPrefetching ${audioIds.length} Song Blitz audio previews into content/cache/...`);

  let audioOk = 0;
  let audioFailed = 0;
  for (const id of audioIds) {
    const res = await media.resolveAudio(id);
    if (res) {
      audioOk += 1;
      console.log(`  [AUD OK]   ${id} (${Math.round(res.buffer.length / 1024)} KB)`);
    } else {
      audioFailed += 1;
      console.log(`  [AUD MISS] ${id}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  console.log(
    `\nDone! Images: ${imgOk}/${ids.length} (${imgFailed} fallbacks) · Audio: ${audioOk}/${audioIds.length} (${audioFailed} missing).`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
