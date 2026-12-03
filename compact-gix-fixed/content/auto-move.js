// content/auto-move.js — autonomous move execution (Standard + Chess960).
// Human personality: variable think time. Aggressive speedup when clock low.

(function () {
  const CLICK_GAP_MS = 120;
  const POST_MOVE_MS = 300;
  const PROMO_WAIT_MS = 1500;
  const PROMO_POLL_MS = 50;

  const THINK_SCALE = 1.6;

  // Clock thresholds (seconds)
  const CRITICAL_SEC = 5;    // NEW: play instantly, no think, faster clicks
  const PANIC_SEC    = 10;   // 150-300ms, no scale
  const URGENT_SEC   = 20;   // 300-700ms, no scale
  const PRESSURE_SEC = 45;   // 500-1300ms, no scale
  const AWARE_SEC    = 90;   // base × scale, capped 3s
  const COMFORT_SEC  = 180;  // base × scale, capped 6s
  // Above COMFORT_SEC: full base × scale

  let lastMovedFen = null;
  let premoveCache = null;

  function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

  function isChess960Mode() {
    try { if (window.CoachState?.settings?.variant === 'chess960') return true; } catch (e) {}
    return /960|fischer[-_]?random|chess960/i.test(location.pathname);
  }

  function parseClockTime(str) {
    if (!str) return null;
    const parts = str.trim().split(':').map((s) => parseFloat(s));
    if (parts.some((p) => isNaN(p))) return null;
    if (parts.length === 1) return parts[0];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return null;
  }

  function getMyClockSeconds() {
    const playerColor = window.CoachBoard?.getPlayerColor?.() ?? 'w';
    const colorName = playerColor === 'w' ? 'white' : 'black';
    const ccEl = document.querySelector(
      `.clock-${colorName} [class*="clock-time"], .clock-${colorName} .clock-time-monospace`
    );
    if (ccEl) {
      const t = parseClockTime(ccEl.textContent);
      if (t != null) return t;
    }
    const flipped = window.CoachBoard?.isFlipped?.() ?? false;
    const userAtBottom = flipped ? playerColor === 'b' : playerColor === 'w';
    const liSel = userAtBottom ? '.rclock-bottom .time' : '.rclock-top .time';
    const liEl = document.querySelector(liSel);
    if (liEl) {
      const t = parseClockTime(liEl.textContent);
      if (t != null) return t;
    }
    return null;
  }

  function getMoveCount() {
    const ccMoves = document.querySelectorAll(
      '.vertical-move-list .node, .move-list .node, .play-controller-moves .node'
    );
    if (ccMoves.length) return ccMoves.length;
    const tv = document.querySelector('.tview2');
    if (tv && tv.children.length) return tv.children.length;
    return 0;
  }

  // ---- human think time — panic tiers return ABSOLUTE values --------------
  //
  // Design: THINK_SCALE only applies when clock is comfortable (>45s).
  // Below 45s, each tier returns an absolute delay that isn't scaled —
  // otherwise a "300ms panic delay" becomes "480ms panic delay" which
  // defeats the point.

  function getHumanThinkTimeMs() {
    const moveCount = getMoveCount();
    const clockSec = getMyClockSeconds();

    // CRITICAL — 5s or less. Play NOW. No think at all.
    if (clockSec != null && clockSec < CRITICAL_SEC) {
      return 0;
    }

    // PANIC — 5-10s. Minimal delay, no scale multiplier.
    if (clockSec != null && clockSec < PANIC_SEC) {
      return Math.round(150 + Math.random() * 150);   // 150-300ms
    }

    // URGENT — 10-20s. Short delay, no scale.
    if (clockSec != null && clockSec < URGENT_SEC) {
      return Math.round(300 + Math.random() * 400);   // 300-700ms
    }

    // PRESSURE — 20-45s. Moderate delay, no scale.
    if (clockSec != null && clockSec < PRESSURE_SEC) {
      return Math.round(500 + Math.random() * 800);   // 500-1300ms
    }

    // Comfortable clock — compute base human think time
    let minMs, maxMs;
    if (moveCount < 4) { minMs = 1000; maxMs = 3000; }
    else if (moveCount < 10) { minMs = 3000; maxMs = 8000; }
    else if (moveCount < 25) { minMs = 6000; maxMs = 18000; }
    else { minMs = 5000; maxMs = 15000; }

    const r = Math.random();
    if (r < 0.10) {
      maxMs = Math.round(minMs * 0.6);
      minMs = Math.round(minMs * 0.4);
    } else if (r < 0.25) {
      maxMs = Math.round(maxMs * 2.0);
    }

    let delay = minMs + Math.random() * (maxMs - minMs);

    // AWARE — 45-90s. Apply scale but cap.
    if (clockSec != null && clockSec < AWARE_SEC) {
      return Math.round(Math.min(delay * THINK_SCALE, 3000));
    }
    // COMFORT — 90-180s. Apply scale, higher cap.
    if (clockSec != null && clockSec < COMFORT_SEC) {
      return Math.round(Math.min(delay * THINK_SCALE, 6000));
    }

    // Full base × scale
    return Math.round(delay * THINK_SCALE);
  }

  // ---- board / pointer helpers -----------------------------------------

  function squareToPixel(square, boardRect, flipped) {
    const file = square.charCodeAt(0) - 97;
    const rank = parseInt(square[1], 10);
    const sq = boardRect.width / 8;
    let x, y;
    if (flipped) { x = (7 - file + 0.5) * sq; y = (rank - 0.5) * sq; }
    else { x = (file + 0.5) * sq; y = (8 - rank + 0.5) * sq; }
    return { x: boardRect.left + x, y: boardRect.top + y };
  }

  function dispatchPointer(el, type, x, y) {
    el.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, clientX: x, clientY: y,
      pointerId: 1, pointerType: 'mouse', isPrimary: true,
      button: 0, buttons: type === 'pointerdown' ? 1 : 0,
    }));
  }
  function clickAt(el, x, y) {
    dispatchPointer(el, 'pointerdown', x, y);
    dispatchPointer(el, 'pointerup', x, y);
  }
  function clickElement(el) {
    const r = el.getBoundingClientRect();
    clickAt(el, r.left + r.width / 2, r.top + r.height / 2);
  }

  function parseUci(uci) {
    if (typeof uci !== 'string' || uci.length < 4) return null;
    return { from: uci.slice(0, 2), to: uci.slice(2, 4), promo: uci.length > 4 ? uci[4].toLowerCase() : null };
  }

  function detectChess960Castle(fromSq, toSq, board) {
    if (!isChess960Mode() || !board) return null;
    const fromFile = fromSq.charCodeAt(0) - 97;
    const fromRank = parseInt(fromSq[1], 10) - 1;
    const toFile = toSq.charCodeAt(0) - 97;
    const toRank = parseInt(toSq[1], 10) - 1;
    if (fromRank !== toRank) return null;
    const fromPiece = board[fromRank]?.[fromFile];
    const toPiece = board[toRank]?.[toFile];
    if (!fromPiece || !toPiece) return null;
    const isWhite = fromPiece === 'K';
    const isBlack = fromPiece === 'k';
    if (!isWhite && !isBlack) return null;
    const isOwnRook = (isWhite && toPiece === 'R') || (isBlack && toPiece === 'r');
    if (!isOwnRook) return null;
    const destFile = toFile > fromFile ? 6 : 2;
    return { kingFrom: fromSq, kingTo: String.fromCharCode(97 + destFile) + (fromRank + 1) };
  }

  const PROMO_NAME = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' };

  function findPromotionPicker() {
    return document.querySelector([
      '.promotion-window', '.promotion-menu', '.promotion-dialog',
      '.promotion-choices', '.promotion-choice',
      '[class*="promotion-window"]', '[class*="promotion-menu"]',
      '[class*="promotion-piece"]', '[class*="promotion-picker"]',
    ].join(', '));
  }

  function pickPromotionTarget(picker, promoChar) {
    const want = PROMO_NAME[promoChar] || 'queen';
    const attrs = [
      `[data-promotion="${promoChar}"]`, `[data-promotion="${want}"]`,
      `[data-promotion-piece="${promoChar}"]`, `[data-piece="${promoChar}"]`,
      `[data-piece="${want}"]`, `[data-piece="w${promoChar}"]`, `[data-piece="b${promoChar}"]`,
    ];
    for (const s of attrs) { const el = picker.querySelector(s); if (el) return el; }
    const all = Array.from(picker.querySelectorAll('*'));
    for (const el of all) { if ((el.className || '').toString().toLowerCase().includes(want)) return el; }
    const order = { q: 0, n: 1, r: 2, b: 3 };
    const idx = order[promoChar] ?? 0;
    const pieces = picker.querySelectorAll(
      '.promotion-piece, [class*="promotion-piece"], [data-promotion], [data-piece], [role="button"], button'
    );
    return pieces[idx] || null;
  }

  async function handlePromotion(promoChar) {
    if (!promoChar) return true;
    const deadline = Date.now() + PROMO_WAIT_MS;
    while (Date.now() < deadline) {
      const picker = findPromotionPicker();
      if (picker) {
        const target = pickPromotionTarget(picker, promoChar);
        if (target) { console.log('[Compact Gix] auto-move: promotion', promoChar); clickElement(target); await sleep(100); return true; }
        console.warn('[Compact Gix] auto-move: picker found, target null');
        return false;
      }
      await sleep(PROMO_POLL_MS);
    }
    console.warn('[Compact Gix] auto-move: picker never appeared');
    return false;
  }

  function snapshotBoard() {
    const fen = window.CoachBoard?.getFen?.();
    if (!fen) return null;
    const b = window.CoachChess?.fenToBoard;
    if (b) { try { return b(fen); } catch (e) {} }
    return null;
  }

  // ---- make move — panic-mode speedups -----------------------------------

  async function makeMove(uci, expectedFen, isHuman) {
    const parsed = parseUci(uci);
    if (!parsed) return false;
    const boardEl = window.CoachBoard?.getBoardEl?.();
    if (!boardEl) return false;

    const clockSec = getMyClockSeconds();
    const isCritical = clockSec != null && clockSec < CRITICAL_SEC;
    const engineDead = !window.CoachEngines?._proxy?.engineReady;

    // Compute think time ONCE
    const thinkMs = (isHuman && !engineDead) ? getHumanThinkTimeMs() : 0;

    if (thinkMs > 0) {
      console.log(
        '[Compact Gix] auto-move: think', thinkMs + 'ms',
        clockSec != null ? '(clock ' + clockSec.toFixed(1) + 's)' : ''
      );
      await sleep(thinkMs);
      const currentFen = window.CoachBoard?.getFen?.();
      if (currentFen && expectedFen && currentFen !== expectedFen) {
        console.log('[Compact Gix] auto-move: aborted — position changed');
        return false;
      }
    } else if (isCritical) {
      console.log('[Compact Gix] auto-move: CRITICAL — playing instantly (clock ' + (clockSec?.toFixed(1) ?? '?') + 's)');
    } else if (engineDead) {
      console.warn('[Compact Gix] auto-move: engine dead — playing instantly');
    }

    const flipped = window.CoachBoard.isFlipped();
    const rect = boardEl.getBoundingClientRect();
    const board = snapshotBoard();
    const castle = detectChess960Castle(parsed.from, parsed.to, board);

    let fromSq = parsed.from, toSq = parsed.to;
    if (castle) {
      console.log('[Compact Gix] auto-move: chess960 castle', parsed.from, '→', castle.kingTo);
      fromSq = castle.kingFrom;
      toSq = castle.kingTo;
    }

    const fromPx = squareToPixel(fromSq, rect, flipped);
    const toPx = squareToPixel(toSq, rect, flipped);

    // Fast clicks in critical mode — chess.com/lichess accept 50ms gap
    const clickGap = isCritical ? 50 : CLICK_GAP_MS;
    const postMove = isCritical ? 100 : POST_MOVE_MS;

    console.log(
      '[Compact Gix] auto-move:', uci,
      '| from', fromSq, '(' + fromPx.x.toFixed(0) + ',' + fromPx.y.toFixed(0) + ')',
      '| to', toSq, '(' + toPx.x.toFixed(0) + ',' + toPx.y.toFixed(0) + ')',
      '| clickGap:', clickGap + 'ms'
    );

    clickAt(boardEl, fromPx.x, fromPx.y);
    await sleep(clickGap);
    clickAt(boardEl, toPx.x, toPx.y);

    if (parsed.promo) { await handlePromotion(parsed.promo); }
    await sleep(postMove);
    return true;
  }

  // ---- public API -------------------------------------------------------

  window.CoachAutoMove = {
    maybeAutoMove(result) {
      if (!result || !result.fen) return;
      const playerColor = window.CoachBoard?.getPlayerColor?.();
      const sideToMove = result.fen.split(' ')[1];
      if (sideToMove !== playerColor) {
        console.log('[Compact Gix] auto-move skipped — not player turn');
        return;
      }
      if (result.fen === lastMovedFen) return;
      const currentFen = window.CoachBoard?.getFen?.();
      if (currentFen && currentFen !== result.fen) {
        console.log('[Compact Gix] auto-move skipped — board changed');
        return;
      }
      const move = result.candidates?.[0]?.move;
      if (!move) {
        console.warn('[Compact Gix] auto-move: NO MOVE — engine dead');
        return;
      }
      const isHuman = window.CoachState?.settings?.personality === 'human';
      const t0 = performance.now();
      lastMovedFen = result.fen;
      makeMove(move, result.fen, isHuman).then(() => {
        const totalMs = Math.round(performance.now() - t0);
        const clockSec = getMyClockSeconds();
        if (clockSec != null && clockSec < URGENT_SEC) {
          console.log('[Compact Gix] auto-move: total pipeline', totalMs + 'ms (clock ' + clockSec.toFixed(1) + 's)');
        }
      }).catch((e) => {
        console.error('[Compact Gix] auto-move failed:', e);
        lastMovedFen = null;
      });
    },

    cachePremove(result) {
      if (!result || !result.candidates || !result.candidates[0]) return;
      const move = result.candidates[0].move;
      if (!move) return;
      premoveCache = { fen: result.fen, move };
    },

    tryExecutePremove(currentFen) {
      if (!premoveCache) return;
      const cur = currentFen.split(' ');
      const pre = premoveCache.fen.split(' ');
      if (cur[1] === pre[1]) return;
      const move = premoveCache.move;
      premoveCache = null;
      const isHuman = window.CoachState?.settings?.personality === 'human';
      makeMove(move, currentFen, isHuman).catch((e) => {
        console.error('[Compact Gix] premove failed:', e);
      });
    },

    test(uci) {
      const isHuman = window.CoachState?.settings?.personality === 'human';
      return makeMove(uci, window.CoachBoard?.getFen?.(), isHuman);
    },

    _getHumanThinkTimeMs: getHumanThinkTimeMs,
    _getMyClockSeconds: getMyClockSeconds,
  };
})();