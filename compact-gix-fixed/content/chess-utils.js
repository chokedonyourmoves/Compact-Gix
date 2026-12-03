// Chess helpers.
(function () {
  const FILES = 'abcdefgh';

  function squareToCoords(sq) {
    return { file: FILES.indexOf(sq[0]), rank: parseInt(sq[1], 10) - 1 };
  }

  function fenToBoard(fen) {
    const rows = fen.split(' ')[0].split('/');
    if (rows.length !== 8) return null;
    const board = Array.from({ length: 8 }, () => Array(8).fill(null));
    for (let r = 0; r < 8; r++) {
      const fenRow = rows[7 - r];
      let file = 0;
      for (const ch of fenRow) {
        if (/\d/.test(ch)) file += parseInt(ch, 10);
        else board[r][file++] = ch;
      }
    }
    return board;
  }

  function boardsMatch(a, b) {
    if (!a || !b) return false;
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      if (a[r][f] !== b[r][f]) return false;
    }
    return true;
  }

  function isStartingPosition(board) {
    if (!board) return false;
    return board[0][0] === 'R' && board[0][4] === 'K' && board[0][7] === 'R' &&
           board[7][0] === 'r' && board[7][4] === 'k' && board[7][7] === 'r';
  }

  function pieceColor(p) {
    if (!p) return null;
    return p === p.toUpperCase() ? 'w' : 'b';
  }

  function pieceType(p) {
    if (!p) return null;
    return p.toLowerCase();
  }

  const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

  function materialCount(board, color) {
    let total = 0;
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (p && pieceColor(p) === color) total += PIECE_VALUE[pieceType(p)] || 0;
    }
    return total;
  }

  function applyUci(board, uci) {
    const b = board.map(row => row.slice());
    const from = squareToCoords(uci.slice(0, 2));
    const to = squareToCoords(uci.slice(2, 4));
    const promo = uci.length > 4 ? uci[4] : null;
    if (!from || !to) return b;
    const piece = b[from.rank][from.file];
    if (!piece) return b;

    if (pieceType(piece) === 'k' && Math.abs(from.file - to.file) === 2) {
      const rank = from.rank;
      if (to.file === 6) { b[rank][5] = b[rank][7]; b[rank][7] = null; }
      else if (to.file === 2) { b[rank][3] = b[rank][0]; b[rank][0] = null; }
    }

    b[to.rank][to.file] = promo
      ? (pieceColor(piece) === 'w' ? promo.toUpperCase() : promo.toLowerCase())
      : piece;
    b[from.rank][from.file] = null;
    return b;
  }

  // cp is Stockfish output (side-to-move POV) → returns pawn value from white's POV.
  function evalToPawns(cp, sideToMove) {
    if (cp === null || cp === undefined) return 0;
    const sign = sideToMove === 'w' ? 1 : -1;
    return (cp * sign) / 100;
  }

  function isBrilliant(fen, moveUci, pvUciArray, bestEval, moveEval, tolerance = 0.5) {
    try {
      const board0 = fenToBoard(fen);
      if (!board0) return false;
      const side = fen.split(' ')[1];
      if (Math.abs(bestEval) > 3.0) return false;
      if (Math.abs(bestEval - moveEval) > tolerance) return false;

      const mat0 = materialCount(board0, side);
      let b = applyUci(board0, moveUci);
      const pv = (pvUciArray || []).slice(0, 4);
      for (const u of pv) b = applyUci(b, u);

      const matAfter = materialCount(b, side);
      return (mat0 - matAfter) >= 1 && moveEval >= -0.5;
    } catch (e) {
      return false;
    }
  }

  window.CoachChess = {
    FILES, squareToCoords, fenToBoard, boardsMatch, isStartingPosition,
    pieceColor, pieceType, PIECE_VALUE, materialCount, applyUci,
    evalToPawns, isBrilliant,
  };
})();