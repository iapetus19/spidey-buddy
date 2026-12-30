(() => {
  const card = document.getElementById('spotify-card');
  const artEl = document.getElementById('sp-art');
  const eqEl = document.getElementById('sp-eq');
  const titleEl = document.getElementById('sp-title');
  const artistEl = document.getElementById('sp-artist');
  const fillEl = document.getElementById('sp-progress-fill');
  const playPauseBtn = document.getElementById('sp-playpause');
  const radialMenuEl = document.getElementById('radial-menu');
  const anchorEl = document.getElementById('buddy-anchor');

  if (!card) return;

  let currentMetrics = { bounds: { width: window.innerWidth, height: window.innerHeight }, barHeight: 32 };
  let lastArt = '';

  function positionCard(isRadialOpen) {
    const bw = currentMetrics.bounds?.width || window.innerWidth;
    const bh = currentMetrics.bounds?.height || window.innerHeight;
    const barH = Number.isFinite(currentMetrics.barHeight) ? Math.max(0, currentMetrics.barHeight) : 32;

    let cx = bw / 2;
    let topY = barH + 20;

    if (isRadialOpen && radialMenuEl) {
      const rx = parseFloat(radialMenuEl.style.left) || bw / 2;
      const ry = parseFloat(radialMenuEl.style.top) || bh / 2;
      cx = Math.max(156, Math.min(bw - 156, rx));
      // Place cleanly below the 224px radial ring when near top/notch, or above it when lower.
      topY = ry < bh * 0.48 ? ry + 152 : ry - 244;
    } else if (anchorEl) {
      const rect = anchorEl.getBoundingClientRect();
      cx = Math.max(156, Math.min(bw - 156, rect.left + rect.width / 2));
      topY = rect.top < bh * 0.48 ? rect.bottom + 14 : rect.top - 102;
    }

    topY = Math.max(barH + 10, Math.min(bh - 104, topY));
    card.style.left = `${Math.round(cx)}px`;
    card.style.top = `${Math.round(topY)}px`;
  }

  card.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-sp]') : null;
    if (!btn) return;
    e.stopPropagation();
    window.buddy.spotifyAction(btn.dataset.sp);
  });

  window.buddy.onMetrics((m) => {
    if (m) currentMetrics = m;
  });

  window.buddy.onState((s) => {
    if (!s) return;
    const sp = s.spotify || {};
    const playing = Boolean(sp.playing);
    document.body.classList.toggle('is-music-playing', playing);

    const shouldShow = Boolean(
      sp.running &&
        sp.title &&
        !s.aiOpen &&
        !s.dragActive &&
        !s.grabbed &&
        (s.menu || s.spotifyOpen)
    );

    if (!shouldShow) {
      card.classList.remove('open');
      return;
    }

    titleEl.textContent = sp.title || 'Not Playing';
    artistEl.textContent = [sp.artist, sp.album].filter(Boolean).join(' · ');
    eqEl.classList.toggle('playing', playing);
    playPauseBtn.textContent = playing ? '⏸' : '▶';

    const pct = sp.durationSec > 0 ? Math.min(100, (sp.positionSec / sp.durationSec) * 100) : 0;
    fillEl.style.width = `${pct.toFixed(1)}%`;

    if (sp.artworkUrl && sp.artworkUrl !== lastArt) {
      lastArt = sp.artworkUrl;
      artEl.src = sp.artworkUrl;
      artEl.style.display = 'block';
    } else if (!sp.artworkUrl) {
      artEl.style.display = 'none';
    }

    positionCard(Boolean(s.menu));
    card.classList.add('open');
  });
})();
