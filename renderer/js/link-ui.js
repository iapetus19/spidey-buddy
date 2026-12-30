(() => {
  const anchorEl = document.getElementById('buddy-anchor');
  const senseEl = document.getElementById('fx-sense');

  const STYLE_ID = 'spidey-link-styles';
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      :root {
        --link-accent: #e23636;
        --link-accent-soft: #fca5a5;
        --link-border: rgba(226, 54, 54, 0.42);
        --link-glow: rgba(226, 54, 54, 0.22);
      }

      #fx-sense.link-sense-pulse {
        opacity: 1 !important;
        visibility: visible !important;
        filter: drop-shadow(0 0 6px var(--link-accent));
        animation: linkSenseFlash 0.48s ease-in-out infinite alternate;
      }

      #fx-sense.link-sense-pulse path,
      #fx-sense.link-sense-pulse polyline,
      #fx-sense.link-sense-pulse line {
        stroke: var(--link-accent) !important;
      }

      @keyframes linkSenseFlash {
        0% { transform: scale(0.95); opacity: 0.72; }
        100% { transform: scale(1.09); opacity: 1; }
      }

      #link-card {
        position: fixed;
        z-index: 950;
        width: 248px;
        max-width: calc(100vw - 24px);
        background: rgba(22, 22, 28, 0.94);
        border: 1px solid var(--link-border);
        border-radius: 12px;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.46), 0 0 18px var(--link-glow);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        color: #f4f4f6;
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", sans-serif;
        padding: 10px 12px 11px;
        opacity: 0;
        transform: translateY(8px) scale(0.96);
        pointer-events: none;
        transition: opacity 0.2s ease, transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
      }

      #link-card.visible {
        opacity: 1;
        transform: translateY(0) scale(1);
        pointer-events: auto;
      }

      #link-card.has-thread::before {
        content: "";
        position: absolute;
        top: -22px;
        left: 50%;
        width: 1.5px;
        height: 22px;
        background: linear-gradient(to bottom, transparent, var(--link-accent));
        opacity: 0.8;
        pointer-events: none;
      }

      .link-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 6px;
      }

      .link-badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 10px;
        font-weight: 600;
        letter-spacing: 0.09em;
        text-transform: uppercase;
        color: var(--link-accent-soft);
      }

      .link-badge svg {
        width: 12px;
        height: 12px;
        color: var(--link-accent);
        flex-shrink: 0;
      }

      .link-close {
        appearance: none;
        border: none;
        background: transparent;
        color: rgba(244, 244, 246, 0.45);
        cursor: pointer;
        padding: 2px;
        line-height: 0;
        border-radius: 5px;
        transition: color 0.15s ease, background 0.15s ease;
      }

      .link-close:hover {
        color: #ffffff;
        background: rgba(255, 255, 255, 0.08);
      }

      .link-body {
        font-size: 12.5px;
        line-height: 1.44;
        color: rgba(248, 248, 252, 0.94);
        word-wrap: break-word;
        white-space: pre-wrap;
      }

      .link-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        margin-top: 9px;
      }

      .link-btn {
        appearance: none;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        border-radius: 7px;
        font-size: 11px;
        font-weight: 600;
        padding: 5px 9px;
        cursor: pointer;
        transition: background 0.15s ease, border-color 0.15s ease, transform 0.1s ease;
      }

      .link-btn:active {
        transform: scale(0.97);
      }

      .link-btn-primary {
        background: color-mix(in srgb, var(--link-accent) 18%, transparent);
        border: 1px solid var(--link-border);
        color: var(--link-accent-soft);
      }

      .link-btn-primary:hover {
        background: color-mix(in srgb, var(--link-accent) 32%, transparent);
        border-color: var(--link-accent);
        color: #ffffff;
      }

      .link-btn-ghost {
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.1);
        color: rgba(244, 244, 246, 0.72);
      }

      .link-btn-ghost:hover {
        background: rgba(255, 255, 255, 0.1);
        color: #ffffff;
      }

      .link-btn svg {
        width: 11px;
        height: 11px;
      }
    `;
    document.head.appendChild(style);
  }

  const ICONS = {
    sense: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 10l2.5-5L7 9l2.5-5L12 9l2-3"/></svg>',
    note: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 1v4M3 5h10v9H3zM5.5 8.5h5M5.5 11h3.5"/></svg>',
    heart: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 13.7l-1-.9C3.4 9.7 1.5 7.9 1.5 5.6 1.5 3.8 2.9 2.4 4.7 2.4c1.1 0 2.1.5 2.8 1.3.7-.8 1.7-1.3 2.8-1.3 1.8 0 3.2 1.4 3.2 3.2 0 2.3-1.9 4.1-5.5 7.2l-1 .9z"/></svg>',
    spark: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M8 2v3M8 11v3M2 8h3M11 8h3M3.8 3.8l2.1 2.1M10.1 10.1l2.1 2.1M12.2 3.8l-2.1 2.1M5.9 10.1l-2.1 2.1"/></svg>',
    close: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
  };

  const card = document.createElement('div');
  card.id = 'link-card';
  card.className = 'hit';
  document.body.appendChild(card);

  let hideTimer = null;
  let senseTimer = null;
  let isCardOpen = false;
  let latestState = null;

  let currentTheme = null;
  let bedtimeSig = '';

  function applyBedtimeOverride(cfg) {
    const peterHead = document.getElementById('bed-peter-head');
    const duvet = document.getElementById('bed-duvet');
    if (!peterHead || !duvet) return;

    const sig = cfg ? JSON.stringify(cfg) : '';
    if (sig === bedtimeSig) return;
    bedtimeSig = sig;

    const existing = document.getElementById('link-bed-head');
    if (existing) existing.remove();

    const duvetPaths = duvet.querySelectorAll(':scope > path');
    const duvetWeb = duvet.querySelector(':scope > g');
    const blanket = duvetPaths[0] || null;
    const cuff = duvetPaths[1] || null;

    if (blanket && !blanket.dataset.origFill) blanket.dataset.origFill = blanket.getAttribute('fill') || '#cc241d';
    if (cuff && !cuff.dataset.origFill) cuff.dataset.origFill = cuff.getAttribute('fill') || '#ebdbb2';
    if (duvetWeb && !duvetWeb.dataset.origStroke) {
      duvetWeb.dataset.origStroke = duvetWeb.getAttribute('stroke') || '#301014';
      duvetWeb.dataset.origOpacity = duvetWeb.getAttribute('opacity') || '0.42';
    }

    if (!cfg || !cfg.headSvg) {
      peterHead.style.display = '';
      if (blanket) blanket.setAttribute('fill', blanket.dataset.origFill);
      if (cuff) cuff.setAttribute('fill', cuff.dataset.origFill);
      if (duvetWeb) {
        duvetWeb.setAttribute('stroke', duvetWeb.dataset.origStroke);
        duvetWeb.setAttribute('opacity', duvetWeb.dataset.origOpacity);
      }
      return;
    }

    const parsed = new DOMParser().parseFromString(
      '<svg xmlns="http://www.w3.org/2000/svg">' + cfg.headSvg + '</svg>',
      'image/svg+xml'
    );
    if (parsed.querySelector('parsererror')) return;

    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.id = 'link-bed-head';
    g.setAttribute('transform', cfg.headTransform || 'rotate(-16 45 73)');
    for (const node of Array.from(parsed.documentElement.childNodes)) {
      g.appendChild(document.importNode(node, true));
    }

    peterHead.style.display = 'none';
    peterHead.parentNode.insertBefore(g, peterHead.nextSibling);

    if (blanket && cfg.duvetFill) blanket.setAttribute('fill', cfg.duvetFill);
    if (cuff && cfg.cuffFill) cuff.setAttribute('fill', cfg.cuffFill);
    if (duvetWeb) {
      if (cfg.duvetWebStroke) duvetWeb.setAttribute('stroke', cfg.duvetWebStroke);
      if (cfg.duvetWebOpacity !== undefined) duvetWeb.setAttribute('opacity', String(cfg.duvetWebOpacity));
    }
  }

  function syncVisualOverrides() {
    const theme = currentTheme || latestState?.linkTheme || null;
    const suit = latestState?.suit || 'classic';

    const ws = theme?.webSaver || null;
    window.__spideyWebPalette = ws && (!ws.suitId || ws.suitId === suit) ? ws : null;

    const bt = theme?.bedtime || null;
    applyBedtimeOverride(bt && (!bt.suitId || bt.suitId === suit) ? bt : null);
  }

  function applyTheme(theme) {
    currentTheme = theme && typeof theme === 'object' ? theme : null;
    if (currentTheme) {
      const root = document.documentElement.style;
      if (currentTheme.accent) root.setProperty('--link-accent', currentTheme.accent);
      if (currentTheme.accentSoft) root.setProperty('--link-accent-soft', currentTheme.accentSoft);
      if (currentTheme.border) root.setProperty('--link-border', currentTheme.border);
      if (currentTheme.glow) root.setProperty('--link-glow', currentTheme.glow);
    }
    syncVisualOverrides();
  }

  function pulseSpideySense(durationMs = 4600) {
    if (!senseEl) return;
    clearTimeout(senseTimer);
    senseEl.classList.add('link-sense-pulse');
    senseTimer = setTimeout(() => {
      senseEl.classList.remove('link-sense-pulse');
    }, durationMs);
  }

  function positionCard() {
    const pad = 12;
    const cardW = 248;
    const cardH = card.offsetHeight || 110;
    const rect = anchorEl ? anchorEl.getBoundingClientRect() : null;

    let left = window.innerWidth - cardW - 24;
    let top = window.innerHeight - cardH - 120;

    if (rect && rect.width > 0) {
      const centerX = rect.left + rect.width / 2;
      const preferLeft = centerX > window.innerWidth * 0.55;
      left = preferLeft ? rect.left - cardW - 10 : rect.right + 10;
      top = rect.top - 10;

      if (left < pad) left = Math.min(window.innerWidth - cardW - pad, rect.right + 10);
      if (left + cardW > window.innerWidth - pad) left = Math.max(pad, rect.left - cardW - 10);
      if (left < pad) left = pad;
      if (top < pad + 20) top = pad + 20;
      if (top + cardH > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - cardH - pad);
    }

    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top)}px`;
  }

  function restoreClickThrough() {
    const panelOpen = Boolean(
      latestState && (
        latestState.suitsOpen ||
        latestState.aiOpen ||
        latestState.pomoOpen ||
        latestState.spotifyOpen ||
        latestState.shelfOpen ||
        latestState.githubOpen ||
        latestState.nightMode === 'ask'
      )
    );
    if (!panelOpen) window.buddy.setInteractive(false);
  }

  function hideCard() {
    clearTimeout(hideTimer);
    hideTimer = null;
    if (!isCardOpen) return;
    isCardOpen = false;
    card.classList.remove('visible', 'has-thread');
    restoreClickThrough();
  }

  function showCard({ badge, icon, text, thread = false, actions = [], autoHideMs = 0 }) {
    clearTimeout(hideTimer);
    card.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'link-head';

    const badgeEl = document.createElement('div');
    badgeEl.className = 'link-badge';
    badgeEl.innerHTML = `${ICONS[icon] || ICONS.spark}<span></span>`;
    badgeEl.querySelector('span').textContent = badge;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'link-close';
    closeBtn.setAttribute('aria-label', 'Dismiss');
    closeBtn.innerHTML = ICONS.close;
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      hideCard();
    });

    head.appendChild(badgeEl);
    head.appendChild(closeBtn);
    card.appendChild(head);

    const body = document.createElement('div');
    body.className = 'link-body';
    body.textContent = text;
    card.appendChild(body);

    if (actions.length > 0) {
      const row = document.createElement('div');
      row.className = 'link-actions';
      for (const act of actions) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `link-btn ${act.primary ? 'link-btn-primary' : 'link-btn-ghost'}`;
        btn.innerHTML = `${act.icon ? ICONS[act.icon] : ''}<span></span>`;
        btn.querySelector('span').textContent = act.label;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          act.onClick(btn);
        });
        row.appendChild(btn);
      }
      card.appendChild(row);
    }

    card.classList.toggle('has-thread', Boolean(thread));
    isCardOpen = true;
    positionCard();
    requestAnimationFrame(() => {
      positionCard();
      card.classList.add('visible');
    });

    if (autoHideMs > 0) {
      hideTimer = setTimeout(() => hideCard(), autoHideMs);
    }
  }

  card.addEventListener('mouseenter', () => {
    if (isCardOpen) window.buddy.setInteractive(true);
  });

  card.addEventListener('mouseleave', () => {
    if (isCardOpen) restoreClickThrough();
  });

  function clearSearchBar() {
    const qwenInput = document.getElementById('qwen-input');
    if (qwenInput) qwenInput.value = '';
    try { window.buddy.aiClose(); } catch {}
  }

  window.buddy.onState((s) => {
    if (!s) return;
    latestState = s;
    applyTheme(s.linkTheme || null);
    if (isCardOpen) positionCard();
  });

  window.buddy.onEvent((payload) => {
    if (!payload || typeof payload.type !== 'string' || !payload.type.startsWith('link:')) return;

    if (payload.type === 'link:config') {
      if (payload.theme) applyTheme(payload.theme);
      return;
    }

    if (payload.type === 'link:paired') {
      clearSearchBar();
      pulseSpideySense(3000);
      showCard({
        badge: 'Link Active',
        icon: 'spark',
        text: payload.welcome || 'Private link active.',
        autoHideMs: 5500,
      });
      return;
    }

    if (payload.type === 'link:unlinked') {
      clearSearchBar();
      showCard({
        badge: 'Link Removed',
        icon: 'spark',
        text: 'Private link cleared from this Mac.',
        autoHideMs: 3600,
      });
      return;
    }

    if (payload.type === 'link:sent') {
      clearSearchBar();
      showCard({
        badge: payload.kind === 'note' ? 'Note Sent' : 'Ping Sent',
        icon: payload.kind === 'note' ? 'note' : 'sense',
        text: payload.text || 'Sent.',
        autoHideMs: 2600,
      });
      return;
    }

    if (payload.type === 'link:error') {
      clearSearchBar();
      showCard({
        badge: 'Link Error',
        icon: 'spark',
        text: payload.text || 'Invalid link code.',
        autoHideMs: 4000,
      });
      return;
    }

    if (payload.type === 'link:ping') {
      pulseSpideySense(5200);
      showCard({
        badge: 'Spidey-Sense',
        icon: 'sense',
        text: payload.text || 'Spidey-sense tingling.',
        actions: [
          {
            label: 'Ping back',
            icon: 'sense',
            primary: true,
            onClick: (btn) => {
              window.buddy.linkAction('ping-back');
              btn.disabled = true;
              btn.querySelector('span').textContent = 'Sent';
              setTimeout(() => hideCard(), 1100);
            },
          },
          {
            label: 'Dismiss',
            primary: false,
            onClick: () => hideCard(),
          },
        ],
      });
      return;
    }

    if (payload.type === 'link:note') {
      showCard({
        badge: 'Web Note',
        icon: 'note',
        text: payload.text || '',
        thread: true,
        actions: [
          {
            label: 'Send heart',
            icon: 'heart',
            primary: true,
            onClick: (btn) => {
              window.buddy.linkAction('react', { tag: 'heart' });
              btn.disabled = true;
              btn.querySelector('span').textContent = 'Sent';
              setTimeout(() => hideCard(), 1100);
            },
          },
          {
            label: 'Got it',
            primary: false,
            onClick: () => hideCard(),
          },
        ],
      });
      return;
    }

    if (payload.type === 'link:reaction') {
      pulseSpideySense(3200);
      showCard({
        badge: 'Spidey-Sense',
        icon: 'heart',
        text: payload.text || 'Sent you a heart.',
        autoHideMs: 5500,
      });
      return;
    }

    if (payload.type === 'link:morning') {
      showCard({
        badge: 'Good Morning',
        icon: 'spark',
        text: payload.text || '',
        autoHideMs: 9000,
      });
      return;
    }

    if (payload.type === 'link:weather') {
      showCard({
        badge: 'Weather Note',
        icon: 'spark',
        text: payload.text || '',
        autoHideMs: 9000,
      });
    }
  });
})();
