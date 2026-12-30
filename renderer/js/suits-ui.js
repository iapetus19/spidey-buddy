(() => {
  const petSvg = document.getElementById('pet');
  const backdropEl = document.getElementById('suit-backdrop');
  const modalEl = document.getElementById('suit-modal');
  const gridEl = document.getElementById('suit-grid');
  const activeNameEl = document.getElementById('suit-active-name');
  const closeBtn = document.getElementById('suit-close-btn');

  const SUITS = window.SPIDEY_SUITS || [];
  const SUITS_MAP = window.SPIDEY_SUITS_MAP || {};
  const ALL_EXTRAS = [
    'iron-arms',
    'hoodie',
    'punk-vest',
    'punk-spikes',
    'noir-collar',
    'noir-goggles',
    'armor-lines',
    'spirit-flames',
  ];

  let appliedSuitId = '';
  let customSuitsSig = '';
  const customSuitIds = new Set();
  let isOpen = false;

  function applySuit(suitId) {
    const suit = SUITS_MAP[suitId] || SUITS_MAP.classic;
    if (!suit || !petSvg) return;
    if (appliedSuitId === suit.id) return;
    appliedSuitId = suit.id;

    petSvg.dataset.suit = suit.id;
    petSvg.dataset.emblem = suit.emblemStyle || 'default';
    document.body.dataset.suit = suit.id;

    const s = petSvg.style;
    s.setProperty('--suit-primary', suit.primary);
    s.setProperty('--suit-secondary', suit.secondary);
    s.setProperty('--suit-primary-dark', suit.primaryDark);
    s.setProperty('--suit-secondary-dark', suit.secondaryDark);
    s.setProperty('--suit-web', suit.web);
    s.setProperty('--suit-web-opacity', String(suit.webOpacity ?? 0.45));
    s.setProperty('--suit-emblem', suit.emblem);
    s.setProperty('--suit-outline', suit.outline || '#181822');
    s.setProperty('--suit-shine', suit.shine || '#ff8a8a');
    s.setProperty('--suit-accent', suit.accent || suit.primary);
    s.setProperty('--suit-lens-fill', suit.lensFill || '#ffffff');
    s.setProperty('--suit-lens-stroke', suit.lensStroke || '#15151e');
    s.setProperty('--suit-lens-glow', suit.lensGlow || 'none');

    const extraSet = new Set(suit.extras || []);
    for (const key of ALL_EXTRAS) {
      const el = document.getElementById('suit-extra-' + key);
      if (el) el.classList.toggle('active', extraSet.has(key));
    }

    if (activeNameEl) activeNameEl.textContent = suit.name;
    syncSelectedCard(suit.id);
  }

  function syncSelectedCard(activeId) {
    if (!gridEl) return;
    gridEl.querySelectorAll('.suit-card').forEach((card) => {
      card.classList.toggle('selected', card.dataset.suitId === activeId);
    });
  }

  function buildGrid() {
    if (!gridEl) return;
    gridEl.innerHTML = '';
    for (const suit of SUITS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'suit-card hit';
      btn.dataset.suitId = suit.id;

      // Mini Spider-Man mask preview badge using exact suit colors
      btn.innerHTML =
        '<div class="suit-preview" style="--p:' + suit.primary + ';--s:' + suit.secondary + ';--a:' + suit.accent + ';--lf:' + suit.lensFill + ';--ls:' + suit.lensStroke + '">' +
          '<svg viewBox="0 0 44 44" aria-hidden="true">' +
            '<circle cx="22" cy="22" r="19" fill="var(--s)" stroke="rgba(235,219,178,0.22)" stroke-width="1.2"/>' +
            '<path d="M22 6 C31 6, 37 12, 37 21 C37 30, 31 37, 22 37 C13 37, 7 30, 7 21 C7 12, 13 6, 22 6 Z" fill="var(--p)" stroke="#141617" stroke-width="2"/>' +
            '<path d="M11 19 Q16 17 20.2 22.2 Q19 27.5 14 27.2 Q10.5 26 11 19 Z" fill="var(--lf)" stroke="var(--ls)" stroke-width="2"/>' +
            '<path d="M33 19 Q28 17 23.8 22.2 Q25 27.5 30 27.2 Q33.5 26 33 19 Z" fill="var(--lf)" stroke="var(--ls)" stroke-width="2"/>' +
            '<circle cx="35" cy="35" r="4.2" fill="var(--a)" stroke="#1d2021" stroke-width="1.5"/>' +
          '</svg>' +
        '</div>' +
        '<div class="suit-info">' +
          '<div class="suit-name">' + suit.name + '</div>' +
          '<div class="suit-tag">' + suit.tag + '</div>' +
        '</div>';

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        applySuit(suit.id);
        window.buddy.pick('set-suit', { id: suit.id });
      });

      gridEl.appendChild(btn);
    }
    syncSelectedCard(appliedSuitId || 'classic');
  }

  function setModalOpen(open) {
    isOpen = Boolean(open);
    backdropEl?.classList.toggle('open', isOpen);
    modalEl?.classList.toggle('open', isOpen);
    if (isOpen) {
      window.buddy.setInteractive(true);
    }
  }

  backdropEl?.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.pick('close-panels');
  });

  closeBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.pick('close-panels');
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      window.buddy.pick('close-panels');
    }
  });

  buildGrid();
  applySuit('classic');

function syncCustomSuits(list) {
    const incoming = Array.isArray(list) ? list : [];
    const sig = JSON.stringify(incoming);
    if (sig === customSuitsSig) return;
    customSuitsSig = sig;

    for (let i = SUITS.length - 1; i >= 0; i--) {
      if (customSuitIds.has(SUITS[i].id)) {
        delete SUITS_MAP[SUITS[i].id];
        SUITS.splice(i, 1);
      }
    }
    customSuitIds.clear();

    for (const suit of incoming) {
      if (!suit || typeof suit.id !== 'string') continue;
      customSuitIds.add(suit.id);
      SUITS.push(suit);
      SUITS_MAP[suit.id] = suit;
    }

    buildGrid();
    if (appliedSuitId && !SUITS_MAP[appliedSuitId]) {
      appliedSuitId = '';
      applySuit('classic');
    } else if (appliedSuitId && SUITS_MAP[appliedSuitId]) {
      const target = appliedSuitId;
      appliedSuitId = '';
      applySuit(target);
    }
  }

  window.buddy.onEvent((payload) => {
    if (payload && payload.type === 'link:config' && Array.isArray(payload.suits)) {
      syncCustomSuits(payload.suits);
    }
  });

  window.buddy.onState((s) => {
    if (!s) return;
    if (Array.isArray(s.customSuits)) syncCustomSuits(s.customSuits);
    if (s.suit) applySuit(s.suit);
    const shouldOpen = Boolean(s.suitsOpen && !s.aiOpen && !s.grabbed && !s.dragActive);
    if (shouldOpen !== isOpen) setModalOpen(shouldOpen);
  });

  window.applySpideySuit = applySuit;
})();
