(() => {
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
