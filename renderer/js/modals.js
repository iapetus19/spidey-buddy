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
