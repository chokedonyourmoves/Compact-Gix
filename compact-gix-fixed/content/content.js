// content/content.js — Main loop and orchestration.
(function () {
  const S = window.CoachState;

  let lastAnalyzedFen = null;
  let lastAttemptedFen = null;
  let lastAttemptTime = 0;
  let currentFen = null;
  let analysisGen = 0;
  let activeAnalysis = null;
  let lastBoardEl = null;
  let lastUrl = location.href;
  let booted = false;
  let engineRetryTimer = null;
  let engineRetryAttempts = 0;

  let lastFlipState = null;
  let lastPlayerColor = null;

  let pendingFen = null;
  let pendingFenCount = 0;

  // Track which FEN we've already logged a skip for, so we don't spam
  let _lastSkipLoggedFen = null;

  const _logged = {};
  function logOnce(key, ...args) {
    if (_logged[key]) return;
    _logged[key] = true;
    console.log(...args);
  }
  function logWarnOnce(key, ...args) {
    if (_logged[key]) return;
    _logged[key] = true;
    console.warn(...args);
  }
  function resetLog(key) { _logged[key] = false; }

  function getBoardEl() {
    try { return window.CoachBoard?.getBoardEl?.() ?? null; }
    catch (e) { return null; }
  }
  function getFen() {
    try { return window.CoachBoard?.getFen?.() ?? null; }
    catch (e) { return null; }
  }
  function getPlayerColor() {
    try { return window.CoachBoard?.getPlayerColor?.() ?? 'w'; }
    catch (e) { return 'w'; }
  }
  function getIsFlipped() {
    try { return window.CoachBoard?.isFlipped?.() ?? false; }
    catch (e) { return false; }
  }
  function getMyClockSeconds() {
    try { return window.CoachAutoMove?._getMyClockSeconds?.() ?? null; }
    catch (e) { return null; }
  }
  function isBoardReady() {
    try {
      if (typeof window.CoachBoard?.isReady === 'function') {
        return !!window.CoachBoard.isReady();
      }
      const el = getBoardEl();
      if (!el) return false;
      return el.querySelectorAll('.piece, piece').length >= 4;
    } catch (e) { return false; }
  }
  function clearOverlay() {
    try { window.CoachDrawing?.clearOverlay?.(); } catch (e) {}
  }
  function resetCastling() {
    try { window.CoachBoard?.resetCastling?.(); } catch (e) {}
  }
  function setLoading(v) {
    try { window.CoachWidget?.setLoading?.(v); } catch (e) {}
  }
  function updateStatus(...args) {
    try { window.CoachWidget?.updateStatus?.(...args); } catch (e) {}
  }
  function setStatusNote(message) {
    try { window.CoachWidget?.setNote?.(message); } catch (e) {}
  }

  function canAnalyzeCurrentPage() {
    if (S?.site !== 'lichess') return true;
    try { return window.CoachBoard?.canAnalyze?.() === true; }
    catch (e) { return false; }
  }

  function isLichessAnalysisContext() {
    return S?.site === 'lichess' && canAnalyzeCurrentPage();
  }

  function stopActiveAnalysis() {
    if (!activeAnalysis || activeAnalysis.stopping) return;
    activeAnalysis.stopping = true;
    analysisGen++;
    try { window.CoachEngines?.active?.stop?.(); } catch (e) {}
  }

  function launchAnalysis(fen, isPlayerTurn) {
    if (activeAnalysis) return;
    const token = { fen, stopping: false };
    activeAnalysis = token;
    Promise.resolve(runAnalysis(fen, isPlayerTurn))
      .catch((e) => console.warn('[Compact Gix] asynchronous analysis failed:', e))
      .finally(() => {
        if (activeAnalysis === token) activeAnalysis = null;
      });
  }

  async function init() {
    if (booted) return;
    if (!S) {
      console.error('[Compact Gix] CoachState missing — aborting init');
      return;
    }
    booted = true;

    await S.settingsLoaded;
    S.log('loaded on', location.hostname);

    try { window.CoachWidget?.init?.(); }
    catch (e) { console.warn('[Compact Gix] widget init failed', e); }

    installStorageListener();
    installNavWatcher();

    setLoading(true);
    await ensureEngine();
    setLoading(false);

    loop();
  }

  async function ensureEngine() {
    if (!S?.settings) return;
    if (!window.CoachEngines) {
      if (engineRetryAttempts >= 20) {
        console.error('[Compact Gix] CoachEngines never appeared — giving up');
        return;
      }
      if (engineRetryTimer) return;
      engineRetryAttempts++;
      console.warn('[Compact Gix] CoachEngines not ready, retry', engineRetryAttempts);
      engineRetryTimer = setTimeout(() => {
        engineRetryTimer = null;
        ensureEngine();
      }, 500);
      return;
    }
    engineRetryAttempts = 0;

    const MAX_LOAD_ATTEMPTS = 5;
    for (let attempt = 1; attempt <= MAX_LOAD_ATTEMPTS; attempt++) {
      try {
        S.log('loading engine:', S.settings.engine, '(attempt ' + attempt + '/' + MAX_LOAD_ATTEMPTS + ')');
        await window.CoachEngines.loadActive(S.settings.engine);
        S.workerReady = true;
        S.log('engine ready');
        return;
      } catch (e) {
        const msg = (e && e.message) || String(e);
        console.warn('[Compact Gix] loadActive attempt', attempt, 'failed:', msg);
        if (attempt < MAX_LOAD_ATTEMPTS) {
          await new Promise((r) => setTimeout(r, 1000));
          continue;
        }
        console.error('[Compact Gix] engine load failed after', MAX_LOAD_ATTEMPTS, 'attempts:', e);
        if (S.settings.engine !== 'stockfish') {
          try {
            S.settings.engine = 'stockfish';
            await window.CoachEngines.loadActive('stockfish');
            S.workerReady = true;
            S.log('fall back to stockfish');
          } catch (e2) {
            console.error('[Compact Gix] stockfish fallback failed', e2);
          }
        }
      }
    }
  }

  if (S) {
    S.reloadEngine = async function () {
      S.workerReady = false;
      setLoading(true);
      await ensureEngine();
      setLoading(false);
      S.forceReanalyze?.();
    };
    S.forceReanalyze = function () {
      stopActiveAnalysis();
      lastAnalyzedFen = null;
      lastAttemptedFen = null;
      lastAttemptTime = 0;
      pendingFen = null;
      pendingFenCount = 0;
      _lastSkipLoggedFen = null;
      analysisGen++;
    };
  }

  function installStorageListener() {
    try {
      chrome.runtime.onMessage.addListener((msg) => {
        if (msg && msg.type === 'coach-settings' && msg.settings) {
          Object.assign(S.settings, msg.settings);
          if (S.widget) {
            try { window.CoachWidget?.rebuild?.(S.widget.shadow); } catch (e) {}
          }
          S.forceReanalyze?.();
        }
      });
    } catch (e) {}
  }

  function installNavWatcher() {
    setInterval(() => {
      const boardEl = getBoardEl();
      const urlChanged = location.href !== lastUrl;
      const boardReplaced = boardEl && lastBoardEl && boardEl !== lastBoardEl;
      if (urlChanged || boardReplaced) {
        if (urlChanged) S?.log?.('URL changed, resetting');
        if (boardReplaced) S?.log?.('board element replaced, resetting');
        lastUrl = location.href;
        lastBoardEl = boardEl;
        clearOverlay();
        resetCastling();
        lastFlipState = null;
        lastPlayerColor = null;
        pendingFen = null;
        pendingFenCount = 0;
        _lastSkipLoggedFen = null;
        S?.forceReanalyze?.();
      }
      if (!lastBoardEl && boardEl) lastBoardEl = boardEl;
    }, 500);
  }

  async function loop() {
    while (true) {
      try { await tick(); } catch (e) {}
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  function checkOrientationChanged() {
    if (!isBoardReady()) return false;
    const flip = getIsFlipped();
    const player = getPlayerColor();
    let changed = false;
    if (lastFlipState !== null && flip !== lastFlipState) {
      console.log('[Compact Gix] orientation changed', lastFlipState, '→', flip, '— invalidating cache');
      changed = true;
    }
    if (lastPlayerColor !== null && player !== lastPlayerColor) {
      console.log('[Compact Gix] playerColor changed', lastPlayerColor, '→', player, '— invalidating cache');
      changed = true;
    }
    lastFlipState = flip;
    lastPlayerColor = player;
    if (changed) {
      lastAnalyzedFen = null;
      lastAttemptedFen = null;
      pendingFen = null;
      pendingFenCount = 0;
      _lastSkipLoggedFen = null;
      analysisGen++;
    }
    return changed;
  }

  async function tick() {
    if (!isBoardReady()) {
      logWarnOnce('tick:boardNotReady', '[Compact Gix] board not laid out yet — waiting');
      return;
    }
    resetLog('tick:boardNotReady');

    if (!canAnalyzeCurrentPage()) {
      logOnce('tick:lichessLiveBlocked', '[Compact Gix] Lichess engine hints are disabled on active game pages. Open Analysis or Study after the game.');
      stopActiveAnalysis();
      clearOverlay();
      updateStatus(null, S?.settings?.engine, null);
      setStatusNote('Engine hints are paused on active Lichess games. Open Analysis or Study after the game.');
      return;
    }
    resetLog('tick:lichessLiveBlocked');
    if (S?.site === 'lichess') setStatusNote('');

    checkOrientationChanged();

    const fen = getFen();
    if (!fen) {
      logWarnOnce('tick:noFen', '[Compact Gix] tick skipped — getFen() returned null. adapter =', window.CoachBoard?.adapterName);
      return;
    }
    resetLog('tick:noFen');

    const clockSec = getMyClockSeconds();
    const isPanic = clockSec != null && clockSec < 20;

    if (isPanic) {
      pendingFen = fen;
      pendingFenCount = 2;
    } else {
      if (fen === pendingFen) {
        pendingFenCount++;
      } else {
        pendingFen = fen;
        pendingFenCount = 1;
        return;
      }
      if (pendingFenCount < 2) return;
    }

    currentFen = fen;

    // Keep polling while Stockfish searches. If Lichess has moved to a new
    // stable position, stop the old search before starting the next one.
    if (S?.site === 'lichess') {
      if (activeAnalysis && activeAnalysis.fen !== fen) {
        stopActiveAnalysis();
        return;
      }
      if (activeAnalysis) return;
    }

    if (fen === lastAnalyzedFen) return;
    if (fen === lastAttemptedFen && Date.now() - lastAttemptTime < 2000) return;

    const playerColor = getPlayerColor();
    const sideToMove = fen.split(' ')[1] || 'w';
    const isPlayerTurn = sideToMove === playerColor;
    const wantOpponentAnalysis = isLichessAnalysisContext() || S?.settings?.analyzeOpponent || S?.settings?.premove;

    // ---- Log every turn-skip decision ONCE per FEN --------------------
    if (!isPlayerTurn && !wantOpponentAnalysis) {
      if (_lastSkipLoggedFen !== fen) {
        _lastSkipLoggedFen = fen;
        console.log(
          '[Compact Gix] SKIP (opponent turn):',
          'side=' + sideToMove,
          'player=' + playerColor,
          'analyzeOpp=' + !!S?.settings?.analyzeOpponent,
          'premove=' + !!S?.settings?.premove,
          'clock=' + (clockSec != null ? clockSec.toFixed(1) + 's' : 'null')
        );
      }
      if (S?.lastResult && S.lastResult.fen !== fen) {
        clearOverlay();
        updateStatus(null, S?.settings?.engine, null);
        S.lastResult = null;
      }
      return;
    }
    _lastSkipLoggedFen = null;

    if (S?.site !== 'lichess' && isPlayerTurn && S?.settings?.premove) {
      try { window.CoachAutoMove?.tryExecutePremove?.(fen); } catch (e) {}
    }
    if (!S?.workerReady) {
      logWarnOnce('tick:notReady', '[Compact Gix] tick skipped — engine not ready (S.workerReady =', S?.workerReady, ')');
      return;
    }
    resetLog('tick:notReady');

    lastAttemptedFen = fen;
    lastAttemptTime = Date.now();

    if (S?.site === 'lichess') launchAnalysis(fen, isPlayerTurn);
    else await runAnalysis(fen, isPlayerTurn);
  }

  async function runAnalysis(fen, isPlayerTurn) {
    const engine = window.CoachEngines?.active;
    if (!engine) {
      logWarnOnce('analysis:noEngine', '[Compact Gix] runAnalysis skipped — no active engine');
      return;
    }
    resetLog('analysis:noEngine');

    const myGen = ++analysisGen;
    const settings = S.settings;

    let opts;
    try {
      ({ opts } = window.CoachPersonality.buildAnalysisOpts(settings));
    } catch (e) {
      console.warn('[Compact Gix] buildAnalysisOpts failed', e);
      return;
    }

    try {
      if (settings.engine === 'stockfish' && S?.site === 'lichess') {
        const strengthOpts = settings.personality === 'human'
          ? { UCI_LimitStrength: 'true', UCI_Elo: String(Math.min(2850, Math.max(1320, settings.elo))) }
          : { UCI_LimitStrength: 'false' };
        try { await engine.setOptions(strengthOpts); } catch (e) {}
      }

      if (myGen !== analysisGen || currentFen !== fen) return;
      const raw = await engine.analyze(fen, opts);
      if (myGen !== analysisGen) return;
      if (currentFen !== fen) return;
      if (S?.site === 'lichess' && getFen() !== fen) return;

      if (!raw || !raw.length) {
        logWarnOnce('analysis:empty', '[Compact Gix] analyze returned 0 lines — check parseInfoLine');
        lastAnalyzedFen = null;
        return;
      }
      resetLog('analysis:empty');

      const filtered = window.CoachPersonality.select(raw, settings, fen);
      if (!filtered || !filtered.length) {
        logWarnOnce('analysis:filtered', '[Compact Gix] personality.select returned 0 candidates');
      } else {
        resetLog('analysis:filtered');
      }

      const result = { candidates: filtered, fen };
      S.lastResult = result;

      if (!isPlayerTurn) {
        if (S?.site !== 'lichess') {
          try { window.CoachAutoMove?.cachePremove?.(result); } catch (e) {}
        }
        if (S.settings.analyzeOpponent || isLichessAnalysisContext()) render(result, opts.depth);
      } else {
        render(result, opts.depth);
      }
      lastAnalyzedFen = fen;
    } catch (e) {
      if (myGen === analysisGen) {
        console.warn('[Compact Gix] analysis failed', e);
        lastAnalyzedFen = null;
      }
    }
  }

  function render(result, depth) {
    if (!window.CoachDrawing || typeof window.CoachDrawing.render !== 'function') {
      logWarnOnce('render:missing', '[Compact Gix] CoachDrawing missing or has no render()');
      return;
    }
    resetLog('render:missing');

    try {
      window.CoachDrawing.render(result);
    } catch (e) {
      console.error('[Compact Gix] CoachDrawing.render threw:', e);
    }

    updateStatus(result, S?.settings?.engine, depth);

    if (S?.site !== 'lichess' && S?.settings?.autoMove && result && result.candidates && result.candidates[0]) {
      const playerColor = getPlayerColor();
      const sideToMove = result.fen.split(' ')[1];
      if (sideToMove === playerColor) {
        try { window.CoachAutoMove?.maybeAutoMove?.(result); } catch (e) {}
      }
    }
  }

  const wait = setInterval(() => {
    try {
      if (getBoardEl()) {
        clearInterval(wait);
        init();
      }
    } catch (e) {}
  }, 500);
  setTimeout(() => { init(); }, 4000);
})();