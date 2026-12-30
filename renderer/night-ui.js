(() => {
  const backdropEl = document.getElementById('night-backdrop');
  const modalEl = document.getElementById('night-modal');
  const yesBtn = document.getElementById('night-yes-btn');
  const noBtn = document.getElementById('night-no-btn');
  const dismissBtn = document.getElementById('night-close-btn');
  const bedSceneEl = document.getElementById('bedtime-scene');
  const anchorEl = document.getElementById('buddy-anchor');
  const comicBubbleEl = document.getElementById('comic-bubble');
  const comicTextEl = document.getElementById('comic-text');
  const headEl = document.getElementById('spidey-head');

  const BATMAN_LINES = [
    "I'm Batman.",
    "I'm Batman. ...Now lock in.",
    "I'm Batman. Gotham—I mean, your notes need you.",
  ];

  let currentMode = 'none';
  let bedSeqTimers = [];
  let batmanBubbleTimer = null;
  let batmanIdx = 0;

  function clearBedTimers() {
    for (const id of bedSeqTimers) clearTimeout(id);
    bedSeqTimers = [];
  }

  function showBatmanBubble() {
    clearTimeout(batmanBubbleTimer);
    if (!comicBubbleEl || !comicTextEl) return;
    const line = BATMAN_LINES[batmanIdx % BATMAN_LINES.length];
    batmanIdx += 1;
    comicTextEl.textContent = line;

    const rect = anchorEl ? anchorEl.getBoundingClientRect() : null;
    const atRight = rect ? rect.left + rect.width / 2 > window.innerWidth * 0.58 : false;
    comicBubbleEl.classList.toggle('flip-left', atRight);
    comicBubbleEl.classList.add('visible');

    batmanBubbleTimer = setTimeout(() => {
      comicBubbleEl.classList.remove('visible');
    }, 4400);
  }

  function startBedtimeSequence() {
    clearBedTimers();
    if (!bedSceneEl) return;
    bedSceneEl.classList.remove('lamp-off', 'sleeping', 'lamp-click');
    bedSceneEl.classList.add('visible');

    // Beat 1: Tucked in with lamp on -> Beat 2 (1.35s): *click* lamp off -> Beat 3 (1.9s): Zzz asleep
    bedSeqTimers.push(
      setTimeout(() => {
        bedSceneEl.classList.add('lamp-click', 'lamp-off');
      }, 1350)
    );
    bedSeqTimers.push(
      setTimeout(() => {
        bedSceneEl.classList.remove('lamp-click');
        bedSceneEl.classList.add('sleeping');
      }, 2050)
    );
  }

  function stopBedtimeSequence() {
    clearBedTimers();
    if (!bedSceneEl) return;
    bedSceneEl.classList.remove('visible', 'lamp-off', 'sleeping', 'lamp-click');
  }

  function syncSuitColorsToNight(suitId) {
    const suit = window.SPIDEY_SUITS_MAP?.[suitId] || window.SPIDEY_SUITS_MAP?.classic;
    if (!suit || !bedSceneEl) return;
    bedSceneEl.style.setProperty('--suit-primary', suit.primary);
    bedSceneEl.style.setProperty('--suit-lens-fill', suit.lensFill || '#ffffff');
    bedSceneEl.style.setProperty('--suit-lens-stroke', suit.lensStroke || '#15151e');
    bedSceneEl.style.setProperty('--suit-web', suit.web || '#301014');
  }

  function applyNightMode(nextMode, { announceBatman = false } = {}) {
    const mode = nextMode || 'none';
    const changed = mode !== currentMode;
    currentMode = mode;

    document.body.classList.toggle('is-night-ask', mode === 'ask');
    document.body.classList.toggle('is-night-batman', mode === 'batman');
    document.body.classList.toggle('is-night-bed', mode === 'bed');

    const askOpen = mode === 'ask';
    backdropEl?.classList.toggle('open', askOpen);
    modalEl?.classList.toggle('open', askOpen);
    if (askOpen) {
      window.buddy.setInteractive(true);
    }

    if (mode === 'bed') {
      if (changed) startBedtimeSequence();
    } else {
      stopBedtimeSequence();
    }

    if (mode === 'batman' && (changed || announceBatman)) {
      if (headEl) {
        headEl.classList.remove('night-poof');
        void headEl.getBoundingClientRect();
        headEl.classList.add('night-poof');
      }
      showBatmanBubble();
    } else if (changed && mode !== 'batman') {
      clearTimeout(batmanBubbleTimer);
    }
  }

  yesBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.pick('night-study');
  });

  noBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.pick('night-bed');
  });

  dismissBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.pick('close-panels');
  });

  backdropEl?.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.pick('close-panels');
  });

  bedSceneEl?.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.pick('night-wake');
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && currentMode === 'ask') {
      e.preventDefault();
      window.buddy.pick('close-panels');
    }
  });

  window.buddy.onState((s) => {
    if (!s) return;
    if (s.suit) syncSuitColorsToNight(s.suit);
    const mode = s.nightMode || 'none';
    if (mode !== currentMode) {
      applyNightMode(mode);
    }
  });

  window.buddy.onEvent((payload) => {
    if (!payload || payload.type !== 'night') return;
    if (payload.phase === 'batman') {
      applyNightMode('batman', { announceBatman: true });
    } else if (payload.phase === 'bed') {
      applyNightMode('bed');
    } else if (payload.phase === 'ask') {
      applyNightMode('ask');
    } else if (payload.phase === 'wake') {
      applyNightMode('none');
    }
  });
})();
