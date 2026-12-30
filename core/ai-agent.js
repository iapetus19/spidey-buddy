const { shell } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const TOOL_SCHEMAS = [
  {
    type: 'function',
    function: {
      name: 'system_vitals_summary',
      description: 'Read current macOS vitals: AeroSpace workspace/mode, focused app, battery, memory pressure, and focus timer.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_windows',
      description: 'List open AeroSpace windows with windowId, appName, and workspace.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'spotify_status',
      description: 'Check what song is currently playing on the Spotify Mac app.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'spotify_control',
      description: 'Control Spotify playback on macOS (playpause, next, previous). Requires user confirmation.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['playpause', 'play', 'pause', 'next', 'previous'] },
        },
        required: ['action'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_memory_notes',
      description: 'Read the user editable memory/notes.md file.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'aerospace_move_window',
      description: 'Move an open window to a target AeroSpace workspace (requires user confirmation).',
      parameters: {
        type: 'object',
        properties: {
          app: { type: 'string', description: 'App name to match (e.g., Slack, Code, Safari)' },
          windowId: { type: 'string', description: 'Exact AeroSpace windowId if known' },
          workspace: { type: 'string', description: 'Target workspace name or number (e.g., 1, 2, C)' },
        },
        required: ['workspace'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'start_focus_timer',
      description: 'Start, pause, skip, or stop a Pomodoro focus/break timer (e.g. 25+5 or 45+15). Requires user confirmation.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['start', 'stop', 'pause', 'resume', 'skip'] },
          workMinutes: { type: 'number', description: 'Work duration in minutes (e.g. 25, 45, 50)' },
          breakMinutes: { type: 'number', description: 'Break/rest duration in minutes (e.g. 5, 15, 10)' },
          minutes: { type: 'number', description: 'Alias for workMinutes' },
        },
        required: ['action'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_spidey_posture',
      description: 'Move Chibi Spider-Man to hang from top SketchyBar or perch in bottom corner (requires user confirmation).',
      parameters: {
        type: 'object',
        properties: {
          posture: { type: 'string', enum: ['hang', 'patrol', 'corner', 'perch'] },
        },
        required: ['posture'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'launch_workspace_preset',
      description: 'Launch a 1-click workspace preset (dev = VS Code + Terminal + Spotify + 45+15 Venom Pomodoro; chill = Spotify + Patrol). Requires user confirmation.',
      parameters: {
        type: 'object',
        properties: {
          preset: { type: 'string', enum: ['dev', 'chill'] },
        },
        required: ['preset'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'append_memory_note',
      description: 'Save a short preference or note into memory/notes.md (requires user confirmation).',
      parameters: {
        type: 'object',
        properties: {
          note: { type: 'string', description: 'Single concise bullet line to remember' },
        },
        required: ['note'],
      },
    },
  },
];

const READONLY_TOOLS = new Set(['system_vitals_summary', 'list_windows', 'read_memory_notes', 'spotify_status']);

function parseArgs(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

class AIAgent {
  constructor({ config = {}, aerospace = null, bus = null, baseDir = process.cwd(), getStateSnapshot = null } = {}) {
    this.config = config;
    this.aerospace = aerospace;
    this.bus = bus;
    this.baseDir = baseDir;
    this.getStateSnapshot = getStateSnapshot;
    this.pending = new Map();
    this.abortController = null;
  }

  getAiConfig() {
    return {
      baseUrl: this.config.ai?.baseUrl || 'http://127.0.0.1:11434',
      model: this.config.ai?.model || 'qwen3.5:9b',
      numCtx: Number(this.config.ai?.numCtx) || 16384,
      fastTemp: Number(this.config.ai?.fastTemp ?? 0.2),
      deepTemp: Number(this.config.ai?.deepTemp ?? 0.6),
      timeoutMs: Number(this.config.ai?.timeoutMs) || 45000,
    };
  }

  readFileSafe(relPath, maxChars = 4000) {
    try {
      const full = path.join(this.baseDir, relPath);
      if (!fs.existsSync(full)) return '';
      return fs.readFileSync(full, 'utf8').slice(0, maxChars).trim();
    } catch {
      return '';
    }
  }

  buildSystemPrompt() {
    const identity = this.readFileSafe('memory/IDENTITY.md', 2500);
    const notes = this.readFileSafe('memory/notes.md', 2500);
    const snap = this.getStateSnapshot?.() || {};
    return [
      identity || 'You are a concise macOS desktop companion.',
      notes ? `\nUser Memory (memory/notes.md):\n${notes}` : '',
      `\nLive Context: workspace=${snap.workspace || '?'}, aeroMode=${snap.aeroMode || 'main'}, focusedApp=${snap.focusedApp || '?'}, focusLeft=${snap.focusLeft || 0}m, posture=${snap.posture || 'corner'}.`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  emitUpdate(payload) {
    this.bus?.emit('ai:update', payload);
  }

  cancelActive() {
    if (this.abortController) {
      try {
        this.abortController.abort();
      } catch {}
      this.abortController = null;
    }
  }

  async callOllama({ messages, think, tools }) {
    const cfg = this.getAiConfig();
    this.cancelActive();
    this.abortController = new AbortController();
    const timeout = setTimeout(() => this.abortController?.abort(), cfg.timeoutMs);

    const body = {
      model: cfg.model,
      messages,
      stream: true,
      think: Boolean(think),
      options: {
        num_ctx: cfg.numCtx,
        temperature: think ? cfg.deepTemp : cfg.fastTemp,
      },
    };
    if (tools && tools.length > 0) {
      body.tools = tools;
    }

    try {
      const res = await fetch(`${cfg.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: this.abortController.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Ollama HTTP ${res.status}: ${errText.slice(0, 140) || res.statusText}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let content = '';
      let thinking = '';
      let toolCalls = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';

        for (const line of lines) {
          if (!line.trim()) continue;
          let chunk;
          try {
            chunk = JSON.parse(line);
          } catch {
            continue;
          }
          const msg = chunk.message || {};
          if (typeof msg.thinking === 'string' && msg.thinking) {
            thinking += msg.thinking;
            this.emitUpdate({ busy: true, thinking, content, mode: think ? 'deep' : 'fast' });
          }
          if (typeof msg.content === 'string' && msg.content) {
            content += msg.content;
            this.emitUpdate({ busy: true, thinking, content, mode: think ? 'deep' : 'fast' });
          }
          if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
            toolCalls = toolCalls.concat(msg.tool_calls);
          }
        }
      }

      return { content: content.trim(), thinking: thinking.trim(), toolCalls };
    } catch (err) {
      if (err.name === 'AbortError') {
        throw new Error('Request cancelled or timed out.');
      }
      if (/fetch failed|ECONNREFUSED/i.test(err.message || '')) {
        throw new Error(`Ollama offline at ${cfg.baseUrl}. Start Ollama and run: ollama pull ${cfg.model}`);
      }
      throw err;
    } finally {
      clearTimeout(timeout);
      this.abortController = null;
    }
  }

  async runReadOnlyTool(name) {
    if (name === 'system_vitals_summary') {
      const s = this.getStateSnapshot?.() || {};
      return {
        workspace: s.workspace || 'unknown',
        aeroMode: s.aeroMode || 'main',
        focusedApp: s.focusedApp || 'unknown',
        focusLeftMinutes: s.focusLeft || 0,
        batteryPct: s.vitals?.batteryPct ?? null,
        onBattery: Boolean(s.vitals?.onBattery),
        memoryPressure: s.vitals?.memoryPressure ?? 1,
        shelfCount: s.shelfCount || 0,
      };
    }
    if (name === 'list_windows') {
      if (!this.aerospace?.isLikelyRunning()) {
        return { count: 0, windows: [], message: 'AeroSpace is not installed or running.' };
      }
      const wins = (await this.aerospace.listWindows()) || [];
      return { count: wins.length, windows: wins.slice(0, 30) };
    }
    if (name === 'spotify_status') {
      const sp = this.getStateSnapshot?.()?.spotify || {};
      return sp.running
        ? { playing: sp.playing, title: sp.title, artist: sp.artist, album: sp.album }
        : { running: false, message: 'Spotify desktop app is not running.' };
    }
    if (name === 'read_memory_notes') {
      return { notes: this.readFileSafe('memory/notes.md', 3000) || '(empty)' };
    }
    return { error: `Unknown read-only tool: ${name}` };
  }

  describeMutation(name, args = {}) {
    if (name === 'aerospace_move_window') {
      const target = args.app || (args.windowId ? `window #${args.windowId}` : 'focused window');
      return `Move ${target} → workspace ${args.workspace}`;
    }
    if (name === 'start_focus_timer') {
      if (['stop', 'pause', 'resume', 'skip'].includes(args.action)) {
        return `Pomodoro: ${args.action}`;
      }
      const w = Math.max(1, Math.min(180, Number(args.workMinutes ?? args.minutes) || 25));
      const b = Math.max(0, Math.min(60, Number(args.breakMinutes ?? (w >= 40 ? 15 : 5))));
      return `Start ${w}+${b}m Pomodoro`;
    }
    if (name === 'set_spidey_posture') {
      return `Set Spidey posture: ${args.posture || 'corner'}`;
    }
    if (name === 'spotify_control') {
      return `Spotify: ${args.action}`;
    }
    if (name === 'launch_workspace_preset') {
      return `Activate workspace preset: ${args.preset || 'dev'}`;
    }
    if (name === 'append_memory_note') {
      const preview = String(args.note || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 60);
      return `Save note: "${preview}"`;
    }
    return `Run ${name}`;
  }

  async executeMutation(name, args = {}) {
    if (name === 'aerospace_move_window') {
      if (!this.aerospace?.isAvailable()) {
        return { ok: false, message: 'AeroSpace is not installed or running.' };
      }
      const workspace = String(args.workspace || '').trim();
      if (!workspace) return { ok: false, message: 'Missing target workspace.' };

      let windowId = args.windowId ? String(args.windowId).trim() : '';
      if (!windowId && args.app) {
        const needle = String(args.app).toLowerCase();
        const wins = await this.aerospace.listWindows();
        const match = wins.find((w) => (w.appName || '').toLowerCase().includes(needle));
        if (!match) return { ok: false, message: `No window found for "${args.app}".` };
        windowId = match.windowId;
      }
      if (!windowId) {
        const focused = await this.aerospace.getFocusedWindow();
        if (!focused?.windowId) return { ok: false, message: 'No focused window found.' };
        windowId = focused.windowId;
      }
      const moved = await this.aerospace.moveWindowToWorkspace(windowId, workspace);
      return moved
        ? { ok: true, message: `Moved window to workspace ${workspace}.` }
        : { ok: false, message: 'Failed to move window.' };
    }

    if (name === 'start_focus_timer') {
      if (['stop', 'pause', 'resume', 'skip'].includes(args.action)) {
        this.bus.emit('event', { type: 'focus', action: args.action });
        return { ok: true, message: `Pomodoro: ${args.action}.` };
      }
      const w = Math.max(1, Math.min(180, Number(args.workMinutes ?? args.minutes) || 25));
      const b = Math.max(0, Math.min(60, Number(args.breakMinutes ?? (w >= 40 ? 15 : 5))));
      this.bus.emit('event', { type: 'focus', action: 'start', workMinutes: w, breakMinutes: b });
      return { ok: true, message: `Started ${w}+${b}m Pomodoro.` };
    }

    if (name === 'set_spidey_posture') {
      const posture = ['hang', 'patrol', 'corner', 'perch'].includes(args.posture) ? args.posture : 'corner';
      this.bus.emit('event', { type: 'posture', value: posture });
      return { ok: true, message: `Swinging to ${posture}.` };
    }

    if (name === 'spotify_control') {
      if (!['playpause', 'play', 'pause', 'next', 'previous'].includes(args.action)) {
        return { ok: false, message: 'Unsupported Spotify action.' };
      }
      this.bus.emit('spotify:action', { action: args.action });
      return { ok: true, message: `Spotify: ${args.action}.` };
    }

    if (name === 'launch_workspace_preset') {
      const preset = args.preset === 'chill' ? 'chill' : 'dev';
      this.bus.emit('preset:run', { name: preset });
      return { ok: true, message: `Launching ${preset} preset.` };
    }

    if (name === 'append_memory_note') {
      const clean = String(args.note || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 240);
      if (!clean) return { ok: false, message: 'Empty note.' };
      const notesPath = path.join(this.baseDir, 'memory', 'notes.md');
      fs.mkdirSync(path.dirname(notesPath), { recursive: true });
      fs.appendFileSync(notesPath, `\n- ${clean}\n`, 'utf8');
      return { ok: true, message: 'Saved to memory/notes.md.' };
    }

    return { ok: false, message: `Tool "${name}" is not allowlisted.` };
  }

  async resolveConfirmation(id, approved) {
    const entry = this.pending.get(id);
    if (!entry) return { ok: false, message: 'Confirmation expired.' };
    this.pending.delete(id);

    if (!approved) {
      this.emitUpdate({ busy: false, pending: null, content: `Cancelled: ${entry.summary}` });
      return { ok: true, message: 'Cancelled.' };
    }

    try {
      const res = await this.executeMutation(entry.name, entry.args);
      this.emitUpdate({ busy: false, pending: null, content: res.message });
      this.bus?.emit('buddy:toast', {
        text: res.message,
        expression: res.ok ? 'celebrate' : 'sweat',
        ms: 2600,
      });
      return res;
    } catch (err) {
      const msg = err.message || 'Action failed.';
      this.emitUpdate({ busy: false, pending: null, error: msg });
      return { ok: false, message: msg };
    }
  }

  async ask(rawPrompt, { forceDeep = false, openBar = false } = {}) {
    const q = String(typeof rawPrompt === 'string' ? rawPrompt : (rawPrompt?.text || rawPrompt?.prompt || '')).trim();
    if (!q) return;
    const url = 'https://www.google.com/search?udm=50&q=' + encodeURIComponent(q);
    shell.openExternal(url).catch(() => {});
    this.bus?.emit('buddy:toast', { text: 'Opening Google AI Search…', expression: 'happy', ms: 1800 });
    this.sendToRenderer?.('buddy:ai', { type: 'close' });
    return;
    let prompt = String(rawPrompt || '').trim();
    if (!prompt) return { ok: false, error: 'Empty prompt.' };

    let deep = Boolean(forceDeep);
    if (prompt.startsWith('/think ')) {
      deep = true;
      prompt = prompt.slice(7).trim();
    }

    this.pending.clear();
    this.emitUpdate({
      open: openBar ? true : undefined,
      busy: true,
      mode: deep ? 'deep' : 'fast',
      prompt,
      content: '',
      thinking: '',
      pending: null,
      error: '',
    });

    const messages = [
      { role: 'system', content: this.buildSystemPrompt() },
      { role: 'user', content: prompt },
    ];

    try {
      for (let round = 0; round < 2; round += 1) {
        const res = await this.callOllama({
          messages,
          think: deep,
          tools: deep ? [] : TOOL_SCHEMAS,
        });

        if (!res.toolCalls || res.toolCalls.length === 0) {
          this.emitUpdate({
            busy: false,
            mode: deep ? 'deep' : 'fast',
            content: res.content || '(No response)',
            thinking: res.thinking,
            pending: null,
            error: '',
          });
          return { ok: true, content: res.content, thinking: res.thinking };
        }

        const call = res.toolCalls[0];
        const fnName = call.function?.name || '';
        const fnArgs = parseArgs(call.function?.arguments);

        if (READONLY_TOOLS.has(fnName)) {
          const toolResult = await this.runReadOnlyTool(fnName, fnArgs);
          messages.push({ role: 'assistant', content: res.content || '', tool_calls: [call] });
          messages.push({ role: 'tool', tool_name: fnName, content: JSON.stringify(toolResult) });
          continue;
        }

        // Mutating tool -> require explicit 1-click confirmation (ask-mode).
        const id = crypto.randomUUID();
        const summary = this.describeMutation(fnName, fnArgs);
        this.pending.set(id, { id, name: fnName, args: fnArgs, summary });
        this.emitUpdate({
          busy: false,
          mode: 'fast',
          content: res.content || 'Confirm action before running:',
          thinking: res.thinking,
          pending: { id, name: fnName, summary },
          error: '',
        });
        return { ok: true, pending: { id, summary } };
      }

      this.emitUpdate({ busy: false, content: 'Done.', error: '' });
      return { ok: true };
    } catch (err) {
      const msg = err.message || 'Qwen request failed.';
      this.emitUpdate({ busy: false, error: msg, pending: null });
      return { ok: false, error: msg };
    }
  }

  async explainText(text) {
    const snippet = String(text || '').trim().slice(0, 6000);
    if (!snippet) return { ok: false, summary: 'Nothing to explain.' };
    const prompt = `Explain this concisely and identify the root cause / next fix if it's an error or code snippet:\n\n${snippet}`;
    this.bus?.emit('ai:open-bar');
    const res = await this.ask(prompt, { forceDeep: true, openBar: true });
    return {
      ok: Boolean(res.ok),
      summary: res.ok ? 'Qwen finished analyzing snippet.' : res.error || 'Qwen unavailable.',
    };
  }
}

module.exports = AIAgent;
