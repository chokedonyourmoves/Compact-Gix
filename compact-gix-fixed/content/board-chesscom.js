// FEN extraction for chess.com.
(function () {
  function getBoardEl() {
    return (
      document.querySelector('wc-chess-board') ||
      document.querySelector('chess-board') ||
      document.querySelector('.board')
    );
  }

  // ---- variant detection -----------------------------------------------
  function isChess960Mode() {
    try {
      if (window.CoachState?.settings?.variant === 'chess960') return true;
    } catch (e) {}
    return /960|fischer[-_]?random|chess960/i.test(location.pathname);
  }

  // ---- logging (per-channel dedupe) ------------------------------------

  const _lastLog = { flip: '', playerColor: '' };

  function logFlipChange(msg) {
    if (_lastLog.flip === msg) return;
    _lastLog.flip = msg;
    console.log(msg);
  }

  function logPlayerColorChange(msg) {
    if (_lastLog.playerColor === msg) return;
    _lastLog.playerColor = msg;
    console.log(msg);
  }

  // ---- layout readiness ------------------------------------------------

  function isBoardLaidOut(boardEl) {
    if (!boardEl) return false;
    const rect = boardEl.getBoundingClientRect();
    if (!rect.height || rect.height < 100 || !rect.width) return false;
    const pieces = boardEl.querySelectorAll('.piece');
    if (pieces.length < 4) return false;
    let laidOut = 0;
    for (const p of pieces) {
      const pr = p.getBoundingClientRect();
      if (pr.height > 0 && pr.width > 0) laidOut++;
    }
    return laidOut >= 4;
  }

  // ---- flip cache ------------------------------------------------------

  const FLIP_CACHE_KEY = 'cc_lastFlipValue';

  function readCachedFlip() {
    try {
      const v = localStorage.getItem(FLIP_CACHE_KEY);
      if (v === 'true') return true;
      if (v === 'false') return false;
    } catch (e) {}
    return null;
  }
  function writeCachedFlip(v) {
    try { localStorage.setItem(FLIP_CACHE_KEY, String(v)); } catch (e) {}
  }

  // ---- piece helpers ---------------------------------------------------

  function pieceLogicalRank(el) {
    const cls = el.className || '';
    const m = cls.match(/square-(\d)(\d)/);
    if (!m) return null;
    const rank = parseInt(m[2], 10);
    return rank >= 1 && rank <= 8 ? rank : null;
  }
  function isKingPiece(el) {
    const dp = el.getAttribute && el.getAttribute('data-piece');
    if (dp === 'bk' || dp === 'wk') return true;
    const cls = ' ' + (el.className || '') + ' ';
    if (/\s[wb]k\s/.test(cls)) return true;
    if (/\s(white|black)\s+king\s/.test(cls)) return true;
    return false;
  }
  function pieceSaysFlipped(rank, inTopHalf) {
    return inTopHalf ? rank <= 4 : rank > 4;
  }

  // ---- orientation -----------------------------------------------------

  function _detectedIsFlipped(boardEl) {
    if (!boardEl) return readCachedFlip() ?? false;

    if (boardEl.classList.contains('flipped')) {
      logFlipChange('[Compact Gix] isFlipped: board.flipped → true');
      writeCachedFlip(true); return true;
    }
    if (boardEl.classList.contains('board-flipped')) {
      logFlipChange('[Compact Gix] isFlipped: board.board-flipped → true');
      writeCachedFlip(true); return true;
    }
    if (boardEl.classList.contains('orientation-black')) {
      logFlipChange('[Compact Gix] isFlipped: board.orientation-black → true');
      writeCachedFlip(true); return true;
    }
    if (boardEl.classList.contains('orientation-white')) {
      logFlipChange('[Compact Gix] isFlipped: board.orientation-white → false');
      writeCachedFlip(false); return false;
    }

    const dataFlip =
      boardEl.dataset?.flipped ?? boardEl.getAttribute?.('data-flipped');
    if (dataFlip === 'true' || dataFlip === '1') {
      logFlipChange('[Compact Gix] isFlipped: data-flipped=true → true');
      writeCachedFlip(true); return true;
    }
    if (dataFlip === 'false' || dataFlip === '0') {
      logFlipChange('[Compact Gix] isFlipped: data-flipped=false → false');
      writeCachedFlip(false); return false;
    }

    let el = boardEl.parentElement;
    let depth = 0;
    while (el && el !== document.body && depth < 10) {
      const cls = el.className || '';
      if (/(^|\s)(flipped|board-flipped)(\s|$)/.test(cls)) {
        logFlipChange(
          `[Compact Gix] isFlipped: ancestor(${el.tagName}.${cls.split(' ')[0]}) → true`
        );
        writeCachedFlip(true); return true;
      }
      const df = el.dataset?.flipped ?? el.getAttribute?.('data-flipped');
      if (df === 'true' || df === '1') {
        logFlipChange('[Compact Gix] isFlipped: ancestor data-flipped → true');
        writeCachedFlip(true); return true;
      }
      el = el.parentElement;
      depth++;
    }

    if (!isBoardLaidOut(boardEl)) {
      const cached = readCachedFlip();
      logFlipChange(
        `[Compact Gix] isFlipped: not laid out — cache=${cached}`
      );
      return cached ?? false;
    }

    const rect = boardEl.getBoundingClientRect();
    const centerY = rect.top + rect.height / 2;
    const pieces = Array.from(boardEl.querySelectorAll('.piece'));
    const stable = pieces.filter((el) => {
      if (el.classList.contains('dragging')) return false;
      if (el.classList.contains('animating')) return false;
      return el.getBoundingClientRect().height > 0;
    });
    if (!stable.length) {
      const cached = readCachedFlip();
      return cached ?? false;
    }

    const kings = stable.filter(isKingPiece);
    for (const king of kings) {
      const rank = pieceLogicalRank(king);
      if (rank == null) continue;
      const r = king.getBoundingClientRect();
      const inTopHalf = (r.top + r.height / 2) < centerY;
      const flipped = pieceSaysFlipped(rank, inTopHalf);
      logFlipChange(`[Compact Gix] isFlipped: king rank=${rank} → ${flipped}`);
      writeCachedFlip(flipped); return flipped;
    }

    for (const p of stable) {
      const rank = pieceLogicalRank(p);
      if (rank !== 1 && rank !== 8) continue;
      const r = p.getBoundingClientRect();
      const inTopHalf = (r.top + r.height / 2) < centerY;
      const flipped = pieceSaysFlipped(rank, inTopHalf);
      logFlipChange(`[Compact Gix] isFlipped: rank-${rank} → ${flipped}`);
      writeCachedFlip(flipped); return flipped;
    }

    let flippedVotes = 0, totalVotes = 0;
    for (const p of stable) {
      const rank = pieceLogicalRank(p);
      if (rank == null) continue;
      const r = p.getBoundingClientRect();
      const inTopHalf = (r.top + r.height / 2) < centerY;
      if (pieceSaysFlipped(rank, inTopHalf)) flippedVotes++;
      totalVotes++;
    }
    if (totalVotes === 0) return readCachedFlip() ?? false;
    const flipped = flippedVotes > totalVotes / 2;
    logFlipChange(`[Compact Gix] isFlipped: vote ${flippedVotes}/${totalVotes}`);
    writeCachedFlip(flipped); return flipped;
  }

  const FLIP_OVERRIDE_KEY = 'cc_isFlipped';
  function isFlipped(boardEl) {
    try {
      const manual = localStorage.getItem(FLIP_OVERRIDE_KEY);
      if (manual === 'true') return true;
      if (manual === 'false') return false;
    } catch (e) {}
    return _detectedIsFlipped(boardEl);
  }
  function setOrientation(flipped) {
    try {
      if (flipped === true || flipped === false) {
        localStorage.setItem(FLIP_OVERRIDE_KEY, String(flipped));
        console.log('[Compact Gix] orientation locked to',
          flipped ? 'FLIPPED' : 'NORMAL');
      } else {
        localStorage.removeItem(FLIP_OVERRIDE_KEY);
        console.log('[Compact Gix] orientation back to auto-detect');
      }
    } catch (e) {}
  }

  // ---- player colour ---------------------------------------------------

  function colorFromPosition(userIsTop, flipped) {
    return userIsTop ? (flipped ? 'w' : 'b') : (flipped ? 'b' : 'w');
  }
  function getMyUsername() {
    const keys = ['user', 'cc_user', 'chesscom_user', 'user_data', 'me'];
    for (const k of keys) {
      try {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        if (raw.startsWith('{') || raw.startsWith('[')) {
          const p = JSON.parse(raw);
          const u = p?.username || p?.user?.username || p?.name ||
                    p?.profile?.username;
          if (typeof u === 'string' && u.length < 50) return u;
        } else if (raw.length < 50) return raw;
      } catch (e) {}
    }
    const meta = document.querySelector(
      'meta[name="user"], meta[property="user"], meta[name="username"]'
    );
    if (meta) {
      const v = meta.getAttribute('content');
      if (v && v.length < 50) return v;
    }
    const sels = [
      '.site-header-user .user-username-component',
      'nav .user-username-component',
      'header [class*="user-username"]',
    ];
    for (const s of sels) {
      const el = document.querySelector(s);
      if (!el) continue;
      if (el.closest('.player-row-component')) continue;
      const t = (el.textContent || '').trim();
      if (t && t.length < 50) return t;
    }
    return null;
  }
  function getPlayerRowElements() {
    let rows = Array.from(document.querySelectorAll('.player-row-component'));
    if (!rows.length) {
      rows = Array.from(
        document.querySelectorAll('[class*="player-row-component"]')
      );
    }
    return rows.slice(0, 2);
  }
  function playerRowHasRating(row) {
    return !!row.querySelector('[class*="user-rating"], [class*="rating"]');
  }
  function playerRowIsTop(row) {
    if (row.classList.contains('player-row-top')) return true;
    if (row.closest('.board-layout-top')) return true;
    if (row.closest('.player-row-top')) return true;
    return false;
  }
  function playerRowUsername(row) {
    const el = row.querySelector('[class*="user-username"], [class*="username"]');
    return el ? el.textContent.trim() : null;
  }
  function _detectedPlayerColor() {
    const flipped = isFlipped(getBoardEl());
    const rows = getPlayerRowElements();
    let userRow = null;
    let detection = 'fallback';

    if (rows.length === 2) {
      const withRating = rows.filter(playerRowHasRating);
      const withoutRating = rows.filter((r) => !playerRowHasRating(r));
      if (withRating.length === 1 && withoutRating.length === 1) {
        userRow = withoutRating[0];
        detection = 'rating';
      } else {
        const me = getMyUsername();
        if (me) {
          const lower = me.toLowerCase();
          for (const row of rows) {
            const n = playerRowUsername(row);
            if (n && n.toLowerCase() === lower) {
              userRow = row;
              detection = 'username';
              break;
            }
          }
        }
      }
    }

    if (userRow) {
      const userIsTop = playerRowIsTop(userRow);
      const color = colorFromPosition(userIsTop, flipped);
      logPlayerColorChange(
        `[Compact Gix] playerColor via ${detection}: ` +
          `userIsTop=${userIsTop} flipped=${flipped} → ${color}`
      );
      return color;
    }

    const fallback = flipped ? 'b' : 'w';
    logPlayerColorChange(
      `[Compact Gix] playerColor FALLBACK (flipped=${flipped}) = ${fallback}`
    );
    return fallback;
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

  // ---- side to move ----------------------------------------------------

  function getMoveCount() {
    return document.querySelectorAll(
      '.vertical-move-list .node, ' +
      '.move-list .node, ' +
      '.play-controller-moves .node, ' +
      'wc-simple-move-list .node, ' +
      '.main-line-ply'
    ).length;
  }
  function sideToMoveFromClock() {
    const active = document.querySelector('.clock-player-turn');
    if (!active) return null;
    const parent = active.closest('.clock-component, .clock');
    const cls = (parent && parent.className) || '';
    if (/clock-white/.test(cls)) return 'w';
    if (/clock-black/.test(cls)) return 'b';
    return null;
  }
  function guessSideToMoveFromDom() {
    const n = getMoveCount();
    const fromMoves = n % 2 === 0 ? 'w' : 'b';
    const fromClock = sideToMoveFromClock();
    if (fromClock && n <= 1) return fromClock;
    return fromMoves;
  }

  // ---- piece parsing ---------------------------------------------------

  function parsePiece(el) {
    let color = null, type = null, square = null;
    const dp = el.getAttribute && el.getAttribute('data-piece');
    if (dp) {
      if (/^[wb][pnbrqk]$/.test(dp)) { color = dp[0]; type = dp[1]; }
      else if (dp === 'w' || dp === 'white') color = 'w';
      else if (dp === 'b' || dp === 'black') color = 'b';
    }
    const ds = el.getAttribute && el.getAttribute('data-square');
    if (ds && /^[a-h][1-8]$/.test(ds)) {
      const file = ds.charCodeAt(0) - 96;
      const rank = parseInt(ds[1], 10);
      square = `${file}${rank}`;
    }
    const classes = (el.className || '').split(/\s+/).filter(Boolean);
    for (const c of classes) {
      if (!color || !type) {
        if (/^[wb][pnbrqk]$/.test(c)) { color = c[0]; type = c[1]; continue; }
        if (/^piece-[wb][pnbrqk]$/.test(c)) { color = c[6]; type = c[7]; continue; }
      }
      if (!square) {
        const m = c.match(/^(?:square|sq)-?(\d)(\d)$/);
        if (m) { square = `${m[1]}${m[2]}`; continue; }
      }
      if (!color) {
        if (c === 'w' || c === 'white') color = 'w';
        else if (c === 'black') color = 'b';
      }
      if (!type) {
        if (c === 'pawn'   || c === 'p') type = 'p';
        else if (c === 'knight' || c === 'n') type = 'n';
        else if (c === 'bishop') type = 'b';
        else if (c === 'rook'   || c === 'r') type = 'r';
        else if (c === 'queen'  || c === 'q') type = 'q';
        else if (c === 'king'   || c === 'k') type = 'k';
      }
    }
    if (!color && classes.includes('b') && type) color = 'b';
    if (!type && classes.includes('b') && color === 'w') type = 'b';
    return { color, type, square };
  }

  function readPieces() {
    const boardEl = getBoardEl();
    if (!boardEl) return null;
    const pieces = boardEl.querySelectorAll('.piece, piece, [data-piece]');
    const board = Array.from({ length: 8 }, () => Array(8).fill(null));
    let found = 0;
    pieces.forEach((el) => {
      const { color, type, square } = parsePiece(el);
      if (!color || !type || !square) return;
      const file = parseInt(square[0], 10) - 1;
      const rank = parseInt(square[1], 10) - 1;
      if (file >= 0 && file < 8 && rank >= 0 && rank < 8) {
        board[rank][file] = color === 'w' ? type.toUpperCase() : type;
        found++;
      }
    });
    return found >= 4 ? board : null;
  }

  function findDataFen() {
    const boardEl = getBoardEl();
    const sources = [
      boardEl && boardEl.dataset && boardEl.dataset.fen,
      boardEl && boardEl.getAttribute && boardEl.getAttribute('data-fen'),
      document.querySelector('chess-board')?.dataset?.fen,
      document.querySelector('wc-chess-board')?.dataset?.fen,
      document.querySelector('input[name="fen"]')?.value,
      document.querySelector('.fen-input')?.value,
    ];
    for (const fen of sources) {
      if (typeof fen === 'string' &&
          /^[rnbqkpRNBQKP1-8\/]+ [wb] /.test(fen)) {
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

  // ---- CHESS960 castling tracking --------------------------------------
  //
  // In Chess960, castling uses file letters (Shredder/X-FEN). We track the
  // king's and rooks' initial files the first time we see a position that
  // could be the setup. Later, castling is available iff the king and the
  // relevant rook are still on those squares.

  let chess960State = {
    captured: false,
    kingW: null, kingB: null,
    rookWKing: null, rookWQueen: null,
    rookBKing: null, rookBQueen: null,
  };

  function tryCaptureChess960Setup(board) {
    if (chess960State.captured) return;
    if (!board) return;
    // Kings must be on back rank, exactly two rooks per side on back rank.
    const kfW = [], kfB = [], rW = [], rB = [];
    for (let f = 0; f < 8; f++) {
      if (board[0][f] === 'K') kfW.push(f);
      if (board[7][f] === 'k') kfB.push(f);
      if (board[0][f] === 'R') rW.push(f);
      if (board[7][f] === 'r') rB.push(f);
    }
    if (kfW.length !== 1 || kfB.length !== 1) return;
    if (rW.length < 2 || rB.length < 2) return;

    const kf = kfW[0];
    const kfBk = kfB[0];
    const rWLeft = Math.max(...rW.filter((f) => f < kf), -1);
    const rWRight = Math.min(...rW.filter((f) => f > kf), 99);
    const rBLeft = Math.max(...rB.filter((f) => f < kfBk), -1);
    const rBRight = Math.min(...rB.filter((f) => f > kfBk), 99);
    if (rWLeft < 0 || rWRight > 7 || rBLeft < 0 || rBRight > 7) return;

    chess960State.kingW = kf;
    chess960State.kingB = kfBk;
    chess960State.rookWQueen = rWLeft;
    chess960State.rookWKing = rWRight;
    chess960State.rookBQueen = rBLeft;
    chess960State.rookBKing = rBRight;
    chess960State.captured = true;
    logFlipChange(
      `[Compact Gix] chess960 setup captured: ` +
      `WK@${String.fromCharCode(97 + kf)} ` +
      `wr@${String.fromCharCode(97 + rWLeft)},${String.fromCharCode(97 + rWRight)} ` +
      `bk@${String.fromCharCode(97 + kfBk)} ` +
      `br@${String.fromCharCode(97 + rBLeft)},${String.fromCharCode(97 + rBRight)}`
    );
  }

  function updateCastlingChess960(board) {
    if (!chess960State.captured) return '-';
    const s = chess960State;
    let str = '';

    // White: king must be on its captured square
    if (board[0][s.kingW] === 'K') {
      // Kingside rook (right of king) — use file letter
      if (board[0][s.rookWKing] === 'R') {
        str += String.fromCharCode(65 + s.rookWKing);   // 'A'-'H'
      }
      // Queenside rook (left of king)
      if (board[0][s.rookWQueen] === 'R') {
        str += String.fromCharCode(65 + s.rookWQueen);
      }
    }
    // Black
    if (board[7][s.kingB] === 'k') {
      if (board[7][s.rookBKing] === 'r') {
        str += String.fromCharCode(97 + s.rookBKing);
      }
      if (board[7][s.rookBQueen] === 'r') {
        str += String.fromCharCode(97 + s.rookBQueen);
      }
    }
    return str || '-';
  }

  // ---- STANDARD castling -----------------------------------------------

  let castlingTracker = { K: true, Q: true, k: true, q: true };
  let lastMoveCount = 0;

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

  // Unified castling — picks the right tracker based on variant.
  function updateCastling(board) {
    if (isChess960Mode()) {
      tryCaptureChess960Setup(board);
      return updateCastlingChess960(board);
    }
    return updateCastlingStandard(board);
  }

  window.ChessComBoard = {
    getBoardEl,
    isFlipped,
    getPlayerColor,
    setOrientation,
    setPlayerColor,
    isReady: isBoardLaidOut,
    isChess960: isChess960Mode,

    getFen() {
      const domBoard = readPieces();
      const dataFen = findDataFen();

      if (!domBoard) {
        if (dataFen) return dataFen;
        return null;
      }

      if (dataFen) {
        const dataBoard = window.CoachChess.fenToBoard(dataFen);
        if (dataBoard && window.CoachChess.boardsMatch(dataBoard, domBoard)) {
          // Still run setup capture — chess.com often gives empty-castling
          // FENs while the game is in the "playing as..." overlay.
          if (isChess960Mode()) tryCaptureChess960Setup(domBoard);
          if (window.CoachChess.isStartingPosition(domBoard)) resetTracker();
          const parts = dataFen.split(' ');
          if (parts[1] === 'w' || parts[1] === 'b') {
            // For chess960, override the castling field with our tracked one
            // if data-fen has none but we know it should.
            if (isChess960Mode() && parts[2] === '-' && chess960State.captured) {
              const rebuilt = updateCastlingChess960(domBoard);
              if (rebuilt !== '-') {
                return `${parts[0]} ${parts[1]} ${rebuilt} ${parts.slice(3).join(' ')}`;
              }
            }
            return dataFen;
          }
        }
      }

      maybeResetOnNewGame(domBoard);
      const side = guessSideToMoveFromDom() || 'w';
      const castling = updateCastling(domBoard);
      return buildFen(domBoard, side, castling);
    },

    resetCastling: resetTracker,

    getSideToMove() {
      const dataFen = findDataFen();
      if (dataFen) {
        const p = dataFen.split(' ')[1];
        if (p === 'w' || p === 'b') return p;
      }
      return guessSideToMoveFromDom();
    },

    getRect() {
      const el = getBoardEl();
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    },
  };
})();