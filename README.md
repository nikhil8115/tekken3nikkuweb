# Tekken 3 — Web Arcade (Local + GitHub Pages + Android + 2P Pairing)

PlayStation 1 **Tekken 3** in the browser using EmulatorJS (`pcsx_rearmed` WebAssembly core with built-in HLE BIOS), featuring:
- **Android & Touch Arcade Pad:** 8-way sliding D-Pad (supports diagonals) and multi-touch `□ LP`, `△ RP`, `× LK`, `○ RK`, `L1/R1/L2/R2`, `SELECT/START`, plus landscape fullscreen mode.
- **Two-Player Code Pairing (WebRTC):** Player 1 clicks **Host 2P Room** to get a 6-character room code (or shareable `?join=CODE` link). Player 2 opens the page on PC or Android, enters the code, receives the live video/audio stream, and controls Player 2 directly—without even downloading the ROM.
- **Local Two-Player Mode:** Keyboard bindings for both Player 1 and Player 2 plus automatic USB/Bluetooth gamepad support.
- **GitHub Pages Ready:** `tekken3.zip` is pre-split into twenty 24 MiB chunks under `rom/chunks/` with `rom/manifest.json` (and `disc/` is excluded in `.gitignore`) so pushing to GitHub stays well under GitHub's 100 MB per-file limit and GitHub Pages' 1 GB site limit.

## Run Locally

Double-click `start-tekken3.bat`, or run:

```powershell
node server.js
```

Then open `http://127.0.0.1:4173/`.

## Upload to GitHub Pages

1. Create a new GitHub repository and push the contents of `tekken3-web/` (`.gitignore` automatically skips `disc/` and keeps the 24 MiB chunks in `rom/chunks/`).
   ```powershell
   cd tekken3-web
   git init
   git add .
   git commit -m "Tekken 3 web arcade"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```
2. In your GitHub repository go to **Settings → Pages → Build and deployment**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` / `/ (root)`
3. Open your GitHub Pages URL (`https://<your-username>.github.io/<your-repo>/`) on PC or Android Chrome.
   - Note: Keep in mind copyrighted ROMs may be subject to DMCA/copyright rules on public repositories; if you prefer a private repo or want to host without ROM chunks, users can also click **Load ROM** or **Join 2P Room** directly in the UI.
