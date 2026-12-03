// SVG overlay for arrows and square highlights.
(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  let overlay = null;

  const COLORS = ['#81b64c', '#4ea8de', '#f2b705', '#e36588', '#9585e0'];
  const BRILLIANT_COLOR = '#ffd700';
  const FALLBACK_COLOR = '#7a8290';
  const HUMAN_COLORS = { blunder: '#e05252', mistake: '#f59e0b', inaccuracy: '#eab308' };

  function clearOverlay() {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
  }

  function ensureOverlay() {
    const boardEl = window.CoachBoard.getBoardEl();
    if (!boardEl) return null;
    if (overlay && overlay.parentNode === boardEl) return overlay;
    clearOverlay();

    const cs = getComputedStyle(boardEl);
    if (cs.position === 'static') boardEl.style.position = 'relative';

    overlay = document.createElement('div');
    overlay.className = 'coach-overlay';
    Object.assign(overlay.style, {
      position: 'absolute', top: '0', left: '0',
      width: '100%', height: '100%',
      pointerEvents: 'none', zIndex: 9999,
    });

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 800 800');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '100%');
    svg.style.overflow = 'visible';
    overlay.appendChild(svg);
    overlay._svg = svg;

    boardEl.appendChild(overlay);
    return overlay;
  }

  function sqToPixel(square, flipped) {
    const fileIdx = 'abcdefgh'.indexOf(square[0]);
    const rankIdx = parseInt(square[1], 10) - 1;
    let f = fileIdx, r = rankIdx;
    if (flipped) { f = 7 - f; r = 7 - r; }
    return { x: f * 100 + 50, y: (7 - r) * 100 + 50 };
  }

  function drawArrow(from, to, color, opts = {}) {
    if (!overlay || !overlay._svg) return;
    const svg = overlay._svg;
    const flipped = window.CoachBoard.isFlipped();
    const a = sqToPixel(from, flipped);
    const b = sqToPixel(to, flipped);

    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const ux = dx / len, uy = dy / len;

    const thickness = opts.thickness || 22;
    const opacity = opts.opacity != null ? opts.opacity : 0.85;
    const dashed = !!opts.dashed;

    // Scale head with thickness so thin arrows aren't top-heavy.
    const HEAD = Math.max(50, thickness * 2.5);
    const shaftEnd = {
      x: b.x - ux * HEAD * 0.85,
      y: b.y - uy * HEAD * 0.85,
    };

    const g = document.createElementNS(SVG_NS, 'g');

    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', a.x); line.setAttribute('y1', a.y);
    line.setAttribute('x2', shaftEnd.x); line.setAttribute('y2', shaftEnd.y);
    line.setAttribute('stroke', color);
    line.setAttribute('stroke-width', thickness);
    line.setAttribute('stroke-linecap', 'round');
    line.setAttribute('opacity', opacity);
    if (dashed) line.setAttribute('stroke-dasharray', '20 12');
    g.appendChild(line);

    const perpX = -uy, perpY = ux;
    const hw = thickness * 1.5;
    const head = document.createElementNS(SVG_NS, 'polygon');
    const p1 = { x: b.x, y: b.y };
    const p2 = { x: b.x - ux * HEAD + perpX * hw, y: b.y - uy * HEAD + perpY * hw };
    const p3 = { x: b.x - ux * HEAD - perpX * hw, y: b.y - uy * HEAD - perpY * hw };
    head.setAttribute('points', `${p1.x},${p1.y} ${p2.x},${p2.y} ${p3.x},${p3.y}`);
    head.setAttribute('fill', color);
    head.setAttribute('opacity', opacity);
    g.appendChild(head);

    if (opts.label) {
      const labelSize = opts.labelSize || 28;
      const t = document.createElementNS(SVG_NS, 'text');
      t.setAttribute('x', (a.x + b.x) / 2);
      t.setAttribute('y', (a.y + b.y) / 2 - 26);
      t.setAttribute('fill', color);
      t.setAttribute('font-size', String(labelSize));
      t.setAttribute('font-family', 'ui-monospace, monospace');
      t.setAttribute('font-weight', '700');
      t.setAttribute('text-anchor', 'middle');
      t.setAttribute('stroke', '#000');
      t.setAttribute('stroke-width', '1');
      t.setAttribute('paint-order', 'stroke');
      t.textContent = opts.label;
      g.appendChild(t);
    }

    svg.appendChild(g);
  }

  function highlightSquare(square, fillColor, opts = {}) {
    if (!overlay || !overlay._svg) return;
    const svg = overlay._svg;
    const flipped = window.CoachBoard.isFlipped();
    const fileIdx = 'abcdefgh'.indexOf(square[0]);
    const rankIdx = parseInt(square[1], 10) - 1;
    let f = fileIdx, r = rankIdx;
    if (flipped) { f = 7 - f; r = 7 - r; }
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', f * 100);
    rect.setAttribute('y', (7 - r) * 100);
    rect.setAttribute('width', '100');
    rect.setAttribute('height', '100');
    rect.setAttribute('fill', fillColor);
    rect.setAttribute('opacity', opts.opacity != null ? opts.opacity : 0.35);
    if (opts.stroke) {
      rect.setAttribute('stroke', opts.stroke);
      rect.setAttribute('stroke-width', '6');
    }
    if (opts.pulse) rect.setAttribute('class', 'coach-pulse-rect');
    svg.appendChild(rect);
  }

  function render(result) {
    clearOverlay();
    if (!result || !result.candidates || !result.candidates.length) return;
    ensureOverlay();
    if (!overlay) return;

    const settings = window.CoachState.settings;
    const isLichessHuman = window.CoachState.site === 'lichess' && settings.personality === 'human';
    const arrowLimit = isLichessHuman ? Math.max(2, settings.arrowCount) : settings.arrowCount;
    const n = Math.min(result.candidates.length, arrowLimit);
    const showRank = n > 1;

    for (let i = 0; i < n; i++) {
      const c = result.candidates[i];
      const from = c.move.slice(0, 2);
      const to = c.move.slice(2, 4);

      // Colour: brilliant = gold, fallback = grey, else palette by rank.
      let color;
      if (c.brilliant) color = BRILLIANT_COLOR;
      else if (c.fallback) color = FALLBACK_COLOR;
      else if (isLichessHuman && HUMAN_COLORS[c.humanGrade]) color = HUMAN_COLORS[c.humanGrade];
      else color = COLORS[i % COLORS.length];

      const evalStr = c.evalPawns != null
        ? (c.evalPawns > 0 ? '+' : '') + c.evalPawns.toFixed(2)
        : '';

      // Label parts, assembled in reading order:
      //   "!!" (only when brilliant)
      //   "best" (only when first arrow is the fallback)
      //   "1." / "2." / "3." (only when multiple arrows visible)
      //   "+0.42" (eval)
      const labelParts = [];
      if (c.brilliant) labelParts.push('!!');
      if (isLichessHuman && c.humanChoice) labelParts.push('human');
      if (isLichessHuman && c.humanGrade === 'blunder') labelParts.push('BLUNDER');
      else if (isLichessHuman && c.humanGrade === 'mistake') labelParts.push('MISTAKE');
      else if (isLichessHuman && c.humanGrade === 'inaccuracy') labelParts.push('INACC.');
      if (i === 0 && c.fallback) labelParts.push('best');
      if (showRank) labelParts.push((i + 1) + '.');
      if (evalStr) labelParts.push(evalStr);
      const label = labelParts.join(' ');

      // Rank-based styling.
      //   Brilliant: always solid, high opacity. Rank affects thickness only.
      //   Regular #1: solid, thick, brightest.
      //   Regular #2: solid, medium, dimmer.
      //   Regular #3+: dashed, thin, dimmest.
      let thickness, opacity, dashed = false;
      if (c.brilliant) {
        thickness = i === 0 ? 28 : i === 1 ? 22 : 18;
        opacity = 1.0;
        dashed = false;
      } else if (i === 0) {
        thickness = 24;
        opacity = 0.9;
      } else if (i === 1) {
        thickness = 18;
        opacity = 0.8;
      } else {
        thickness = 14;
        opacity = 0.65;
        dashed = true;
      }

      const labelSize = i === 0 ? 32 : i === 1 ? 26 : 22;

      drawArrow(from, to, color, {
        thickness,
        opacity,
        dashed,
        label,
        labelSize,
      });
    }

    if (settings.guideMode && result.candidates[0]) {
      const top = result.candidates[0];
      const from = top.move.slice(0, 2);
      const to = top.move.slice(2, 4);
      const guideColor = top.brilliant ? '#ffd700' : '#81b64c';
      highlightSquare(from, guideColor, {
        opacity: 0.35, pulse: true, stroke: guideColor,
      });
      highlightSquare(to, guideColor, {
        opacity: 0.5, pulse: true, stroke: guideColor,
      });
    }
  }

  window.CoachDrawing = { render, clearOverlay, ensureOverlay };
})();