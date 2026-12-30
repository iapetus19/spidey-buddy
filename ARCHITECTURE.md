# Architecture

Spidey Buddy is a transparent, always-on-top macOS Electron overlay organized around modular main-process controllers, an EventBus plugin system, pre-compiled native Swift helpers, and a vanilla JS/CSS renderer.

## Directory Layout

```text
.
├── main.js                  # Entry point: window lifecycle, IPC wiring, display metrics, power events
├── preload.js               # Context-isolated bridge exposing window.buddy to the renderer
├── shared/
│   └── ipc.js               # Shared IPC channel names & contract
├── main/                    # Focused main-process modules
│   ├── drag-snag.js         # drag-watch.swift daemon, proximity snag queue, drag state
│   ├── fullscreen.js        # Per-display fullscreen detection & overlay hide/show
│   ├── haptics.js           # haptic.swift process manager (NSHapticFeedbackManager)
│   ├── pomodoro.js          # Focus/break timer state machine
│   ├── suits-night.js       # Suit validation/persistence & late-night routine
│   ├── tray.js              # Native macOS menu bar template icon & context menu
│   ├── updater.js           # GitHub Releases API update checker (15s startup + 12h interval)
│   └── web-saver.js         # Idle translucent overlay + caught-whistling sequence
├── core/                    # Shared services
│   ├── aerospace.js         # Optional AeroSpace CLI wrapper (PATH lookup + 30s failure backoff)
│   ├── ai-agent.js          # Local Ollama client + read-only vs. confirmed mutating tools
│   ├── session-store.js     # Persists lastActiveAt / lastSleepAt in userData/session.json
│   └── swift-helper.js      # Helper resolution: packaged -> local helpers/bin -> runtime swiftc
├── plugins/                 # EventBus-driven feature plugins
│   ├── config.js            # Default UI, timers, presets, shelf, and AI settings
│   ├── activity.js          # Focused app / coding-app detection
│   ├── dotfiles.js          # Optional AeroSpace workspace/mode & media bridge
│   ├── drop-shelf.js        # Stashed items & local Apple Vision OCR integration
│   └── presets.js           # 1-click app launcher presets + optional AeroSpace window tiling
├── helpers/                 # Native macOS Swift sources (+ gitignored helpers/bin/)
│   ├── drag-watch.swift     # Global drag watcher, mid-air drop payloads, fullscreen state
│   ├── haptic.swift         # Trackpad haptic feedback bridge
│   └── vision-ocr.swift     # Offline Apple Vision OCR CLI
├── renderer/
│   ├── index.html           # Overlay DOM & script/style loader
│   ├── js/                  # Modular renderer scripts
│   │   ├── animator.js      # Core state loop, radial menu, hover cloud, snag FX, drag/drop
│   │   ├── character.js     # SVG character animation & expressions
│   │   ├── physics.js       # Hanging pendulum, patrol, crawl, grab/throw physics
│   │   ├── modals.js        # Shared modal backdrop & Esc handling
│   │   ├── suits.js         # Suit definitions & color palettes
│   │   ├── suits-ui.js      # Suit Wardrobe modal & CSS variable application
│   │   ├── web-saver.js     # Web-Saver canvas overlay
│   │   ├── spotify-ui.js    # Spotify mini controller panel
│   │   ├── night-ui.js      # Midnight routine prompt UI
│   │   ├── weather-ui.js    # Weather gear/status UI
│   │   ├── extras-ui.js     # Additional overlay UI panels
│   │   └── qwen-bar.js      # Local AI command bar UI
│   └── styles/              # Modular domain stylesheets
├── scripts/
│   ├── check.js             # Repo-wide JS/Swift/IPC syntax & contract check (`npm run check`)
│   ├── build-helpers.js     # Compiles helpers/*.swift (native or --universal arm64+x86_64)
│   ├── build-icon.js        # Zero-dependency 1024x1024 build/icon.png generator
│   ├── spidey.sh            # CLI wrapper for LaunchAgent source installs
│   ├── install-autostart.sh # Installs com.spidey.desktop-buddy LaunchAgent
│   └── uninstall-autostart.sh
├── memory/                  # Gitignored user notes & persona files
├── electron-builder.yml     # macOS .dmg/.zip packaging config (LSUIElement, extraResources)
└── .github/workflows/
    └── release.yml          # Tag-triggered universal helper build & GitHub Release publisher
```

---

## Core Design Flows

### 1. Native Swift Helper Resolution (`core/swift-helper.js`)
Packaged `.dmg` installs never require Xcode Command Line Tools or `/usr/bin/swiftc`. `ensureCompiledHelper()` resolves binaries in strict priority order:
1. **Packaged `.app` resources:** `<process.resourcesPath>/helpers-bin/<name>` (bundled via `extraResources` in `electron-builder.yml`)
2. **Local pre-compiled binary:** `helpers/bin/<name>` (used if executable and at least as new as the `.swift` source)
3. **Dev fallback:** compiles `helpers/<name>.swift` on demand with `/usr/bin/swiftc -O` into `<userData>/bin/<name>`

### 2. Window Click-Through & Modal Safety
- The transparent overlay defaults to click-through (`win.setIgnoreMouseEvents(true, { forward: true })`) so it never blocks underlying macOS windows.
- `setInteractive()` in `main.js` keeps pointer events active whenever `state.aiOpen` or `state.grabbed` is true, and avoids re-enabling interactivity mid-self-drag.
- `anyPanelOpen()` in `renderer/js/animator.js` must include every open modal/panel (`menu`, `pomoOpen`, `spotifyOpen`, `suitsOpen`, `githubOpen`, `shelfOpen`, `flowPrompt`, `aiOpen`, and `nightMode === 'ask'`). Missing a flag here causes moving the cursor off Spidey to flip the overlay back to click-through while the modal stays visible on screen.

### 3. Sleep, Wake & Fullscreen Hygiene
- `hibernateForSleep()` checks `if (isHibernated) return;` **before** calling `sessionStore.markSleep()`. This prevents follow-up power events (such as `lock-screen` followed later by `suspend`) from overwriting the original away timestamp.
- `wakeFromSleep()` fires the welcome rappel only when waking from actual hibernation (`wasHibernated`) and only when the target display is not hidden behind a fullscreen app.
- `drag-watch.swift` emits per-display fullscreen state; `main/fullscreen.js` hides the overlay, stops Web-Saver, and closes open panels while fullscreen is active.

### 4. SketchyBar & AeroSpace Portability
- **SketchyBar (`main.js`, `plugins/config.js`):** `getSketchyBarHeight()` checks `/opt/homebrew/bin/sketchybar`, `/usr/local/bin/sketchybar`, and `PATH`. It inspects both `position` and `hidden` from `sketchybar --query bar`, returning `0` when the bar is missing, stopped, hidden (`hidden=on`), or docked at the bottom (`position=bottom`). `buildMetrics()` uses `Math.max(rawBarHeight, safeTop)` where `safeTop = Math.max(0, display.workArea.y - display.bounds.y)`. Renderer consumers (`physics.js`, `spotify-ui.js`) check `Number.isFinite` so a legitimate `0` offset is never coerced back to `32`.
- **AeroSpace (`core/aerospace.js`):** Resolves from Homebrew paths and `PATH`. After connection errors (or two consecutive failures), `Aerospace` enters a 30-second backoff (`isLikelyRunning() === false`), returning empty workspace/mode strings instead of faking workspace `1` or spamming subprocesses.

### 5. Local AI Safety Guardrails (`core/ai-agent.js`)
- **Read-only tools** (`system_vitals_summary`, `list_windows`, `spotify_status`, `read_memory_notes`) execute directly via `runReadOnlyTool()`.
- **Mutating tools** (`aerospace_move_window`, `start_focus_timer`, `set_spidey_posture`, `spotify_control`, `launch_workspace_preset`, `append_memory_note`) keep preview and execution strictly separated:
  - `describeMutation(name, args)` builds a plain-text confirmation label with zero side effects.
  - `executeMutation(name, args)` runs only after explicit user approval in `resolveConfirmation(id, true)`.
