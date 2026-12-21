# The Christmas Championship

## Test the full show

Open the TV page and click Music. Start Championship plays the real sequence. With no phones joined, Browse real questions lets you start on a particular question. During solo play, choose Questions in the header to replay a question or jump ahead. Selecting a question resets the solo score. Select Lobby to return to the start.

## Short rehearsal

Run START_GAME.bat on the laptop. In the TV lobby, choose **Try a spoiler-free rehearsal**, then **Start rehearsal**. The rehearsal badge stays visible. All six practice questions are separate. With no phones joined you can click answers on the TV. Join your phone first to test the multiplayer experience. For a clean full run, keep all six rounds selected, return to the lobby, then choose **Switch to Christmas night**.

## In the hotel

- Use the laptop over HDMI and a single Render web service for the TV and phones. On the TV open the deployed HTTPS homepage. The join link under the QR should show the public host and /play. A local IP needs a shared network allowing devices to reach one another.
- Before travel, build and test the same revision that will run on Render. Include the media cache. The app uses render.yaml and the service's RENDER_EXTERNAL_URL. Keep the service at one instance.
- Open the TV page early, interact with it to enable audio, and rehearse with one phone on mobile data. Check the song, pin tiles, phone reconnect, and TV sound. Maps need internet access. Free services may take time to wake up. See [Render free services](https://render.com/docs/free).
- Keep the TV tab open. Use full screen and disable notifications. Avoid deploying or restarting mid-show. Scores are in server memory. Rejoining the same phone tab can recover after a connection drop while that server stays up. [Render WebSockets](https://render.com/docs/websocket)
- Backup plan — run START_GAME.bat locally with all devices on a tested private network or a hotspot that permits device-to-device connections. Check that the QR address matches the actual network adapter. The map round can be disabled in the lobby if external tiles fail.
- This is a single shared game. Anyone who opens the TV route can operate it. Keep the address within the group. The remote PIN only applies to phones. Avoid publishing private family photos on a public service.

## Running the show

The TV starts the game. Press Space to move on, P to pause. During a question Space advances the current timer, so let it run unless you intend to cut it short. The phone settings button unlocks the host remote with the configured HOST_PIN (default 2512). A host can play like everyone else.

Take a breath before advancing past a reveal. If someone took a big risk, give them time to defend it. After the last answer press Reveal Podium and let the standings play out. Ties share rank.

## Optional family photos

Copy content/packs/family.example.json to content/packs/custom.json, or merge the memory array into your existing custom file. Put the matching image in content/photos. Give each scene its own ID, filename, prompt and four options. The first option has correctIndex 0. Use an image that makes sense on the TV without zooming. Restart the server. Custom entries play first in their round and never appear in rehearsal.

## Maintenance

- Run npm run test:show to check packs and media without displaying answers.
- Run npm run test:sim for a full seven-player run or npm run test:sim -- --rehearsal to test practice.
- Run npm run build after code changes before using START_GAME.bat.
- The two active packs are championship.json and rehearsal.json in content/packs. The old default.json is preserved but inactive. The championship pack and the source notes contain spoilers.
- English titles and rules are in content/i18n/en.json. A full Norwegian pass will also need the pack, controller labels, reveal strings and accepted answers.
