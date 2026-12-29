# 🀄 Riichi Digital Compass

An AMOS-inspired OLED tabletop **Riichi Mahjong Digital Compass** designed specifically for square foldable displays (like an unfolded **Google Pixel Fold**) placed flat in the center of a physical mahjong table.

Runs as a **100% static, zero-backend installable PWA** on GitHub Pages with offline support and Screen Wake Lock.

### 🌐 Live App
👉 **[Open Riichi Digital Compass on GitHub Pages](https://horohoro.github.io/MahjongDigitalCompass/)**

### 📱 Install on Pixel Fold (Recommended)
1. Open the live URL in **Chrome** on your Pixel Fold.
2. Tap **⋮ → Add to Home screen → Install**.
3. Unfold your Pixel Fold and launch **Riichi Compass** from your home screen — it runs fullscreen without the browser address bar, stays awake via Screen Wake Lock, and works 100% offline.

---

## ✨ Features

- **4-Way Tabletop Compass Geometry**: Four outward-facing player trays (`0° / -90° / 180° / +90°`) showing seat winds (`東 / 南 / 西 / 北`), dealer highlight (`DEALER • 親`), live rankings, and large tabular LED scores.
- **Prevalent Wind & Counters**: Center octagonal AMOS-style console displaying round wind (`東1局`–`南4局`+), manual & automatic **Honba (`本場`)** stepper, and **Riichi Pot (`供託`)**.
- **Dice Roll & Wall-Breaking Guide**:
  - Animated Japanese mahjong dice (red 1 & 4 pips) with synthesized ceramic clatter audio.
  - Rotating directional compass pointer highlighting the exact wall edge to break (counting counter-clockwise from Dealer = 1).
  - Visual **17-stack wall diagram** oriented right-side up for the player sitting at that wall, marking exact stacks from the right and deal direction (`◄ DEAL`).
- **One-Tap Riichi**: Deducts 1,000 pts, adds to pot, and illuminates an authentic red-dot Riichi tenbou stick on the player's inner edge (tap again to cancel/refund if called by mistake or ronned on declaration tile).
- **Ron / Tsumo Han + Fu Calculator**:
  - Tap `RON` or `TSUMO` directly on any player's edge to pre-select them as winner.
  - Supports **Modern Japanese / M-League defaults** (`25,000` start / `30,000` return, **Kiriage Mangan ON**, `300/honba`) plus toggles for Classic Tenhou (`Kiriage OFF`), Kazoe Yakuman (`ON/OFF`), **Multi-Ron (Double / Triple Ron)** with counter-clockwise priority for pot & honba, **1×–6× Yakuman**, and **Pao (責任払い)** (100% + Honba on Yakuman Tsumo, 50/50 split with discarder on Yakuman Ron, plus 1× vs. All-Yakuman scope on multi-Yakuman hands).
  - Automatically disables illegal fu combinations (`20 fu` only on Tsumo ≥ 2 han; `25 fu` only on Ron ≥ 2 han / Tsumo ≥ 3 han).
- **Exhaustive & Abortive Draws (`流局`)**: One-tap Tenpai selection (auto-prechecks players in Riichi), automatic Noten Bappu payouts, dealer Renchan/rotation, and +1 Honba.
- **AMOS-Style Score Diff (`± DIFF`)**: Tap any player's score (or `± DIFF`) to inspect point differentials relative to that seat.
- **Undo, Hand History, Manual Edit & Chombo**: Up to 60 levels of undo, full round-by-round log, direct table editing, and standard Chombo penalties.
- **Uma / Oka Final Settlement (`精算`) & Long-Term Local Archive:** End-of-game standings with configurable Uma (`10-30`, `10-20`, `5-15`, `0-0`), Oka, leftover riichi stick toggle, tie-break rule (`Seat Order` vs `Split Uma`), zero-sum verification, one-tap **Save to Archive**, expandable past-game logs, lifetime **Leaderboard** (games, cumulative +/-, average rank, 1-2-3-4 distribution, best score), and **JSON Export / Import** backup (zero database/server required).

---

## 🧪 Local Development & Testing

No build step or npm dependencies required — pure static HTML, CSS, and ES modules.

```powershell
# Run scoring & game rules unit tests (Node 18+)
node --test tests/engine.test.mjs
```

Serve locally with any static HTTP server (e.g., `python -m http.server 8000`) and open `http://localhost:8000/`.

---

## 📄 License & Commercial Rights

Copyright (c) 2026 **horohoro** (https://github.com/horohoro).

This project is licensed under the **[Creative Commons Attribution-NonCommercial 4.0 International License (CC BY-NC 4.0)](LICENSE)** — see [`LICENSE`](LICENSE) for the full legal text.

- **Free for Personal / Non-Commercial Use:** You are free to use, host, copy, modify, and share this app for personal, educational, and non-commercial use, provided you give appropriate attribution (`horohoro`) and link back to this repository.
- **Commercial Use Restricted:** Any commercial use, commercial distribution, monetization, or commercial integration is **not permitted** without prior written permission and a commercial / royalty agreement.
- **Commercial Licensing Inquiries:** Please open an issue or contact **horohoro** directly on GitHub (https://github.com/horohoro).
