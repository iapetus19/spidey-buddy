(() => {
  const anchorEl = document.getElementById('buddy-anchor');
  const uiEl = document.getElementById('buddy-ui');
  const tiltEl = document.getElementById('buddy-tilt');
  const webLineEl = document.getElementById('web-line');
  const webShadowEl = document.getElementById('web-shadow');
  const webDotEl = document.getElementById('web-anchor-dot');
  const backdropEl = document.getElementById('menu-backdrop');
  const radialMenuEl = document.getElementById('radial-menu');
  const radialWedgesEl = document.getElementById('radial-wedges');
  const radialCenterEl = document.getElementById('radial-center');
  const radialHintEl = document.getElementById('radial-hint');
  const hoverCloudEl = document.getElementById('hover-cloud');
  const agentCardsEl = document.getElementById('agent-cards');
  const flowPromptEl = document.getElementById('flow-prompt');
  const flowTitleEl = document.getElementById('flow-title');
  const pomoPanelEl = document.getElementById('pomo-panel');
  const pomoLiveEl = document.getElementById('pomo-live');
  const pomoSetupEl = document.getElementById('pomo-setup');
  const pomoPresetsEl = document.getElementById('pomo-presets');
  const pomoPhasePillEl = document.getElementById('pomo-phase-pill');
  const pomoCycleEl = document.getElementById('pomo-cycle-label');
  const pomoClockEl = document.getElementById('pomo-clock');
  const pomoPauseBtn = document.getElementById('pomo-pause-btn');
  const pomoPlusBtn = document.getElementById('pomo-plus-btn');
  const pomoSkipBtn = document.getElementById('pomo-skip-btn');
  const pomoStopBtn = document.getElementById('pomo-stop-btn');
  const pomoWorkIn = document.getElementById('pomo-work-in');
  const pomoRestIn = document.getElementById('pomo-rest-in');
  const pomoRepeatIn = document.getElementById('pomo-repeat-in');
  const pomoStartBtn = document.getElementById('pomo-start-btn');
  const sayEl = document.getElementById('say');
  const comicBubbleEl = document.getElementById('comic-bubble');
  const comicTextEl = document.getElementById('comic-text');
  const shelfPanelEl = document.getElementById('shelf-panel');
  const shelfListEl = document.getElementById('shelf-list');
  const shelfDropWellEl = document.getElementById('shelf-drop-well');
  const shelfPasteEl = document.getElementById('shelf-paste');
  const shelfClearEl = document.getElementById('shelf-clear');
  const shelfBadgeEl = document.getElementById('shelf-badge');
  const clipboardPanelEl = document.getElementById('clipboard-panel');
  const petEl = document.getElementById('pet');

  const spidey = new window.SpideyCharacter(petEl);
  const phys = new window.SpideyPhysics({
    anchorEl,
    tiltEl,
    webLineEl,
    webShadowEl,
    webDotEl,
    onFlip: (flip) => spidey.setFlip(flip),
    onEdgeChange: () => alignUiBox(),
  });

  let lastInteractive = false;
  let selfDragging = false;
  let selfDragStartedAt = 0;
  let shelfPendingDrag = null;
  let dragChaseCooldown = 0;
  let hoverLeaveTimer = null;
  let isHovered = false;
  let patrolTimer = null;
  let breakSwingTimer = null;
  let hasPlacedInitial = false;
  let dragActive = false;
  let shelfItems = [];
  const webSaver = new window.WebSaverOverlay(document.getElementById('web-saver-canvas'));
  let webSaverPhase = 'idle';
  let whistleTimer = null;
  let whistleDelayTimer = null;
  let whistleGazeTimer = null;

  // Grab & throw state
  let pointerDown = false;
  let grabbing = false;
  let downX = 0;
  let downY = 0;
  let grabOffsetX = 0;
  let grabOffsetY = 0;
  let lastGrabX = 0;
  let lastGrabY = 0;
  let lastGrabTime = 0;
  let grabVx = 0;
  let grabVy = 0;
  let suppressNextClick = false;

  // Headpat detector
  let patLastDir = 0;
  let patTurns = 0;
  let patWindowStart = 0;
  let patCooldownUntil = 0;

  let state = {
    expression: 'neutral',
    accessories: [],
    venomMode: false,
    breakMode: false,
    pomo: {
      active: false,
      paused: false,
      phase: 'idle',
      workMinutes: 25,
      breakMinutes: 5,
      autoRepeat: true,
      cycle: 1,
      remainingSec: 0,
      clock: '25:00',
    },
    posture: 'hang',
    menu: false,
    pomoOpen: false,
    shelfOpen: false,
    clipboardOpen: false,
    flowPrompt: false,
    aiOpen: false,
    grabbed: false,
    shelfCount: 0,
    dragActive: false,
    say: '',
    focusLeft: 0,
    activeInput: false,
    typing: false,
    asleep: false,
    workspace: '',
    aeroMode: 'main',
    focusedApp: '',
    terminalStatus: null,
    agents: [],
    vitals: { memoryPressure: 1, onBattery: false, charging: true, batteryPct: 100 },
    lowBattery: false,
    displayIndex: 1,
    displayCount: 1,
    isInternalDisplay: true,
  };

  let metrics = {
    displayIndex: 1,
    displayCount: 1,
    isInternal: true,
    bounds: { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight },
    workArea: { x: 0, y: 32, width: window.innerWidth, height: window.innerHeight - 32 },
    barHeight: 32,
    edgePadding: 20,
    hangThreadLength: 30,
    defaultPosture: 'hang',
    requireOptionToClick: false,
    pomodoroPresets: [
      { label: '25 + 5', work: 25, rest: 5 },
      { label: '45 + 15', work: 45, rest: 15 },
      { label: '50 + 10', work: 50, rest: 10 },
      { label: '15 + 3', work: 15, rest: 3 },
    ],
    motion: {
      crawlSpeed: 92,
      autoPatrolEnabled: true,
      autoPatrolIntervalMs: 38000,
      autoPatrolEdges: 4,
      breakSwingIntervalMs: 7500,
    },
  };

  function anyPanelOpen() {
    return Boolean(
      state.menu ||
        state.pomoOpen ||
        state.spotifyOpen ||
        state.githubOpen ||
        state.shelfOpen ||
        state.clipboardOpen ||
        state.flowPrompt ||
        state.aiOpen
    );
  }

  function getSafeFrame() {
    const { bounds, workArea, barHeight, edgePadding, hangThreadLength } = metrics;
    const safeLeft = Math.max(0, workArea.x - bounds.x);
    const safeRight = Math.max(0, bounds.x + bounds.width - (workArea.x + workArea.width));
    const safeBottom = Math.max(0, bounds.y + bounds.height - (workArea.y + workArea.height));

    const leftX = safeLeft + 41;
    const rightX = bounds.width - safeRight - 41;
    const topY = Math.max(41, barHeight + 34);
    const bottomY = bounds.height - Math.max(safeBottom, 2) - 41;
    const notchX = Math.round(bounds.width / 2);
    const hangY = barHeight + (hangThreadLength ?? 30) + 42;
    const cornerX = Math.max(leftX, bounds.width - safeRight - (edgePadding ?? 20) - 48);

    return {
      safeLeft,
      safeRight,
      safeBottom,
      leftX,
      rightX,
      topY,
      bottomY,
      notchX,
      hangY,
      cornerX,
    };
  }

  function alignUiBox() {
    const w = metrics.bounds?.width || window.innerWidth;
    uiEl.classList.remove('align-left', 'align-right');
    if (phys.edge === 'left' || phys.edge === 'right') return;
    if (phys.x > w - 165) {
      uiEl.classList.add('align-right');
    } else if (phys.x < 165) {
      uiEl.classList.add('align-left');
    }
  }

  function beginShelfDragOut(itemId) {
    if (!itemId) return;
    if (selfDragging && performance.now() - selfDragStartedAt < 400) return;
    selfDragging = true;
    selfDragStartedAt = performance.now();
    shelfPendingDrag = null;
    lastInteractive = false;
    document.body.classList.add('is-self-dragging');
    window.buddy.startDrag(itemId);
  }

  function finishShelfDragOut() {
    if (!selfDragging) return;
    selfDragging = false;
    document.body.classList.remove('is-self-dragging');
    window.buddy.pick('drag-out-end');
  }

  const snagFxEl = document.getElementById('snag-fx');
  const snagShadowEl = document.getElementById('snag-web-shadow');
  const snagLineEl = document.getElementById('snag-web-line');
  const snagSplatEl = document.getElementById('snag-splat');
  const snagParcelEl = document.getElementById('snag-parcel');
  const snagParcelTagEl = document.getElementById('snag-parcel-tag');
  const snagThwipEl = document.getElementById('snag-thwip');
  let snagRaf = null;
  let snagBubbleTimer = null;

  function showGotchaBubble() {
    clearTimeout(snagBubbleTimer);
    if (!comicBubbleEl || !comicTextEl) return;
    comicTextEl.textContent = 'Gotcha!';
    const bw = metrics.bounds?.width || window.innerWidth;
    comicBubbleEl.classList.toggle('flip-left', phys.x > bw * 0.56);
    comicBubbleEl.classList.add('visible');
    snagBubbleTimer = setTimeout(() => {
      if (comicTextEl.textContent === 'Gotcha!') {
        comicBubbleEl.classList.remove('visible');
      }
    }, 2400);
  }

  function playWebSnag(localX, localY, kind = 'file') {
    if (!snagFxEl || !snagLineEl || !snagShadowEl) {
      showGotchaBubble();
      return;
    }
    if (snagRaf) cancelAnimationFrame(snagRaf);

    const bw = metrics.bounds?.width || window.innerWidth;
    const bh = metrics.bounds?.height || window.innerHeight;
    const tx = Math.max(24, Math.min(bw - 24, localX));
    const ty = Math.max(24, Math.min(bh - 24, localY));

    const tagText = kind === 'image' ? 'IMG' : kind === 'text' ? 'TXT' : 'FILE';
    if (snagParcelTagEl) snagParcelTagEl.textContent = tagText;

    // Face toward the dropped item and aim
    spidey.setFlip(tx < phys.x);
    spidey.setExpression('focused');
    anchorEl.classList.add('is-snagging');

    const startTime = performance.now();
    const shootMs = 140;
    const holdMs = 120;
    const reelMs = 340;
    const totalMs = shootMs + holdMs + reelMs;

    snagFxEl.setAttribute('opacity', '1');
    snagSplatEl?.setAttribute('opacity', '0');
    snagParcelEl?.setAttribute('opacity', '0');
    snagThwipEl?.setAttribute('opacity', '0');

    const step = (now) => {
      const elapsed = now - startTime;
      const sx = phys.x + (tx >= phys.x ? 18 : -18);
      const sy = phys.y + 8;

      if (elapsed <= shootMs) {
        // Phase 1: Shoot web line out to (tx, ty)
        const t = Math.min(1, elapsed / shootMs);
        const ease = 1 - Math.pow(1 - t, 3);
        const ex = sx + (tx - sx) * ease;
        const ey = sy + (ty - sy) * ease;

        snagShadowEl.setAttribute('x1', sx.toFixed(1));
        snagShadowEl.setAttribute('y1', (sy + 1.5).toFixed(1));
        snagShadowEl.setAttribute('x2', ex.toFixed(1));
        snagShadowEl.setAttribute('y2', (ey + 1.5).toFixed(1));
        snagLineEl.setAttribute('x1', sx.toFixed(1));
        snagLineEl.setAttribute('y1', sy.toFixed(1));
        snagLineEl.setAttribute('x2', ex.toFixed(1));
        snagLineEl.setAttribute('y2', ey.toFixed(1));

        // Brief "THWIP!" near Spidey's wrist
        if (snagThwipEl) {
          const thX = sx + (tx - sx) * 0.24;
          const thY = sy + (ty - sy) * 0.24 - 14;
          snagThwipEl.setAttribute('x', thX.toFixed(1));
          snagThwipEl.setAttribute('y', thY.toFixed(1));
          snagThwipEl.setAttribute('opacity', String(Math.min(1, t * 2)));
        }
      } else if (elapsed <= shootMs + holdMs) {
        // Phase 2: Impact web splat wraps the mid-air item
        const t = (elapsed - shootMs) / holdMs;
        const pop = 0.45 + 0.72 * Math.sin(t * Math.PI * 0.75);

        snagShadowEl.setAttribute('x1', sx.toFixed(1));
        snagShadowEl.setAttribute('y1', (sy + 1.5).toFixed(1));
        snagShadowEl.setAttribute('x2', tx.toFixed(1));
        snagShadowEl.setAttribute('y2', (ty + 1.5).toFixed(1));
        snagLineEl.setAttribute('x1', sx.toFixed(1));
        snagLineEl.setAttribute('y1', sy.toFixed(1));
        snagLineEl.setAttribute('x2', tx.toFixed(1));
        snagLineEl.setAttribute('y2', ty.toFixed(1));

        snagSplatEl?.setAttribute('transform', `translate(${tx.toFixed(1)}, ${ty.toFixed(1)}) scale(${pop.toFixed(2)})`);
        snagSplatEl?.setAttribute('opacity', String((1 - t * 0.35).toFixed(2)));

        snagParcelEl?.setAttribute('transform', `translate(${tx.toFixed(1)}, ${ty.toFixed(1)}) scale(${Math.min(1.08, 0.7 + t * 0.42).toFixed(2)})`);
        snagParcelEl?.setAttribute('opacity', '1');
        snagThwipEl?.setAttribute('opacity', String(Math.max(0, 1 - t * 1.4).toFixed(2)));
      } else if (elapsed <= totalMs) {
        // Phase 3: Yank webbed item straight back into Spidey's hands!
        const t = (elapsed - shootMs - holdMs) / reelMs;
        const ease = t * t * (3 - 2 * t);
        const px = tx + (sx - tx) * ease;
        const py = ty + (sy - ty) * ease - Math.sin(t * Math.PI) * 18;
        const sc = 1.05 - ease * 0.62;
        const rot = (tx >= sx ? -1 : 1) * t * 18;

        snagShadowEl.setAttribute('x1', sx.toFixed(1));
        snagShadowEl.setAttribute('y1', (sy + 1.5).toFixed(1));
        snagShadowEl.setAttribute('x2', px.toFixed(1));
        snagShadowEl.setAttribute('y2', (py + 1.5).toFixed(1));
        snagLineEl.setAttribute('x1', sx.toFixed(1));
        snagLineEl.setAttribute('y1', sy.toFixed(1));
        snagLineEl.setAttribute('x2', px.toFixed(1));
        snagLineEl.setAttribute('y2', py.toFixed(1));

        snagSplatEl?.setAttribute('opacity', String(Math.max(0, 0.65 * (1 - t * 2.2)).toFixed(2)));
        snagParcelEl?.setAttribute(
          'transform',
          `translate(${px.toFixed(1)}, ${py.toFixed(1)}) rotate(${rot.toFixed(1)}) scale(${sc.toFixed(2)})`
        );
        snagParcelEl?.setAttribute('opacity', String(Math.max(0, 1 - Math.max(0, t - 0.72) * 3.5).toFixed(2)));
        snagThwipEl?.setAttribute('opacity', '0');
      } else {
        // Payoff: Catch bounce + badge pop + comic "Gotcha!"
        snagRaf = null;
        snagFxEl.setAttribute('opacity', '0');
        anchorEl.classList.remove('is-snagging');
        spidey.setExpression('celebrate');
        shelfBadgeEl?.classList.remove('snag-pop');
        void shelfBadgeEl?.getBoundingClientRect();
        shelfBadgeEl?.classList.add('snag-pop');
        showGotchaBubble();
        setTimeout(() => {
          if (state.expression) spidey.setExpression(state.expression);
        }, 1600);
        return;
      }

      snagRaf = requestAnimationFrame(step);
    };

    snagRaf = requestAnimationFrame(step);
  }

  window.buddy.onEvent((payload) => {
    if (!payload) return;
    if (payload.type === 'self-drag') {
      selfDragging = Boolean(payload.active);
      if (selfDragging) selfDragStartedAt = performance.now();
      document.body.classList.toggle('is-self-dragging', selfDragging);
      if (selfDragging) lastInteractive = false;
    } else if (payload.type === 'web-snag-query') {
      const lx = Number(payload.x) - (metrics.bounds?.x || 0);
      const ly = Number(payload.y) - (metrics.bounds?.y || 0);
      if (isInsideSnagProximity(lx, ly)) {
        window.buddy.pick('snag-accept', { id: payload.id });
        playWebSnag(lx, ly, payload.kind || 'file');
      } else {
        window.buddy.pick('snag-reject', { id: payload.id });
      }
    } else if (payload.type === 'web-snag') {
      const lx = Number(payload.x) - (metrics.bounds?.x || 0);
      const ly = Number(payload.y) - (metrics.bounds?.y || 0);
      playWebSnag(lx, ly, payload.kind || 'file');
    }
  });

  function setInteractive(active) {
    const next = Boolean(active);
    if (selfDragging && next) return;
    if ((state.aiOpen || grabbing) && !next) return;
    if (next === lastInteractive) return;
    lastInteractive = next;
    window.buddy.setInteractive(next);
  }

  // ---- Pomodoro Panel ----
  function renderPomoPresets() {
    const presets = metrics.pomodoroPresets || [
      { label: '25 + 5', work: 25, rest: 5 },
      { label: '45 + 15', work: 45, rest: 15 },
      { label: '50 + 10', work: 50, rest: 10 },
      { label: '15 + 3', work: 15, rest: 3 },
    ];
    pomoPresetsEl.innerHTML = '';
    for (const pr of presets) {
      const btn = document.createElement('button');
      btn.className = 'mini-btn pomo-preset-btn';
      btn.textContent = pr.label;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        pomoWorkIn.value = String(pr.work);
        pomoRestIn.value = String(pr.rest);
        window.buddy.pomoAction('start', {
          workMinutes: pr.work,
          breakMinutes: pr.rest,
          autoRepeat: pomoRepeatIn.checked,
        });
      });
      pomoPresetsEl.append(btn);
    }
  }

  function renderPomoPanel() {
    const p = state.pomo || {};
    pomoPanelEl.style.display = state.pomoOpen ? 'block' : 'none';
    if (!state.pomoOpen) return;

    if (p.active) {
      pomoLiveEl.style.display = 'flex';
      pomoSetupEl.style.display = 'none';
      const isWork = p.phase === 'work';
      pomoPhasePillEl.textContent = isWork
        ? p.paused ? 'VENOM · PAUSED' : 'VENOM FOCUS'
        : p.paused ? 'REST · PAUSED' : 'CHILL BREAK';
      pomoPhasePillEl.className = `pomo-phase-pill ${isWork ? 'work' : 'break'}`;
      pomoCycleEl.textContent = `Cycle ${p.cycle || 1}`;
      pomoClockEl.textContent = p.clock || '00:00';
      pomoPauseBtn.textContent = p.paused ? 'Resume' : 'Pause';
      pomoSkipBtn.textContent = isWork ? 'To Rest' : 'To Work';
    } else {
      pomoLiveEl.style.display = 'none';
      pomoSetupEl.style.display = 'block';
    }
  }

  pomoStartBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.pomoAction('start', {
      workMinutes: Number(pomoWorkIn.value) || 25,
      breakMinutes: Math.max(0, Number(pomoRestIn.value) || 0),
      autoRepeat: pomoRepeatIn.checked,
    });
  });

  pomoPauseBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.pomoAction(state.pomo?.paused ? 'resume' : 'pause');
  });

  pomoPlusBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.pomoAction('extend', { minutes: 5 });
  });

  pomoSkipBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.pomoAction('skip');
  });

  pomoStopBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.pomoAction('stop');
  });

  // ---- Joyful Break Swinging Loop ----
  function syncBreakSwingLoop() {
    const shouldSwing = Boolean(state.breakMode && !state.pomo?.paused);
    if (!shouldSwing) {
      if (breakSwingTimer) {
        clearInterval(breakSwingTimer);
        breakSwingTimer = null;
      }
      return;
    }

    if (breakSwingTimer) return;
    const ms = Math.max(4500, Number(metrics.motion?.breakSwingIntervalMs) || 7500);

    const doHappySwing = () => {
      if (!state.breakMode || state.pomo?.paused || dragActive || grabbing || isHovered || anyPanelOpen()) {
        return;
      }
      const f = getSafeFrame();
      const roll = Math.random();
      if (roll < 0.45) {
        // Swing playfully to a new top hang spot
        const nx = f.leftX + 120 + Math.random() * Math.max(120, f.rightX - f.leftX - 240);
        phys.swingTo(nx, f.hangY + Math.round(Math.random() * 28), {
          targetMode: 'hang',
          targetEdge: 'top',
          onArrive: () => phys.bounceHappy(),
        });
      } else {
        // Swing down across the screen to a bottom spot and bounce happily
        const nx = f.leftX + 90 + Math.random() * Math.max(120, f.rightX - f.leftX - 180);
        phys.swingTo(nx, f.bottomY, {
          targetMode: 'corner',
          targetEdge: 'bottom',
          onArrive: () => phys.bounceHappy(),
        });
      }
    };

    breakSwingTimer = setInterval(doHappySwing, ms);
  }

  // ---- 6-Wedge Frosted Radial Pie Menu ----
  function polarToCartesian(cx, cy, r, deg) {
    const rad = (deg * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  }

  function wedgePath(cx, cy, innerR, outerR, startDeg, endDeg) {
    const p1 = polarToCartesian(cx, cy, outerR, startDeg);
    const p2 = polarToCartesian(cx, cy, outerR, endDeg);
    const p3 = polarToCartesian(cx, cy, innerR, endDeg);
    const p4 = polarToCartesian(cx, cy, innerR, startDeg);
    return [
      `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
      `A ${outerR} ${outerR} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
      `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
      `A ${innerR} ${innerR} 0 0 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
      'Z',
    ].join(' ');
  }

  function buildRadialMenu() {
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const cx = 112;
    const cy = 112;
    const innerR = 42;
    const outerR = 102;
    const gap = 2.4;

    const isPatrolling = state.posture === 'patrol' || phys.mode === 'crawl';
    const p = state.pomo || {};

    const wedges = [
      {
        action: 'focus',
        label: p.active ? p.clock : 'Focus',
        sub: p.active ? (p.phase === 'work' ? 'Venom' : 'Rest') : 'Pomodoro',
        hint: p.active ? 'Timer Controls' : 'Pomodoro Presets',
        active: Boolean(p.active),
      },
      {
        action: 'shelf',
        label: 'Shelf',
        sub: state.shelfCount > 0 ? `${state.shelfCount} held` : 'Drop tray',
        hint: 'Web-Hammock',
        active: state.shelfCount > 0,
      },
      {
        action: 'suits',
        label: 'Suits',
        sub: '20 looks',
        hint: 'Suit Wardrobe',
        active: Boolean(state.suitsOpen),
      },
      {
        action: 'bye',
        label: 'Quit',
        sub: 'Exit',
        hint: 'Quit Buddy',
        danger: true,
      },
      {
        action: 'posture',
        label: isPatrolling ? 'Notch' : 'Patrol',
        sub: isPatrolling ? 'Hang top' : '4-edge',
        hint: isPatrolling ? 'Hang Notch' : 'Edge Patrol',
        active: isPatrolling,
      },
      {
        action: 'qwen',
        label: 'Search',
        sub: '⌥Space',
        hint: 'AI Search',
      },
    ];

    const SPIDEY_EMBLEMS = {
      // Venom / Black-Suit Spider (Focus)
      symbiote:
        '<path class="sp-fill" d="M0 -7 L2 -3.5 L0 -2 L-2 -3.5 Z M0 -2.5 L3 2 L0 8.5 L-3 2 Z"/>' +
        '<path class="sp-stroke" d="M-1.8 -2.5 L-6.5 -7.8 L-8.8 -9.2 M1.8 -2.5 L6.5 -7.8 L8.8 -9.2 ' +
        'M-2.2 -0.8 L-8.8 -4.2 L-10.2 -1.5 M2.2 -0.8 L8.8 -4.2 L10.2 -1.5 ' +
        'M-2.2 1 L-8.6 2.5 L-9.8 6.8 M2.2 1 L8.6 2.5 L9.8 6.8 ' +
        'M-1.6 3.2 L-5.5 7.2 L-6.2 10 M1.6 3.2 L5.5 7.2 L6.2 10"/>',
      // Classic PS1 / Ditko Chunky Back Spider (Shelf)
      classicBack:
        '<circle class="sp-fill" cx="0" cy="-4.8" r="2.1"/>' +
        '<ellipse class="sp-fill" cx="0" cy="2.2" rx="4.1" ry="4.5"/>' +
        '<path class="sp-stroke sp-thick" d="M-1.8 -3.5 L-5.5 -6.8 L-6.8 -4.8 M1.8 -3.5 L5.5 -6.8 L6.8 -4.8 ' +
        'M-3.4 -1 L-7.5 -2.8 L-8.2 0.2 M3.4 -1 L7.5 -2.8 L8.2 0.2 ' +
        'M-3.6 1.8 L-7.6 2.8 L-7.4 6.2 M3.6 1.8 L7.6 2.8 L7.4 6.2 ' +
        'M-2.6 4.8 L-5.4 7.8 L-4.5 10 M2.6 4.8 L5.4 7.8 L4.5 10"/>',
      // Ben Reilly Scarlet Spider (Clip)
      scarlet:
        '<path class="sp-fill" d="M0 -6.8 L1.8 -4 L0 -2.5 L-1.8 -4 Z M0 -2.5 L2.8 1.5 L0 7.5 L-2.8 1.5 Z"/>' +
        '<path class="sp-stroke sp-sharp" d="M-1.5 -2.8 L-4.8 -8.5 L-7.5 -6.8 M1.5 -2.8 L4.8 -8.5 L7.5 -6.8 ' +
        'M-2.2 -1 L-7.5 -3.8 L-9.5 -0.2 M2.2 -1 L7.5 -3.8 L9.5 -0.2 ' +
        'M-2.2 0.8 L-7.8 2.2 L-8.8 7.2 M2.2 0.8 L7.8 2.2 L8.8 7.2 ' +
        'M-1.5 3 L-4.5 6.5 L-5 10 M1.5 3 L4.5 6.5 L5 10"/>',
      // Raimi Sharp Dagger Spider (Quit)
      raimi:
        '<path class="sp-fill" d="M0 -7.5 L1.5 -3.8 L0 -2 L-1.5 -3.8 Z M0 -2.4 L2.1 2.5 L0 9.5 L-2.1 2.5 Z"/>' +
        '<path class="sp-stroke sp-sharp" d="M-1.2 -3.2 L-3.8 -8.5 L-5.2 -10 M1.2 -3.2 L3.8 -8.5 L5.2 -10 ' +
        'M-1.6 -1.5 L-6.4 -5.8 L-8.5 -2.2 M1.6 -1.5 L6.4 -5.8 L8.5 -2.2 ' +
        'M-1.6 0.4 L-6.8 1 L-8.2 6.2 M1.6 0.4 L6.8 1 L8.2 6.2 ' +
        'M-1.2 2.6 L-4.4 5.8 L-4.6 10.2 M1.2 2.6 L4.4 5.8 L4.6 10.2"/>',
      // Classic Agile Chest Spider (Patrol)
      classicFront:
        '<ellipse class="sp-fill" cx="0" cy="-3.6" rx="1.7" ry="2"/>' +
        '<ellipse class="sp-fill" cx="0" cy="1.8" rx="2.5" ry="3.8"/>' +
        '<path class="sp-stroke" d="M-1.5 -3.5 Q-4.5 -6 -5 -8.8 M1.5 -3.5 Q4.5 -6 5 -8.8 ' +
        'M-2 -1.8 Q-6.5 -3.8 -8 -1 M2 -1.8 Q6.5 -3.8 8 -1 ' +
        'M-2.2 0.2 Q-6.5 1 -7.8 4.8 M2.2 0.2 Q6.5 1 7.8 4.8 ' +
        'M-1.6 2.8 Q-4.8 5.5 -4.5 9.2 M1.6 2.8 Q4.8 5.5 4.5 9.2"/>',
      // Spider-Man 2099 Skull-Spider (Search)
      spider2099:
        '<path class="sp-fill" fill-rule="evenodd" d="M0 -7.5 L4 -4.5 L3.2 0.8 L1.8 2.6 L1.2 7 L0 8.5 L-1.2 7 L-1.8 2.6 L-3.2 0.8 L-4 -4.5 Z ' +
        'M-2.4 -3.2 L-0.6 -2.2 L-1.8 -0.8 Z M2.4 -3.2 L0.6 -2.2 L1.8 -0.8 Z"/>' +
        '<path class="sp-stroke sp-sharp" d="M-3.8 -3.8 L-7.8 -7.8 L-9.4 -4.5 M3.8 -3.8 L7.8 -7.8 L9.4 -4.5 ' +
        'M-3.4 -0.8 L-8.8 -1.5 L-9.8 2.5 M3.4 -0.8 L8.8 -1.5 L9.8 2.5 ' +
        'M-2.4 2 L-6.8 4.5 L-7.4 8.8 M2.4 2 L6.8 4.5 L7.4 8.8"/>',
    };

    const EMBLEM_BY_INDEX = ['symbiote', 'classicBack', 'scarlet', 'raimi', 'classicFront', 'spider2099'];

    radialWedgesEl.innerHTML = '';
    radialHintEl.textContent = '×';
    radialMenuEl.classList.remove('has-hint');

    wedges.forEach((w, i) => {
      const startDeg = -120 + i * 60 + gap;
      const endDeg = -60 + i * 60 - gap;
      const midDeg = (startDeg + endDeg) / 2;
      const centerPos = polarToCartesian(cx, cy, (innerR + outerR) / 2 + 1, midDeg);

      const group = document.createElementNS(SVG_NS, 'g');
      group.setAttribute(
        'class',
        `radial-item${w.active ? ' active' : ''}${w.danger ? ' danger' : ''}`
      );

      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', wedgePath(cx, cy, innerR, outerR, startDeg, endDeg));
      path.setAttribute(
        'class',
        `radial-wedge hit${w.active ? ' active' : ''}${w.danger ? ' danger' : ''}`
      );
      path.addEventListener('mouseenter', () => {
        radialHintEl.textContent = w.hint;
        radialMenuEl.classList.add('has-hint');
        window.buddy.pick('haptic', { pattern: 'alignment' });
      });
      path.addEventListener('mouseleave', () => {
        radialHintEl.textContent = '×';
        radialMenuEl.classList.remove('has-hint');
      });
      path.addEventListener('click', (e) => {
        e.stopPropagation();
        window.buddy.pick(w.action);
      });

      const icon = document.createElementNS(SVG_NS, 'g');
      icon.setAttribute('class', 'radial-icon');
      icon.setAttribute(
        'transform',
        `translate(${centerPos.x.toFixed(1)}, ${(centerPos.y - 12).toFixed(1)}) scale(0.84)`
      );
      icon.innerHTML = SPIDEY_EMBLEMS[EMBLEM_BY_INDEX[i] || 'classicFront'];

      const label = document.createElementNS(SVG_NS, 'text');
      label.setAttribute('x', centerPos.x.toFixed(1));
      label.setAttribute('y', (centerPos.y + 5.5).toFixed(1));
      label.setAttribute('class', 'radial-label');
      label.textContent = w.label;

      const sub = document.createElementNS(SVG_NS, 'text');
      sub.setAttribute('x', centerPos.x.toFixed(1));
      sub.setAttribute('y', (centerPos.y + 16).toFixed(1));
      sub.setAttribute('class', 'radial-sub');
      sub.textContent = w.sub;

      group.append(path, icon, label, sub);
      radialWedgesEl.append(group);
    });
  }

  function positionRadialMenu() {
    const f = getSafeFrame();
    const minRx = f.safeLeft + 150;
    const maxRx = metrics.bounds.width - f.safeRight - 150;
    const minRy = metrics.barHeight + 150;
    const maxRy = metrics.bounds.height - Math.max(f.safeBottom, 8) - 150;

    const rx = Math.max(minRx, Math.min(maxRx, phys.x));
    const ry = Math.max(minRy, Math.min(maxRy, phys.y));
    radialMenuEl.style.left = `${Math.round(rx)}px`;
    radialMenuEl.style.top = `${Math.round(ry)}px`;
  }

  // ---- Hover Telemetry Clouds ----
  function renderHoverCloud() {
    hoverCloudEl.innerHTML = '';
    const pills = [];

    if (state.aeroMode && state.aeroMode !== 'main') {
      pills.push({
        label: `MODE: ${state.aeroMode.toUpperCase()} · reset`,
        cls: 'amber clickable',
        onClick: () => window.buddy.pick('reset-mode'),
      });
    }

    if (state.pomo?.active) {
      const p = state.pomo;
      pills.push({
        label: `${p.phase === 'work' ? 'VENOM' : 'REST'} ${p.clock}`,
        cls: `${p.phase === 'work' ? 'amber' : 'green'} clickable`,
        onClick: () => window.buddy.pick('focus'),
      });
    }

    if (state.spotify?.running && state.spotify?.title) {
      const sp = state.spotify;
      const shortTitle = sp.title.length > 22 ? sp.title.slice(0, 21) + "…" : sp.title;
      pills.push({
        label: `${sp.playing ? "♪" : "⏸"} ${shortTitle}`,
        cls: `${sp.playing ? "green" : ""} clickable`,
        onClick: () => window.buddy.pick("spotify"),
      });
    }

    if (state.terminalStatus) {
      const t = state.terminalStatus;
      if (t.state === 'running') {
        pills.push({ label: `RUN ${t.command}`, cls: '' });
      } else if (t.state === 'error') {
        pills.push({ label: `ERR ${t.exitCode} · ${t.command}`, cls: 'red' });
      } else if (t.state === 'ok') {
        pills.push({ label: `OK ${t.durationSec}s · ${t.command}`, cls: 'green' });
      }
    }

    if ((state.displayCount || metrics.displayCount || 1) > 1) {
      pills.push({
        label: `Display ${state.displayIndex}/${state.displayCount} · hop`,
        cls: 'clickable',
        onClick: () => window.buddy.pick('display-hop'),
      });
    }

    if (state.vitals?.memoryPressure >= 2) {
      pills.push({
        label: state.vitals.memoryPressure >= 4 ? 'MEM CRIT' : 'MEM HIGH',
        cls: 'red',
      });
    }

    const ghPrs = state.github?.prs || [];
    const ghFailed = (state.github?.runs || []).some((r) => r.conclusion === "failure" || r.conclusion === "timed_out");
    if (ghFailed || ghPrs.length > 0) {
      pills.push({
        label: ghFailed ? "CI Failed · view" : `GH: ${ghPrs.length} PR${ghPrs.length === 1 ? "" : "s"}`,
        cls: `${ghFailed ? "red" : "amber"} clickable`,
        onClick: () => window.buddy.pick("github"),
      });
    }

    if (state.ecoMode && !state.lowBattery) {
      pills.push({ label: `ECO · ${state.vitals?.batteryPct ?? "?"}%`, cls: "" });
    }

    if (state.lowBattery) {
      pills.push({ label: `BAT ${state.vitals.batteryPct}%`, cls: 'amber' });
    }

    if (pills.length === 0) {
      const parts = [];
      if (state.workspace) parts.push(`WS ${state.workspace}`);
      if (state.focusedApp) parts.push(state.focusedApp.slice(0, 14));
      if (state.vitals?.batteryPct != null) parts.push(`${state.vitals.batteryPct}%`);
      pills.push({ label: parts.join(' · ') || 'Click or drag me', cls: '' });
    }

    for (const p of pills.slice(0, 3)) {
      const el = document.createElement('div');
      el.className = `cloud-pill ${p.cls}`.trim();
      const dot = document.createElement('span');
      dot.className = 'pill-dot';
      el.append(dot, document.createTextNode(p.label));
      if (p.onClick) {
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          p.onClick();
        });
      }
      hoverCloudEl.append(el);
    }

    const show = isHovered && !anyPanelOpen() && !dragActive && !grabbing;
    hoverCloudEl.classList.toggle('visible', show);
  }

  function renderAgentCards() {
    agentCardsEl.innerHTML = '';
    const list = Array.isArray(state.agents) ? state.agents : [];
    for (const a of list.slice(0, 3)) {
      const card = document.createElement('div');
      card.className = `agent-card glass-panel ${a.status}`;

      const head = document.createElement('div');
      head.className = 'agent-head';
      const title = document.createElement('span');
      title.textContent = a.title || a.agent;
      const badge = document.createElement('span');
      badge.className = 'agent-badge';
      badge.textContent = a.status;
      head.append(title, badge);
      card.append(head);

      if (a.prompt) {
        const p = document.createElement('div');
        p.className = 'agent-prompt';
        p.textContent = a.prompt;
        card.append(p);
      }

      const actions = document.createElement('div');
      actions.className = 'agent-actions';

      if (a.status === 'waiting') {
        const approveBtn = document.createElement('button');
        approveBtn.className = 'mini-btn approve';
        approveBtn.textContent = 'Approve';
        approveBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          window.buddy.agentAction('decide', { threadId: a.threadId, decision: 'approved' });
        });

        const denyBtn = document.createElement('button');
        denyBtn.className = 'mini-btn danger';
        denyBtn.textContent = 'Deny';
        denyBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          window.buddy.agentAction('decide', { threadId: a.threadId, decision: 'denied' });
        });

        actions.append(approveBtn, denyBtn);
        card.append(actions);
      } else {
        const dismissBtn = document.createElement('button');
        dismissBtn.className = 'mini-btn';
        dismissBtn.textContent = 'Dismiss';
        dismissBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          window.buddy.agentAction('dismiss', { threadId: a.threadId });
        });
        actions.append(dismissBtn);
        card.append(actions);
      }

      agentCardsEl.append(card);
    }
  }

  function goToPosture(posture, { x, y, instant = false, maxEdges = Infinity } = {}) {
    const f = getSafeFrame();
    phys.setFrame(f, metrics.barHeight, metrics.hangThreadLength ?? 30, metrics.motion?.crawlSpeed ?? 92);

    if (posture === 'patrol') {
      const dir = Math.random() < 0.5 ? 1 : -1;
      phys.startCrawl({
        edge: phys.mode === 'hang' ? 'top' : null,
        dir,
        maxEdges,
        onComplete: Number.isFinite(maxEdges)
          ? () => {
              phys.swingTo(f.notchX, f.hangY, { targetMode: 'hang', targetEdge: 'top' });
              window.buddy.pick('sync-posture', 'hang');
            }
          : null,
      });
      alignUiBox();
      return;
    }

    let tx = f.notchX;
    let ty = f.hangY;
    let mode = 'hang';
    let edge = 'top';

    if (posture === 'hang') {
      tx = typeof x === 'number' ? Math.max(f.leftX, Math.min(f.rightX, x)) : f.notchX;
      ty = f.hangY;
      mode = 'hang';
      edge = 'top';
    } else if (posture === 'perch') {
      tx = typeof x === 'number' ? Math.max(f.leftX, Math.min(f.rightX, x)) : Math.round(f.cornerX - 220);
      ty = typeof y === 'number' ? Math.max(f.topY, Math.min(f.bottomY, y)) : f.bottomY;
      mode = 'corner';
      edge = 'bottom';
    } else {
      tx = typeof x === 'number' ? Math.max(f.leftX, Math.min(f.rightX, x)) : f.cornerX;
      ty = f.bottomY;
      mode = 'corner';
      edge = 'bottom';
    }

    if (instant) {
      phys.snapTo(tx, ty, mode, edge);
    } else {
      phys.swingTo(tx, ty, { targetMode: mode, targetEdge: edge });
    }
    alignUiBox();
  }

  function renderShelf() {
    shelfListEl.innerHTML = '';
    const count = shelfItems.length;
    shelfBadgeEl.textContent = String(count);
    shelfBadgeEl.classList.toggle('visible', count > 0);
    shelfClearEl.style.display = count > 0 ? 'inline-block' : 'none';

    for (const item of shelfItems) {
      const card = document.createElement('div');
      card.className = 'shelf-item';
      card.draggable = item.kind !== 'text';
      if (item.kind !== 'text') {
        card.addEventListener('dragstart', (e) => {
          if (e.target instanceof Element && e.target.closest('button')) {
            e.preventDefault();
            return;
          }
          e.preventDefault();
          beginShelfDragOut(item.id);
        });
        // Fallback for non-focusable macOS overlay windows if HTML5 dragstart is suppressed
        card.addEventListener('mousedown', (e) => {
          if (e.button !== 0) return;
          if (e.target instanceof Element && e.target.closest('button')) return;
          shelfPendingDrag = { id: item.id, x: e.clientX, y: e.clientY };
        });
      }

      const row = document.createElement('div');
      row.className = 'shelf-row';

      const kindTag = document.createElement('span');
      kindTag.className = `shelf-kind ${item.kind}`;
      kindTag.textContent = item.kind === 'image' ? 'IMG' : item.kind === 'text' ? 'TXT' : 'FILE';

      const nameEl = document.createElement('span');
      nameEl.className = 'shelf-name';
      nameEl.textContent = item.name;
      nameEl.title = item.kind === 'text' ? item.preview : item.path;

      if (item.kind !== 'text') {
        const grip = document.createElement('span');
        grip.className = 'shelf-grip';
        grip.textContent = '⋮⋮';
        grip.title = 'Drag out to any app or folder';
        row.append(grip);
      }
      row.append(kindTag, nameEl);

      const actions = document.createElement('div');
      actions.className = 'shelf-actions';

      const mkBtn = (label, onClick, extraClass = '') => {
        const b = document.createElement('button');
        b.className = `mini-btn ${extraClass}`.trim();
        b.textContent = label;
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          onClick();
        });
        return b;
      };

      if (item.kind === 'image') {
        actions.append(
          mkBtn('OCR', () => window.buddy.shelfAction('ocr', { id: item.id })),
          mkBtn('WebP', () => window.buddy.shelfAction('compress', { id: item.id }))
        );
      } else if (item.kind === 'text') {
        actions.append(mkBtn('Explain', () => window.buddy.shelfAction('explain', { id: item.id })));
      }

      actions.append(
        mkBtn('Copy', () => window.buddy.shelfAction('copy', { id: item.id })),
        mkBtn('×', () => window.buddy.shelfAction('remove', { id: item.id }), 'danger')
      );

      card.append(row, actions);
      shelfListEl.append(card);
    }
  }

  function applyMetrics(m) {
    if (!m || !m.bounds || !m.workArea) return;
    metrics = m;
    webSaver.resize(m.bounds.width, m.bounds.height);
    const f = getSafeFrame();
    phys.setFrame(f, m.barHeight, m.hangThreadLength ?? 30, m.motion?.crawlSpeed ?? 92);
    renderPomoPresets();

    if (!hasPlacedInitial) {
      hasPlacedInitial = true;
      goToPosture(m.defaultPosture || state.posture || 'hang', { instant: true });
    } else if (state.posture === 'hang') {
      phys.snapTo(f.notchX, f.hangY, 'hang', 'top');
    } else if (phys.mode === 'crawl') {
      const proj = phys.projectOntoEdge(phys.x, phys.y, phys.edge);
      phys.x = proj.x;
      phys.y = proj.y;
      phys.applyTransforms();
    } else {
      const nearest = phys.closestEdgeTo(phys.x, phys.y);
      phys.snapTo(nearest.x, nearest.y, 'corner', nearest.edge);
    }

    alignUiBox();
    renderHoverCloud();
    restartPatrolTimer();
  }

  function applyState(next) {
    if (!next) return;
    const prevPosture = state.posture;
    const wasMenuOpen = state.menu;
    state = next;

    document.body.classList.toggle('is-venom', Boolean(next.venomMode));
    document.body.classList.toggle('is-typing', Boolean(next.typing));
    spidey.setExpression(next.expression || 'neutral');
    spidey.setAccessories(next.accessories || []);

    const shouldPauseCrawl = Boolean(
      isHovered ||
        next.typing ||
        next.venomMode ||
        anyPanelOpen() ||
        next.asleep ||
        dragActive ||
        grabbing ||
        webSaverPhase !== 'idle'
    );
    phys.setCrawlPaused(shouldPauseCrawl);

    const hasWaitingAgent = (next.agents || []).some((a) => a.status === 'waiting');
    const nonMainMode = Boolean(next.aeroMode && next.aeroMode !== 'main');
    anchorEl.classList.toggle('is-alert', hasWaitingAgent || nonMainMode);

    sayEl.textContent = next.say || '';
    shelfPanelEl.style.display = next.shelfOpen ? 'block' : 'none';
    clipboardPanelEl.style.display = next.clipboardOpen ? 'block' : 'none';
    renderPomoPanel();

    flowPromptEl.style.display = next.flowPrompt ? 'block' : 'none';
    flowTitleEl.textContent = 'Focus block done — keep going or rest?';

    backdropEl.classList.toggle('open', Boolean(next.menu || next.spotifyOpen));
    if (next.menu) {
      if (!wasMenuOpen) {
        buildRadialMenu();
        positionRadialMenu();
        setInteractive(true);
        window.buddy.pick('haptic', { pattern: 'generic' });
      }
      radialMenuEl.classList.add('open');
    } else {
      radialMenuEl.classList.remove('open');
    }

    renderAgentCards();
    renderHoverCloud();
    syncBreakSwingLoop();
    alignUiBox();

    if (hasPlacedInitial && next.posture && next.posture !== prevPosture && !grabbing && webSaverPhase === 'idle') {
      goToPosture(next.posture);
    }
  }

  const SNAG_PROXIMITY_RADIUS = 210;

  function isInsideSnagProximity(localX, localY) {
    const bw = metrics.bounds?.width || window.innerWidth;
    const bh = metrics.bounds?.height || window.innerHeight;
    if (localX < 0 || localX > bw || localY < 0 || localY > bh) return false;
    const f = getSafeFrame();
    const dockGuard = Math.max((f.safeBottom || 0) + 18, 92);
    if (localY > bh - dockGuard) return false;
    return Math.hypot(localX - phys.x, localY - phys.y) <= SNAG_PROXIMITY_RADIUS;
  }

  function handleDragFollow(localX, localY) {
    // Stay put where Spidey is — never jump across the screen or block drops to Trash/apps.
    const inProximity = isInsideSnagProximity(localX, localY);
    const inDirectBody = inProximity && Math.hypot(localX - phys.x, localY - phys.y) <= 74;

    anchorEl.classList.toggle('is-drag-active', inProximity);
    anchorEl.classList.toggle('is-snag-ready', inProximity);

    const haloLabel = dropHaloEl?.querySelector('span');
    if (haloLabel) {
      haloLabel.textContent = inProximity ? 'Release to Snag!' : 'Drop into Web';
    }

    if (inProximity) {
      spidey.setFlip(localX < phys.x);
    }

    setInteractive(inDirectBody || anyPanelOpen());
  }

  async function handleDrop(e) {
    e.preventDefault();
    e.stopPropagation();
    anchorEl.classList.remove('is-drag-over');
    shelfDropWellEl.classList.remove('over');

    const dt = e.dataTransfer;
    if (!dt) return;

    const files = Array.from(dt.files || []);
    if (files.length > 0) {
      const paths = [];
      const blobFiles = [];
      for (const f of files) {
        const p = window.buddy.getPathForFile(f);
        if (p) {
          paths.push(p);
        } else if (f.size > 0 && f.size <= 25 * 1024 * 1024) {
          try {
            const bytes = new Uint8Array(await f.arrayBuffer());
            let bin = '';
            const chunk = 0x8000;
            for (let i = 0; i < bytes.length; i += chunk) {
              bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
            }
            blobFiles.push({
              name: f.name || '',
              type: f.type || 'image/png',
              base64: btoa(bin),
            });
          } catch {}
        }
      }
      if (paths.length > 0) {
        window.buddy.shelfAction('add-files', { paths, silent: true });
      }
      if (blobFiles.length > 0) {
        window.buddy.shelfAction('add-file-blobs', { files: blobFiles });
      }
      if (paths.length > 0 || blobFiles.length > 0) {
        const firstImg = files.some((f) => /^image\//i.test(f.type || '') || /\.(png|jpe?g|webp|heic|gif)$/i.test(f.name || ''));
        playWebSnag(e.clientX, e.clientY, firstImg ? 'image' : 'file');
        return;
      }
    }

    const text = dt.getData('text/plain') || dt.getData('text/uri-list') || '';
    if (text.trim()) {
      window.buddy.shelfAction('add-text', { text, silent: true });
      playWebSnag(e.clientX, e.clientY, 'text');
    }
  }

  function restartPatrolTimer() {
    clearInterval(patrolTimer);
    if (metrics.motion?.autoPatrolEnabled === false) return;
    const ms = Math.max(15000, Number(metrics.motion?.autoPatrolIntervalMs) || 38000);
    const edgesPerLap = Math.max(1, Number(metrics.motion?.autoPatrolEdges) || 4);

    patrolTimer = setInterval(() => {
      if (
        dragActive ||
        grabbing ||
        isHovered ||
        state.typing ||
        state.asleep ||
        anyPanelOpen() ||
        state.venomMode ||
        state.breakMode ||
        state.ecoMode ||
        webSaverPhase !== 'idle'
      ) {
        return;
      }
      if (phys.mode !== 'hang' && phys.mode !== 'idle') return;
      goToPosture('patrol', { maxEdges: edgesPerLap });
    }, ms);
  }

  function checkHeadpat(e) {
    if (grabbing || pointerDown || anyPanelOpen() || dragActive) return;
    const now = Date.now();
    if (now < patCooldownUntil) return;
    const dx = e.movementX || 0;
    if (Math.abs(dx) < 2) return;

    const dir = dx > 0 ? 1 : -1;
    if (now - patWindowStart > 1400) {
      patWindowStart = now;
      patTurns = 0;
      patLastDir = dir;
      return;
    }

    if (patLastDir !== 0 && dir !== patLastDir) {
      patTurns += 1;
      patLastDir = dir;
      if (patTurns >= 4) {
        patTurns = 0;
        patCooldownUntil = now + 3500;
        phys.bounceHappy();
        window.buddy.pick('headpat');
      }
    }
  }

  function finishGrab() {
    if (!pointerDown && !grabbing) return;
    const wasGrabbing = grabbing;
    pointerDown = false;
    grabbing = false;

    if (wasGrabbing) {
      suppressNextClick = true;
      setTimeout(() => {
        suppressNextClick = false;
      }, 140);

      const res = phys.releaseGrab(grabVx, grabVy);
      window.buddy.pick('grab-end', res);
      if (!anyPanelOpen()) setInteractive(false);
    }
  }

  async function compressWithCanvas({ id, mime, base64, quality }) {
    try {
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: mime });
      const bmp = await createImageBitmap(blob);

      const canvas = document.createElement('canvas');
      canvas.width = bmp.width;
      canvas.height = bmp.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bmp, 0, 0);
      bmp.close?.();

      const outBlob = await new Promise((resolve) =>
        canvas.toBlob(resolve, 'image/webp', Math.max(0.1, Math.min(1, quality || 0.82)))
      );
      if (!outBlob) return;

      const arr = new Uint8Array(await outBlob.arrayBuffer());
      let str = '';
      for (let i = 0; i < arr.length; i += 1) str += String.fromCharCode(arr[i]);
      window.buddy.shelfAction('save-webp', { id, base64: btoa(str) });
    } catch (err) {
      console.error('[compressWithCanvas]', err);
    }
  }

  petEl.addEventListener('mousedown', (e) => {
    if (comicBubbleEl?.classList.contains('visible')) dismissComicWelcome();
    if (e.button !== 0) return;
    if (metrics.requireOptionToClick && !anyPanelOpen() && !e.altKey) return;
    e.preventDefault();
    pointerDown = true;
    grabbing = false;
    downX = e.clientX;
    downY = e.clientY;
    grabOffsetX = phys.x - e.clientX;
    grabOffsetY = phys.y - e.clientY;
    lastGrabX = phys.x;
    lastGrabY = phys.y;
    lastGrabTime = performance.now();
    grabVx = 0;
    grabVy = 0;
    setInteractive(true);
  });

  petEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const next = state.posture === 'patrol' || phys.mode === 'crawl' ? 'hang' : 'patrol';
    window.buddy.pick('posture', next);
  });

  window.addEventListener('mouseup', () => {
    shelfPendingDrag = null;
    if (selfDragging && performance.now() - selfDragStartedAt > 200) {
      finishShelfDragOut();
    }
    finishGrab();
  });
  window.addEventListener('blur', () => {
    if (grabbing || pointerDown) finishGrab();
  });

  document.addEventListener(
    'mousemove',
    (e) => {
      if (selfDragging) {
        if ((e.buttons & 1) === 0 && performance.now() - selfDragStartedAt > 250) {
          finishShelfDragOut();
        }
        return;
      }

      if (shelfPendingDrag) {
        if ((e.buttons & 1) === 0) {
          shelfPendingDrag = null;
        } else if (Math.hypot(e.clientX - shelfPendingDrag.x, e.clientY - shelfPendingDrag.y) > 5) {
          const id = shelfPendingDrag.id;
          shelfPendingDrag = null;
          beginShelfDragOut(id);
          return;
        }
      }

      if (dragActive) return;

      if ((pointerDown || grabbing) && (e.buttons & 1) === 0) {
        finishGrab();
      }

      if (pointerDown) {
        const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
        if (!grabbing && dist > 7) {
          grabbing = true;
          phys.startGrab();
          window.buddy.pick('grab-start');
        }
        if (grabbing) {
          const now = performance.now();
          const dt = Math.max(0.004, (now - lastGrabTime) / 1000);
          const nx = e.clientX + grabOffsetX;
          const ny = e.clientY + grabOffsetY;
          grabVx = grabVx * 0.45 + ((nx - lastGrabX) / dt) * 0.55;
          grabVy = grabVy * 0.45 + ((ny - lastGrabY) / dt) * 0.55;
          lastGrabX = nx;
          lastGrabY = ny;
          lastGrabTime = now;
          phys.moveGrab(nx, ny, grabVx, grabVy);
          return;
        }
      }

      const hit = e.target instanceof Element ? e.target.closest('.hit') : null;
      const optionLock = Boolean(metrics.requireOptionToClick && !anyPanelOpen());
      const blockedByLock = Boolean(hit && optionLock && !e.altKey);

      anchorEl.classList.toggle('is-ghost', blockedByLock);
      setInteractive(Boolean(state.menu || state.spotifyOpen || state.aiOpen || (hit && (!optionLock || e.altKey))));

      const overBuddy = Boolean(e.target instanceof Element && e.target.closest('#buddy-anchor'));
      if (overBuddy) {
        clearTimeout(hoverLeaveTimer);
        if (!isHovered) {
          isHovered = true;
          phys.setCrawlPaused(true);
          renderHoverCloud();
        }
        if (e.target instanceof Element && e.target.closest('#pet')) {
          checkHeadpat(e);
        }
      } else if (isHovered) {
        clearTimeout(hoverLeaveTimer);
        hoverLeaveTimer = setTimeout(() => {
          isHovered = false;
          const shouldPause = Boolean(
            state.typing || state.venomMode || anyPanelOpen() || state.asleep || dragActive || grabbing
          );
          phys.setCrawlPaused(shouldPause);
          renderHoverCloud();
        }, 250);
      }

      if (hit && phys.mode === 'hang' && Math.abs(e.movementX) > 2) {
        phys.nudgeSway(Math.max(-2.2, Math.min(2.2, e.movementX * 0.12)));
      }
    },
    { passive: true }
  );

  document.addEventListener('mouseleave', () => {
    anchorEl.classList.remove('is-ghost');
    clearTimeout(hoverLeaveTimer);
    isHovered = false;
    renderHoverCloud();
    if (!dragActive && !state.menu && !state.aiOpen && !grabbing) setInteractive(false);
  });

  backdropEl.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.pick('close-panels');
  });

  radialCenterEl.addEventListener('mouseenter', () => {
    radialHintEl.textContent = '×';
    radialMenuEl.classList.remove('has-hint');
    window.buddy.pick('haptic', { pattern: 'level' });
  });

  radialCenterEl.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.pick('close-panels');
  });

  document.addEventListener('click', (e) => {
    if (suppressNextClick) return;
    const clipEl = e.target instanceof Element ? e.target.closest('[data-clip]') : null;
    if (clipEl) {
      window.buddy.clipboardAction(clipEl.dataset.clip);
      return;
    }

    const actionEl = e.target instanceof Element ? e.target.closest('[data-c]') : null;
    if (!actionEl) return;
    if (metrics.requireOptionToClick && !anyPanelOpen() && !e.altKey) return;
    window.buddy.pick(actionEl.dataset.c);
  });

  shelfPasteEl?.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.shelfAction('paste');
  });

  shelfClearEl.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.shelfAction('clear');
  });

  document.addEventListener('dragover', (e) => {
    const target = e.target instanceof Element ? e.target.closest('.drop-target') : null;
    if (!target) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    anchorEl.classList.add('is-drag-over');
    if (target === shelfDropWellEl) shelfDropWellEl.classList.add('over');
  });

  document.addEventListener('dragleave', (e) => {
    const target = e.target instanceof Element ? e.target.closest('.drop-target') : null;
    if (!target) return;
    if (target === shelfDropWellEl) shelfDropWellEl.classList.remove('over');
    anchorEl.classList.remove('is-drag-over');
  });

  document.addEventListener('drop', (e) => {
    const target = e.target instanceof Element ? e.target.closest('.drop-target') : null;
    if (!target) {
      e.preventDefault();
      return;
    }
    handleDrop(e);
  });

  window.buddy.onMetrics(applyMetrics);
  window.buddy.onState(applyState);
  window.buddy.onShelf((items) => {
    shelfItems = Array.isArray(items) ? items : [];
    renderShelf();
  });

  window.buddy.onDrag(({ active }) => {
    dragActive = Boolean(active);
    if (!dragActive) {
      anchorEl.classList.remove('is-drag-active', 'is-snag-ready', 'is-drag-over');
      shelfDropWellEl.classList.remove('over');
      const haloLabel = dropHaloEl?.querySelector('span');
      if (haloLabel) haloLabel.textContent = 'Drop into Web';
      if (!anyPanelOpen()) setInteractive(false);
    }
    renderHoverCloud();
  });

  window.buddy.onCursor((pt) => {
    if (!pt || typeof pt.x !== 'number' || typeof pt.y !== 'number') return;
    const localX = pt.x - (metrics.bounds?.x || 0);
    const localY = pt.y - (metrics.bounds?.y || 0);
    const insideDisplay =
      localX >= 0 &&
      localX <= (metrics.bounds?.width || window.innerWidth) &&
      localY >= 0 &&
      localY <= (metrics.bounds?.height || window.innerHeight);

    if (dragActive && insideDisplay) {
      handleDragFollow(localX, localY);
    }
    if (webSaverPhase !== 'whistling') {
      spidey.updateCursor(pt.x, pt.y, metrics.bounds, phys.rotation);
    }
  });

  window.buddy.onCompressRequest(compressWithCanvas);

  function dismissComicWelcome() {
    comicBubbleEl?.classList.remove('visible');
    phys.cancelGreet();
  }

  comicBubbleEl?.addEventListener('click', (e) => {
    e.stopPropagation();
    dismissComicWelcome();
  });

  let comicOnlyTimer = null;

  window.buddy.onWelcome((payload) => {
    if (!payload) return;
    clearTimeout(comicOnlyTimer);
    const f = getSafeFrame();
    phys.setFrame(f, metrics.barHeight, metrics.hangThreadLength ?? 30, metrics.motion?.crawlSpeed ?? 92);
    const dur = Math.max(2200, Number(payload.durationMs) || 5500);
    const shouldRappel = payload.rappel !== false;

    if (comicTextEl) comicTextEl.textContent = payload.text || 'Hi! Welcome back!';
    const bw = metrics.bounds?.width || window.innerWidth;
    comicBubbleEl?.classList.toggle('flip-left', !shouldRappel && phys.x > bw - 300);
    comicBubbleEl?.classList.add('visible');

    if (shouldRappel) {
      const ratio = typeof payload.dropRatio === 'number' ? payload.dropRatio : 0.46;
      const midY = Math.round((metrics.bounds?.height || window.innerHeight) * ratio);
      phys.rappelGreet({
        targetY: midY,
        durationMs: dur,
        wave: payload.wave !== false,
        onFinish: () => comicBubbleEl?.classList.remove('visible'),
      });
    } else {
      phys.bounceHappy();
      comicOnlyTimer = setTimeout(() => {
        comicBubbleEl?.classList.remove('visible');
      }, dur);
    }
  });

  function clearWhistleAct({ hideBubble = true } = {}) {
    clearTimeout(whistleDelayTimer);
    clearTimeout(whistleTimer);
    if (Array.isArray(whistleGazeTimer)) {
      whistleGazeTimer.forEach((id) => clearTimeout(id));
    } else {
      clearInterval(whistleGazeTimer);
    }
    whistleDelayTimer = null;
    whistleTimer = null;
    whistleGazeTimer = null;
    anchorEl.classList.remove('is-whistling');
    if (hideBubble) comicBubbleEl?.classList.remove('visible');
    spidey.gazeTarget = { x: 0, y: 0, tilt: 0 };
    if (!spidey.gazeRaf) spidey.stepGaze();
  }

  function startWhistleCornerAct(atRight, line) {
    clearWhistleAct({ hideBubble: false });
    webSaverPhase = 'whistling';
    spidey.setFlip(false);
    anchorEl.classList.add('is-whistling');
    if (comicTextEl) comicTextEl.textContent = line || '♪ *whistles innocently* ♪';
    comicBubbleEl?.classList.toggle('flip-left', Boolean(atRight));
    comicBubbleEl?.classList.add('visible');

    // Upside-down at top corner: local -x is screen-right, +x is screen-left, +y is up
    const awayX = atRight ? -5.4 : 5.4;
    const peekX = atRight ? 5.2 : -5.2;
    const setGaze = (x, y, tilt) => {
      if (webSaverPhase !== 'whistling') return;
      spidey.gazeTarget = { x, y, tilt };
      if (!spidey.gazeRaf) spidey.stepGaze();
    };

    // Innocent look away -> quick guilty side-eye peek at center -> snap eyes away!
    setGaze(awayX, 2.2, awayX * 0.9);
    whistleGazeTimer = [
      setTimeout(() => setGaze(peekX, -1.6, peekX * 0.45), 1050),
      setTimeout(() => setGaze(awayX, 2.5, awayX * 1.0), 1750),
      setTimeout(() => setGaze(peekX, -1.4, peekX * 0.45), 2900),
      setTimeout(() => setGaze(awayX, 2.1, awayX * 0.9), 3550),
    ];

    whistleTimer = setTimeout(() => {
      clearWhistleAct({ hideBubble: true });
      webSaverPhase = 'idle';
      const f = getSafeFrame();
      phys.swingTo(f.notchX, f.hangY, {
        targetMode: 'hang',
        targetEdge: 'top',
        duration: 1.15,
      });
      alignUiBox();
    }, 4600);
  }

  function handleWebSaverEvent(payload) {
    const f = getSafeFrame();
    phys.setFrame(f, metrics.barHeight, metrics.hangThreadLength ?? 30, metrics.motion?.crawlSpeed ?? 92);

    if (payload.phase === 'start') {
      clearWhistleAct({ hideBubble: true });
      webSaverPhase = 'active';
      const cx = Math.round((metrics.bounds?.width || window.innerWidth) / 2);
      const cy = Math.round((metrics.bounds?.height || window.innerHeight) / 2);
      webSaver.resize(metrics.bounds?.width || window.innerWidth, metrics.bounds?.height || window.innerHeight);

      // Swing to center first, THEN actively shoot & weave the black comic web
      phys.holdAtCenter(cx, cy, {
        onArrive: () => {
          if (webSaverPhase !== 'active') return;
          webSaver.start(cx, cy, {
            onSpideyPose: (px, py, rot, flip) => {
              if (webSaverPhase !== 'active') return;
              spidey.setFlip(flip);
              phys.setWebSpinPose(px, py, rot);
            },
            onComplete: () => {
              if (webSaverPhase !== 'active') return;
              spidey.setFlip(false);
              phys.setWebSpinPose(cx, cy, 0);
              phys.bounceHappy();
            },
          });
        },
      });
      return;
    }

    if (payload.phase === 'caught') {
      clearWhistleAct({ hideBubble: true });
      webSaverPhase = 'caught';
      spidey.setFlip(false);
      webSaver.snapAway();
      phys.bounceHappy();

      const atRight = Math.random() < 0.5;
      const cornerX = atRight
        ? Math.max(f.notchX + 120, f.rightX - 24)
        : Math.min(f.notchX - 120, f.leftX + 24);
      const cornerY = f.hangY;

      // Brief shocked beat, then a slower, clearly visible scramble swing to the corner
      whistleDelayTimer = setTimeout(() => {
        if (webSaverPhase !== 'caught') return;
        phys.swingTo(cornerX, cornerY, {
          targetMode: 'hang',
          targetEdge: 'top',
          duration: 1.05,
          onArrive: () => startWhistleCornerAct(atRight, payload.line),
        });
        alignUiBox();
      }, 280);
      return;
    }

    if (payload.phase === 'abort') {
      clearWhistleAct({ hideBubble: true });
      webSaver.abort();
      spidey.setFlip(false);
      webSaverPhase = 'idle';
      anchorEl.classList.remove('is-web-saver');
      phys.snapTo(f.notchX, f.hangY, 'hang', 'top');
      alignUiBox();
    }
  }

  window.buddy.onEvent((payload) => {
    if (payload?.type === 'web-saver') {
      handleWebSaverEvent(payload);
      return;
    }
    if (!payload) return;
    if (payload.type === 'posture') {
      goToPosture(payload.value, { x: payload.x, y: payload.y });
    } else if (payload.type === 'swing') {
      goToPosture(payload.posture || 'hang', { x: payload.x, y: payload.y });
    } else if (payload.type === 'pomo-phase') {
      const f = getSafeFrame();
      if (payload.phase === 'work') {
        // Venom focus starts -> calmly swing back to center notch and lock in.
        phys.swingTo(f.notchX, f.hangY, { targetMode: 'hang', targetEdge: 'top' });
      } else if (payload.phase === 'break') {
        // Break starts -> joyful web-swing across the screen!
        const nx = f.leftX + 140 + Math.random() * Math.max(120, f.rightX - f.leftX - 280);
        phys.swingTo(nx, f.bottomY, {
          targetMode: 'corner',
          targetEdge: 'bottom',
          onArrive: () => phys.bounceHappy(),
        });
      }
    }
  });

  renderShelf();
  renderPomoPresets();
  buildRadialMenu();
  window.buddy.ready();
})();

(() => {
  const backdrop = document.getElementById('panel-backdrop');
  const panelIds = ['flow-prompt', 'pomo-panel', 'shelf-panel', 'github-panel'];

  function isPanelVisible(el) {
    if (!el) return false;
    return window.getComputedStyle(el).display !== 'none';
  }

  function syncBackdrop() {
    if (!backdrop) return;
    const anyOpen = panelIds.some((id) => isPanelVisible(document.getElementById(id)));
    backdrop.classList.toggle('open', anyOpen);
  }

  backdrop?.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.pick('close-panels');
  });

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (panelIds.some((id) => isPanelVisible(document.getElementById(id)))) {
      e.preventDefault();
      window.buddy.pick('close-panels');
    }
  });

  const observer = new MutationObserver(syncBackdrop);
  for (const id of panelIds) {
    const el = document.getElementById(id);
    if (el) observer.observe(el, { attributes: true, attributeFilter: ['class', 'style'] });
  }
  window.buddy?.onState?.(() => setTimeout(syncBackdrop, 0));
  syncBackdrop();
})();
