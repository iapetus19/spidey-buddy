const http = require('http');

const STATUS_MAP = {
  thinking: 'thinking',
  working: 'working',
  running: 'working',
  waiting: 'waiting',
  permission: 'waiting',
  done: 'done',
  completed: 'done',
  idle: 'done',
  error: 'error',
  failed: 'error',
};

function isLoopbackUrl(raw) {
  try {
    const u = new URL(raw);
    return (
      u.protocol === 'http:' &&
      (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]')
    );
  } catch {
    return false;
  }
}

function postLoopbackCallback(urlStr, payload) {
  if (!isLoopbackUrl(urlStr)) return;
  try {
    const u = new URL(urlStr);
    const body = JSON.stringify(payload);
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port || 80,
        path: `${u.pathname}${u.search}`,
        method: 'POST',
        timeout: 2000,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (res) => res.resume()
    );
    req.on('error', () => {});
    req.write(body);
    req.end();
  } catch {}
}

module.exports = {
  name: 'agents',

  init(ctx) {
    this._ctx = ctx;
    this.threads = new Map();
    this.timers = new Map();

    const sync = () => {
      const list = Array.from(this.threads.values()).map((t) => ({
        threadId: t.threadId,
        agent: t.agent,
        status: t.status,
        title: t.title,
        prompt: t.prompt,
        decision: t.decision,
        updatedAt: t.updatedAt,
      }));
      ctx.bus.emit('agents:state', list);
    };

    const schedulePrune = (threadId, ms) => {
      clearTimeout(this.timers.get(threadId));
      this.timers.set(
        threadId,
        setTimeout(() => {
          this.threads.delete(threadId);
          this.timers.delete(threadId);
          sync();
        }, ms)
      );
    };

    this._onAgent = (payload) => {
      if (!payload || typeof payload !== 'object') return;
      const threadId = String(payload.threadId || payload.agent || 'agent').slice(0, 80);
      const agent = String(payload.agent || 'Agent').slice(0, 28);
      const rawStatus = String(payload.status || 'working').toLowerCase();
      const status = STATUS_MAP[rawStatus] || 'working';
      const title = String(payload.title || `${agent} task`).slice(0, 60);
      const prompt = String(payload.prompt || '').slice(0, 180);
      const callbackUrl =
        typeof payload.callbackUrl === 'string' && isLoopbackUrl(payload.callbackUrl)
          ? payload.callbackUrl
          : null;

      clearTimeout(this.timers.get(threadId));
      this.threads.set(threadId, {
        threadId,
        agent,
        status,
        title,
        prompt,
        callbackUrl,
        decision: status === 'waiting' ? null : this.threads.get(threadId)?.decision || null,
        updatedAt: Date.now(),
      });

      sync();

      if (status === 'waiting') {
        ctx.bus.emit('buddy:toast', {
          text: `${agent} needs approval`,
          expression: 'shock',
          ms: 4200,
        });
      } else if (status === 'done') {
        ctx.bus.emit('buddy:toast', {
          text: `${agent}: done`,
          expression: 'celebrate',
          ms: 2800,
        });
        schedulePrune(threadId, 25000);
      } else if (status === 'error') {
        ctx.bus.emit('buddy:toast', {
          text: `${agent}: failed`,
          expression: 'dizzy',
          ms: 3800,
        });
        schedulePrune(threadId, 45000);
      }
    };

    this._onDecide = ({ threadId, decision }) => {
      const entry = this.threads.get(threadId);
      if (!entry) return;
      const cleanDecision = decision === 'approved' ? 'approved' : 'denied';
      entry.decision = cleanDecision;
      entry.status = cleanDecision === 'approved' ? 'working' : 'idle';
      entry.prompt = '';
      entry.updatedAt = Date.now();
      if (entry.callbackUrl) {
        postLoopbackCallback(entry.callbackUrl, { threadId, decision: cleanDecision });
      }
      sync();
      ctx.bus.emit('buddy:toast', {
        text: `${entry.agent}: ${cleanDecision}`,
        expression: cleanDecision === 'approved' ? 'happy' : 'sweat',
        ms: 2000,
      });
      if (cleanDecision === 'denied') {
        schedulePrune(threadId, 8000);
      }
    };

    this._onGetDecision = (threadId, reply) => {
      const entry = this.threads.get(threadId);
      if (!entry) return reply(null);
      reply({
        threadId: entry.threadId,
        agent: entry.agent,
        status: entry.status,
        decision: entry.decision,
        updatedAt: entry.updatedAt,
      });
    };

    this._onDismiss = (threadId) => {
      clearTimeout(this.timers.get(threadId));
      this.timers.delete(threadId);
      this.threads.delete(threadId);
      sync();
    };

    ctx.bus.on('agent', this._onAgent);
    ctx.bus.on('agent:decide', this._onDecide);
    ctx.bus.on('agent:dismiss', this._onDismiss);
    ctx.bus.on('agent:get-decision', this._onGetDecision);
  },

  destroy() {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    if (this._ctx?.bus) {
      this._ctx.bus.removeListener('agent', this._onAgent);
      this._ctx.bus.removeListener('agent:decide', this._onDecide);
      this._ctx.bus.removeListener('agent:dismiss', this._onDismiss);
      this._ctx.bus.removeListener('agent:get-decision', this._onGetDecision);
    }
  },
};
