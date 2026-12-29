const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const MAX_BODY_BYTES = 64 * 1024;
const DEFAULT_RUNTIME_DIR = path.join(os.homedir(), '.config', 'spidey-buddy');

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

function isAuthorized(req, expectedToken) {
  if (!expectedToken) return false;
  const auth = req.headers.authorization;
  if (typeof auth !== 'string' || !auth.startsWith('Bearer ')) return false;
  const provided = auth.slice(7).trim();
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expectedToken, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let bytes = 0;
    req.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        req.destroy();
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

class EventServer {
  constructor(bus, { port = 4789, host = '127.0.0.1', runtimeDir = DEFAULT_RUNTIME_DIR, token = null } = {}) {
    this.bus = bus;
    this.port = port;
    this.host = host;
    this.runtimeDir = runtimeDir;
    this.customToken = token;
    this.token = null;
    this.server = http.createServer((req, res) => this.handleRequest(req, res));
  }

  writeRuntimeFiles() {
    fs.mkdirSync(this.runtimeDir, { recursive: true, mode: 0o700 });
    fs.chmodSync(this.runtimeDir, 0o700);
    const tokenPath = path.join(this.runtimeDir, 'token');
    const portPath = path.join(this.runtimeDir, 'port');
    fs.writeFileSync(tokenPath, `${this.token}\n`, { mode: 0o600 });
    fs.chmodSync(tokenPath, 0o600);
    fs.writeFileSync(portPath, `${this.port}\n`, { mode: 0o600 });
    fs.chmodSync(portPath, 0o600);
  }

  cleanupRuntimeFiles() {
    try {
      const tokenPath = path.join(this.runtimeDir, 'token');
      const portPath = path.join(this.runtimeDir, 'port');
      if (this.token && fs.existsSync(tokenPath)) {
        const current = fs.readFileSync(tokenPath, 'utf8').trim();
        if (current === this.token) {
          fs.unlinkSync(tokenPath);
          if (fs.existsSync(portPath)) fs.unlinkSync(portPath);
        }
      }
    } catch {
      // Ignore cleanup errors on shutdown
    }
  }

  listenOn(port) {
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        this.server.removeListener('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        this.server.removeListener('error', onError);
        resolve(this.server.address());
      };
      this.server.once('error', onError);
      this.server.once('listening', onListening);
      this.server.listen(port, this.host);
    });
  }

  async handleRequest(req, res) {
    if (req.headers.origin) {
      return sendJson(res, 403, { ok: false, error: 'Cross-origin requests forbidden' });
    }

    const hostHeader = String(req.headers.host || '').toLowerCase();
    const allowedHosts = new Set([
      `${this.host.toLowerCase()}:${this.port}`,
      `localhost:${this.port}`,
    ]);
    if (!allowedHosts.has(hostHeader)) {
      return sendJson(res, 403, { ok: false, error: 'Invalid Host header' });
    }

    if (!isAuthorized(req, this.token)) {
      return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
    }

    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', `http://${this.host}:${this.port}`).pathname;
    } catch {
      return sendJson(res, 400, { ok: false, error: 'Bad URL' });
    }

    if (req.method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, { ok: true, status: 'ok', port: this.port });
    }

    const decisionMatch = pathname.match(/^\/agent\/decision\/([^/]+)$/);
    if (req.method === 'GET' && decisionMatch) {
      let threadId;
      try {
        threadId = decodeURIComponent(decisionMatch[1]);
      } catch {
        return sendJson(res, 400, { ok: false, error: 'Invalid threadId' });
      }
      let result = null;
      this.bus.emit('agent:get-decision', threadId, (resObj) => {
        result = resObj;
      });
      if (!result) {
        return sendJson(res, 404, { ok: false, error: 'Unknown threadId' });
      }
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (req.method === 'POST' && (pathname === '/event' || pathname === '/agent')) {
      let payload;
      try {
        payload = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, err.status || 400, { ok: false, error: err.message });
      }

      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return sendJson(res, 400, { ok: false, error: 'Body must be a JSON object' });
      }

      if (pathname === '/event') {
        if (typeof payload.type !== 'string' || !payload.type.trim()) {
          return sendJson(res, 400, { ok: false, error: 'Missing string field: type' });
        }
        res.once('finish', () => {
          setImmediate(() => {
            this.bus.emit('event', payload);
            this.bus.emit(`event:${payload.type}`, payload);
          });
        });
        return sendJson(res, 200, { ok: true, received: payload.type });
      }

      this.bus.emit('agent', payload);
      return sendJson(res, 200, {
        ok: true,
        threadId: payload.threadId || payload.agent || 'agent',
        agent: payload.agent || 'unknown',
        status: payload.status || 'update',
      });
    }

    return sendJson(res, 404, { ok: false, error: 'Not found' });
  }

  async start() {
    try {
      const addr = await this.listenOn(this.port);
      this.port = addr.port;
    } catch (err) {
      if (err.code !== 'EADDRINUSE') throw err;
      console.warn(`[Server] Port ${this.port} in use; falling back to an available port`);
      const addr = await this.listenOn(0);
      this.port = addr.port;
    }

    this.token = this.customToken || crypto.randomBytes(32).toString('hex');
    this.writeRuntimeFiles();
    console.log(`[Server] Listening on http://${this.host}:${this.port}`);
  }

  stop() {
    this.cleanupRuntimeFiles();
    if (!this.server.listening) return Promise.resolve();
    return new Promise((resolve) => {
      this.server.close(() => {
        console.log('[Server] Stopped');
        resolve();
      });
      this.server.closeAllConnections?.();
    });
  }
}

module.exports = EventServer;
