function createPomodoro({ state, closePanels, setInteractive, talk, sendToRenderer, pushState }) {
  function getPomoRemainingMs(now = Date.now()) {
    const p = state.pomo;
    if (!p.active) return 0;
    if (p.paused) return Math.max(0, p.remainingMs);
    return Math.max(0, p.endAt - now);
  }

  function formatClock(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function startPomodoro({ workMinutes, breakMinutes, autoRepeat, phase = 'work' } = {}) {
    const w = Math.max(1, Math.min(180, Number(workMinutes) || state.pomo.workMinutes || 25));
    const b = Math.max(
      0,
      Math.min(60, breakMinutes === undefined ? state.pomo.breakMinutes ?? 5 : Number(breakMinutes))
    );
    const repeat = autoRepeat === undefined ? state.pomo.autoRepeat : Boolean(autoRepeat);
    const mins = phase === 'break' ? Math.max(1, b || 5) : w;

    state.pomo = {
      active: true,
      paused: false,
      phase,
      workMinutes: w,
      breakMinutes: b,
      autoRepeat: repeat,
      cycle: 1,
      endAt: Date.now() + mins * 60000,
      remainingMs: mins * 60000,
    };
    state.flowPrompt = false;
    state.pinnedExpression = null;
    closePanels();
    setInteractive(false);

    if (phase === 'work') {
      talk(`Symbiote Focus: ${w}m (+${b}m rest)`, 'venom', 3000);
      sendToRenderer('buddy:event', { type: 'pomo-phase', phase: 'work' });
    } else {
      talk(`Break time! ${mins}m chill & swing`, 'celebrate', 3400);
      sendToRenderer('buddy:event', { type: 'pomo-phase', phase: 'break' });
    }
    pushState(true);
  }

  function transitionPomoPhase(skipped = false) {
    const p = state.pomo;
    if (!p.active) return;

    if (p.phase === 'work') {
      if (p.breakMinutes > 0) {
        p.phase = 'break';
        p.paused = false;
        p.endAt = Date.now() + p.breakMinutes * 60000;
        p.remainingMs = p.breakMinutes * 60000;
        state.flowPrompt = false;
        talk(
          skipped
            ? `Switched to ${p.breakMinutes}m rest — time to swing!`
            : `Work done! ${p.breakMinutes}m rest — stretch & swing!`,
          'celebrate',
          4500
        );
        sendToRenderer('buddy:event', { type: 'pomo-phase', phase: 'break' });
        pushState(true);
        return;
      }
      p.active = false;
      p.phase = 'idle';
      p.endAt = 0;
      p.remainingMs = 0;
      state.flowPrompt = true;
      talk('Focus block complete!', 'celebrate', 4500);
      sendToRenderer('buddy:event', { type: 'pomo-phase', phase: 'idle' });
      pushState(true);
      return;
    }

    // Ending break phase
    if (p.autoRepeat || skipped) {
      p.cycle += 1;
      p.phase = 'work';
      p.paused = false;
      p.endAt = Date.now() + p.workMinutes * 60000;
      p.remainingMs = p.workMinutes * 60000;
      talk(`Cycle ${p.cycle} — Venom focus (${p.workMinutes}m)!`, 'venom', 3400);
      sendToRenderer('buddy:event', { type: 'pomo-phase', phase: 'work' });
      pushState(true);
    } else {
      p.active = false;
      p.phase = 'idle';
      p.endAt = 0;
      p.remainingMs = 0;
      talk('Pomodoro complete! Great work.', 'happy', 4000);
      sendToRenderer('buddy:event', { type: 'pomo-phase', phase: 'idle' });
      pushState(true);
    }
  }

  function handlePomoAction(action, payload = {}) {
    const p = state.pomo;
    if (action === 'start') {
      return startPomodoro(payload);
    }
    if (action === 'pause') {
      if (!p.active || p.paused) return;
      p.remainingMs = getPomoRemainingMs();
      p.paused = true;
      talk('Timer paused.', 'thinking', 1800);
      return pushState(true);
    }
    if (action === 'resume') {
      if (!p.active || !p.paused) return;
      p.endAt = Date.now() + Math.max(1000, p.remainingMs);
      p.paused = false;
      talk(p.phase === 'work' ? 'Back in Venom focus.' : 'Back to break!', p.phase === 'work' ? 'venom' : 'happy', 2000);
      return pushState(true);
    }
    if (action === 'extend') {
      if (!p.active) return;
      const addMins = Math.max(1, Math.min(60, Number(payload?.minutes) || 5));
      if (p.paused) p.remainingMs += addMins * 60000;
      else p.endAt += addMins * 60000;
      talk(`+${addMins}m added.`, p.phase === 'work' ? 'venom' : 'happy', 2000);
      return pushState(true);
    }
    if (action === 'skip') {
      if (!p.active) return;
      return transitionPomoPhase(true);
    }
    if (action === 'stop') {
      p.active = false;
      p.paused = false;
      p.phase = 'idle';
      p.endAt = 0;
      p.remainingMs = 0;
      state.flowPrompt = false;
      closePanels();
      setInteractive(false);
      talk('Pomodoro stopped.', 'sweat', 2000);
      sendToRenderer('buddy:event', { type: 'pomo-phase', phase: 'idle' });
      return pushState(true);
    }
  }

  return {
    getPomoRemainingMs,
    formatClock,
    startPomodoro,
    transitionPomoPhase,
    handlePomoAction,
  };
}

module.exports = { createPomodoro };
