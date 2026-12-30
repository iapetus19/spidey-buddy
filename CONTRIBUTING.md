# Contributing to Spidey Buddy

Contributions are welcome — bug fixes, new suits, plugins, portability improvements, and macOS UX polish.

## Prerequisites (Local Development)

- **macOS 13+** (universal Swift helpers target `MACOS_DEPLOYMENT_TARGET=13.0` by default)
- **Node.js 22+** and `npm`
- **Xcode Command Line Tools** (`xcode-select --install`) for compiling `helpers/*.swift`

## Local Setup

```bash
git clone [https://github.com/iapetus19/spidey-buddy.git](https://github.com/iapetus19/spidey-buddy.git)
cd spidey-buddy
npm install
npm run build:helpers
npm run check
npm start
```

If you run Spidey in the background via the LaunchAgent (`./scripts/install-autostart.sh`), reload after changes with:

```bash
spidey restart
```

## Verification Before Opening a PR

Run the built-in syntax and IPC check runner:

```bash
npm run check
```

`scripts/check.js` validates JavaScript and Swift syntax and verifies the IPC contract while skipping `node_modules/`, `.git/`, `dist/`, and `build/`.

If your change touches packaging, tray icons, or Swift helpers, also verify a local `.dmg` build:

```bash
npm run dist:local
```

## Common Extension Points

- **Add a Suit:** Define the palette, lens styling, and extras in `renderer/js/suits.js`, then register its ID in `VALID_SUITS` inside `main/suits-night.js`.
- **Add a Plugin:** Create `plugins/<name>.js` exporting `{ name, init(ctx), destroy() }`. Attach EventBus listeners/timers in `init()` and clean them up in `destroy()`.
- **Add a Modal or Panel:** Follow `renderer/js/modals.js`, and make sure its open flag is added to both `anyPanelOpen()` (`renderer/js/animator.js`) and `closePanels()` (`main.js`) so the window never reverts to click-through while the panel is open.
- **Update IPC Channels:** Keep `shared/ipc.js`, `preload.js`, `main.js`, and `renderer/js/*` in sync, then run `npm run check`.
- **Modify Swift Helpers:** Edit `helpers/*.swift`, rebuild locally with `npm run build:helpers` (or `npm run build:helpers:universal` to test both `arm64` and `x86_64`), and ensure the app still degrades cleanly if the helper is unavailable or exits.

## Pull Request Checklist

- [ ] No personal usernames, absolute home paths, personal bundle IDs, or `memory/` files committed.
- [ ] Optional tools (SketchyBar, AeroSpace, Ollama, Spotify) degrade gracefully when absent or stopped.
- [ ] Pixel offsets like `barHeight` allow `0` (use `Number.isFinite`, not `|| 32`).
- [ ] Any new mutating AI tool separates `describeMutation()` (pure preview) from `executeMutation()` (confirmed action).
- [ ] `npm run check` passes cleanly.
- [ ] Commit messages are focused and clear (`feat:`, `fix:`, `refactor:`, `docs:`, `build:`).

## Publishing a Release (Maintainers & Forks)

1. Bump `"version"` in `package.json` (or run `npm version patch` / `minor`).
2. Push `main` and the matching `v*` tag:
   ```bash
   git push origin main --follow-tags
   ```
3. `.github/workflows/release.yml` automatically builds universal Swift helpers plus `arm64` and `x64` `.dmg`/`.zip` archives and publishes them to GitHub Releases.
4. Forks publishing their own releases should update the repo slug in `package.json`, `electron-builder.yml`, and `main/updater.js`.
