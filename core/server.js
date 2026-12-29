const http = require('http');

const MAX_BODY_BYTES = 64 * 1024;

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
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
  constructor(bus, { port = 4789, host = '127.0.0.1' } = {}) {
    this.bus = bus;
    this.port = port;
    this.host = host;
    this.server = http.createServer((req, res) => this.handleRequest(req, res));
  }

  async handleRequest(req, res) {
    // Block cross-origin browser requests from hitting the local daemon.
    if (req.headers.origin) {
      return sendJson(res, 403, { ok: false, error: 'Cross-origin requests forbidden' });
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
        this.bus.emit('event', payload);
        this.bus.emit(`event:${payload.type}`, payload);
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

  start() {
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        this.server.removeListener('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        this.server.removeListener('error', onError);
        console.log(`[Server] Listening on http://${this.host}:${this.port}`);
        resolve();
      };
      this.server.once('error', onError);
      this.server.once('listening', onListening);
      this.server.listen(this.port, this.host);
    });
  }

  stop() {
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
