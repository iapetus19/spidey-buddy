(() => {
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  const easeInCubic = (t) => t * t * t;
  const easeOutBack = (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };

  class WebSaverOverlay {
    constructor(canvasEl) {
      this.canvas = canvasEl;
      this.ctx = canvasEl ? canvasEl.getContext('2d') : null;
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.cx = this.width / 2;
      this.cy = this.height / 2;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      this.state = 'idle'; // 'idle' | 'spinning' | 'holding' | 'retracting'
      this.animStart = 0;
      this.spokePhaseMs = 1750;
      this.ringPhaseMs = 2650;
      this.settleMs = 260;
      this.retractDuration = 360;
      this.rafId = null;

      this.spokes = [];
      this.rings = [];
      this.thwips = [];
      this.onSpideyPose = null;
      this.onComplete = null;
      this.onRetractDone = null;

      this.snapSnapshot = { spokeElapsed: 0, ringProgress: 0 };
      this.resize(this.width, this.height);
    }

    resize(w, h) {
      if (!this.canvas || !this.ctx) return;
      this.width = Math.max(1, Math.round(w || window.innerWidth));
      this.height = Math.max(1, Math.round(h || window.innerHeight));
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
      this.canvas.style.width = this.width + 'px';
      this.canvas.style.height = this.height + 'px';
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      if (this.state === 'holding') {
        this.cx = this.width / 2;
        this.cy = this.height / 2;
        this.buildGeometry();
        this.renderFrame({
          spokeElapsed: this.spokePhaseMs + 500,
          ringProgress: 1,
          alpha: 1,
          scale: 1,
          spideyX: this.cx,
          spideyY: this.cy,
          activeTip: null,
          nowElapsed: this.spokePhaseMs + this.ringPhaseMs + this.settleMs,
        });
      }
    }

    buildGeometry() {
      const spokeCount = 12;
      const ringCount = 8;
      const maxR = Math.hypot(
        Math.max(this.cx, this.width - this.cx),
        Math.max(this.cy, this.height - this.cy)
      ) + 34;

      // Shoot opposing anchor pairs first, like a real Spider-Man web build
      const shootOrder = [0, 6, 3, 9, 1, 7, 4, 10, 2, 8, 5, 11];
      const orderRank = new Array(spokeCount);
      shootOrder.forEach((spokeIdx, rank) => {
        orderRank[spokeIdx] = rank;
      });

      this.spokes = [];
      for (let i = 0; i < spokeCount; i += 1) {
        const angle = (i / spokeCount) * Math.PI * 2 - Math.PI / 2;
        const rank = orderRank[i];
        this.spokes.push({
          angle,
          cos: Math.cos(angle),
          sin: Math.sin(angle),
          len: maxR,
          startMs: rank * 125,
          durMs: 250,
          rank,
        });
      }

      this.rings = [];
      for (let r = 1; r <= ringCount; r += 1) {
        const t = r / ringCount;
        const radius = 44 + Math.pow(t, 1.15) * (maxR - 44);
        const sag = 0.77 + (r % 2) * 0.025;
        this.rings.push({ radius, sag });
      }

      this.thwips = [];
      for (const sp of this.spokes) {
        if (sp.rank % 3 === 0) {
          this.thwips.push({
            startMs: sp.startMs,
            durMs: 520,
            x: this.cx + sp.cos * 64,
            y: this.cy + sp.sin * 64,
            rot: (sp.cos >= 0 ? -1 : 1) * (10 + (sp.rank % 4) * 3),
          });
        }
      }
    }

    start(cx, cy, { onSpideyPose = null, onComplete = null } = {}) {
      if (!this.canvas || !this.ctx) return;
      this.stopRaf();
      this.cx = typeof cx === 'number' ? cx : this.width / 2;
      this.cy = typeof cy === 'number' ? cy : this.height / 2;
      this.onSpideyPose = onSpideyPose;
      this.onComplete = onComplete;
      this.buildGeometry();
      this.state = 'spinning';
      this.animStart = performance.now();
      this.snapSnapshot = { spokeElapsed: 0, ringProgress: 0 };
      this.canvas.classList.add('active');
      this.tick(this.animStart);
    }

    snapAway(onDone) {
      if (!this.canvas || !this.ctx || this.state === 'idle') {
        onDone?.();
        return;
      }
      this.stopRaf();
      this.onSpideyPose = null;
      this.onComplete = null;
      this.state = 'retracting';
      this.animStart = performance.now();
      this.onRetractDone = onDone || null;
      this.tick(this.animStart);
    }

    abort() {
      this.stopRaf();
      this.state = 'idle';
      this.onSpideyPose = null;
      this.onComplete = null;
      this.onRetractDone = null;
      if (this.ctx) this.ctx.clearRect(0, 0, this.width, this.height);
      this.canvas?.classList.remove('active');
    }

    stopRaf() {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    computeRingTip(ringProgress) {
      if (ringProgress <= 0 || ringProgress >= 1) return null;
      const spokeCount = this.spokes.length;
      const totalSegs = this.rings.length * spokeCount;
      const activeSegs = ringProgress * totalSegs;
      const segIndex = Math.min(totalSegs - 1, Math.floor(activeSegs));
      const t = Math.max(0, Math.min(1, activeSegs - segIndex));

      const r = Math.floor(segIndex / spokeCount);
      const s = segIndex % spokeCount;
      const ring = this.rings[r];
      const spA = this.spokes[s];
      const spB = this.spokes[(s + 1) % spokeCount];

      const x1 = this.cx + spA.cos * ring.radius;
      const y1 = this.cy + spA.sin * ring.radius;
      const x2 = this.cx + spB.cos * ring.radius;
      const y2 = this.cy + spB.sin * ring.radius;
      const ctrlX = this.cx + ((x1 + x2) * 0.5 - this.cx) * ring.sag;
      const ctrlY = this.cy + ((y1 + y2) * 0.5 - this.cy) * ring.sag;

      return {
        x: (1 - t) * (1 - t) * x1 + 2 * (1 - t) * t * ctrlX + t * t * x2,
        y: (1 - t) * (1 - t) * y1 + 2 * (1 - t) * t * ctrlY + t * t * y2,
      };
    }

    tick(now) {
      if (this.state === 'spinning') {
        const elapsed = now - this.animStart;
        const totalMs = this.spokePhaseMs + this.ringPhaseMs + this.settleMs;
        const ringElapsed = Math.max(0, elapsed - this.spokePhaseMs);
        const ringProgress = Math.min(1, ringElapsed / this.ringPhaseMs);

        this.snapSnapshot = { spokeElapsed: elapsed, ringProgress };

        let spideyX = this.cx;
        let spideyY = this.cy;
        let spideyRot = 0;
        let spideyFlip = false;
        let activeTip = null;

        if (elapsed < this.spokePhaseMs) {
          // Find the most recently fired spoke to aim & recoil Spidey toward it
          let latest = this.spokes[0];
          for (const sp of this.spokes) {
            if (elapsed >= sp.startMs && sp.startMs >= latest.startMs) latest = sp;
          }
          const local = Math.max(0, Math.min(1, (elapsed - latest.startMs) / latest.durMs));
          const recoil = Math.sin(local * Math.PI) * 9;
          spideyX = this.cx - latest.cos * recoil;
          spideyY = this.cy - latest.sin * recoil;
          spideyRot = latest.cos * 14 + latest.sin * 4;
          spideyFlip = latest.cos < 0;
        } else if (ringProgress < 1) {
          activeTip = this.computeRingTip(ringProgress);
          const orbitAngle = ringProgress * Math.PI * 2 * this.rings.length;
          const orbitR = 16;
          spideyX = this.cx + Math.cos(orbitAngle) * orbitR;
          spideyY = this.cy + Math.sin(orbitAngle) * orbitR;
          if (activeTip) {
            const dx = activeTip.x - spideyX;
            spideyFlip = dx < 0;
            spideyRot = Math.max(-16, Math.min(16, dx * 0.03));
          }
        } else {
          // Smoothly settle dead-center
          const settleT = Math.min(1, (elapsed - this.spokePhaseMs - this.ringPhaseMs) / this.settleMs);
          const k = 1 - easeOutCubic(settleT);
          spideyX = this.cx + 12 * k;
          spideyY = this.cy;
          spideyRot = 8 * k;
          spideyFlip = false;
        }

        this.onSpideyPose?.(spideyX, spideyY, spideyRot, spideyFlip);

        this.renderFrame({
          spokeElapsed: elapsed,
          ringProgress,
          alpha: 1,
          scale: 1,
          spideyX,
          spideyY,
          activeTip,
          nowElapsed: elapsed,
        });

        if (elapsed >= totalMs) {
          this.state = 'holding';
          this.stopRaf(); // 0% idle CPU once web is complete
          const done = this.onComplete;
          this.onSpideyPose = null;
          this.onComplete = null;
          done?.();
          return;
        }

        this.rafId = requestAnimationFrame((t) => this.tick(t));
        return;
      }

      if (this.state === 'retracting') {
        const raw = Math.min(1, (now - this.animStart) / this.retractDuration);
        const fade = 1 - easeInCubic(raw);
        const scale = 1 - raw * 0.18;
        this.renderFrame({
          spokeElapsed: this.snapSnapshot.spokeElapsed,
          ringProgress: this.snapSnapshot.ringProgress,
          alpha: fade,
          scale,
          spideyX: this.cx,
          spideyY: this.cy,
          activeTip: null,
          nowElapsed: -1,
        });
        if (raw >= 1) {
          this.state = 'idle';
          this.stopRaf();
          this.ctx.clearRect(0, 0, this.width, this.height);
          this.canvas.classList.remove('active');
          const cb = this.onRetractDone;
          this.onRetractDone = null;
          cb?.();
          return;
        }
        this.rafId = requestAnimationFrame((t) => this.tick(t));
      }
    }

    renderFrame({ spokeElapsed, ringProgress, alpha, scale, spideyX, spideyY, activeTip, nowElapsed }) {
      const ctx = this.ctx;
      if (!ctx) return;

      ctx.clearRect(0, 0, this.width, this.height);
      if (alpha <= 0.005) return;

      // Translucent Spider-Man comic veil: keeps desktop visible while making black ink pop
      const veilIn = Math.min(1, spokeElapsed / 700) * alpha;
      const grad = ctx.createRadialGradient(
        this.cx,
        this.cy,
        30,
        this.cx,
        this.cy,
        Math.max(this.width, this.height) * 0.72
      );
      const pal = window.__spideyWebPalette || null;
      grad.addColorStop(0, 'rgba(' + (pal?.veil0 || '255, 255, 255') + ', ' + ((pal ? 0.045 : 0.01) * veilIn).toFixed(3) + ')');
      grad.addColorStop(0.55, 'rgba(' + (pal?.veil1 || '15, 18, 26') + ', ' + (0.025 * veilIn).toFixed(3) + ')');
      grad.addColorStop(1, 'rgba(' + (pal?.veil2 || '12, 10, 16') + ', ' + (0.06 * veilIn).toFixed(3) + ')');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.width, this.height);
      if (!this.grainPattern) { const g = document.createElement("canvas"); g.width = 128; g.height = 128; const gx = g.getContext("2d"); const img = gx.createImageData(128, 128); const d = img.data; for (let i = 0; i < d.length; i += 4) { const v = Math.random() < 0.5 ? 255 : 0; d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = Math.floor(Math.random() * 85); } gx.putImageData(img, 0, 0); this.grainPattern = ctx.createPattern(g, "repeat"); }
      if (this.grainPattern) { ctx.save(); ctx.globalAlpha = 0.15 * veilIn; ctx.fillStyle = this.grainPattern; ctx.fillRect(0, 0, this.width, this.height); ctx.restore(); }

      ctx.save();
      ctx.translate(this.cx, this.cy);
      if (scale !== 1) ctx.scale(scale, scale);
      ctx.translate(-this.cx, -this.cy);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // 1. Radial black comic spokes shooting out one-by-one
      const drawSpokes = (strokeStyle, lineWidth) => {
        ctx.beginPath();
        for (const sp of this.spokes) {
          const localT = Math.max(0, Math.min(1, (spokeElapsed - sp.startMs) / sp.durMs));
          if (localT <= 0) continue;
          const dist = sp.len * easeOutCubic(localT);
          ctx.moveTo(this.cx, this.cy);
          ctx.lineTo(this.cx + sp.cos * dist, this.cy + sp.sin * dist);
        }
        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      };

      drawSpokes('rgba(' + (pal?.spokeOuterRgb || '248, 250, 255') + ', ' + ((pal?.spokeOuterAlpha ?? 0.36) * alpha).toFixed(3) + ')', pal?.spokeOuterW ?? 5.6);
      drawSpokes('rgba(' + (pal?.spokeInnerRgb || '10, 10, 14') + ', ' + ((pal?.spokeInnerAlpha ?? 0.94) * alpha).toFixed(3) + ')', pal?.spokeInnerW ?? 3.4);

      // Projectile tip glints while each spoke is actively flying out
      if (nowElapsed >= 0 && nowElapsed < this.spokePhaseMs + 260) {
        for (const sp of this.spokes) {
          const localT = (spokeElapsed - sp.startMs) / sp.durMs;
          if (localT > 0 && localT < 1) {
            const dist = sp.len * easeOutCubic(localT);
            const tx = this.cx + sp.cos * dist;
            const ty = this.cy + sp.sin * dist;
            ctx.beginPath();
            ctx.arc(tx, ty, 3.6, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(' + (pal?.glintRgb || '255, 255, 255') + ', ' + (0.92 * alpha).toFixed(3) + ')';
            ctx.fill();
          }
        }
      }

      // 2. Bold comic scalloped black web rings woven in a continuous spiral
      if (ringProgress > 0) {
        const totalSegs = this.rings.length * this.spokes.length;
        const activeSegs = ringProgress * totalSegs;

        const drawRings = (strokeStyle, lineWidth) => {
          ctx.beginPath();
          let segIdx = 0;
          for (let r = 0; r < this.rings.length; r += 1) {
            const ring = this.rings[r];
            for (let s = 0; s < this.spokes.length; s += 1) {
              const segProgress = Math.max(0, Math.min(1, activeSegs - segIdx));
              segIdx += 1;
              if (segProgress <= 0) continue;

              const spA = this.spokes[s];
              const spB = this.spokes[(s + 1) % this.spokes.length];
              const x1 = this.cx + spA.cos * ring.radius;
              const y1 = this.cy + spA.sin * ring.radius;
              const x2 = this.cx + spB.cos * ring.radius;
              const y2 = this.cy + spB.sin * ring.radius;

              const midX = (x1 + x2) * 0.5;
              const midY = (y1 + y2) * 0.5;
              const ctrlX = this.cx + (midX - this.cx) * ring.sag;
              const ctrlY = this.cy + (midY - this.cy) * ring.sag;

              ctx.moveTo(x1, y1);
              if (segProgress >= 0.999) {
                ctx.quadraticCurveTo(ctrlX, ctrlY, x2, y2);
              } else {
                const t = segProgress;
                const qx = (1 - t) * x1 + t * ctrlX;
                const qy = (1 - t) * y1 + t * ctrlY;
                const ex = (1 - t) * (1 - t) * x1 + 2 * (1 - t) * t * ctrlX + t * t * x2;
                const ey = (1 - t) * (1 - t) * y1 + 2 * (1 - t) * t * ctrlY + t * t * y2;
                ctx.quadraticCurveTo(qx, qy, ex, ey);
              }
            }
          }
          ctx.strokeStyle = strokeStyle;
          ctx.lineWidth = lineWidth;
          ctx.stroke();
        };

        drawRings('rgba(' + (pal?.ringOuterRgb || '248, 250, 255') + ', ' + ((pal?.ringOuterAlpha ?? 0.32) * alpha).toFixed(3) + ')', pal?.ringOuterW ?? 4.6);
        drawRings('rgba(' + (pal?.ringInnerRgb || '10, 10, 14') + ', ' + ((pal?.ringInnerAlpha ?? 0.92) * alpha).toFixed(3) + ')', pal?.ringInnerW ?? 2.6);
      }

      // 3. Bold comic central hub knot
      if (spokeElapsed > 120) {
        const hubA = Math.min(1, (spokeElapsed - 120) / 300) * alpha;
        ctx.beginPath();
        ctx.arc(this.cx, this.cy, 19, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(' + (pal?.hubOuterRgb || '248, 250, 255') + ', ' + ((pal?.hubOuterAlpha ?? 0.34) * hubA).toFixed(3) + ')';
        ctx.lineWidth = 4.4;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(' + (pal?.hubInnerRgb || '10, 10, 14') + ', ' + ((pal?.hubInnerAlpha ?? 0.92) * hubA).toFixed(3) + ')';
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }

      // 4. Live active shooting strand connecting Spidey -> moving weaving tip
      if (activeTip && nowElapsed >= 0) {
        ctx.beginPath();
        ctx.moveTo(spideyX, spideyY);
        ctx.lineTo(activeTip.x, activeTip.y);
        ctx.strokeStyle = pal?.strandOuter || 'rgba(10, 10, 14, 0.72)';
        ctx.lineWidth = 3.8;
        ctx.stroke();
        ctx.strokeStyle = pal?.strandInner || 'rgba(248, 252, 255, 0.94)';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(activeTip.x, activeTip.y, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = pal?.tipFill || '#ffffff';
        ctx.fill();
        ctx.strokeStyle = pal?.tipStroke || '#0a0a0e';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      // 5. Little comic "THWIP!" pop callouts during anchor shooting
      if (nowElapsed >= 0) {
        for (const tw of this.thwips) {
          const lt = (nowElapsed - tw.startMs) / tw.durMs;
          if (lt <= 0 || lt >= 1) continue;
          const popScale = lt < 0.35 ? easeOutBack(lt / 0.35) : 1;
          const fade = lt > 0.65 ? 1 - (lt - 0.65) / 0.35 : 1;
          ctx.save();
          ctx.translate(tw.x, tw.y - lt * 14);
          ctx.rotate((tw.rot * Math.PI) / 180);
          ctx.scale(popScale, popScale);
          ctx.globalAlpha = fade * alpha;
          ctx.font = '900 13px -apple-system, BlinkMacSystemFont, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineWidth = 3.6;
          ctx.strokeStyle = pal?.thwipStroke || '#0a0a0e';
          ctx.strokeText('THWIP!', 0, 0);
          ctx.fillStyle = pal?.thwipFill || '#fef08a';
          ctx.fillText('THWIP!', 0, 0);
          ctx.restore();
        }
      }

      ctx.restore();
    }
  }

  window.WebSaverOverlay = WebSaverOverlay;
})();
