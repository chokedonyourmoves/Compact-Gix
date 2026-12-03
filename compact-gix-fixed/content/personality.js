// content/personality.js — Per-personality candidate selection.
(function () {
  function eloToDepth(elo) {
    const clamped = Math.max(600, Math.min(3000, elo));
    return Math.round(6 + ((clamped - 600) / 2400) * 16);
  }
  function eloToSkill(elo) {
    const clamped = Math.max(600, Math.min(3000, elo));
    return Math.round(((clamped - 600) / 2400) * 20);
  }
  function lerp(a, b, t) {
    return a + (b - a) * Math.max(0, Math.min(1, t));
  }
  function humanRates(elo) {
    const e = Math.max(400, Math.min(2850, elo));
    const t = Math.max(0, Math.min(1, (e - 1320) / (2850 - 1320)));
    const inaccuracy = lerp(0.18, 0.015, t);
    const mistake    = lerp(0.14, 0.004, t);
    const blunder    = lerp(0.06, 0.001, t);
    let sacrifice;
    if (e <= 1600) {
      sacrifice = lerp(0.06, 0.09, (e - 1320) / 280);
    } else {
      sacrifice = lerp(0.09, 0.03, (e - 1600) / 1250);
    }
    return { inaccuracy, mistake, blunder, sacrifice };
  }
  function isSpeculativeSacrifice(move, fen) {
    if (!fen || !move || move.length < 4) return false;
    const board = window.CoachChess?.fenToBoard?.(fen);
    if (!board) return false;
    const fromFile = move.charCodeAt(0) - 97;
    const fromRank = parseInt(move[1], 10) - 1;
    const toFile = move.charCodeAt(2) - 97;
    const toRank = parseInt(move[3], 10) - 1;
    if (fromFile < 0 || fromFile > 7 || fromRank < 0 || fromRank > 7) return false;
    if (toFile < 0 || toFile > 7 || toRank < 0 || toRank > 7) return false;
    const mover = board[fromRank]?.[fromFile];
    const captured = board[toRank]?.[toFile];
    if (!mover) return false;
    const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    const moverVal = VALUE[mover.toLowerCase()] || 0;
    const capturedVal = captured ? (VALUE[captured.toLowerCase()] || 0) : 0;
    return (moverVal - capturedVal) >= 2;
  }
  function humanFilter(candidates, fen, settings) {
    if (!candidates.length) return [];
    const elo = settings.elo || 1500;
    const rates = humanRates(elo);
    const roll = Math.random();
    const best = candidates[0];
    const bestEval = best?.evalPawns ?? 0;
    const realBrilliant = candidates.find(c => c.brilliant);
    if (realBrilliant && Math.random() < Math.min(0.25, rates.sacrifice * 2)) {
      console.log('[Compact Gix] human: real brilliant', realBrilliant.move);
      return [realBrilliant];
    }
    const sacrifices = candidates.filter(c =>
      c.move !== best?.move &&
      c.evalPawns != null &&
      c.evalPawns >= -2.0 &&
      isSpeculativeSacrifice(c.move, fen)
    );
    if (sacrifices.length && roll < rates.sacrifice) {
      const pick = sacrifices[Math.floor(Math.random() * sacrifices.length)];
      console.log('[Compact Gix] human: sacrifice', pick.move, 'eval', pick.evalPawns);
      return [pick];
    }
    const blunders = candidates.filter(c =>
      c.move !== best?.move &&
      c.evalPawns != null &&
      bestEval - c.evalPawns >= 1.0
    );
    if (blunders.length && roll < rates.sacrifice + rates.blunder) {
      const pick = blunders[Math.floor(Math.random() * blunders.length)];
      console.log('[Compact Gix] human: BLUNDER', pick.move, 'eval', pick.evalPawns, 'best', bestEval);
      return [pick];
    }
    const mistakes = candidates.filter(c =>
      c.move !== best?.move &&
      c.evalPawns != null &&
      (bestEval - c.evalPawns) >= 0.4 &&
      (bestEval - c.evalPawns) < 1.0
    );
    if (mistakes.length && roll < rates.sacrifice + rates.blunder + rates.mistake) {
      const pick = mistakes[Math.floor(Math.random() * mistakes.length)];
      console.log('[Compact Gix] human: mistake', pick.move, 'eval', pick.evalPawns);
      return [pick];
    }
    const inaccuracies = candidates.filter(c =>
      c.move !== best?.move &&
      c.evalPawns != null &&
      (bestEval - c.evalPawns) >= 0.2 &&
      (bestEval - c.evalPawns) < 0.4
    );
    if (inaccuracies.length &&
        roll < rates.sacrifice + rates.blunder + rates.mistake + rates.inaccuracy) {
      const pick = inaccuracies[Math.floor(Math.random() * inaccuracies.length)];
      console.log('[Compact Gix] human: inaccuracy', pick.move, 'eval', pick.evalPawns);
      return [pick];
    }
    if (candidates.length > 1) {
      const worse = candidates.slice(1).filter(c =>
        c.evalPawns != null && c.evalPawns < bestEval
      );
      if (worse.length && Math.random() < rates.inaccuracy * 0.5) {
        return [worse[Math.floor(Math.random() * worse.length)]];
      }
    }
    const second = candidates[1];
    if (second &&
        bestEval != null && second.evalPawns != null &&
        Math.abs(bestEval - second.evalPawns) < 0.3 &&
        Math.random() < 0.15) {
      return [second];
    }
    return [best];
  }
  function humanFilterLichess(candidates, fen, settings) {
    if (!candidates.length) return [];

    const elo = Math.max(600, Math.min(3000, Number(settings.elo) || 1500));
    const t = Math.max(0, Math.min(1, (elo - 600) / 2400));
    // More frequent inaccuracies/mistakes at lower hint levels. The engine
    // candidate itself is sampled; no automatic move is required to see them.
    const pBlunder = lerp(0.20, 0.015, t);
    const pMistake = lerp(0.24, 0.045, t);
    const pInaccuracy = lerp(0.27, 0.09, t);
    const side = (fen?.split(/\s+/)[1] || 'w');
    const sign = side === 'b' ? -1 : 1;
    const bestRaw = candidates[0];
    const bestEval = Number.isFinite(bestRaw?.evalPawns) ? bestRaw.evalPawns : 0;

    const ranked = candidates.map((candidate, index) => {
      const score = Number.isFinite(candidate.evalPawns) ? candidate.evalPawns : bestEval;
      // evalPawns is normalized to White's perspective; invert for Black so
      // a negative score swing is correctly recognized as worse for the mover.
      const loss = Math.max(0, (bestEval - score) * sign);
      const grade = loss >= 2.0 ? 'blunder' : loss >= 0.8 ? 'mistake' : loss >= 0.3 ? 'inaccuracy' : 'normal';
      return { ...candidate, humanLoss: loss, humanGrade: grade, _humanRank: index };
    });
    const best = ranked[0];

    const buckets = {
      blunder: ranked.filter(c => c.humanGrade === 'blunder' && c.move !== best.move),
      mistake: ranked.filter(c => c.humanGrade === 'mistake' && c.move !== best.move),
      inaccuracy: ranked.filter(c => c.humanGrade === 'inaccuracy' && c.move !== best.move),
    };

    const roll = Math.random();
    const pick = (bucket, fallback) => bucket.length
      ? bucket[Math.floor(Math.random() * bucket.length)]
      : fallback;
    let chosen = best;
    if (roll < pBlunder) {
      chosen = pick(buckets.blunder, pick(buckets.mistake, pick(buckets.inaccuracy, best)));
    } else if (roll < pBlunder + pMistake) {
      chosen = pick(buckets.mistake, pick(buckets.inaccuracy, best));
    } else if (roll < pBlunder + pMistake + pInaccuracy) {
      chosen = pick(buckets.inaccuracy, pick(buckets.mistake, best));
    }

    // When a requested grade isn't present in the searched MultiPV set, give
    // lower-rated users a chance to choose the weakest candidate actually
    // found, but never mislabel it as a blunder when the eval loss is smaller.
    const weaker = ranked.filter(c => c.move !== best.move).sort((a, b) => b.humanLoss - a.humanLoss);
    if (chosen === best && weaker.length && roll < Math.min(0.82, pBlunder + pMistake + pInaccuracy + 0.12)) {
      chosen = weaker[0];
    }

    const displayCount = Math.min(ranked.length, Math.max(2, Math.min(5, Number(settings.arrowCount) || 3)));
    const remaining = ranked.filter(c => c.move !== chosen.move);
    // Keep the sampled human move first (also used by AutoMove on platforms
    // where it is allowed), then show the strongest and weaker alternatives.
    remaining.sort((a, b) => {
      if (a.move === best.move) return -1;
      if (b.move === best.move) return 1;
      return b.humanLoss - a.humanLoss;
    });
    return [
      { ...chosen, humanChoice: true },
      ...remaining.slice(0, displayCount - 1).map(c => ({ ...c, humanChoice: false })),
    ];
  }

  function aggressiveFilter(candidates, fen) {
    const board = fen ? window.CoachChess.fenToBoard(fen) : null;
    const side = fen ? fen.split(' ')[1] : 'w';
    const scored = candidates.slice(0, 6).map(c => {
      let score = -c.rank * 100;
      const toFile = 'abcdefgh'.indexOf(c.move[2]);
      const toRank = parseInt(c.move[3], 10);
      const fromRank = parseInt(c.move[1], 10);
      if (board) {
        const target = board[toRank - 1] && board[toRank - 1][toFile];
        if (target && window.CoachChess.pieceColor(target) !== side) score += 40;
        const mover = board[fromRank - 1] && board[fromRank - 1]['abcdefgh'.indexOf(c.move[0])];
        if (mover && window.CoachChess.pieceType(mover) === 'p') {
          if (side === 'w' && toRank >= 5) score += 25;
          if (side === 'b' && toRank <= 4) score += 25;
        }
      }
      if (c.brilliant) score += 500;
      return { ...c, _score: score };
    });
    scored.sort((a, b) => b._score - a._score);
    return scored;
  }
  function buildAnalysisOpts(settings) {
    let depth = settings.depth > 0 ? settings.depth : eloToDepth(settings.elo);
    let multiPv = settings.personality === 'brilliant'
      ? 5
      : Math.max(1, settings.arrowCount);
    if (settings.personality === 'human') {
      // Lichess human mode needs a wider candidate pool so lower-quality
      // alternatives can be drawn even with AutoMove disabled. Keep the
      // Chess.com search settings unchanged.
      const isLichess = location.hostname.replace(/^www\./, '') === 'lichess.org';
      multiPv = isLichess ? 8 : 5;
      const jitter = Math.floor(Math.random() * 5) - 1;
      depth = Math.max(4, Math.min(9, 6 + jitter));
    }
    if (settings.personality === 'endgame') depth = Math.min(22, depth + 2);
    if (settings.personality === 'best') depth = Math.max(12, depth);
    if (settings.personality === 'brilliant') depth = Math.max(10, depth);
    return { opts: { multiPv, depth }, skill: eloToSkill(settings.elo) };
  }
  function select(candidates, settings, fen) {
    if (!candidates || !candidates.length) return [];
    window.CoachBrilliant.markBrilliant(candidates, fen, candidates[0].evalPawns);
    const p = settings.personality;
    let out;
    if (p === 'aggressive') {
      out = aggressiveFilter(candidates, fen);
    } else if (p === 'positional') {
      out = candidates.slice(0, 5);
    } else if (p === 'endgame') {
      out = candidates.slice(0, 3);
    } else if (p === 'human') {
      const isLichess = location.hostname.replace(/^www\./, '') === 'lichess.org';
      if (isLichess) {
        out = humanFilterLichess(candidates, fen, settings);
      } else if (settings.autoMove) {
        out = humanFilter(candidates, fen, settings);
      } else {
        out = [candidates[0]];
      }
    } else if (p === 'brilliant') {
      out = window.CoachBrilliant.brilliantFocusFilter(candidates);
    } else {
      out = candidates;
    }
    const isLichessHuman = p === 'human' && location.hostname.replace(/^www\./, '') === 'lichess.org';
    const limit = isLichessHuman ? Math.max(2, settings.arrowCount) : Math.max(1, settings.arrowCount);
    return out.slice(0, limit);
  }
  window.CoachPersonality = {
    select,
    buildAnalysisOpts,
    _humanRates: humanRates,
    _isSpeculativeSacrifice: isSpeculativeSacrifice,
  };
})();
