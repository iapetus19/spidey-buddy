# Spidey Buddy

Spidey Buddy is a macOS desktop overlay built with Electron and native Swift helpers. It runs as a menu-bar-only app (`LSUIElement: true`, no Dock icon) over a transparent, click-through window visible across macOS Spaces, with a typical footprint around 145 MB RSS while active (0 MB when stopped).

He hangs from your top menu bar or SketchyBar, tracks Pomodoro sprints, snags dragged files into a quick drop shelf with offline Apple Vision OCR, monitors system vitals, GitHub CI/PRs, and Spotify playback, exposes a local authenticated HTTP event API for dotfiles and coding agents, and optionally connects to a local Ollama model.

![Spidey Buddy hanging from SketchyBar](./docs/media/top_hero.png)

## Contents

- [Requirements](#requirements)
- [Installation](#installation)
  - [macOS Disk Image (.dmg)](#macos-disk-image-dmg)
  - [From Source (LaunchAgent + CLI)](#from-source-launchagent--cli)
  - [Local Development](#local-development)
- [Features](#features)
- [Controls and Menu Bar](#controls-and-menu-bar)
- [Optional Integrations and Non-Standard Setups](#optional-integrations-and-non-standard-setups)
- [Local HTTP Event API and Scripting](#local-http-event-api-and-scripting)
- [Configuration Reference](#configuration-reference)
- [Data and Privacy](#data-and-privacy)
- [Building, Packaging, and Forking](#building-packaging-and-forking)
- [Troubleshooting](#troubleshooting)
- [Documentation and License](#documentation-and-license)

---

## Requirements

- **Packaged `.dmg` install:** macOS 13 (Ventura) or later, Apple Silicon (`arm64`) or Intel (`x64`). No Node.js, `npm`, Homebrew, or Xcode Command Line Tools required; native Swift helpers are pre-compiled as universal binaries inside the `.app` bundle.
- **Source / development install:** macOS 13+, Node.js 22+, `npm`, `git`, and Xcode Command Line Tools (`xcode-select --install`) for compiling `helpers/*.swift`.

---

## Installation

### Homebrew (Cask)

```bash
brew tap iapetus19/tap
brew trust iapetus19/tap
brew install --cask iapetus19/tap/spidey-buddy
```

If macOS Gatekeeper blocks the first launch on an unsigned build:

```bash
xattr -cr "/Applications/Spidey Buddy.app"
```

### macOS Disk Image (.dmg)

1. Download the release matching your Mac architecture from [GitHub Releases](https://github.com/iapetus19/spidey-buddy/releases/latest):
   - Apple Silicon (M1/M2/M3/M4): `Spidey-Buddy-<version>-arm64.dmg`
   - Intel: `Spidey-Buddy-<version>-x64.dmg`
2. Open the `.dmg` and drag **Spidey Buddy** into `/Applications`.
3. Launch **Spidey Buddy** from `/Applications` or Spotlight.
4. Optional: click the Spidey mask icon in the macOS menu bar and enable **Launch at Login**.

**First launch on unsigned builds:** Release binaries are currently unsigned (no Apple Developer ID notarization). macOS Gatekeeper will usually block the first launch with an unidentified developer notice. Open **System Settings > Privacy & Security**, scroll to Security, and click **Open Anyway**.

**macOS permissions:**
- **Automation (Apple Events):** Prompted only if Spotify integration is used to query or control Spotify Desktop.
- **Screen Capture:** Optionally used by `drag-watch` to detect per-display fullscreen apps so the overlay hides during fullscreen video, games, or presentations.

**Updates:** Spidey Buddy checks `api.github.com/repos/iapetus19/spidey-buddy/releases/latest` 15 seconds after startup and every 12 hours (or manually via the menu bar icon > **Check for Updates...**). When a newer semver tag is published, Spidey notifies you and opens the GitHub Release download page. Because builds are unsigned, updates are installed by downloading the new `.dmg` rather than silent background replacement.

### From Source (LaunchAgent + CLI)

For users who prefer running from source as a managed background `LaunchAgent` (`com.spidey.desktop-buddy`) with a CLI wrapper and Spotlight launcher (`~/Applications/Spidey.app`):

```bash
git clone [https://github.com/iapetus19/spidey-buddy.git](https://github.com/iapetus19/spidey-buddy.git) ~/.spidey-buddy
cd ~/.spidey-buddy
./install.sh
```

`install.sh` clones or updates `~/.spidey-buddy`, runs `npm install`, loads `~/Library/LaunchAgents/com.spidey.desktop-buddy.plist`, creates `~/Applications/Spidey.app`, and adds a `spidey` alias to `~/.zshrc` / `~/.bashrc`:

```bash
spidey start      # start background agent
spidey restart    # reload after editing config or source
spidey stop       # send authenticated /event {"type":"quit"} (0 MB RAM)
spidey status     # print PID and RSS memory usage
spidey uninstall  # unload LaunchAgent and remove app files
```

### Local Development

```bash
git clone [https://github.com/iapetus19/spidey-buddy.git](https://github.com/iapetus19/spidey-buddy.git)
cd spidey-buddy
npm install
npm run build:helpers   # compile helpers/*.swift into helpers/bin/
npm run check           # validate JS/Swift syntax and IPC channels
npm start               # run Electron directly
```

---

### Uninstalling

* **Homebrew:** `brew uninstall --cask spidey-buddy` (add `--zap` to also delete local config and saved state)
* **macOS Disk Image (.dmg):** Quit Spidey from the menu bar icon, drag **Spidey Buddy.app** to Trash, and optionally remove `~/Library/Application Support/desktop-buddy`
* **From Source:** Run `spidey uninstall` to unload the LaunchAgent and remove the CLI wrapper

## Features

| Suit Wardrobe (20 Suits and Weather Gear) | Pomodoro Focus and Presets |
| :---: | :---: |
| ![Spider-Man Suits wardrobe](./docs/media/suits.png) | ![Pomodoro Focus panel](./docs/media/pomodoro.png) |

### Postures, Physics, and Haptics
- Four postures: `hang` (pendulum web thread anchored beneath the top bar), `patrol` (crawling screen edges), `corner`, and `perch`.
- Direct mouse interaction: click and drag to grab and throw Spidey across the display, move the cursor across his head to pat him, or hop displays from the radial menu or menu bar tray.
- Auto-patrol crawls screen edges every 38 seconds (`motion.autoPatrolIntervalMs`), pauses briefly while you type (`motion.typingFreezeSeconds: 3`), and pauses automatically on battery (`motion.ecoPausePatrolOnBattery: true`).
- Trackpad haptic feedback via `helpers/haptic.swift` (`NSHapticFeedbackManager`).

### Suit Wardrobe (20 Suits) and Night Routine
Open the Suit Wardrobe from the radial menu or menu bar tray to switch suits live. All 20 built-in suits:

| ID | Name | ID | Name |
| --- | --- | --- | --- |
| `classic` | Classic Suit | `fear-itself` | Fear Itself Suit |
| `symbiote` | Symbiote Suit | `big-time` | Stealth ("Big Time") |
| `noir` | Noir Suit | `mk3` | Spider Armor MK III |
| `scarlet` | Scarlet Spider | `2099-black` | Spider-Man 2099 |
| `mk2` | Spider Armor MK II | `iron-spider` | Iron Spider Suit |
| `secret-war` | Secret War Suit | `velocity` | Velocity Suit |
| `stark` | Stark Suit | `mk4` | Spider Armor MK IV |
| `negative` | Negative Suit | `spirit` | Spirit Spider |
| `insulated` | Electrically Insulated | `2099-white` | 2099 White Suit |
| `punk` | Spider-Punk Suit | `vintage` | Vintage Comic |

Includes an optional late-night prompt allowing you to switch into late-night study mode or send Spidey to bed.


### Drop Shelf, Mid-Air Web Snag, and Offline Vision OCR
- Drag files, images, or text near Spidey and release. `helpers/drag-watch.swift` detects the drag proximity and hands off the payload so Spidey snags and stashes it in the Drop Shelf (up to 12 items by default; inline images up to 20 MB, WebP quality 82).
- Drag stashed items back out of the Drop Shelf into any macOS app.
- Run local OCR on dropped images using `helpers/vision-ocr.swift` (Apple Vision framework, 100% offline).


### Pomodoro Focus Timer
- Built-in presets: `25+5`, `45+15`, `50+10`, and `15+3`, plus custom intervals and flow extensions (`timers.flowExtendMinutes: 15`).
- Supports pause, resume, skip, stop, and break animations (`motion.breakSwingIntervalMs: 7500`).

### Visibility, Power Management, and Web-Saver
- **Fullscreen auto-hide:** `drag-watch.swift` tracks fullscreen state per display; the overlay hides, stops Web-Saver, and closes open panels whenever the active display enters fullscreen.
- **Sleep/lock hibernation:** Suspends background loops on `lock-screen` / `suspend`, persists sleep timestamps in `userData/session.json`, and plays a wake rappel on unlock/resume.
- **Idle Web-Saver:** Activates a translucent desktop web overlay after 300 seconds of idle time (`timers.webSaverAfterSeconds`) and dismisses immediately on cursor movement.

### System Vitals, Wellness, and Weather Gear
- **Vitals (`plugins/vitals.js`):** Reads macOS memory pressure (`sysctl -n kern.memorystatus_vm_pressure_level`) and battery state (`pmset -g batt`) every 15s on AC / 45s on battery. Alerts on high/critical memory pressure (5-minute cooldown), low battery at or below 20% (12-minute cooldown), and 100% charge completion.
- **Wellness (`plugins/wellness.js`):** Tracks active screen time and prompts a 20-second eye break after 45 minutes (`wellness.eyeBreakMinutes`). Waits for a short idle pause (`4s`) and never interrupts an active Pomodoro sprint or open AI bar. Resets after 3 minutes of inactivity or sleep.
- **Weather (`plugins/weather.js`):** Fetches current temperature and WMO conditions from Open-Meteo every 45 minutes. If `weather.lat` and `weather.lon` are unset, resolves approximate coordinates once via IP geolocation (`ipwho.is`, fallback `geojs.io`). Below `16 C` Spidey wears a cold-weather scarf; above `30 C` he switches to hot-weather mode (can be toggled or overridden).

### Spotify, GitHub CI/PR Monitor, and Workspace Presets
- **Spotify (`plugins/spotify.js`):** Polls playback every 2s while active (5s idle), toasts on track changes, and controls playback (`playpause`, `play`, `pause`, `next`, `previous`) via Apple Events.
- **GitHub (`plugins/github.js`):** When the GitHub CLI (`gh`) is installed and authenticated (`gh auth status`), polls every 90s on AC / 180s on battery for open PRs with `--review-requested=@me` (limit 6) and the latest workflow run across `github.repos` (or automatically your 3 most recently pushed repos). Notifies on new review requests and CI completions (`success`, `failure`, `timed_out`).
- **Workspace Presets (`plugins/presets.js`):**
  - `dev`: launches Visual Studio Code, Ghostty (falling back to iTerm, Warp, Kitty, Alacritty, or Terminal), and Spotify, starts a `45+15` Pomodoro, and tiles VS Code/terminal onto AeroSpace workspace `2` if AeroSpace is running.
  - `chill`: launches Spotify, stops Pomodoro, starts playback, and switches Spidey to `patrol`.

### Local AI Command Bar (Ollama)
Open with `Option + Space` (fallback `Cmd + Shift + Space`) or from the radial menu. Connects to a local Ollama server (`http://127.0.0.1:11434`, default model `qwen3.5:9b`).

Tool execution is split into two strict tiers:
- **Read-only tools (run immediately):** `system_vitals_summary`, `list_windows`, `spotify_status`, `read_memory_notes`.
- **Mutating tools (require explicit 1-click confirmation before running):** `aerospace_move_window`, `start_focus_timer`, `set_spidey_posture`, `spotify_control`, `launch_workspace_preset`, `append_memory_note`.


---

## Controls and Menu Bar

![Radial menu and Spotify mini controller](./docs/media/radial-menu.png)

| Action | Trigger |
| --- | --- |
| Open radial menu | Click Spidey |
| Grab and throw | Click and drag Spidey |
| Headpat | Move cursor back and forth over Spidey's head |
| Mid-air web snag | Drag a file, image, or text near Spidey and release |
| Open AI Command Bar | `Option + Space` (fallback `Cmd + Shift + Space`) or radial menu |
| Close active modal/panel | `Esc` or click outside the panel |
| Menu bar controls | Click the monochrome Spidey mask icon in the macOS menu bar |

Menu bar tray items: **Suit Wardrobe**, **Drop Shelf**, **Pomodoro Focus**, **Switch Display**, **Launch at Login**, **Check for Updates...**, and **Quit Spidey**.


---

## Optional Integrations and Non-Standard Setups

All external tools below are optional. Spidey Buddy runs on a stock macOS system with none of them installed and degrades cleanly when a tool is absent, stopped, or configured differently.

| Tool | Detection | When Present and Running | When Missing or Configured Differently |
| --- | --- | --- | --- |
| **SketchyBar** | `/opt/homebrew/bin/sketchybar`, `/usr/local/bin/sketchybar`, and `PATH` | Runs `sketchybar --query bar` and anchors Spidey directly below the bar height. | If SketchyBar is missing, stopped, `hidden=on`, or `position=bottom`, its height resolves to `0`. Layout falls back to macOS `display.workArea.y - display.bounds.y`, aligning accurately below the standard menu bar or notch (and supporting `0px` if the macOS menu bar is auto-hidden). |
| **AeroSpace** | `/opt/homebrew/bin/aerospace`, `/usr/local/bin/aerospace`, and `PATH` | Tracks focused workspace/mode, tiles `dev` preset windows, and enables `list_windows` / `aerospace_move_window` in the AI bar. | On connection failure (or 2 consecutive errors), enters a 30-second backoff instead of spamming subprocesses. Workspace/mode stay empty (no fake `WS 1`), presets still launch apps without tiling, and AI window tools report cleanly that AeroSpace is not running. |
| **GitHub CLI (`gh`)** | `/opt/homebrew/bin/gh`, `/usr/local/bin/gh` + `gh auth status` | Monitors review-requested PRs and GitHub Actions runs. | Stays inactive with zero background polling if `gh` is missing or unauthenticated. |
| **Ollama** | `ai.baseUrl` (default `http://127.0.0.1:11434`) | Powers the AI command bar when opened. | No background polling; simply leave the AI bar closed. |
| **Spotify Desktop** | Apple Events | Shows track info and playback controls. | Stays quiet if Spotify is closed or not installed. |
| **Swift Helpers** | Packaged `helpers-bin/` -> `helpers/bin/` -> runtime `/usr/bin/swiftc` | Powers drag snag, fullscreen tracking, haptics, and offline Vision OCR. | Source installs compile on demand if `swiftc` exists; core overlay continues running even if a helper is unavailable. |

**Notes for custom setups:**
- **No SketchyBar / external monitors:** Leave `ui.fallbackBarHeight` at `0` (default) so each display uses its own macOS `workArea` offset. Only set a positive pixel value if you want a manual top clearance.
- **Custom AeroSpace workspace names (e.g., `B`, `C`, `T`):** Edit or remove the `workspace: '2'` entries under `presets.dev.apps` in `plugins/config.js`.
- **Disable outbound weather/IP requests:** Set `plugins.weather.enabled: false` in `plugins/config.js`, or set explicit `weather.lat` / `weather.lon` coordinates to skip IP geolocation.

---

## Local HTTP Event API and Scripting

Spidey Buddy runs a loopback-only HTTP server (`core/server.js`) for shell hooks, dotfiles integrations, and external coding agents.

### Connection and Security
- **Bind address:** `127.0.0.1:4789` (automatically selects an ephemeral port if `4789` is in use).
- **Runtime files:** On startup, writes the active port and a random 64-character hex Bearer token to:
  - `~/.config/spidey-buddy/port` (mode `0600`)
  - `~/.config/spidey-buddy/token` (mode `0600`)
  - Cleaned up automatically on shutdown.
- **Guardrails:** Rejects any request containing an `Origin` header (`403`), requires `Host` to match `127.0.0.1:<port>` or `localhost:<port>` (`403`), validates the Bearer token with `crypto.timingSafeEqual` (`401`), and caps JSON payloads at `64 KB` (`413`).

### Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Returns `{"ok":true,"status":"ok","port":4789}` |
| `POST` | `/event` | Dispatches a typed event (`{"type":"...", ...}`) onto the plugin EventBus |
| `POST` | `/agent` | Updates an external coding agent thread (`thinking`, `working`, `waiting`, `done`, `error`) |
| `GET` | `/agent/decision/:threadId` | Polls the user's `approved` or `denied` decision for a `waiting` agent thread |

### Shell Helper Example

Use `curl -K -` to pass the Bearer token via stdin so it never appears in `ps` output:

```bash
spidey_post() {
  local endpoint="$1"
  local body="$2"
  local port token
  port="$(tr -d '\r\n' < "$HOME/.config/spidey-buddy/port" 2>/dev/null || echo 4789)"
  token="$(tr -d '\r\n' < "$HOME/.config/spidey-buddy/token" 2>/dev/null || true)"
  [[ -z "$token" ]] && return 0
  printf 'header = "Authorization: Bearer %s"\n' "$token" | \
    curl -fsS -m 1 -K - -X POST "[http://127.0.0.1](http://127.0.0.1):${port}${endpoint}" \
      -H 'Content-Type: application/json' \
      -d "$body" >/dev/null 2>&1 || true
}
```

### Supported `/event` Payloads

```bash
# Notify AeroSpace workspace / mode / focused app change
spidey_post /event '{"type":"aerospace","workspace":"2","mode":"main","app":"Visual Studio Code"}'

# Notify terminal command start and completion (plugins/terminal.js)
spidey_post /event '{"type":"cmd-start","command":"npm run dist"}'
spidey_post /event '{"type":"cmd","command":"npm run dist","exitCode":0,"durationSec":18}'

# Control Pomodoro timer or posture
spidey_post /event '{"type":"focus","action":"start","workMinutes":25,"breakMinutes":5}'
spidey_post /event '{"type":"posture","value":"corner"}'

# Trigger test notifications or clean shutdown
spidey_post /event '{"type":"eye-break"}'
spidey_post /event '{"type":"battery-test","mode":"full"}'
spidey_post /event '{"type":"github-test","status":"failure"}'
spidey_post /event '{"type":"quit"}'
```

### External Coding Agent Bridge (`/agent`)

External CLI agents or MCP hooks can surface live progress and approval prompts on Spidey:

```bash
# Report an agent waiting for user approval (optionally include a loopback callbackUrl)
spidey_post /agent '{
  "threadId": "build-1",
  "agent": "Claude",
  "status": "waiting",
  "title": "Run database migration",
  "prompt": "Allow running migrate:up?",
  "callbackUrl": "[http://127.0.0.1:9123/callback](http://127.0.0.1:9123/callback)"
}'
```

When the user approves or denies in the overlay, Spidey POSTs `{"threadId":"build-1","decision":"approved"}` to `callbackUrl` (loopback `http://127.0.0.1`, `localhost`, or `[::1]` only), and also exposes the result at `GET /agent/decision/build-1`.

---

## Configuration Reference

All defaults live in `plugins/config.js`:

| Section | Key | Default | Description |
| --- | --- | --- | --- |
| `server` | `host`, `port` | `'127.0.0.1'`, `4789` | Local HTTP event server bind address and preferred port |
| `interaction` | `requireOptionToClick` | `false` | Require holding `Option` to click Spidey |
| `ui` | `fallbackBarHeight` | `0` | Top bar fallback height in px (`0` delegates to macOS `workArea`) |
| `ui` | `edgePadding`, `hangThreadLength`, `defaultPosture` | `20`, `30`, `'hang'` | Screen edge padding, web thread length, initial posture |
| `motion` | `typingFreezeSeconds`, `crawlSpeed` | `3`, `92` | Pause duration on typing; edge crawl speed (px/s) |
| `motion` | `autoPatrolEnabled`, `autoPatrolIntervalMs`, `autoPatrolEdges` | `true`, `38000`, `4` | Periodic edge patrol toggle, interval, and edges per run |
| `motion` | `breakSwingIntervalMs`, `ecoPausePatrolOnBattery` | `7500`, `true` | Pomodoro break swing interval; pause patrol on battery |
| `shelf` | `maxItems`, `maxInlineImageBytes`, `webpQuality`, `dragWatchEnabled` | `12`, `20 MiB`, `82`, `true` | Drop Shelf capacity, inline image limit, WebP compression, mid-air drag watch |
| `spotify` | `activeIntervalMs`, `idleIntervalMs`, `toastOnTrackChange` | `2000`, `5000`, `true` | Spotify polling intervals and track-change toast |
| `weather` | `pollIntervalMs`, `coldBelowC`, `hotAboveC`, `gearEnabled` | `45m`, `16`, `30`, `true` | Weather polling interval, cold/hot thresholds, visual gear toggle |
| `weather` | `lat`, `lon`, `city` | `null`, `null`, `''` | Optional fixed coordinates (skips IP geolocation when set) |
| `vitals` | `acIntervalMs`, `batteryIntervalMs`, `lowBatteryPct`, `fullChargeAlert` | `15000`, `45000`, `20`, `true` | Memory/battery polling intervals and alert thresholds |
| `wellness` | `eyeBreakMinutes`, `pauseIdleSeconds`, `resetIdleSeconds` | `45`, `4`, `180` | Active screen time target, calm-moment idle gate, and reset window |
| `github` | `acIntervalMs`, `batteryIntervalMs`, `repos` | `90000`, `180000`, `[]` | Polling intervals; empty `repos` auto-watches your 3 most recent repos via `gh` |
| `presets` | `dev`, `chill` | See `plugins/config.js` | App lists, fallback terminal names, optional AeroSpace workspaces, Pomodoro/Spotify actions |
| `ai` | `baseUrl`, `model`, `numCtx`, `timeoutMs` | `http://127.0.0.1:11434`, `qwen3.5:9b`, `16384`, `45000` | Local Ollama endpoint, model, context length, and request timeout |
| `ai` | `fastTemp`, `deepTemp`, `shortcut`, `fallbackShortcut` | `0.2`, `0.6`, `'Alt+Space'`, `'CommandOrControl+Shift+Space'` | Sampling temperatures and global shortcuts |
| `timers` | `napAfterSeconds`, `webSaverAfterSeconds` | `300`, `300` | Idle thresholds for nap and Web-Saver |
| `timers` | `focusMinutes`, `breakMinutes`, `flowExtendMinutes`, `waterReminderMinutes` | `25`, `5`, `15`, `30` | Default Pomodoro durations and reminders |
| `timers` | `pomodoroPresets` | `25+5`, `45+15`, `50+10`, `15+3` | Quick-select presets in the Pomodoro panel |
| `plugins` | `<name>.enabled`, `<name>.priority` | All `true` | Enable/disable or reprioritize individual plugins (`initOrder` controls boot order) |

---

## Data and Privacy

- **Local persistence:** Electron `userData` (`~/Library/Application Support/desktop-buddy/`) stores session timestamps (`session.json`), suit/night preferences, and Drop Shelf items locally.
- **Personal notes / AI memory:** Stored in `memory/IDENTITY.md` and `memory/notes.md` (gitignored so personal data is never committed).
- **Network calls:**
  - GitHub Releases update check (`api.github.com`, every 12h or manual).
  - Weather plugin (`ipwho.is` / `geojs.io` for coordinates if `lat`/`lon` are unset, plus `api.open-meteo.com`). Disable with `plugins.weather.enabled: false`.
  - GitHub plugin runs local `gh` CLI commands only when `gh` is installed and authenticated.
  - AI bar talks only to `ai.baseUrl` (default local Ollama on `127.0.0.1:11434`).
  - Vision OCR runs locally via Apple's Vision framework.

---

## Building, Packaging, and Forking

### Build Commands

```bash
npm run build:icon               # generate 1024x1024 build/icon.png
npm run build:helpers            # compile Swift helpers for current architecture
npm run build:helpers:universal  # compile arm64 + x86_64 universal Swift helpers
npm run check                    # verify JS/Swift syntax and IPC contract
npm run dist:local               # build local macOS .dmg in dist/
npm run dist                     # build universal helpers + arm64 & x64 .dmg/.zip in dist/
```

### Automated Releases

`.github/workflows/release.yml` runs on `macos-latest` whenever a `v*` tag is pushed:

```bash
npm version patch   # bumps package.json version, commits, and tags vX.Y.Z
git push origin main --follow-tags
```

The workflow generates `build/icon.png`, compiles universal Swift helpers, runs `npm run check`, and publishes `arm64` and `x64` `.dmg` and `.zip` assets to GitHub Releases.

### Forking for Your Own Releases

If you fork this repository and want GitHub Actions releases and the built-in update checker to point to your fork, update the repository slug in three places:
1. `package.json` (`homepage` and `repository.url`)
2. `electron-builder.yml` (`publish.owner` and `publish.repo`)
3. `main/updater.js` (default `repo` parameter in `createUpdater`)

---

## Troubleshooting

- **"Spidey Buddy cannot be opened because the developer cannot be verified"**
  Open **System Settings > Privacy & Security** and click **Open Anyway**.
- **Spidey hangs too low or leaves a gap without SketchyBar**
  Confirm `ui.fallbackBarHeight` is `0` in `plugins/config.js`. On packaged builds, macOS `workArea` sets the exact top clearance automatically per display.
- **Spidey stays hidden or fails to hide during fullscreen apps**
  Check that Screen Capture permission is granted under **System Settings > Privacy & Security > Screen & System Audio Recording** and restart Spidey.
- **Spotify controls do not respond**
  Confirm Spotify Desktop is running and grant Automation permission under **System Settings > Privacy & Security > Automation**.
- **AI Command Bar reports Ollama offline**
  Start Ollama locally (`ollama serve`) and ensure the configured model is pulled (`ollama pull qwen3.5:9b`, or change `ai.model` in `plugins/config.js`).
- **GitHub CI/PR panel stays empty**
  Verify `gh` is installed in `/opt/homebrew/bin/gh` or `/usr/local/bin/gh` and authenticated (`gh auth status`).

---

## Documentation and License

- [ARCHITECTURE.md](./ARCHITECTURE.md) — Module layout, Swift helper resolution, click-through safety, sleep/wake lifecycle, and portability design.
- [CONTRIBUTING.md](./CONTRIBUTING.md) — Local dev workflow, adding suits/plugins/modals, and PR checklist.
- [LICENSE](./LICENSE) — MIT License.
