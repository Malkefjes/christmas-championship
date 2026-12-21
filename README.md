# 🎄 The Christmas Championship

A living-room TV + smartphone multiplayer game show built for Christmas Day. Plug your laptop into the TV, everyone scans the QR code on their phone, and their phone dynamically morphs into a custom controller for every round.

---

For the current Windows hotel setup, use [START_HOTEL.bat and the Norwegian checklist](HOTEL.md). The live TV lobby is at the root path. The /host route opens the same live lobby. Select practice in TV settings for a separate simulation.

## Option A: Deploy to Render (Recommended — Works on Hotel Wi-Fi, Home Wi-Fi & 5G!)

1. Push this folder to a **GitHub** repo (public or private).
   *(All 41 high-res game photos in `content/cache/` are already bundled so images load instantaneously!)*
2. Go to **[render.com](https://render.com)** → **New +** → **Blueprint** (or **Web Service**) → connect your repo.
   - Render automatically reads [render.yaml](render.yaml) (`Build: npm install && npm run build`, `Start: npm start`, Free tier).
3. Once live (~2 mins), open your Render URL (e.g. `https://christmas-championship.onrender.com`) on the laptop plugged into the TV and press **`F11`**.
4. The QR code automatically points to your live `https://.../play` URL—everyone scans it on **hotel Wi-Fi or 5G** and plays immediately!
5. **Couch Host Remote:** Join on your own phone, tap the **👑 crown** in the top-right, and enter PIN **`2512`** (`HOST_PIN` env var) to pace the show right from the couch.

---

## Option B: Run Locally on Home Wi-Fi

1. Connect your laptop to the TV (HDMI) on the same home Wi-Fi as everyone's phones.
2. *(First time on Windows)* Right-click **`ALLOW_PHONES_FIREWALL.bat`** → **Run as administrator**.
3. Double-click **`START_GAME.bat`** and press **`F11`** on the TV browser.

---

## The 6-Round Lineup (Toggle Any Combo in Lobby)

| Round | Mechanic | Game-Theory Twist |
|---|---|---|
| **Higher or Lower Blitz** | Rapid left/right phone battle | Speed bonus + hot streak multipliers |
| **Guess the Price** | Real estate & wild luxury keypad | Logarithmic error curve + visual price scale |
| **Living Room GeoGuessr** | Pinch-zoom Leaflet map pin drop | Haversine distance curve + live TV pin map |
| **Call Out the Room** | Vote on each other on the couch | Schelling-point majority consensus scoring |
| **Timeline Slider** | Year dial (1970–2025) | Cross-generational equalizer + exact year bonus |
| **Bet on the Room (Finale)** | *Wits & Wagers* betting table | Dynamic `2:1`–`5:1` odds, `Lower Than All`, + Finale risk wager |

## Adding Family Photos, Inside Jokes, or Translations Later

- **Custom Family Pack:** Drop `.jpg`/`.png` files into `content/photos/`, copy `content/packs/custom.example.json` to `content/packs/custom.json`, and re-deploy (or restart locally). Custom items automatically play first!
- **Translating:** All UI copy lives in `content/i18n/en.json` and all questions in `content/packs/default.json`.
