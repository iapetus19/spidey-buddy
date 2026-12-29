(() => {
  const EXPR_FX_MAP = {
    neutral: [],
    happy: ['blush'],
    starry: ['blush', 'fx-sparkles'],
    heart: ['blush', 'fx-hearts'],
    focused: [],
    venom: ['fx-venom'],
    shock: ['fx-sense'],
    dizzy: ['fx-dizzy'],
    sleepy: ['fx-zzz'],
    sweat: ['fx-sweat'],
    celebrate: ['blush', 'fx-sparkles'],
    music: ['fx-music'],
    thinking: ['fx-question'],
  };

  const BLINKABLE = new Set(['neutral', 'focused', 'venom', 'thinking', 'sweat', 'starry']);
  const VALID_ACCESSORIES = ['glasses', 'headphones', 'wrench', 'coffee'];

  class SpideyCharacter {
    constructor(svgEl) {
      this.svg = svgEl;
      this.rootEl = document.getElementById('spidey-root');
      this.headEl = document.getElementById('spidey-head');
      this.headTiltEl = document.getElementById('spidey-head-tilt');
      this.webFaceEl = document.getElementById('spidey-web-face');
      this.lensesTrackEl = document.getElementById('spidey-lenses-track');
      this.blinkEl = document.getElementById('spidey-lenses-blink');
      this.blushEl = document.getElementById('spidey-blush');

      this.currentExpr = 'neutral';
      this.currentFlip = false;
      this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      this.gazeCurrent = { x: 0, y: 0, tilt: 0 };
      this.gazeTarget = { x: 0, y: 0, tilt: 0 };
      this.gazeRaf = null;
      this.blinkTimer = null;

      this.scheduleBlink();
    }

    setExpression(name) {
      const next = Object.prototype.hasOwnProperty.call(EXPR_FX_MAP, name) ? name : 'neutral';
      if (next === this.currentExpr) return;
      this.currentExpr = next;
      document.body.dataset.expr = next;

      this.svg.querySelectorAll('.expr').forEach((el) => {
        el.classList.toggle('active', el.dataset.expr === next);
      });

      this.svg.querySelectorAll('.fx').forEach((el) => el.classList.remove('active'));
      this.blushEl.classList.remove('active');

      for (const fxId of EXPR_FX_MAP[next]) {
        if (fxId === 'blush') {
          this.blushEl.classList.add('active');
        } else {
          document.getElementById(fxId)?.classList.add('active');
        }
      }

      if (!this.reduceMotion && this.rootEl) {
        this.rootEl.classList.remove('expr-pop');
        void this.rootEl.getBoundingClientRect();
        this.rootEl.classList.add('expr-pop');
      }
    }

    setAccessories(list = []) {
      const activeSet = new Set(Array.isArray(list) ? list : []);
      for (const name of VALID_ACCESSORIES) {
        const el = document.getElementById(`acc-${name}`);
        if (el) el.classList.toggle('active', activeSet.has(name));
      }
    }

    setFlip(flip) {
      this.currentFlip = Boolean(flip);
      this.svg.style.scale = this.currentFlip ? '-1 1' : '1 1';
    }

    updateCursor(screenX, screenY, bounds, bodyRotationDeg = 0) {
      if (this.reduceMotion || !this.headEl) return;
      const localX = screenX - (bounds?.x || 0);
      const localY = screenY - (bounds?.y || 0);
      const rect = this.headEl.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;

      const dx = localX - cx;
      const dy = localY - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const strength = Math.min(1, dist / 280);

      const rad = (-bodyRotationDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      let lx = (dx * cos - dy * sin) / dist;
      const ly = (dx * sin + dy * cos) / dist;
      if (this.currentFlip) lx = -lx;

      this.gazeTarget.x = lx * strength * 4.4;
      this.gazeTarget.y = ly * strength * 3.1;
      this.gazeTarget.tilt = lx * strength * 5.8 + ly * strength * 1.1;

      if (!this.gazeRaf) {
        this.gazeRaf = requestAnimationFrame(() => this.stepGaze());
      }
    }

    stepGaze() {
      const ease = 0.22;
      this.gazeCurrent.x += (this.gazeTarget.x - this.gazeCurrent.x) * ease;
      this.gazeCurrent.y += (this.gazeTarget.y - this.gazeCurrent.y) * ease;
      this.gazeCurrent.tilt += (this.gazeTarget.tilt - this.gazeCurrent.tilt) * ease;

      const { x, y, tilt } = this.gazeCurrent;
      if (this.lensesTrackEl) {
        this.lensesTrackEl.setAttribute('transform', `translate(${x.toFixed(2)}, ${y.toFixed(2)})`);
      }
      if (this.webFaceEl) {
        this.webFaceEl.setAttribute(
          'transform',
          `translate(${(x * 0.42).toFixed(2)}, ${(y * 0.36).toFixed(2)})`
        );
      }
      if (this.headTiltEl) {
        this.headTiltEl.setAttribute(
          'transform',
          `rotate(${tilt.toFixed(2)} 60 68) translate(${(x * 0.16).toFixed(2)}, ${(y * 0.14).toFixed(2)})`
        );
      }

      const settled =
        Math.abs(this.gazeTarget.x - x) < 0.04 &&
        Math.abs(this.gazeTarget.y - y) < 0.04 &&
        Math.abs(this.gazeTarget.tilt - tilt) < 0.04;

      if (settled) {
        this.gazeRaf = null;
      } else {
        this.gazeRaf = requestAnimationFrame(() => this.stepGaze());
      }
    }

    scheduleBlink() {
      clearTimeout(this.blinkTimer);
      if (this.reduceMotion) return;
      const delay = 2600 + Math.random() * 3800;
      this.blinkTimer = setTimeout(() => {
        if (BLINKABLE.has(this.currentExpr) && this.blinkEl) {
          this.blinkEl.classList.add('blinking');
          setTimeout(() => {
            this.blinkEl?.classList.remove('blinking');
          }, 115);
        }
        this.scheduleBlink();
      }, delay);
    }
  }

  window.SpideyCharacter = SpideyCharacter;
})();
