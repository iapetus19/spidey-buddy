(() => {
  const stage = document.getElementById('stage');
  if (!stage) return;

  const backdrop = document.createElement('div');
  backdrop.id = 'qwen-backdrop';
  backdrop.className = 'hit';

  const bar = document.createElement('div');
  bar.id = 'qwen-bar';
  bar.className = 'hit';
  bar.innerHTML = `
    <div class="qwen-input-row">
      <span class="qwen-tag" id="qwen-mode-tag">FAST</span>
      <input id="qwen-input" type="text" autocomplete="off" spellcheck="false" placeholder="Ask Qwen… (prefix /think for deep reasoning)" />
      <button class="mini-btn" id="qwen-send">Run</button>
    </div>
    <details id="qwen-thinking">
      <summary>Reasoning</summary>
      <div id="qwen-thinking-text"></div>
    </details>
    <div id="qwen-output"></div>
    <div id="qwen-confirm">
      <span id="qwen-confirm-text"></span>
      <div class="qwen-confirm-actions">
        <button class="mini-btn approve" id="qwen-approve">Approve</button>
        <button class="mini-btn danger" id="qwen-cancel">Cancel</button>
      </div>
    </div>
    <div class="qwen-hint">
      <span id="qwen-model-label">qwen3.5:9b · local Ollama</span>
      <span>Enter run · /think deep · Esc close</span>
    </div>
  `;

  stage.append(backdrop, bar);

  const input = document.getElementById('qwen-input');
  const sendBtn = document.getElementById('qwen-send');
  const modeTag = document.getElementById('qwen-mode-tag');
  const modelLabel = document.getElementById('qwen-model-label');
  const thinkingBox = document.getElementById('qwen-thinking');
  const thinkingText = document.getElementById('qwen-thinking-text');
  const outputBox = document.getElementById('qwen-output');
  const confirmBox = document.getElementById('qwen-confirm');
  const confirmText = document.getElementById('qwen-confirm-text');
  const approveBtn = document.getElementById('qwen-approve');
  const cancelBtn = document.getElementById('qwen-cancel');

  let pendingId = null;
  let isOpen = false;

  function setOpen(open) {
    isOpen = Boolean(open);
    backdrop.classList.toggle('open', isOpen);
    bar.classList.toggle('open', isOpen);
    if (isOpen) {
      setTimeout(() => {
        input.focus();
        input.select();
      }, 20);
    }
  }

  function submit() {
    const val = input.value.trim();
    if (!val) return;
    window.buddy.aiAsk(val);
  }

  input.addEventListener('input', () => {
    const deep = input.value.trimStart().startsWith('/think ');
    modeTag.textContent = deep ? 'DEEP' : 'FAST';
    modeTag.classList.toggle('deep', deep);
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      window.buddy.aiClose();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (isOpen && e.key === 'Escape') {
      e.preventDefault();
      window.buddy.aiClose();
    }
  });

  sendBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    submit();
  });

  backdrop.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.aiClose();
  });

  approveBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (pendingId) window.buddy.aiConfirm(pendingId, true);
  });

  cancelBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (pendingId) window.buddy.aiConfirm(pendingId, false);
  });

  window.buddy.onAi((payload) => {
    if (!payload) return;
    if (payload.model) {
      modelLabel.textContent = `${payload.model} · local Ollama`;
    }
    if (typeof payload.open === 'boolean') {
      setOpen(payload.open);
    }
    if (payload.mode) {
      const deep = payload.mode === 'deep';
      modeTag.textContent = payload.busy ? (deep ? 'THINKING…' : 'ROUTING…') : deep ? 'DEEP' : 'FAST';
      modeTag.classList.toggle('deep', deep);
    }
    if (typeof payload.thinking === 'string') {
      thinkingText.textContent = payload.thinking;
      thinkingBox.classList.toggle('visible', payload.thinking.length > 0);
    }
    if (typeof payload.error === 'string' && payload.error) {
      outputBox.textContent = payload.error;
      outputBox.classList.add('visible', 'error');
    } else if (typeof payload.content === 'string') {
      outputBox.classList.remove('error');
      outputBox.textContent = payload.content || (payload.busy ? 'Working…' : '');
      outputBox.classList.toggle('visible', Boolean(outputBox.textContent));
    }
    if ('pending' in payload) {
      pendingId = payload.pending?.id || null;
      confirmText.textContent = payload.pending?.summary || '';
      confirmBox.classList.toggle('visible', Boolean(pendingId));
    }
  });
})();
