const { clipboard } = require('electron');
const { execFile } = require('child_process');

const QUERY_SCRIPT = [
  'if application "Spotify" is not running then return "OFF"',
  'tell application "Spotify"',
  '  set pState to player state as string',
  '  if pState is "stopped" then return "STOPPED"',
  '  set tName to ""',
  '  set tArtist to ""',
  '  set tAlbum to ""',
  '  set tArt to ""',
  '  set tDur to 0',
  '  set tPos to 0',
  '  set tUrl to ""',
  '  try',
  '    set tName to (name of current track) as string',
  '  end try',
  '  try',
  '    set tArtist to (artist of current track) as string',
  '  end try',
  '  try',
  '    set tAlbum to (album of current track) as string',
  '  end try',
  '  try',
  '    set tArt to (artwork url of current track) as string',
  '  end try',
  '  try',
  '    set tDur to duration of current track',
  '  end try',
  '  try',
  '    set tPos to player position',
  '  end try',
  '  try',
  '    set tUrl to (spotify url of current track) as string',
  '  end try',
  '  return pState & tab & tName & tab & tArtist & tab & tAlbum & tab & tArt & tab & (tDur as string) & tab & (tPos as string) & tab & tUrl',
  'end tell',
].join('\n');

function runOsascript(script, timeout = 2000) {
  return new Promise((resolve) => {
    execFile('/usr/bin/osascript', ['-e', script], { timeout }, (err, stdout, stderr) => {
      if (err) {
        return resolve({ ok: false, stdout: '', error: (stderr || err.message || '').trim() });
      }
      resolve({ ok: true, stdout: stdout.trim(), error: '' });
    });
  });
}

function emptyState() {
  return {
    running: false,
    playing: false,
    state: 'stopped',
    title: '',
    artist: '',
    album: '',
    artworkUrl: '',
    durationSec: 0,
    positionSec: 0,
    spotifyUrl: '',
  };
}

module.exports = {
  name: 'spotify',

  init(ctx) {
    this._ctx = ctx;
    this._destroyed = false;
    this._polling = false;
    this._timer = null;
    this._lastTrackKey = '';
    this._lastError = '';
    this.current = emptyState();

    const activeMs = Number(ctx.config.spotify?.activeIntervalMs) || 2000;
    const idleMs = Number(ctx.config.spotify?.idleIntervalMs) || 5000;

    const emitState = () => {
      ctx.bus.emit('spotify:update', { ...this.current });
    };

    const poll = async () => {
      if (this._destroyed || this._polling) return;
      this._polling = true;
      clearTimeout(this._timer);

      try {
        const res = await runOsascript(QUERY_SCRIPT);
        if (this._destroyed) return;

        if (!res.ok) {
          if (res.error && res.error !== this._lastError) {
            this._lastError = res.error;
            console.error('[spotify] AppleScript error:', res.error);
          }
          this._timer = setTimeout(poll, idleMs);
          return;
        }
        this._lastError = '';

        const raw = res.stdout;
        if (!raw || raw === 'OFF') {
          this.current = emptyState();
          this._lastTrackKey = '';
          emitState();
          this._timer = setTimeout(poll, idleMs);
          return;
        }

        if (raw === 'STOPPED') {
          this.current = { ...emptyState(), running: true, state: 'stopped' };
          this._lastTrackKey = '';
          emitState();
          this._timer = setTimeout(poll, idleMs);
          return;
        }

        const parts = raw.split('\t');
        const playerState = (parts[0] || '').toLowerCase();
        const title = (parts[1] || '').trim();
        const artist = (parts[2] || '').trim();
        const album = (parts[3] || '').trim();
        const artworkUrl = (parts[4] || '').trim();
        const rawDur = Number(parts[5]) || 0;
        const durationSec = rawDur > 10000 ? Math.round(rawDur / 1000) : Math.round(rawDur);
        const positionSec = Math.max(0, Math.floor(Number(parts[6]) || 0));
        const spotifyUrl = (parts[7] || '').trim();
        const playing = playerState === 'playing';

        const trackKey = `${title}::${artist}`;
        const changedTrack = Boolean(title && trackKey !== this._lastTrackKey);
        this._lastTrackKey = trackKey;

        this.current = {
          running: true,
          playing,
          state: playerState,
          title,
          artist,
          album,
          artworkUrl: artworkUrl.startsWith('https://') ? artworkUrl : '',
          durationSec,
          positionSec,
          spotifyUrl,
        };
        emitState();

        if (changedTrack && playing && ctx.config.spotify?.toastOnTrackChange !== false) {
          ctx.bus.emit('buddy:toast', {
            text: `♪ ${title}${artist ? ` — ${artist}` : ''}`,
            expression: 'music',
            ms: 2800,
          });
        }

        this._timer = setTimeout(poll, playing ? activeMs : idleMs);
      } catch {
        this._timer = setTimeout(poll, idleMs);
      } finally {
        this._polling = false;
      }
    };

    this._onAction = async ({ action } = {}) => {
      if (action === 'copy') {
        if (!this.current.title) return;
        const label = this.current.artist
          ? `${this.current.title} — ${this.current.artist}`
          : this.current.title;
        clipboard.writeText(label);
        ctx.bus.emit('buddy:toast', { text: 'Copied song name.', expression: 'happy', ms: 1800 });
        return;
      }

      if (action === 'open') {
        await runOsascript('tell application "Spotify" to activate');
        return;
      }

      const cmdMap = {
        playpause: 'if application "Spotify" is running then tell application "Spotify" to playpause',
        play: 'if application "Spotify" is running then tell application "Spotify" to play',
        pause: 'if application "Spotify" is running then tell application "Spotify" to pause',
        next: 'if application "Spotify" is running then tell application "Spotify" to next track',
        previous: 'if application "Spotify" is running then tell application "Spotify" to previous track',
      };

      const script = cmdMap[action];
      if (!script) return;
      if (action === "playpause" || action === "play" || action === "pause") {
        const nextPlaying = action === "play" ? true : action === "pause" ? false : !this.current.playing;
        this.current = { ...this.current, playing: nextPlaying, state: nextPlaying ? "playing" : "paused" };
        emitState();
      }
      await runOsascript(script);
      clearTimeout(this._timer);
      const retryPoll = () => {
        if (this._destroyed) return;
        if (this._polling) { setTimeout(retryPoll, 150); return; }
        poll();
      };
      setTimeout(retryPoll, 350);
      setTimeout(retryPoll, 900);
    };

    ctx.bus.on('spotify:action', this._onAction);
    poll();
  },

  destroy() {
    this._destroyed = true;
    clearTimeout(this._timer);
    this._timer = null;
    if (this._ctx?.bus && this._onAction) {
      this._ctx.bus.removeListener('spotify:action', this._onAction);
    }
  },
};
