(() => {
  const pillEl = document.getElementById('suit-weather-pill');

  let lastKey = '';

  function renderWeather(w) {
    const weather = w || {};
    const gearOn = weather.gearEnabled !== false;
    const rawMode = weather.mode === 'cold' || weather.mode === 'hot' ? weather.mode : 'normal';
    const activeMode = gearOn ? rawMode : 'normal';

    const key = [
      activeMode,
      rawMode,
      gearOn ? 1 : 0,
      weather.tempC ?? '',
      weather.label || '',
      weather.override ? 1 : 0,
    ].join('|');

    if (key === lastKey) return;
    lastKey = key;

    document.body.dataset.weather = activeMode;
    document.body.classList.toggle('is-weather-cold', activeMode === 'cold');
    document.body.classList.toggle('is-weather-hot', activeMode === 'hot');

    if (!pillEl) return;
    const tempText = Number.isFinite(Number(weather.tempC)) ? `${Math.round(Number(weather.tempC))}°C` : '--°C';
    const modeTag = rawMode === 'cold' ? '❄' : rawMode === 'hot' ? '☀' : '·';
    const stateLabel = gearOn ? 'Gear ON' : 'Gear OFF';
    pillEl.textContent = `${modeTag} ${tempText}${weather.label ? ' ' + weather.label : ''} · ${stateLabel}`;
    pillEl.classList.toggle('is-cold', rawMode === 'cold' && gearOn);
    pillEl.classList.toggle('is-hot', rawMode === 'hot' && gearOn);
    pillEl.classList.toggle('is-muted', !gearOn);
  }

  pillEl?.addEventListener('click', (e) => {
    e.stopPropagation();
    window.buddy.pick('weather-toggle-gear');
  });

  window.buddy.onState((s) => {
    if (!s) return;
    renderWeather(s.weather);
  });
})();
