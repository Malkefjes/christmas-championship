# 🎄 The Christmas Championship

A living-room TV + smartphone multiplayer game show built for Christmas Day. Plug your laptop into the TV, everyone scans the QR code on their phone, and their phone dynamically morphs into a custom controller for every round.

---

For the current Windows hotel setup, use [START_HOTEL.bat and the Norwegian checklist](HOTEL.md). The live TV lobby is at the root path. The /host route opens the same live lobby. Use /practice for a separate simulation.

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

## Scoring the two championships

| Individual event | Scoring |
|---|---|
| 7 songs | 100 for the correct singer. Add 20 within four seconds or 10 within eight seconds at normal speed. The listening intro is free. |
| 7 landmarks | 80, 70, 60, 40 or 20 within 5, 50, 250, 750 or 2,000 km respectively. Add 10 within 1 km and 10 for closest. |
| 4 Brian photos and 5 family photos | 100 per correct answer. |

The complete family show has 2,440 individual points available. The host advances the medal ceremony with Space. The three pairs then start from zero.

All 13 prices form one team event. A bid within 5%, 10%, 20%, 35% or 50% earns 100, 80, 60, 40 or 20 respectively. Larger misses earn zero accuracy points. Add 20 for closest. Matching bids keep the full score. Different bids earn half the nearer bid's score including its bonus. Each pair receives one shared score. The two-minute clock allows overtime until the host closes bidding.

Closest bonuses require two competing entries and include ties. Equal final scores share the same place. A gap equal to all remaining points can still be tied. Larger gaps cannot be closed.

## Adding Family Photos, Inside Jokes, or Translations Later

- **Custom Family Pack:** Drop `.jpg`/`.png` files into `content/photos/`, copy `content/packs/custom.example.json` to `content/packs/custom.json`, and re-deploy (or restart locally). Custom items automatically play first!
- **Translating:** All UI copy lives in `content/i18n/en.json` and all questions in `content/packs/default.json`.
