// content/board-lichess.js — FEN extraction for lichess.org.
// Handles percent transforms (12.5% per square), Lichess l4x/rmoves
// move list, and correctly detects CSS animations.

(function () {
  function getBoardEl() { return document.querySelector('cg-board'); }
  function getWrapEl() { return document.querySelector('.cg-wrap'); }

  // Engine guidance is only enabled on Lichess analysis/study/editor/import pages.
  // Active game/round pages are deliberately excluded for fair play.
  function isAnalysisContext() {
    const path = String(location.pathname || '/');
    return /^\/(?:analysis|study|editor|import)(?:\/|$)/.test(path);
  }

  function isChess960Mode() {
    try {
      if (window.CoachState?.settings?.variant === 'chess960') return true;
    } catch (e) {}
    return /960|fischer[-_]?random|chess960/i.test(location.pathname);
  }

  // ---- logging — dedup by message string, cap at 40 entries ---------
  const _seenLogs = new Set();
  function logOnce(msg) {
    if (_seenLogs.has(msg)) return;
    _seenLogs.add(msg);
    if (_seenLogs.size > 40) {
      const first = _seenLogs.values().next().value;
      _seenLogs.delete(first);
    }
    console.log(msg);
  }

  // ---- layout --------------------------------------------------------
  function isBoardLaidOut() {
    const b = getBoardEl();
    if (!b) return false;
    const rect = b.getBoundingClientRect();
    if (!rect.height || rect.height < 100 || !rect.width) return false;
    return b.querySelectorAll('piece').length >= 4;
  }

  // ---- parse transform: handles px AND % -----------------------------
  // Examples:
  //   translate(12.5%, 25%)   → x=12.5, xUnit='%',  y=25, yUnit='%'
  //   translate(50px, 100px)  → x=50,   xUnit='px', y=100, yUnit='px'
  //   translate(0px)          → x=0,    xUnit='px', y=0
  function parseTransform(style) {
    if (!style) return null;
    const m = /translate(?:3d)?\(\s*(-?[\d.]+)(px|%)?(?:\s*,\s*(-?[\d.]+)(px|%)?)?/.exec(style);
    if (!m) return null;
    return {
      x: parseFloat(m[1]),
      xUnit: m[2] || '',
      y: m[3] !== undefined ? parseFloat(m[3]) : 0,
      yUnit: m[4] || m[2] || '',
    };
  }

  // Convert transform → fractional board coords (0–7 index), unit-agnostic
  function transformToGrid(pos, squarePx) {
    if (!pos) return null;
    let col, row;
    if (pos.xUnit === '%') {
      col = Math.round(pos.x / 12.5);
      row = Math.round(pos.y / 12.5);
    } else {
      if (!squarePx || squarePx < 1) return null;
      col = Math.round(pos.x / squarePx);
      row = Math.round(pos.y / squarePx);
    }
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    return { col, row };
  }

  // ---- animation detection: works for both px and % ------------------
  function isBoardAnimating() {
    const board = getBoardEl();
    if (!board) return false;
    // Do not read a half-dragged position as a stable chess position.
    if (board.classList?.contains('dragging') || board.querySelector('.dragging, .dragging piece')) return true;
    const rect = board.getBoundingClientRect();
    if (!rect.width) return false;
    const squarePx = rect.width / 8;
    const pieces = board.querySelectorAll('piece');
    for (const p of pieces) {
      const pos = parseTransform(p.getAttribute('style') || '');
      if (!pos) continue;
      let colFrac, rowFrac;
      if (pos.xUnit === '%') {
        colFrac = pos.x / 12.5;
        rowFrac = pos.y / 12.5;
      } else {
        colFrac = pos.x / squarePx;
        rowFrac = pos.y / squarePx;
      }
      if (Math.abs(colFrac - Math.round(colFrac)) > 0.015) return true;
      if (Math.abs(rowFrac - Math.round(rowFrac)) > 0.015) return true;
    }
    return false;
  }

  // ---- piece helpers -------------------------------------------------
  function getPieceColorQuick(el) {
    const cls = el.className || '';
    if (/\bwhite\b/.test(cls)) return 'w';
    if (/\bblack\b/.test(cls)) return 'b';
    return null;
  }
  function getPieceTypeQuick(el) {
    const cls = el.className || '';
    if (/\bpawn\b/.test(cls)) return 'p';
    if (/\bknight\b/.test(cls)) return 'n';
    if (/\bbishop\b/.test(cls)) return 'b';
    if (/\brook\b/.test(cls)) return 'r';
    if (/\bqueen\b/.test(cls)) return 'q';
    if (/\bking\b/.test(cls)) return 'k';
    return null;
  }

  // ---- orientation ---------------------------------------------------
  function _detectedIsFlipped() {
    const wrap = getWrapEl();
    if (wrap) {
      if (wrap.classList.contains('orientation-black')) {
        logOnce('[Compact Gix] flip: orientation-black');
        return true;
      }
      if (wrap.classList.contains('orientation-white')) {
        logOnce('[Compact Gix] flip: orientation-white');
        return false;
      }
    }
    return false;
  }

  const FLIP_OVERRIDE_KEY = 'cc_isFlipped';
  function isFlipped() {
    try {
      const m = localStorage.getItem(FLIP_OVERRIDE_KEY);
      if (m === 'true') return true;
      if (m === 'false') return false;
    } catch (e) {}
    return _detectedIsFlipped();
  }
  function setOrientation(f) {
    try {
      if (f === true || f === false) {
        localStorage.setItem(FLIP_OVERRIDE_KEY, String(f));
        console.log('[Compact Gix] orientation locked to', f ? 'FLIPPED' : 'NORMAL');
      } else {
        localStorage.removeItem(FLIP_OVERRIDE_KEY);
        console.log('[Compact Gix] orientation back to auto-detect');
      }
    } catch (e) {}
  }

  // ---- player color — log ONLY on change -----------------------------
  function getMyUsername() {
    const u = document.body?.getAttribute('data-user');
    if (u && u.length < 50) return u;
    const meta = document.querySelector('meta[name="user"]');
    if (meta) {
      const v = meta.getAttribute('content');
      if (v && v.length < 50) return v;
    }
    return null;
  }

  let _lastPlayerMsg = null;

  function _detectedPlayerColor() {
    const flipped = isFlipped();
    const me = getMyUsername();
    let color = null;
    let method = 'fallback';

    if (me) {
      const lower = me.toLowerCase();
      const topEl = document.querySelector(
        '.ruser-top .user-link, .ruser-top [data-username], .ruser-top a'
      );
      const botEl = document.querySelector(
        '.ruser-bottom .user-link, .ruser-bottom [data-username], .ruser-bottom a'
      );
      const topName = (topEl?.textContent?.trim() || topEl?.getAttribute?.('data-username') || '').toLowerCase();
      const botName = (botEl?.textContent?.trim() || botEl?.getAttribute?.('data-username') || '').toLowerCase();

      if (topName && topName === lower) {
        color = flipped ? 'w' : 'b';
        method = 'username@top';
      } else if (botName && botName === lower) {
        color = flipped ? 'b' : 'w';
        method = 'username@bottom';
      }
    }

    if (!color) {
      color = flipped ? 'b' : 'w';
      method = 'fallback';
    }

    const msg = `[Compact Gix] player=${color} (${method})`;
    if (_lastPlayerMsg !== msg) {
      _lastPlayerMsg = msg;
      console.log(msg);
    }
    return color;
  }

  const COLOR_OVERRIDE_KEY = 'cc_playerColor';
  function getPlayerColor() {
    try {
      const m = localStorage.getItem(COLOR_OVERRIDE_KEY);
      if (m === 'w' || m === 'b') return m;
    } catch (e) {}
    return _detectedPlayerColor();
  }
  function setPlayerColor(c) {
    try {
      if (c === 'w' || c === 'b') {
        localStorage.setItem(COLOR_OVERRIDE_KEY, c);
        console.log('[Compact Gix] playerColor locked to', c);
      } else {
        localStorage.removeItem(COLOR_OVERRIDE_KEY);
        console.log('[Compact Gix] playerColor back to auto-detect');
      }
    } catch (e) {}
  }

  // ---- current analysis ply -----------------------------------------
  // Lichess obfuscates the SAN tag name between deploys. The selected move
  // keeps the stable .a1t class, so use it instead of relying on <move> tags.
  function getActiveMovePly() {
    const active = document.querySelector('.a1t');
    if (!active) return null;

    // Lichess move-list rows are arranged as move number / White / Black.
    const parent = active.parentElement;
    if (parent?.children) {
      const children = Array.from(parent.children);
      const index = children.indexOf(active);
      if (index >= 0) {
        const column = index % 3;
        if (column === 1 || column === 2) {
          return Math.floor(index / 3) * 2 + column;
        }
      }
    }
    return null;
  }

  function getMoveCount() {
    const activePly = getActiveMovePly();
    if (activePly != null) return activePly;

    // With no selected move, an analysis board is at its initial position.
    if (isAnalysisContext()) return 0;

    // Fallback for diagnostics and non-analysis Lichess views.
    const containers = document.querySelectorAll('l4x, .l4x, rmoves, .rmoves, .tview2');
    for (const container of containers) {
      const nodes = container.querySelectorAll('move, kwdb, .node, [data-ply]');
      if (nodes.length) return nodes.length;
    }
    return 0;
  }

  function sideToMoveFromActiveMove() {
    const ply = getActiveMovePly();
    if (ply != null) return ply % 2 === 0 ? 'w' : 'b';
    return null;
  }

  function sideToMoveFromClock() {
    const running = document.querySelector('.rclock.running');
    if (!running) return null;
    const wrap = running.closest('.rclock-wrap, .clock, .rclock');
    const cls = wrap?.className || '';
    const isTop = /rclock-top|is-top/.test(cls);
    const flipped = isFlipped();
    if (isTop) return flipped ? 'w' : 'b';
    return flipped ? 'b' : 'w';
  }

  function guessSideToMoveFromDom() {
    const fromActiveMove = sideToMoveFromActiveMove();
    if (fromActiveMove) return fromActiveMove;
    // Clock is useful for live-game diagnostics, but analysis pages use the
    // selected move marker above (not the total number of moves in the game).
    const fromClock = sideToMoveFromClock();
    if (fromClock) return fromClock;
    const n = getMoveCount();
    return n % 2 === 0 ? 'w' : 'b';
  }

  // ---- read pieces ---------------------------------------------------
  function readPieces() {
    const boardEl = getBoardEl();
    if (!boardEl) return null;
    const pieces = boardEl.querySelectorAll('piece');
    const board = Array.from({ length: 8 }, () => Array(8).fill(null));
    const flipped = isFlipped();
    const rect = boardEl.getBoundingClientRect();
    const squarePx = (rect.width || 1) / 8;
    let found = 0;

    pieces.forEach((el) => {
      const color = getPieceColorQuick(el);
      const type = getPieceTypeQuick(el);
      const pos = parseTransform(el.getAttribute('style'));
      if (!color || !type || !pos) return;

      const grid = transformToGrid(pos, squarePx);
      if (!grid) return;

      const file = flipped ? 7 - grid.col : grid.col;
      const rank = flipped ? grid.row : 7 - grid.row;

      if (file >= 0 && file < 8 && rank >= 0 && rank < 8) {
        board[rank][file] = color === 'w' ? type.toUpperCase() : type;
        found++;
      }
    });

    return found >= 4 ? board : null;
  }

  function findDataFen() {
    const sources = [
      document.querySelector('.round__app')?.dataset?.fen,
      document.querySelector('.cg-wrap')?.dataset?.fen,
      document.querySelector('.main-board')?.dataset?.fen,
      document.querySelector('.analyse')?.dataset?.fen,
      document.querySelector('.analyse__underboard__fen input')?.value,
      document.querySelector('.fen-input')?.value,
      document.querySelector('input.fen')?.value,
      document.querySelector('main.round')?.dataset?.fen,
    ];
    for (const fen of sources) {
      if (typeof fen === 'string' && /^[rnbqkpRNBQKP1-8\/]+ [wb] /.test(fen)) {
        return fen;
      }
    }
    return null;
  }

  function buildFen(board, side, castling) {
    const rows = [];
    for (let r = 7; r >= 0; r--) {
      let row = '', empty = 0;
      for (let f = 0; f < 8; f++) {
        const p = board[r][f];
        if (!p) empty++;
        else { if (empty) { row += empty; empty = 0; } row += p; }
      }
      if (empty) row += empty;
      rows.push(row);
    }
    return `${rows.join('/')} ${side || 'w'} ${castling} - 0 1`;
  }

  function fenMatchesBoard(fen, board) {
    if (!fen || !board || !window.CoachChess?.fenToBoard || !window.CoachChess?.boardsMatch) return false;
    try {
      const fields = String(fen).trim().split(/\s+/);
      if (fields.length < 4 || !/^[wb]$/.test(fields[1])) return false;
      const fenBoard = window.CoachChess.fenToBoard(fen);
      return window.CoachChess.boardsMatch(board, fenBoard);
    } catch (e) {
      return false;
    }
  }

  // ---- castling ------------------------------------------------------
  let castlingTracker = { K: true, Q: true, k: true, q: true };
  let lastMoveCount = 0;
  let chess960State = {
    captured: false,
    kingW: null, kingB: null,
    rookWKing: null, rookWQueen: null,
    rookBKing: null, rookBQueen: null,
  };

  function resetTracker() {
    castlingTracker = { K: true, Q: true, k: true, q: true };
    lastMoveCount = 0;
    chess960State = {
      captured: false,
      kingW: null, kingB: null,
      rookWKing: null, rookWQueen: null,
      rookBKing: null, rookBQueen: null,
    };
  }

  function maybeResetOnNewGame(board) {
    if (window.CoachChess.isStartingPosition(board)) {
      resetTracker();
      return;
    }
    const c = getMoveCount();
    if (lastMoveCount > 0 && c < lastMoveCount - 3) resetTracker();
    lastMoveCount = c;
  }

  function updateCastlingStandard(board) {
    if (board[0][4] !== 'K') { castlingTracker.K = false; castlingTracker.Q = false; }
    if (board[0][7] !== 'R') castlingTracker.K = false;
    if (board[0][0] !== 'R') castlingTracker.Q = false;
    if (board[7][4] !== 'k') { castlingTracker.k = false; castlingTracker.q = false; }
    if (board[7][7] !== 'r') castlingTracker.k = false;
    if (board[7][0] !== 'r') castlingTracker.q = false;
    let s = '';
    if (castlingTracker.K) s += 'K';
    if (castlingTracker.Q) s += 'Q';
    if (castlingTracker.k) s += 'k';
    if (castlingTracker.q) s += 'q';
    return s || '-';
  }

  function tryCaptureChess960Setup(board) {
    if (chess960State.captured || !board) return;
    const kfW = [], kfB = [], rW = [], rB = [];
    for (let f = 0; f < 8; f++) {
      if (board[0][f] === 'K') kfW.push(f);
      if (board[7][f] === 'k') kfB.push(f);
      if (board[0][f] === 'R') rW.push(f);
      if (board[7][f] === 'r') rB.push(f);
    }
    if (kfW.length !== 1 || kfB.length !== 1) return;
    if (rW.length < 2 || rB.length < 2) return;
    const kf = kfW[0], kfBk = kfB[0];
    const rWL = Math.max(...rW.filter(f => f < kf), -1);
    const rWR = Math.min(...rW.filter(f => f > kf), 99);
    const rBL = Math.max(...rB.filter(f => f < kfBk), -1);
    const rBR = Math.min(...rB.filter(f => f > kfBk), 99);
    if (rWL < 0 || rWR > 7 || rBL < 0 || rBR > 7) return;
    chess960State = {
      captured: true,
      kingW: kf, kingB: kfBk,
      rookWQueen: rWL, rookWKing: rWR,
      rookBQueen: rBL, rookBKing: rBR,
    };
    logOnce('[Compact Gix] chess960 setup captured');
  }

  function updateCastlingChess960(board) {
    if (!chess960State.captured) return '-';
    const s = chess960State;
    let str = '';
    if (board[0][s.kingW] === 'K') {
      if (board[0][s.rookWKing] === 'R') str += String.fromCharCode(65 + s.rookWKing);
      if (board[0][s.rookWQueen] === 'R') str += String.fromCharCode(65 + s.rookWQueen);
    }
    if (board[7][s.kingB] === 'k') {
      if (board[7][s.rookBKing] === 'r') str += String.fromCharCode(97 + s.rookBKing);
      if (board[7][s.rookBQueen] === 'r') str += String.fromCharCode(97 + s.rookBQueen);
    }
    return str || '-';
  }

  function updateCastling(board) {
    if (isChess960Mode()) {
      tryCaptureChess960Setup(board);
      return updateCastlingChess960(board);
    }
    return updateCastlingStandard(board);
  }

  // ---- getFen --------------------------------------------------------
  function getFen() {
    // Fail closed on active-game pages. Lichess engine hints belong on
    // analysis/study boards, not while a game against another person is live.
    if (!isAnalysisContext()) return null;

    // Never fall back to a cached position while pieces are moving. The
    // content loop will retry as soon as the DOM settles.
    if (isBoardAnimating()) return null;

    const domBoard = readPieces();
    if (!domBoard) return null;

    maybeResetOnNewGame(domBoard);
    if (isChess960Mode()) tryCaptureChess960Setup(domBoard);

    const dataFen = findDataFen();
    if (dataFen && fenMatchesBoard(dataFen, domBoard)) {
      const parts = dataFen.trim().split(/\s+/);
      const activeSide = sideToMoveFromActiveMove();
      // The selected move node is authoritative for side-to-move when it is
      // available. Page data attributes can lag behind a just-selected ply.
      if (activeSide && parts[1] !== activeSide) parts[1] = activeSide;

      if (isChess960Mode() && parts[2] === '-' && chess960State.captured) {
        const rebuilt = updateCastlingChess960(domBoard);
        if (rebuilt !== '-') parts[2] = rebuilt;
      }
      return parts.join(' ');
    }

    // The rendered board is authoritative when Lichess exposes a stale FEN.
    const side = guessSideToMoveFromDom() || 'w';
    const castling = updateCastling(domBoard);
    const built = buildFen(domBoard, side, castling);
    logOnce(`[Compact Gix] Lichess DOM FEN rebuilt: side=${side} ply=${getMoveCount()}`);
    return built;
  }

  // ---- public API ----------------------------------------------------
  window.LichessBoard = {
    getBoardEl,
    isFlipped,
    getPlayerColor,
    setOrientation,
    setPlayerColor,
    isReady: isBoardLaidOut,
    isChess960: isChess960Mode,
    isAnalysisContext,
    canAnalyze: isAnalysisContext,
    isAnimating: isBoardAnimating,
    getFen,
    resetCastling: resetTracker,

    getSideToMove() {
      const fen = getFen();
      if (fen) {
        const p = fen.split(' ')[1];
        if (p === 'w' || p === 'b') return p;
      }
      return null;
    },

    getRect() {
      const el = getBoardEl();
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    },

    debug() {
      const board = getBoardEl();
      const sample = board?.querySelector('piece');
      const pos = parseTransform(sample?.getAttribute('style'));
      const rect = board?.getBoundingClientRect();
      const squarePx = (rect?.width || 1) / 8;
      const grid = transformToGrid(pos, squarePx);
      const fen = getFen();
      return {
        isFlipped: isFlipped(),
        playerColor: getPlayerColor(),
        fen,
        side: fen?.split(' ')[1],
        isPlayerTurn: fen?.split(' ')[1] === getPlayerColor(),
        moveCount: getMoveCount(),
        dataFen: findDataFen(),
        animating: isBoardAnimating(),
        samplePieceStyle: sample?.getAttribute('style') || null,
        sampleParsed: pos,
        sampleGrid: grid,
        chess960: isChess960Mode(),
        analysisContext: isAnalysisContext(),
        username: getMyUsername(),
      };
    },
  };
})();