(function () {
  // tolerance = how many pawns worse than the engine's best a move can be
  // and still count as brilliant. Chess.com is more generous than strict
  // sacrifice detection — 0.75 matches their vibe better than 0.5.
  const TOLERANCE = 0.75;

  function markBrilliant(candidates, fen, bestEval) {
    if (!candidates || !candidates.length) return candidates;
    for (const c of candidates) {
      c.brilliant = window.CoachChess.isBrilliant(
        fen,
        c.move,
        (c.pv || []).slice(1, 5),
        bestEval,
        c.evalPawns,
        TOLERANCE
      );
    }
    return candidates;
  }

  function brilliantFocusFilter(candidates) {
    if (!candidates || !candidates.length) return [];
    const brilliants = candidates.filter(c => c.brilliant);
    if (brilliants.length > 0) return brilliants.slice(0, 3);
    return [{ ...candidates[0], brilliant: false, fallback: true }];
  }

  window.CoachBrilliant = { markBrilliant, brilliantFocusFilter };
})();