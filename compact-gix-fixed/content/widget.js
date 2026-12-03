// content/widget.js — Floating dashboard (Shadow DOM).
(function () {
  function createWidget() {
    if (document.getElementById('coach-widget-host')) return null;
    const host = document.createElement('div');
    host.id = 'coach-widget-host';
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = chrome.runtime.getURL('content/widget.css');
    shadow.appendChild(style);

    const root = document.createElement('div');
    root.className = 'coach-widget';
    root.innerHTML = `
      <div class="coach-header" id="coach-drag">
        <div class="coach-title">♟ Compact <span>Gix</span></div>
        <div class="coach-ctrls">
          <button id="coach-collapse" title="Collapse">−</button>
          <button id="coach-hide" title="Hide">×</button>
        </div>
      </div>
      <div class="coach-body">
        <div class="coach-row">
          <div class="coach-label">Engine</div>
          <div class="coach-engine-row" id="coach-engine"></div>
        </div>
        <div class="coach-row">
          <div class="coach-label">Personality</div>
          <div class="coach-personalities" id="coach-personality"></div>
        </div>
        <div class="coach-row">
          <div class="coach-label">ELO / Hint Level</div>
          <div class="coach-elo-row">
            <input type="range" id="coach-elo" min="600" max="3000" step="50">
            <div class="coach-elo-val" id="coach-elo-val">1800</div>
          </div>
        </div>
        <div class="coach-row">
          <div class="coach-label">Arrows</div>
          <div class="coach-arrows-row" id="coach-arrows"></div>
        </div>
        <div class="coach-row">
          <div class="coach-toggles" id="coach-toggles"></div>
        </div>
        <div class="coach-warning" id="coach-warn" style="display:none">
          ⚠ Auto-move/premove may violate fair-play on rated games.
        </div>
        <div class="coach-note" id="coach-note" style="display:none"></div>
        <div class="coach-status">
          <span>Eval: <span class="eval" id="coach-eval">—</span></span>
          <span>Depth: <span id="coach-depth">—</span></span>
        </div>
        <div class="coach-status">
          <span>Best: <span class="best" id="coach-best">—</span></span>
          <span id="coach-engine-name">—</span>
        </div>
        <div class="coach-loading" id="coach-loading" style="display:none">Loading engine…</div>
      </div>
    `;
    shadow.appendChild(root);

    shadow.getElementById('coach-collapse').onclick = () => {
      root.classList.toggle('coach-collapsed');
    };
    shadow.getElementById('coach-hide').onclick = () => {
      host.style.display = 'none';
      setTimeout(() => { host.style.display = 'block'; }, 5000);
    };

    const eloInput = shadow.getElementById('coach-elo');
    const eloLabel = shadow.getElementById('coach-elo-val');
    eloInput.oninput = () => {
      window.CoachState.settings.elo = parseInt(eloInput.value, 10);
      eloLabel.textContent = eloInput.value;
      window.CoachState.saveSettings();
    };
    eloInput.onchange = () => {
      if (window.CoachState.forceReanalyze) window.CoachState.forceReanalyze();
    };

    dragWidget(host, shadow.getElementById('coach-drag'));
    rebuild(shadow);
    return { host, shadow, root };
  }

  function rebuild(shadow) {
    const s = window.CoachState.settings;

    const eng = shadow.getElementById('coach-engine');
    eng.innerHTML = '';
    [
      { key: 'stockfish', label: 'Stockfish' },
      { key: 'lc0', label: 'Lc0' },
      { key: 'maia', label: 'Maia' },
    ].forEach(e => {
      const b = document.createElement('button');
      b.textContent = e.label;
      b.classList.toggle('active', s.engine === e.key);
      b.onclick = async () => {
        s.engine = e.key;
        window.CoachState.saveSettings();
        if (window.CoachState.reloadEngine) await window.CoachState.reloadEngine();
        rebuild(shadow);
      };
      eng.appendChild(b);
    });

    const pers = shadow.getElementById('coach-personality');
    pers.innerHTML = '';
    [
      { key: 'best', label: 'Best' },
      { key: 'human', label: 'Human' },
      { key: 'aggressive', label: 'Aggressive' },
      { key: 'positional', label: 'Positional' },
      { key: 'endgame', label: 'Endgame' },
      { key: 'brilliant', label: '💎 Brilliant', cls: 'brilliant' },
    ].forEach(p => {
      const b = document.createElement('button');
      b.textContent = p.label;
      if (p.cls) b.classList.add(p.cls);
      b.classList.toggle('active', s.personality === p.key);
      b.onclick = () => {
        s.personality = p.key;
        if (s.personality === 'human' && window.CoachState.site === 'lichess') {
          s.arrowCount = Math.max(2, s.arrowCount || 2);
        }
        window.CoachState.saveSettings();
        if (window.CoachState.forceReanalyze) window.CoachState.forceReanalyze();
        rebuild(shadow);
      };
      pers.appendChild(b);
    });

    const arrows = shadow.getElementById('coach-arrows');
    arrows.innerHTML = '';
    const minArrows = window.CoachState.site === 'lichess' && s.personality === 'human' ? 2 : 1;
    if (s.arrowCount < minArrows) s.arrowCount = minArrows;
    [1, 2, 3, 4, 5].forEach(n => {
      const b = document.createElement('button');
      b.textContent = n;
      b.classList.toggle('active', s.arrowCount === Math.max(minArrows, n));
      b.onclick = () => {
        s.arrowCount = Math.max(minArrows, n);
        window.CoachState.saveSettings();
        if (window.CoachState.forceReanalyze) window.CoachState.forceReanalyze();
        rebuild(shadow);
      };
      arrows.appendChild(b);
    });

    const toggles = shadow.getElementById('coach-toggles');
    toggles.innerHTML = '';
    [
      { key: 'analyzeOpponent', label: 'Analyze Opponent Turn' },
      { key: 'autoMove', label: 'Auto Move (⚠)', warn: true },
      { key: 'premove', label: 'Premove (⚠)', warn: true },
      { key: 'fastRender', label: 'Fast Render' },
      { key: 'guideMode', label: 'Guide Mode' },
    ].forEach(t => {
      const div = document.createElement('div');
      div.className = 'coach-toggle' + (s[t.key] ? ' on' : '') + (t.warn ? ' warn' : '');
      div.innerHTML = `<span>${t.label}</span><span class="dot"></span>`;
      div.onclick = () => {
        s[t.key] = !s[t.key];
        window.CoachState.saveSettings();
        if (window.CoachState.forceReanalyze) window.CoachState.forceReanalyze();
        rebuild(shadow);
      };
      toggles.appendChild(div);
    });

    const eloInput = shadow.getElementById('coach-elo');
    const eloLabel = shadow.getElementById('coach-elo-val');
    eloInput.value = s.elo;
    eloLabel.textContent = s.elo;

    shadow.getElementById('coach-warn').style.display =
      (s.autoMove || s.premove) ? 'block' : 'none';
  }

  function setLoading(loading) {
    const w = window.CoachState.widget;
    if (!w) return;
    w.shadow.getElementById('coach-loading').style.display = loading ? 'block' : 'none';
  }

  // Drag: attach mousemove/mouseup to WINDOW only while dragging, using
  // capture phase. Chess.com installs its own capture-phase handlers on
  // document that call stopPropagation() — window capture runs first, so
  // chess.com can't intercept.
  function dragWidget(host, handle) {
    handle.addEventListener('mousedown', (e) => {
      if (e.target && e.target.closest && e.target.closest('button')) return;

      const rect = host.getBoundingClientRect();
      const ox = e.clientX - rect.left;
      const oy = e.clientY - rect.top;

      // Pin to absolute pixel position so mousemove is deterministic.
      host.style.left = rect.left + 'px';
      host.style.top = rect.top + 'px';
      host.style.right = 'auto';

      const onMove = (ev) => {
        host.style.left = (ev.clientX - ox) + 'px';
        host.style.top = (ev.clientY - oy) + 'px';
        host.style.right = 'auto';
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove, true);
        window.removeEventListener('mouseup', onUp, true);
      };
      window.addEventListener('mousemove', onMove, true);
      window.addEventListener('mouseup', onUp, true);

      e.preventDefault();
      e.stopPropagation();
    }, true);
  }

  window.CoachWidget = {
    init() {
      const w = createWidget();
      window.CoachState.widget = w;
      return w;
    },
    rebuild(shadow) { if (shadow) rebuild(shadow); },
    setLoading,
    setNote(message) {
      const w = window.CoachState.widget;
      if (!w) return;
      const note = w.shadow.getElementById('coach-note');
      note.textContent = message || '';
      note.style.display = message ? 'block' : 'none';
    },
    updateStatus(result, engineName, depth) {
      const w = window.CoachState.widget;
      if (!w) return;
      const sh = w.shadow;

      if (!result || !result.candidates || !result.candidates[0]) {
        sh.getElementById('coach-eval').textContent = '—';
        sh.getElementById('coach-best').textContent = '—';
        sh.getElementById('coach-depth').textContent = depth || '—';
        sh.getElementById('coach-engine-name').textContent = engineName || '—';
        return;
      }
      const best = result.candidates[0];
      const ev = sh.getElementById('coach-eval');
      ev.textContent = (best.evalPawns > 0 ? '+' : '') + best.evalPawns.toFixed(2);
      ev.classList.toggle('neg', best.evalPawns < 0);

      const bestLabel = (best.humanChoice ? 'Human: ' : '') + best.move +
        (best.brilliant ? ' 💎' : best.fallback ? ' (best)' : '');
      sh.getElementById('coach-best').textContent = bestLabel;
      sh.getElementById('coach-depth').textContent = depth || '—';
      sh.getElementById('coach-engine-name').textContent = engineName || '—';
    },
  };
})();