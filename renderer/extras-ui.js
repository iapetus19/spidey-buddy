(() => {
  const clipHistoryList = document.getElementById('clip-history-list');
  const clipHistoryClear = document.getElementById('clip-history-clear');
  const githubPanel = document.getElementById('github-panel');
  const githubPrList = document.getElementById('github-pr-list');
  const githubRunList = document.getElementById('github-run-list');
  const devPresetBtn = document.getElementById('preset-dev-btn');
  const chillPresetBtn = document.getElementById('preset-chill-btn');

  devPresetBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.presetAction('dev');
  });

  chillPresetBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.presetAction('chill');
  });

  clipHistoryClear?.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.clipboardAction('history-clear');
  });

  window.buddy.onClipboardHistory((items) => {
    if (!clipHistoryList) return;
    const list = Array.isArray(items) ? items : [];
    clipHistoryList.innerHTML = '';
    if (clipHistoryClear) {
      clipHistoryClear.style.display = list.length > 0 ? 'inline-block' : 'none';
    }
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'clip-empty';
      empty.textContent = 'Copy text to build history';
      clipHistoryList.append(empty);
      return;
    }

    for (const item of list) {
      const row = document.createElement('div');
      row.className = 'clip-hist-row';
      row.title = 'Click to copy back to clipboard';

      const tag = document.createElement('span');
      tag.className = 'clip-kind';
      tag.textContent = item.kind || 'TXT';

      const txt = document.createElement('span');
      txt.className = 'clip-preview';
      txt.textContent = item.preview || '';

      const del = document.createElement('button');
      del.className = 'clip-del';
      del.textContent = '×';
      del.title = 'Remove';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        window.buddy.clipboardAction('history-remove', { id: item.id });
      });

      row.addEventListener('click', (e) => {
        e.stopPropagation();
        window.buddy.clipboardAction('history-copy', { id: item.id });
      });

      row.append(tag, txt, del);
      clipHistoryList.append(row);
    }
  });

  window.buddy.onState((s) => {
    if (!s || !githubPanel) return;
    githubPanel.style.display = s.githubOpen ? 'block' : 'none';
    if (!s.githubOpen) return;

    const gh = s.github || {};
    const prs = Array.isArray(gh.prs) ? gh.prs : [];
    const runs = Array.isArray(gh.runs) ? gh.runs : [];

    githubPrList.innerHTML = '';
    if (prs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'clip-empty';
      empty.textContent = gh.available ? 'No pending PR reviews' : 'Login with `gh auth login` to enable';
      githubPrList.append(empty);
    } else {
      for (const pr of prs) {
        const row = document.createElement('div');
        row.className = 'gh-row';
        const label = document.createElement('span');
        label.className = 'gh-label';
        label.textContent = `#${pr.number} ${pr.title}`;
        label.title = `${pr.repo} #${pr.number}`;
        const btn = document.createElement('button');
        btn.className = 'mini-btn';
        btn.textContent = 'Open';
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (pr.url) window.buddy.openExternal(pr.url);
        });
        row.append(label, btn);
        githubPrList.append(row);
      }
    }

    githubRunList.innerHTML = '';
    for (const r of runs) {
      const row = document.createElement('div');
      row.className = 'gh-row';
      const dot = document.createElement('span');
      const ok = r.conclusion === 'success';
      const fail = r.conclusion === 'failure' || r.conclusion === 'timed_out';
      dot.className = `gh-dot ${ok ? 'ok' : fail ? 'fail' : 'run'}`;
      const label = document.createElement('span');
      label.className = 'gh-label';
      label.textContent = `${r.repo} · ${r.name}`;
      row.append(dot, label);
      if (r.url) {
        const btn = document.createElement('button');
        btn.className = 'mini-btn';
        btn.textContent = 'View';
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          window.buddy.openExternal(r.url);
        });
        row.append(btn);
      }
      githubRunList.append(row);
    }
  });
})();
