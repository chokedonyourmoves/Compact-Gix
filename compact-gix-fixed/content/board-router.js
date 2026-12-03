// board-router.js — content-script singleton exposed as window.CoachBoard.

(function () {
  const ADAPTER_CANDIDATES = {
    'www.chess.com': ['ChessComBoard'],
    'chess.com':     ['ChessComBoard'],
    'lichess.org':   ['LichessBoard'],
  };

  function findAdapter() {
    const host = location.hostname.replace(/^www\./, '');
    const candidates =
      ADAPTER_CANDIDATES[location.hostname] ||
      ADAPTER_CANDIDATES[host] ||
      [];

    for (const name of candidates) {
      const value = window[name];
      if (!value) continue;
      if (typeof value === 'object') return { name, instance: value };
      if (typeof value === 'function') {
        try {
          const inst = new value();
          window[name] = inst;
          return { name, instance: inst };
        } catch (err) {
          console.warn(
            '[Compact Gix] could not instantiate', name, '—',
            err && err.message
          );
        }
      }
    }
    return null;
  }

  const BoardRouter = {
    adapter: null,
    adapterName: null,
    _warned: false,

    init() {
      if (this.adapter) return;
      const found = findAdapter();
      if (!found) {
        if (!this._warned) {
          this._warned = true;
          console.warn(
            '[Compact Gix] no board adapter on window for',
            location.hostname
          );
        }
        return;
      }
      this.adapter = found.instance;
      this.adapterName = found.name;
      this._warned = false;
    },

    isReady() { return this.adapter != null; },

    // Lichess adapter opts in only on study/analysis pages. Other adapters
    // keep their existing behavior.
    canAnalyze() {
      if (!this.adapter) this.init();
      if (this.adapter && typeof this.adapter.canAnalyze === 'function') {
        try { return this.adapter.canAnalyze() === true; } catch (err) { return false; }
      }
      return location.hostname.replace(/^www\./, '') !== 'lichess.org';
    },

    isAnalysisContext() {
      if (!this.adapter) this.init();
      try { return !!this.adapter?.isAnalysisContext?.(); } catch (err) { return false; }
    },

    getBoardEl() {
      if (!this.adapter) this.init();
      if (!this.adapter) return null;
      try { return this.adapter.getBoardEl?.() || null; }
      catch (err) { return null; }
    },

    getFen() {
      if (!this.adapter) this.init();
      if (!this.adapter) return null;
      try {
        const fen = this.adapter.getFen?.();
        return typeof fen === 'string' && fen.length ? fen : null;
      } catch (err) { return null; }
    },

    getTurn() {
      const fen = this.getFen();
      if (!fen) return null;
      return fen.split(' ')[1] === 'b' ? 'b' : 'w';
    },

    getSideToMove() {
      if (this.adapter) {
        try {
          const s = this.adapter.getSideToMove?.();
          if (s === 'w' || s === 'b') return s;
        } catch (err) {}
      }
      return this.getTurn();
    },

    getOrientation() {
      if (!this.adapter) this.init();
      if (!this.adapter) return 'white';
      try {
        if (typeof this.adapter.isFlipped === 'function') {
          return this.adapter.isFlipped() ? 'black' : 'white';
        }
      } catch (err) {}
      return 'white';
    },

    isFlipped() {
      if (!this.adapter) this.init();
      if (!this.adapter) return false;
      try {
        return !!this.adapter.isFlipped?.();
      } catch (err) { return false; }
    },

    getPlayerColor() {
      if (!this.adapter) this.init();
      if (!this.adapter) return 'w';
      try {
        const c = this.adapter.getPlayerColor?.();
        if (c === 'w' || c === 'b') return c;
        if (c === 'white') return 'w';
        if (c === 'black') return 'b';
      } catch (err) {}
      return this.getOrientation() === 'black' ? 'b' : 'w';
    },

    setOrientation(flipped) {
      if (!this.adapter) this.init();
      try { this.adapter?.setOrientation?.(flipped); } catch (err) {}
    },

    setPlayerColor(c) {
      if (!this.adapter) this.init();
      try { this.adapter?.setPlayerColor?.(c); } catch (err) {}
    },

    getLastMove() {
      if (!this.adapter) this.init();
      try { return this.adapter?.getLastMove?.() ?? null; } catch (err) { return null; }
    },

    getPieces() {
      if (!this.adapter) this.init();
      try { return this.adapter?.getPieces?.() ?? []; } catch (err) { return []; }
    },

    getRect() {
      if (!this.adapter) this.init();
      try { return this.adapter?.getRect?.() ?? null; } catch (err) { return null; }
    },

    resetCastling() {
      if (!this.adapter) return;
      try { this.adapter.resetCastling?.(); } catch (err) {}
    },
  };

  window.CoachBoard = BoardRouter;
  window.BoardRouter = BoardRouter;
})();