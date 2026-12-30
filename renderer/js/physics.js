(() => {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  const EDGES_CW = ['top', 'right', 'bottom', 'left'];
  const EDGE_ANGLE = {
    bottom: 0,
    left: 90,
    top: 180,
    right: -90,
  };

  function shortestAngleDiff(current, target) {
    return (((target - current + 540) % 360) + 360) % 360 - 180;
  }

  class SpideyPhysics {
    constructor({ anchorEl, tiltEl, webLineEl, webShadowEl, webDotEl, onFlip, onEdgeChange }) {
      this.anchorEl = anchorEl;
      this.tiltEl = tiltEl;
      this.webLineEl = webLineEl;
      this.webShadowEl = webShadowEl;
      this.webDotEl = webDotEl;
      this.onFlip = onFlip;
      this.onEdgeChange = onEdgeChange;

      // Upright standing limbs (for normal bipedal walking on bottom edge)
      this.standLegL = document.getElementById('spidey-leg-l');
      this.standLegR = document.getElementById('spidey-leg-r');
      this.standArmL = document.getElementById('spidey-left-arm');
      this.standArmR = document.getElementById('spidey-right-arm');

      // Articulated all-fours limbs (ONLY for left wall, right wall, and ceiling)
      this.headPoseEl = document.getElementById('spidey-head-pose');
      this.crawlTorsoEl = document.getElementById('crawl-torso');
      this.crawlArmFrontEl = document.getElementById('crawl-arm-front');
      this.crawlArmBackEl = document.getElementById('crawl-arm-back');
      this.crawlLegFrontEl = document.getElementById('crawl-leg-front');
      this.crawlLegBackEl = document.getElementById('crawl-leg-back');

      this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      this.x = 700;
      this.y = 100;
      this.vx = 0;
      this.vy = 0;
      this.rotation = 180;
      this.sx = 1;
      this.sy = 1;
      this.svx = 0;
      this.svy = 0;

      // Modes: 'idle' | 'swing' | 'settle' | 'hang' | 'zip' | 'crawl' | 'grab'
      this.mode = 'hang';
      this.edge = 'top';
      this.barHeight = 32;
      this.hangThread = 30;
      this.defaultHangThread = 30;
      this.targetHangThread = 30;
      this.hangThreadVel = 0;
      this.greetTimer = null;
      this.hangAnchorX = 700;
      this.hangAngle = 0;
      this.hangAngVel = 0;

      this.frame = {
        leftX: 41,
        rightX: 1399,
        topY: 66,
        bottomY: 856,
        notchX: 720,
        hangY: 104,
      };

      this.crawlSpeed = 92;
      this.crawlDir = 1;
      this.crawlPhase = 0;
      this.crawlPaused = false;
      this.crawlEdgesRemaining = Infinity;
      this.onCrawlComplete = null;
      this.isAllFours = false;

      this.swingData = null;
      this.target = { x: this.x, y: this.y };
      this.targetMode = 'hang';
      this.targetEdge = 'top';
      this.zipWebFade = 0;
      this.zipTarget = null;
      this.onArrive = null;

      this.rafId = null;
      this.lastTime = 0;
      this.initialized = false;
    }

    setFrame(frame, barHeight, threadLength = 30, crawlSpeed = 92) {
      this.frame = { ...frame };
      const nextBar = Number(barHeight);
      this.barHeight = Number.isFinite(nextBar) && nextBar >= 0 ? nextBar : 32;
      const baseLen = Math.max(18, Number(threadLength) || 30);
      this.defaultHangThread = baseLen;
      if (!this.greetTimer) {
        this.hangThread = baseLen;
        this.targetHangThread = baseLen;
      }
      this.crawlSpeed = Math.max(40, Number(crawlSpeed) || 92);
    }

    setEdge(edge) {
      if (this.edge === edge) return;
      this.edge = edge;
      this.anchorEl.dataset.edge = edge;
      this.onEdgeChange?.(edge);
    }

    setAllFours(active) {
      const next = Boolean(active);
      this.isAllFours = next;
      this.anchorEl.classList.toggle('is-allfours', next);
      if (next) {
        this.resetStandLimbs();
        this.applyCrawlLimbs(this.crawlPhase);
      } else {
        this.resetCrawlLimbs();
      }
    }

    resetStandLimbs() {
      this.standLegL?.setAttribute('transform', 'rotate(6 49 95)');
      this.standLegR?.setAttribute('transform', 'rotate(-6 71 95)');
      this.standArmL?.removeAttribute('transform');
      this.standArmR?.removeAttribute('transform');
    }

    applyWalkLimbs(phase) {
      // Cute grounded chibi step on bottom edge: alternate foot lift, legs never cross
      const s = Math.sin(phase);
      const liftL = Math.max(0, s) * 4.2;
      const liftR = Math.max(0, -s) * 4.2;
      const legL = 6 + s * 9;
      const legR = -6 + s * 9;
      const armL = -s * 14;
      const armR = s * 14;

      this.standLegL?.setAttribute(
        'transform',
        `translate(0, ${(-liftL).toFixed(2)}) rotate(${legL.toFixed(1)} 49 95)`
      );
      this.standLegR?.setAttribute(
        'transform',
        `translate(0, ${(-liftR).toFixed(2)}) rotate(${legR.toFixed(1)} 71 95)`
      );
      this.standArmL?.setAttribute('transform', `rotate(${armL.toFixed(1)} 44 77)`);
      this.standArmR?.setAttribute('transform', `rotate(${armR.toFixed(1)} 76 77)`);
    }

    resetCrawlLimbs() {
      this.headPoseEl?.removeAttribute('transform');
      this.crawlTorsoEl?.removeAttribute('transform');
      this.crawlArmFrontEl?.removeAttribute('transform');
      this.crawlArmBackEl?.removeAttribute('transform');
      this.crawlLegFrontEl?.removeAttribute('transform');
      this.crawlLegBackEl?.removeAttribute('transform');
    }

    applyCrawlLimbs(phase) {
      if (!this.isAllFours) return;
      const s1 = Math.sin(phase);
      const s2 = Math.sin(phase + Math.PI);

      // Pure joint-locked rotations around shoulder/hip sockets — limbs NEVER detach from torso!
      this.crawlArmFrontEl?.setAttribute('transform', `rotate(${(-s1 * 22).toFixed(1)} 60 88)`);
      this.crawlLegBackEl?.setAttribute('transform', `rotate(${(s1 * 20).toFixed(1)} 30 89)`);
      this.crawlArmBackEl?.setAttribute('transform', `rotate(${(-s2 * 22).toFixed(1)} 64 88)`);
      this.crawlLegFrontEl?.setAttribute('transform', `rotate(${(s2 * 20).toFixed(1)} 34 90)`);

      const bob = -Math.abs(s1) * 1.4;
      this.crawlTorsoEl?.setAttribute('transform', `translate(0, ${bob.toFixed(2)})`);

      // Cohesive head tucked cleanly onto shoulders, looking slightly forward along wall/ceiling
      if (this.headPoseEl) {
        this.headPoseEl.setAttribute(
          'transform',
          `translate(17, ${(30 + bob * 0.7).toFixed(2)}) translate(60, 46) scale(0.76) rotate(12) translate(-60, -46)`
        );
      }
    }

    snapTo(x, y, posture = 'hang', edge = null) {
      this.x = x;
      this.y = y;
      this.vx = 0;
      this.vy = 0;
      this.sx = 1;
      this.sy = 1;
      this.svx = 0;
      this.svy = 0;
      this.swingData = null;
      this.zipWebFade = 0;
      this.initialized = true;
      this.anchorEl.classList.remove('is-crawling', 'is-grabbed', 'is-airborne', 'is-web-saver');

      if (posture === 'hang') {
        this.cancelGreet();
        this.mode = 'hang';
        this.hangAnchorX = x;
        this.hangAngle = 0;
        this.hangAngVel = 0;
        this.hangThread = this.defaultHangThread;
        this.targetHangThread = this.defaultHangThread;
        this.hangThreadVel = 0;
        this.rotation = 180;
        this.setEdge('top');
        this.setAllFours(false);
        this.resetStandLimbs();
        this.anchorEl.classList.add('is-hanging');
        this.renderHangWeb();
      } else {
        const resolvedEdge = edge || 'bottom';
        this.mode = 'idle';
        this.rotation = EDGE_ANGLE[resolvedEdge] ?? 0;
        this.setEdge(resolvedEdge);
        // Upright on bottom floor, all-fours cling on side walls & ceiling.
        this.setAllFours(resolvedEdge !== 'bottom');
        if (resolvedEdge === 'bottom') this.resetStandLimbs();
        this.anchorEl.classList.remove('is-hanging');
        this.hideWeb();
      }

      this.applyTransforms();
      this.stopLoop();
    }

    swingTo(targetX, targetY, { targetMode = 'corner', targetEdge = null, duration = null, onArrive = null } = {}) {
      const resolvedEdge =
        targetEdge || (targetMode === 'hang' ? 'top' : 'bottom');

      if (this.reduceMotion || !this.initialized) {
        this.snapTo(targetX, targetY, targetMode === 'hang' ? 'hang' : 'corner', resolvedEdge);
        onArrive?.();
        return;
      }

      const dist = Math.hypot(targetX - this.x, targetY - this.y);
      if (dist < 18 && ((targetMode === 'hang') === (this.mode === 'hang'))) {
        this.setEdge(resolvedEdge);
        onArrive?.();
        return;
      }

      const startX = this.x;
      const startY = this.y;
      const anchorY = 0;
      const anchorX = targetMode === 'hang'
        ? targetX
        : Math.round((startX + targetX) / 2);

      const startDx = startX - anchorX;
      const startDy = startY - anchorY;
      const targetDx = targetX - anchorX;
      const targetDy = targetY - anchorY;

      const r0 = Math.max(40, Math.hypot(startDx, startDy));
      const r1 = Math.max(40, Math.hypot(targetDx, targetDy));
      const theta0 = Math.atan2(startDx, Math.max(20, startDy));
      const theta1 = Math.atan2(targetDx, Math.max(20, targetDy));

      const resolvedDuration = typeof duration === 'number' ? clamp(duration, 0.25, 2.2) : clamp(0.42 + dist / 1450, 0.44, 0.88);

      this.swingData = {
        elapsed: 0,
        duration: resolvedDuration,
        anchorX,
        anchorY,
        r0,
        r1,
        theta0,
        theta1,
        sag: clamp(dist * 0.08, 12, 54),
      };
      this.target = { x: targetX, y: targetY };
      this.targetMode = targetMode;
      this.targetEdge = resolvedEdge;
      this.onArrive = onArrive;
      this.zipWebFade = 0;
      this.mode = 'swing';

      this.setAllFours(false);
      this.standLegL?.removeAttribute('transform');
      this.standLegR?.removeAttribute('transform');
      this.standArmL?.removeAttribute('transform');
      this.standArmR?.removeAttribute('transform');
      this.onFlip?.(targetX < startX);
      this.anchorEl.classList.add('is-airborne');
      this.anchorEl.classList.remove('is-hanging', 'is-crawling', 'is-grabbed', 'is-web-saver');

      this.sx = 0.88;
      this.sy = 1.14;
      this.startLoop();
    }

    zipTo(targetX, targetY, { targetMode = null, targetEdge = null, onArrive = null } = {}) {
      const nextMode = targetMode || (this.mode === 'hang' ? 'hang' : 'corner');
      const resolvedEdge = targetEdge || (nextMode === 'hang' ? 'top' : this.edge || 'bottom');
      if (this.reduceMotion) {
        this.snapTo(targetX, targetY, nextMode, resolvedEdge);
        onArrive?.();
        return;
      }

      this.setAllFours(false);
      this.resetStandLimbs();
      this.onFlip?.(targetX < this.x);
      this.swingData = null;
      this.target = { x: targetX, y: targetY };
      this.targetMode = nextMode;
      this.targetEdge = resolvedEdge;
      this.onArrive = onArrive;
      this.zipTarget = { x: targetX, y: targetY };
      this.zipWebFade = 1;
      this.mode = 'zip';
      this.anchorEl.classList.remove('is-crawling', 'is-grabbed');
      this.anchorEl.classList.toggle('is-airborne', nextMode !== 'hang');
      this.sx = 1.18;
      this.sy = 0.86;
      this.startLoop();
    }

    startCrawl({ edge = null, dir = 1, maxEdges = Infinity, onComplete = null } = {}) {
      const chosenEdge = edge || this.closestEdgeTo(this.x, this.y).edge;
      const entry = this.projectOntoEdge(this.x, this.y, chosenEdge);

      this.crawlDir = dir >= 0 ? 1 : -1;
      this.crawlEdgesRemaining = maxEdges;
      this.onCrawlComplete = onComplete;
      this.crawlPaused = false;

      const begin = () => {
        this.mode = 'crawl';
        this.setEdge(chosenEdge);
        this.x = entry.x;
        this.y = entry.y;
        this.rotation = EDGE_ANGLE[chosenEdge] ?? 0;
        this.onFlip?.(this.crawlDir > 0);
        // All-fours ONLY on side walls & ceiling — bottom edge walks upright!
        this.setAllFours(chosenEdge !== 'bottom');
        this.hideWeb();
        this.anchorEl.classList.remove('is-hanging', 'is-airborne', 'is-grabbed');
        this.anchorEl.classList.toggle('is-crawling', !this.crawlPaused);
        this.startLoop();
      };

      const dist = Math.hypot(entry.x - this.x, entry.y - this.y);
      if (dist > 36 || this.mode === 'hang') {
        this.swingTo(entry.x, entry.y, {
          targetMode: 'corner',
          targetEdge: chosenEdge,
          onArrive: begin,
        });
      } else {
        begin();
      }
    }

    setCrawlPaused(paused) {
      const next = Boolean(paused);
      if (this.crawlPaused === next) return;
      this.crawlPaused = next;
      if (this.mode === 'crawl') {
        this.anchorEl.classList.toggle('is-crawling', !next);
        if (next) {
          if (this.edge === 'bottom') this.resetStandLimbs();
          this.stopLoop();
        } else {
          this.startLoop();
        }
      }
    }

    rappelGreet({ targetY, durationMs = 6000, wave = true, onFinish = null } = {}) {
      this.cancelGreet();
      const f = this.frame;
      const dropY = Math.max(f.hangY + 120, Math.round(targetY || 380));
      const dropThread = Math.max(120, dropY - this.barHeight - 42);

      this.swingData = null;
      this.onArrive = null;
      this.onCrawlComplete = null;
      this.mode = 'hang';
      this.setEdge('top');
      this.setAllFours(false);
      this.resetStandLimbs();
      this.standArmR?.removeAttribute('transform');

      this.hangAnchorX = f.notchX;
      this.hangThread = 0;
      this.targetHangThread = dropThread;
      this.hangThreadVel = 0;
      this.hangAngle = 0.06;
      this.hangAngVel = 0.95;
      this.x = f.notchX;
      this.y = this.barHeight + 42;
      this.rotation = 180;

      this.anchorEl.classList.remove('is-crawling', 'is-grabbed', 'is-airborne');
      this.anchorEl.classList.add('is-hanging');
      if (wave) this.anchorEl.classList.add('is-waving');
      this.renderHangWeb();
      this.applyTransforms();
      this.startLoop();

      this.greetTimer = setTimeout(() => {
        this.greetTimer = null;
        this.anchorEl.classList.remove('is-waving');
        this.targetHangThread = this.defaultHangThread;
        this.startLoop();
        onFinish?.();
      }, durationMs);
    }

    cancelGreet() {
      if (this.greetTimer) {
        clearTimeout(this.greetTimer);
        this.greetTimer = null;
      }
      this.anchorEl.classList.remove('is-waving');
      this.targetHangThread = this.defaultHangThread;
    }

    startGrab() {
      this.cancelGreet();
      this.swingData = null;
      this.onArrive = null;
      this.onCrawlComplete = null;
      this.mode = 'grab';
      this.vx = 0;
      this.vy = 0;
      this.setAllFours(false);
      this.resetStandLimbs();
      this.hideWeb();
      this.anchorEl.classList.remove('is-hanging', 'is-crawling', 'is-airborne', 'is-web-saver');
      this.anchorEl.classList.add('is-grabbed');
      this.startLoop();
    }

    moveGrab(x, y, vx = 0, vy = 0) {
      if (this.mode !== 'grab') return;
      this.x = x;
      this.y = y;
      this.vx = vx;
      this.vy = vy;
      this.applyTransforms();
    }

    releaseGrab(vx = 0, vy = 0) {
      this.anchorEl.classList.remove('is-grabbed');
      const f = this.frame;
      const speed = Math.hypot(vx, vy);
      const dizzy = speed > 950;

      const projX = clamp(this.x + vx * 0.16, f.leftX, f.rightX);
      const projY = clamp(this.y + vy * 0.16, f.topY, f.bottomY);

      if (Math.abs(projX - f.notchX) < 170 && projY < this.barHeight + 175) {
        this.swingTo(f.notchX, f.hangY, { targetMode: 'hang', targetEdge: 'top' });
        return { posture: 'hang', edge: 'top', dizzy, snappedNotch: true };
      }

      const nearest = this.closestEdgeTo(projX, projY);
      this.swingTo(nearest.x, nearest.y, {
        targetMode: 'corner',
        targetEdge: nearest.edge,
      });
      return { posture: 'corner', edge: nearest.edge, dizzy, snappedNotch: false };
    }

    closestEdgeTo(x, y) {
      const f = this.frame;
      const cx = clamp(x, f.leftX, f.rightX);
      const cy = clamp(y, f.topY, f.bottomY);
      const candidates = [
        { edge: 'top', x: cx, y: f.topY, d: Math.abs(y - f.topY) },
        { edge: 'bottom', x: cx, y: f.bottomY, d: Math.abs(y - f.bottomY) },
        { edge: 'left', x: f.leftX, y: cy, d: Math.abs(x - f.leftX) },
        { edge: 'right', x: f.rightX, y: cy, d: Math.abs(x - f.rightX) },
      ];
      candidates.sort((a, b) => a.d - b.d);
      return candidates[0];
    }

    projectOntoEdge(x, y, edge) {
      const f = this.frame;
      const cx = clamp(x, f.leftX, f.rightX);
      const cy = clamp(y, f.topY, f.bottomY);
      if (edge === 'top') return { x: cx, y: f.topY };
      if (edge === 'right') return { x: f.rightX, y: cy };
      if (edge === 'left') return { x: f.leftX, y: cy };
      return { x: cx, y: f.bottomY };
    }

    holdAtCenter(cx, cy, { onArrive = null } = {}) {
      this.cancelGreet();
      this.onCrawlComplete = null;
      if (this.reduceMotion || !this.initialized) {
        this.x = cx;
        this.y = cy;
        this.vx = 0;
        this.vy = 0;
        this.rotation = 0;
        this.mode = 'idle';
        this.setAllFours(false);
        this.resetStandLimbs();
        this.hideWeb();
        this.anchorEl.classList.remove('is-hanging', 'is-crawling', 'is-grabbed', 'is-airborne');
        this.anchorEl.classList.add('is-web-saver');
        this.applyTransforms();
        this.stopLoop();
        onArrive?.();
        return;
      }
      this.swingTo(cx, cy, {
        targetMode: 'web-center',
        targetEdge: 'bottom',
        duration: 0.78,
        onArrive,
      });
    }

    setWebSpinPose(x, y, rotation = 0) {
      if (this.mode !== 'idle') return;
      this.x = x;
      this.y = y;
      this.rotation = rotation;
      this.applyTransforms();
    }

    nudgeSway(velocity = 2.2) {
      if (this.reduceMotion || this.mode !== 'hang') return;
      this.hangAngVel += velocity;
      this.startLoop();
    }

    bounceHappy() {
      if (this.reduceMotion) return;
      this.sx = 1.16;
      this.sy = 0.84;
      if (this.mode === 'hang') this.hangAngVel += 1.6;
      this.startLoop();
    }

    startLoop() {
      if (this.rafId !== null) return;
      this.lastTime = performance.now();
      this.rafId = requestAnimationFrame((now) => this.step(now));
    }

    stopLoop() {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    step(now) {
      const dt = clamp((now - this.lastTime) / 1000, 0.001, 0.05);
      this.lastTime = now;

      if (this.mode === 'swing' && this.swingData) {
        this.stepSwing(dt);
      } else if (this.mode === 'settle') {
        this.stepSettle(dt);
      } else if (this.mode === 'hang') {
        this.stepHang(dt);
      } else if (this.mode === 'zip') {
        this.stepZip(dt);
      } else if (this.mode === 'crawl') {
        this.stepCrawl(dt);
      } else if (this.mode === 'grab') {
        const targetRot = clamp(this.vx * 0.025, -28, 28);
        this.rotation += shortestAngleDiff(this.rotation, targetRot) * Math.min(1, dt * 14);
      }

      const sk = 220;
      const sc = 16;
      this.svx += ((1 - this.sx) * sk - this.svx * sc) * dt;
      this.svy += ((1 - this.sy) * sk - this.svy * sc) * dt;
      this.sx += this.svx * dt;
      this.sy += this.svy * dt;

      this.applyTransforms();

      const scaleSettled =
        Math.abs(1 - this.sx) < 0.004 &&
        Math.abs(1 - this.sy) < 0.004 &&
        Math.abs(this.svx) < 0.02 &&
        Math.abs(this.svy) < 0.02;

      if (this.mode === 'idle' && scaleSettled) {
        this.sx = 1;
        this.sy = 1;
        this.applyTransforms();
        this.stopLoop();
        return;
      }

      if (this.mode === 'crawl' && this.crawlPaused && scaleSettled) {
        this.stopLoop();
        return;
      }

      if (
        this.mode === 'hang' &&
        scaleSettled &&
        Math.abs(this.hangAngle) < 0.002 &&
        Math.abs(this.hangAngVel) < 0.005 &&
        Math.abs(this.targetHangThread - this.hangThread) < 0.5 &&
        Math.abs(this.hangThreadVel) < 1
      ) {
        this.hangAngle = 0;
        this.hangAngVel = 0;
        this.sx = 1;
        this.sy = 1;
        this.rotation = 180;
        this.renderHangWeb();
        this.applyTransforms();
        this.stopLoop();
        return;
      }

      this.rafId = requestAnimationFrame((t) => this.step(t));
    }

    stepCrawl(dt) {
      if (this.crawlPaused) return;
      const f = this.frame;
      const dist = this.crawlSpeed * dt;
      const stepDist = dist * this.crawlDir;
      let hitCorner = false;

      if (this.edge === 'top') {
        this.x += stepDist;
        this.y = f.topY;
        if (this.crawlDir > 0 && this.x >= f.rightX) {
          this.x = f.rightX;
          hitCorner = true;
        } else if (this.crawlDir < 0 && this.x <= f.leftX) {
          this.x = f.leftX;
          hitCorner = true;
        }
      } else if (this.edge === 'right') {
        this.x = f.rightX;
        this.y += stepDist;
        if (this.crawlDir > 0 && this.y >= f.bottomY) {
          this.y = f.bottomY;
          hitCorner = true;
        } else if (this.crawlDir < 0 && this.y <= f.topY) {
          this.y = f.topY;
          hitCorner = true;
        }
      } else if (this.edge === 'bottom') {
        this.x -= stepDist;
        this.y = f.bottomY;
        if (this.crawlDir > 0 && this.x <= f.leftX) {
          this.x = f.leftX;
          hitCorner = true;
        } else if (this.crawlDir < 0 && this.x >= f.rightX) {
          this.x = f.rightX;
          hitCorner = true;
        }
      } else if (this.edge === 'left') {
        this.x = f.leftX;
        this.y -= stepDist;
        if (this.crawlDir > 0 && this.y <= f.topY) {
          this.y = f.topY;
          hitCorner = true;
        } else if (this.crawlDir < 0 && this.y >= f.bottomY) {
          this.y = f.bottomY;
          hitCorner = true;
        }
      }

      // Advance phase proportional to distance traveled.
      this.crawlPhase += dist * 0.13;
      if (this.edge === 'bottom') {
        if (this.isAllFours) this.setAllFours(false);
        this.applyWalkLimbs(this.crawlPhase);
      } else {
        if (!this.isAllFours) this.setAllFours(true);
        this.applyCrawlLimbs(this.crawlPhase);
      }

      if (hitCorner) {
        const idx = EDGES_CW.indexOf(this.edge);
        const nextEdge = EDGES_CW[(idx + (this.crawlDir > 0 ? 1 : 3)) % 4];
        this.setEdge(nextEdge);
        this.setAllFours(nextEdge !== 'bottom');
        if (nextEdge === 'bottom') this.resetStandLimbs();

        if (Number.isFinite(this.crawlEdgesRemaining)) {
          this.crawlEdgesRemaining -= 1;
          if (this.crawlEdgesRemaining <= 0) {
            this.anchorEl.classList.remove('is-crawling');
            if (nextEdge === 'bottom') this.resetStandLimbs();
            const done = this.onCrawlComplete;
            this.onCrawlComplete = null;
            this.mode = 'idle';
            done?.();
            return;
          }
        }
      }

      const targetAngle = EDGE_ANGLE[this.edge] ?? 0;
      this.rotation += shortestAngleDiff(this.rotation, targetAngle) * Math.min(1, dt * 12);
    }

    stepSwing(dt) {
      const s = this.swingData;
      s.elapsed += dt;
      const rawT = clamp(s.elapsed / s.duration, 0, 1);
      const releaseT = 0.8;

      if (rawT < releaseT) {
        const u = easeInOutCubic(rawT / releaseT);
        const theta = s.theta0 + (s.theta1 - s.theta0) * u;
        const r = s.r0 + (s.r1 - s.r0) * u + s.sag * Math.sin(Math.PI * u);

        const nextX = s.anchorX + r * Math.sin(theta);
        const nextY = s.anchorY + r * Math.cos(theta);
        this.vx = (nextX - this.x) / dt;
        this.vy = (nextY - this.y) / dt;
        this.x = nextX;
        this.y = nextY;

        const targetRot =
          this.targetMode === 'hang'
            ? 180
            : this.targetEdge === 'top'
              ? 180
              : clamp(-theta * 40 + this.vx * 0.015, -36, 36);
        this.rotation += shortestAngleDiff(this.rotation, targetRot) * Math.min(1, dt * 9);

        const dx = s.anchorX - this.x;
        const dy = s.anchorY - this.y;
        const d = Math.hypot(dx, dy) || 1;
        this.drawWeb(this.x + (dx / d) * 26, this.y + (dy / d) * 26, s.anchorX, s.anchorY, 1);
      } else {
        this.swingData = null;
        if (this.targetMode === 'hang') {
          this.mode = 'hang';
          this.setEdge('top');
          this.setAllFours(false);
          this.resetStandLimbs();
          this.hangAnchorX = this.target.x;
          const arm = Math.max(60, this.target.y);
          this.hangAngle = clamp((this.x - this.hangAnchorX) / arm, -0.42, 0.42);
          this.hangAngVel = clamp(this.vx / arm, -3.2, 3.2);
          this.anchorEl.classList.remove('is-airborne');
          this.anchorEl.classList.add('is-hanging');
          this.sx = 0.94;
          this.sy = 1.08;
          this.onArrive?.();
          this.onArrive = null;
        } else {
          this.hideWeb();
          this.mode = 'settle';
        }
      }
    }

    stepSettle(dt) {
      const k = 240;
      const c = 19;
      this.vx += ((this.target.x - this.x) * k - this.vx * c) * dt;
      this.vy += ((this.target.y - this.y) * k - this.vy * c) * dt;
      this.x += this.vx * dt;
      this.y += this.vy * dt;

      const targetAngle = EDGE_ANGLE[this.targetEdge] ?? 0;
      this.rotation += shortestAngleDiff(this.rotation, targetAngle) * Math.min(1, dt * 12);

      const arrived =
        Math.abs(this.target.x - this.x) < 1.2 &&
        Math.abs(this.target.y - this.y) < 1.2 &&
        Math.abs(this.vx) < 14 &&
        Math.abs(this.vy) < 14;

      if (arrived) {
        this.x = this.target.x;
        this.y = this.target.y;
        this.vx = 0;
        this.vy = 0;
        this.rotation = targetAngle;
        if (this.targetMode === 'web-center') {
          this.setAllFours(false);
          this.resetStandLimbs();
          this.mode = 'idle';
          this.anchorEl.classList.remove('is-airborne', 'is-hanging');
          this.anchorEl.classList.add('is-web-saver');
        } else {
          this.setEdge(this.targetEdge);
          this.setAllFours(this.targetEdge !== 'bottom');
          if (this.targetEdge === 'bottom') this.resetStandLimbs();
          this.mode = 'idle';
          this.anchorEl.classList.remove('is-airborne');
        }
        this.sx = 1.18;
        this.sy = 0.82;
        this.svx = 0;
        this.svy = 0;
        this.onArrive?.();
        this.onArrive = null;
      }
    }

    stepZip(dt) {
      const k = 340;
      const c = 28;
      this.vx += ((this.target.x - this.x) * k - this.vx * c) * dt;
      this.vy += ((this.target.y - this.y) * k - this.vy * c) * dt;
      this.x += this.vx * dt;
      this.y += this.vy * dt;

      if (this.targetMode === 'hang') {
        this.hangAnchorX = this.x;
        this.rotation += shortestAngleDiff(this.rotation, 180) * Math.min(1, dt * 14);
        this.renderHangWeb();
      } else {
        const targetAngle = EDGE_ANGLE[this.targetEdge] ?? 0;
        this.rotation += shortestAngleDiff(this.rotation, targetAngle) * Math.min(1, dt * 12);
        this.zipWebFade = Math.max(0, this.zipWebFade - dt * 4.5);
        if (this.zipTarget && this.zipWebFade > 0.02) {
          this.drawWeb(this.x, this.y - 6, this.zipTarget.x, this.zipTarget.y - 6, this.zipWebFade);
        } else {
          this.hideWeb();
        }
      }

      const settled =
        Math.abs(this.target.x - this.x) < 1.2 &&
        Math.abs(this.target.y - this.y) < 1.2 &&
        Math.abs(this.vx) < 18 &&
        Math.abs(this.vy) < 18;

      if (settled) {
        this.x = this.target.x;
        this.y = this.target.y;
        this.vx = 0;
        this.vy = 0;
        if (this.targetMode === 'hang') {
          this.hangAnchorX = this.x;
          this.hangAngle = 0;
          this.hangAngVel = 0;
          this.rotation = 180;
          this.setEdge('top');
          this.setAllFours(false);
          this.resetStandLimbs();
          this.mode = 'hang';
          this.anchorEl.classList.add('is-hanging');
          this.renderHangWeb();
        } else {
          this.rotation = EDGE_ANGLE[this.targetEdge] ?? 0;
          this.setEdge(this.targetEdge);
          this.setAllFours(this.targetEdge !== 'bottom');
          if (this.targetEdge === 'bottom') this.resetStandLimbs();
          this.mode = 'idle';
          this.anchorEl.classList.remove('is-airborne', 'is-hanging');
          this.hideWeb();
          this.sx = 1.12;
          this.sy = 0.88;
        }
        this.onArrive?.();
        this.onArrive = null;
      }
    }

    stepHang(dt) {
      // Smooth spring on silk thread length (rappels down to mid-screen & reels back up)
      const tk = 36;
      const tc = 9.2;
      this.hangThreadVel += ((this.targetHangThread - this.hangThread) * tk - this.hangThreadVel * tc) * dt;
      this.hangThread = Math.max(0, this.hangThread + this.hangThreadVel * dt);

      const omega = 4.4;
      const zeta = 0.26;
      const accel = -omega * omega * this.hangAngle - 2 * zeta * omega * this.hangAngVel;
      this.hangAngVel += accel * dt;
      this.hangAngle += this.hangAngVel * dt;

      const arm = this.barHeight + this.hangThread + 42;
      this.x = this.hangAnchorX + arm * Math.sin(this.hangAngle);
      this.y = arm * Math.cos(this.hangAngle);
      this.rotation = 180 - (this.hangAngle * 180) / Math.PI;
      this.renderHangWeb();
    }

    renderHangWeb() {
      const rad = (this.rotation * Math.PI) / 180;
      const attachX = this.x - 40 * Math.sin(rad);
      const attachY = this.y + 40 * Math.cos(rad);
      this.drawWeb(attachX, attachY, this.hangAnchorX, 0, 1);
    }

    drawWeb(x1, y1, x2, y2, opacity) {
      const op = String(clamp(opacity, 0, 1).toFixed(2));
      for (const el of [this.webLineEl, this.webShadowEl]) {
        el.setAttribute('x1', x1.toFixed(1));
        el.setAttribute('y1', y1.toFixed(1));
        el.setAttribute('x2', x2.toFixed(1));
        el.setAttribute('y2', y2.toFixed(1));
        el.setAttribute('opacity', op);
      }
      this.webDotEl.setAttribute('cx', x2.toFixed(1));
      this.webDotEl.setAttribute('cy', y2.toFixed(1));
      this.webDotEl.setAttribute('opacity', y2 <= 1 ? '0' : op);
    }

    hideWeb() {
      this.webLineEl.setAttribute('opacity', '0');
      this.webShadowEl.setAttribute('opacity', '0');
      this.webDotEl.setAttribute('opacity', '0');
    }

    applyTransforms() {
      this.anchorEl.style.transform = `translate3d(${this.x.toFixed(1)}px, ${this.y.toFixed(1)}px, 0)`;
      this.tiltEl.style.transform = `rotate(${this.rotation.toFixed(2)}deg) scale(${this.sx.toFixed(3)}, ${this.sy.toFixed(3)})`;
    }
  }

  window.SpideyPhysics = SpideyPhysics;
})();
