# Horizon Drive 3D — GitHub Pages setup

The game is a Vite project. GitHub Pages must serve the **built** site
(`index.html` + `assets/` + `models/`), never the raw source, because the source
`index.html` imports `three` and `peerjs` by module name and browsers cannot load
those directly.

This repo already includes a fresh prebuilt copy of the game in **`docs/`**, so
both Pages modes work:

## Option A — "Deploy from a branch" (quickest, no Actions)

1. Make sure the latest ZIP from the workspace was uploaded to the repo, so the
   repo contains the `docs/` folder (`docs/index.html`, `docs/assets/...`).
2. Repo → **Settings → Pages → Build and deployment**.
3. **Source:** `Deploy from a branch`
4. **Branch:** `main` — **Folder:** `/docs` (not `/ (root)`!)
5. **Save**.

The site goes live at `https://<user>.github.io/<repo>/` a minute or two later.

## Option B — "GitHub Actions" (auto-rebuilds on every push)

1. Repo → **Add file → Create new file**, name it `.github/workflows/deploy.yml`,
   paste the content of `deploy-workflow.yml` (starting at `name:`) and commit.
2. Repo → **Settings → Pages → Source:** choose **GitHub Actions**.
3. Repo → **Actions** → **Deploy Horizon Drive 3D to GitHub Pages** →
   **Run workflow** (or just push any commit).

The workflow runs `npm install` + `npm run build`, deploys `dist/` to Pages and
also refreshes `docs/` so Option A keeps working with the newest build.

## What not to do

- `Deploy from a branch → main → / (root)` serves the raw source. The page title
  loads, but the game bundle never starts (blank screen / "WebGL2 required"
  style failure with console errors about `three`).
- Don't mix the old "Vice Coast" files: `docs/index.html` and
  `deploy-workflow.yml` in this folder now belong to Horizon Drive 3D.

## Updating the game later

- With Option B: just push the changed source files; the workflow rebuilds and
  publishes automatically.
- With Option A only: ask Freecode to rebuild `docs/` (or run
  `npm install && npx vite build --outDir docs --emptyOutDir` yourself) and
  upload the new `docs/` folder.

## Troubleshooting

- **Old "Vice Coast" page still showing** → the repo's `docs/index.html` is the
  old build; upload the new `docs/` folder (and hard-refresh, Ctrl+F5).
- **404 at the Pages URL** → the folder is still `/ (root)` or the first Pages
  build is still running (check the Actions tab).
- **Game loads but says "WebGL2 required"** → that device/browser has WebGL2
  disabled; try Chrome/Edge/Firefox with hardware acceleration on. The game
  itself is fine.
