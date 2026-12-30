<div align="center">

# 🕷️ Spidey Buddy

**A lightweight, chibi Spider-Man macOS desktop companion built with Electron and native Swift helpers.**

He hangs from your menu bar or SketchyBar, tracks Pomodoro focus sessions, snags dragged files into a quick drop shelf, swaps between 20 suits, controls Spotify, and optionally connects to a local Ollama AI model.

[![macOS](https://img.shields.io/badge/macOS-13%2B-1d2021?logo=apple&logoColor=white)](https://github.com/iapetus19/spidey-buddy/releases/latest)
[![Architecture](https://img.shields.io/badge/Apple%20Silicon%20%26%20Intel-arm64%20%7C%20x64-cc241d)](https://github.com/iapetus19/spidey-buddy/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-d79921.svg)](./LICENSE)

[Download for macOS](https://github.com/iapetus19/spidey-buddy/releases/latest) · [Features](#-features) · [Different Setups](#-optional-integrations--different-setups) · [Build from Source](#-install-from-source--local-development) · [Troubleshooting](#-troubleshooting)

<!-- Replace with a screenshot or GIF of Spidey hanging, web-snagging, and switching suits -->
<!-- ![Spidey Buddy Demo](./assets/demo.gif) -->

</div>

---

## ✨ Features

### 🕸️ Interactive Desktop Companion
- **Dynamic Postures & Physics:** Spidey can **hang** from the top bar on a pendulum web thread, **patrol** along screen edges, or **perch** in a corner.
- **Direct Manipulation:** Grab and throw Spidey across the screen, pat his head to trigger reactions, or click him to open the radial control menu.
- **Multi-Display Support:** Hop between connected displays from the radial menu or the macOS menu bar icon.
- **Tactile Haptics:** Subtle macOS trackpad haptic feedback powered by a native Swift helper (`haptic.swift`).

### 🎭 20 Suits & Late-Night Routine
- **Suit Wardrobe:** Switch between 20 themed Spider-Man suits live—complete with custom color palettes, lens glows, emblems, and suit extras (iron arms, hoodies, noir collar/goggles, punk vest/spikes, spirit flames, and more).
- **Midnight Routine:** Optional late-night check-in prompt letting you toggle late-night study mode or send Spidey to bed.

### 🍅 Pomodoro Focus Timer
- **Built-in Focus Presets:** Quick-start sessions (`25+5`, `45+15`, `50+10`, `15+3`) or configure custom work/break durations and auto-repeat.
- **Live Controls & Break Animations:** Pause, add time, skip phases, or stop directly from the floating Pomodoro panel while Spidey switches expressions and swings during breaks.

### 📦 Drop Shelf & Mid-Air Web Snag
- **Mid-Air Snag:** Drag files, images, or text near Spidey and release—he shoots a web, snags the item, and stashes it on your Drop Shelf.
- **Drag Back Out:** Pull stashed items out of the shelf into any other macOS app whenever you need them.
- **Local Vision OCR:** Extract text from dropped images completely offline using Apple's native Vision framework (`vision-ocr.swift`).

### 🖥️ Smart Visibility, Power & Menu Bar Tray
- **Native macOS Menu Bar Icon:** Monochrome Spidey mask template icon (auto-adapts to Light/Dark mode) with quick access to **Suit Wardrobe**, **Drop Shelf**, **Pomodoro Focus**, **Switch Display**, **Launch at Login**, **Check for Updates...**, and **Quit Spidey**.
- **Fullscreen Auto-Hide:** Automatically hides when you enter a macOS fullscreen app or video and reappears cleanly when you exit.
- **Sleep/Lock Hibernation:** Pauses background loops and hides while your Mac sleeps or locks, greeting you with an accurate away-time rappel when you return.
- **Idle Web-Saver:** After a configurable idle period, Spidey spins a translucent desktop web-saver—and acts innocently caught whistling the moment you move your mouse.

### 🤖 Optional Local AI Bar & Power-User Integrations
- **Local Ollama Command Bar:** Open with `Option + Space` (fallback `Cmd + Shift + Space`) to check system vitals, list windows, control Spotify, start a Pomodoro, save notes, or run workspace presets using a local Ollama model (default `qwen3.5:9b`).
- **Ask-Before-Mutating Safety:** Read-only queries run immediately, while any action that changes state always asks for explicit 1-click confirmation first.
- **Spotify Mini Controller:** View the active track and control playback directly via Apple Events.
- **Optional Dotfiles Synergy:** Integrates seamlessly with **SketchyBar** and **AeroSpace** when installed—and stays completely out of the way when they aren't.

---

## 📦 Install for macOS (No Terminal Required)

You do **not** need Node.js, `npm`, Homebrew, or Xcode Command Line Tools. All native Swift helpers are pre-compiled and bundled directly inside the app.

1. Download the latest `.dmg` from **[GitHub Releases](https://github.com/iapetus19/spidey-buddy/releases/latest)**:
   - **Apple Silicon (M1 / M2 / M3 / M4):** `Spidey-Buddy-<version>-arm64.dmg`
   - **Intel Mac:** `Spidey-Buddy-<version>-x64.dmg`
2. Open the downloaded `.dmg` and drag **Spidey Buddy** into your **Applications** folder.
3. Launch **Spidey Buddy** from Applications or Spotlight (`Cmd + Space` → `Spidey Buddy`).
4. *(Optional)* Click the Spidey mask icon in your top macOS menu bar and toggle **Launch at Login**.

> **⚠️ First Launch Note (Unsigned App):**
> Because open-source release builds are currently unsigned (no paid Apple Developer certificate), macOS Gatekeeper will usually show an *"Unidentified Developer"* prompt on first launch.
> To allow it: open **System Settings → Privacy & Security**, scroll down to Security, and click **Open Anyway**.

### macOS Permissions
Depending on which features you use, macOS may ask for:
- **Automation (Apple Events):** Only needed if you use the Spotify mini controller.
- **Screen Capture:** Optionally used by the helper to detect fullscreen apps accurately so Spidey hides during movies, games, or presentations.

### 🔄 Automatic Update Checks
Spidey Buddy checks GitHub Releases silently **15 seconds after startup** and every **12 hours** (you can also check manually anytime via the menu bar icon → **Check for Updates...**).
- When a new version is published, Spidey notifies you and gives you a 1-click link to download the latest `.dmg` from GitHub Releases.
- Because builds are unsigned, updates are downloaded and dragged to Applications rather than silently overwritten in the background.

---

## 🧩 Optional Integrations & Different Setups

**None of the tools below are required.** Spidey Buddy works out of the box on a stock macOS installation and adapts automatically if your bar, window manager, or workflow differs.

| Tool | Required? | When Installed & Running | When Missing or Configured Differently |
| :--- | :---: | :--- | :--- |
| **SketchyBar** | No | Searches `/opt/homebrew/bin`, `/usr/local/bin`, and `PATH`, queries `sketchybar --query bar`, and hangs directly underneath its reported height. | If SketchyBar is **not installed**, **stopped**, **hidden (`hidden=on`)**, or **docked at the bottom (`position=bottom`)**, its height resolves to `0` and Spidey aligns automatically below the native macOS menu bar / notch (`workArea.y - bounds.y`). |
| **AeroSpace** | No | Tracks focused workspace and mode, powers window-moving tools in the AI bar, and tiles apps opened by workspace presets. | Searches `/opt/homebrew/bin`, `/usr/local/bin`, and `PATH`. If missing or not running, Spidey enters a 30-second backoff (no repeated error spam), leaves workspace/mode empty instead of showing a fake `WS 1`, and informs the AI bar cleanly that AeroSpace is unavailable. |
| **Ollama (AI Bar)** | No | Connects to your local Ollama server (default `qwen3.5:9b`) for natural-language status checks and confirmed actions. | Leave the AI bar unused—zero background polling or errors. |
| **Spotify Desktop** | No | Displays currently playing track and lets you play/pause/skip from the overlay or AI bar. | Stays quiet when Spotify is closed or not installed. |
| **Swift Helpers** | Bundled | Pre-compiled binaries (`drag-watch`, `haptic`, `vision-ocr`) live inside the `.app` bundle. | When running from source without prebuilt binaries, Spidey compiles them on demand using `/usr/bin/swiftc`. |

### Using Different Bar Heights or AeroSpace Workspaces
- **No SketchyBar / Stock macOS Menu Bar:** Works automatically—`ui.fallbackBarHeight` defaults to `0`, so macOS's native `workArea` sets the exact top offset on both notched MacBooks and external monitors.
- **Auto-Hidden macOS Menu Bar + No SketchyBar:** Supported cleanly (`barHeight` can be `0` without falling back to `32px`).
- **Custom AeroSpace Workspace Names (e.g., `B`, `C`, `T`):** If you run from source and use the `dev` preset, update or remove the `workspace: '2'` entries inside `plugins/config.js`.

---

## 🎮 Controls & Shortcuts

| Action | How |
| :--- | :--- |
| **Open Radial Menu** | Click Spidey |
| **Grab & Throw Spidey** | Click and drag Spidey across the screen |
| **Headpat** | Move your cursor back and forth across Spidey's head |
| **Mid-Air Web Snag** | Drag any file, image, or text near Spidey and release |
| **Open AI Command Bar** | `Option + Space` (fallback: `Cmd + Shift + Space`) or Radial Menu |
| **Close Any Open Panel** | Press `Esc` or click outside the panel |
| **System & App Controls** | Click the Spidey mask icon in the macOS menu bar |

---

## ⚙️ Configuration (Source Installs)

Core defaults live in `plugins/config.js`:

| Setting | Default | Description |
| :--- | :--- | :--- |
| `ui.fallbackBarHeight` | `0` | Fallback top bar offset when SketchyBar is absent/hidden (`0` uses macOS `workArea`). |
| `ui.defaultPosture` | `'hang'` | Initial posture on launch (`'hang'`, `'patrol'`, `'corner'`, or `'perch'`). |
| `ui.hangThreadLength` | `30` | Default web-thread length when hanging from the top bar. |
| `timers.pomodoroPresets` | `25+5`, `45+15`, `50+10`, `15+3` | Quick presets displayed in the Pomodoro panel. |
| `timers.webSaverAfterSeconds` | `300` | Seconds of system idle time before launching the Web-Saver (`0` disables). |
| `presets.dev` / `presets.chill` | VS Code, Terminal, Spotify | 1-click app/workspace launcher presets. |
| `ai.model` / `ai.shortcut` | `'qwen3.5:9b'` / `'Alt+Space'` | Local Ollama model name and global shortcut for the AI command bar. |

User-specific memory and notes live in the gitignored `memory/` folder (`memory/IDENTITY.md`, `memory/notes.md`), so personal data is never committed when forking.

---

## 💻 Install from Source / Local Development

### Prerequisites
- **macOS 13+**
- **Node.js 22+** and `npm`
- **Xcode Command Line Tools** (`xcode-select --install`) for compiling Swift helpers

### Run Locally
```bash
git clone [https://github.com/iapetus19/spidey-buddy.git](https://github.com/iapetus19/spidey-buddy.git)
cd spidey-buddy
npm install
npm run build:helpers   # compile helpers/*.swift into helpers/bin/
npm run check           # verify JS/Swift syntax & IPC contract
npm start               # launch Spidey Buddy in Electron
```

### Quick LaunchAgent + CLI Install (For Dotfiles / Terminal Users)
If you prefer running from source as a background macOS `LaunchAgent` (`com.spidey.desktop-buddy`) with a `spidey` CLI command and Spotlight launcher:

```bash
git clone [https://github.com/iapetus19/spidey-buddy.git](https://github.com/iapetus19/spidey-buddy.git) ~/.spidey-buddy
cd ~/.spidey-buddy && ./install.sh
```

Manage the background instance anytime with:
```bash
spidey start      # start Spidey
spidey restart    # reload after code changes
spidey stop       # quit cleanly (0 MB RAM)
spidey status     # show PID and memory usage
spidey uninstall  # remove LaunchAgent, launcher app, and files
```

---

## 🗂️ Project Structure

```text
spidey-buddy/
├── main.js                  # Electron entry point, window lifecycle, IPC, display metrics, power events
├── preload.js               # Context-isolated renderer bridge (window.buddy)
├── shared/ipc.js            # Shared IPC channel contract
├── main/                    # Modular main-process controllers
│   ├── drag-snag.js         # drag-watch.swift daemon, proximity snag queue & drag state
│   ├── fullscreen.js        # Per-display fullscreen Space detection & hide/show
│   ├── haptics.js           # Native macOS trackpad haptics controller
│   ├── pomodoro.js          # Focus/break timer state machine
│   ├── suits-night.js       # Suit validation/persistence & late-night routine
│   ├── tray.js              # Native macOS menu bar icon & context menu
│   ├── updater.js           # GitHub Releases version checker
│   └── web-saver.js         # Idle translucent overlay & caught-whistling flow
├── core/                    # Shared services
│   ├── aerospace.js         # Optional AeroSpace CLI wrapper (PATH lookup + 30s backoff)
│   ├── ai-agent.js          # Local Ollama client + confirmed mutating tool runner
│   ├── session-store.js     # Sleep/active session persistence
│   └── swift-helper.js      # Helper resolver (packaged -> helpers/bin -> runtime swiftc)
├── plugins/                 # EventBus plugins (config, activity, dotfiles, drop-shelf, presets)
├── helpers/                 # Native Swift sources (drag-watch.swift, haptic.swift, vision-ocr.swift)
├── renderer/
│   ├── index.html           # Overlay DOM
│   ├── js/                  # Modular renderer scripts (animator, physics, character, modals, suits, UIs)
│   └── styles/              # Modular domain stylesheets
├── scripts/                 # Build & verification scripts (check, build-helpers, build-icon, CLI)
├── electron-builder.yml     # macOS .dmg & .zip packaging configuration
└── .github/workflows/       # Automated tag-triggered macOS release workflow
```

---

## 🚀 Building `.dmg` & Publishing Releases

### Build a Local `.dmg`
```bash
npm run dist:local      # current Mac architecture -> dist/
npm run dist            # universal Swift helpers + arm64 & x64 .dmg/.zip -> dist/
```

### Automated GitHub Releases (For Maintainers & Forks)
`.github/workflows/release.yml` automatically compiles universal Swift helpers (`arm64` + `x86_64`), runs `npm run check`, builds `.dmg` and `.zip` packages for Apple Silicon and Intel, and publishes them to **GitHub Releases** whenever you push a `v*` tag:

```bash
# 1. Bump "version" in package.json, commit, and push to main
# 2. Tag and push to trigger the release build:
git tag v0.3.0
git push --tags
```

> **Forking Note:** If you fork this repo to publish your own builds and updates, update the repository owner/name in `package.json`, `electron-builder.yml` (`publish.owner` / `publish.repo`), and `main/updater.js` (`repo`).

---

## 🛠️ Contributing

Forks, new suits, plugins, and portability improvements are welcome!

- **Add a Suit:** Add its palette/extras in `renderer/js/suits.js` and register its ID in `VALID_SUITS` (`main/suits-night.js`).
- **Add a Plugin:** Create `plugins/<name>.js` exporting `{ name, init(ctx), destroy() }` and clean up listeners/timers in `destroy()`.
- **Add a Modal/Panel:** Register its open state in both `anyPanelOpen()` (`renderer/js/animator.js`) and `closePanels()` (`main.js`) so the overlay never reverts to click-through while the modal is open.
- **Verify Before Opening a PR:** Always run `npm run check` to verify JS/Swift syntax and IPC consistency.

---

## ❓ Troubleshooting

- **"Spidey Buddy cannot be opened because the developer cannot be verified"**
  Go to **System Settings → Privacy & Security** and click **Open Anyway**.
- **Spidey hangs too low or too high without SketchyBar**
  Confirm `ui.fallbackBarHeight` is `0` in `plugins/config.js` (default). On packaged builds, macOS's `workArea` automatically positions Spidey below your active menu bar or notch.
- **AI Command Bar says Ollama is offline**
  Start Ollama locally and ensure your configured model is pulled (e.g., `ollama pull qwen3.5:9b`).
- **Spotify controls don't respond**
  Ensure Spotify Desktop is open and grant Automation permission under **System Settings → Privacy & Security → Automation**.
- **AeroSpace isn't installed—will Spidey break?**
  No. AeroSpace is completely optional; workspace indicators stay hidden and window-moving commands politely report that AeroSpace isn't running.

---

## 📄 License

Distributed under the **MIT License**. See [`LICENSE`](./LICENSE) for details.
