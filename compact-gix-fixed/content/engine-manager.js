// content/engine-manager.js — content-script bridge to engine-host.html.
// - parseInfoLine parses fields separately (SF19 seldepth-safe)
// - MAX_MULTIPV = 5, reads opts.multiPv (lowercase v)
// - ANALYZE_TIMEOUT_MS = 12000, recover on first timeout
// - Panic/Urgent depth caps: PANIC_DEPTH=5, URGENT_DEPTH=6

(function () {
  console.log('[Compact Gix] engine-manager.js: start');

  window.CoachEngines = {
    _active: null,
    _proxy: null,
    _error: 'not yet initialized',
    get active() { return this._active; },
    async loadActive() {
      throw new Error('[Compact Gix] CoachEngines is a stub. reason: ' + this._error);
    },
    sendCommand() { throw new Error('[Compact Gix] CoachEngines is a stub'); },
    onLine() { return () => {}; },
    reset() {},
    recover() {},
  };

  const ANALYZE_TIMEOUT_MS = 12000;
  const MAX_DEPTH = 12;
  const MAX_MULTIPV = 8;
  const PANIC_DEPTH = 5;    // clock < 10s
  const URGENT_DEPTH = 6;   // clock < 20s
  const SAFE_HASH_MB = 16;
  const SAFE_THREADS = 1;
  const HEALTH_INTERVAL_MS = 20000;
  const HEALTH_PING_TIMEOUT_MS = 5000;
  const HEALTH_MAX_FAILURES = 3;

  function isChess960Mode() {
    try {
      if (window.CoachState?.settings?.variant === 'chess960') return true;
    } catch (e) {}
    return /960|fischer[-_]?random|chess960/i.test(location.pathname);
  }

  function getMyClockSeconds() {
    try { return window.CoachAutoMove?._getMyClockSeconds?.() ?? null; }
    catch (e) { return null; }
  }

  class ProxyEngine {
    constructor() {
      this.iframe = null;
      this.iframeReady = false;
      this.engineReady = false;
      this.currentEngine = null;

      this.hostReadyResolvers = [];
      this.readyResolvers = [];
      this.errorRejecters = [];
      this.lineListeners = [];

      this.iframeLoadTimeout = 10000;
      this.uciTimeout = 35000;

      this._loadingEngine = null;
      this._loadingPromise = null;
      this._currentVariantSet = null;

      this._analyzeInFlight = false;
      this._consecutiveTimeouts = 0;
      this._consecutiveHealthFailures = 0;
      this._lastSuccessTime = 0;

      this._onMessage = this._onMessage.bind(this);
      window.addEventListener('message', this._onMessage);

      this._healthTimer = setInterval(() => this._healthTick(), HEALTH_INTERVAL_MS);
    }

    _onMessage(event) {
      if (!this.iframe || event.source !== this.iframe.contentWindow) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;

      switch (msg.type) {
        case 'ENGINE_HOST_READY':
          this.iframeReady = true;
          this.hostReadyResolvers.splice(0).forEach((r) => r());
          break;
        case 'ENGINE_READY':
          this.engineReady = true;
          this.readyResolvers.splice(0).forEach((r) => r(msg.engine));
          break;
        case 'ENGINE_READYOK':
          break;
        case 'ENGINE_LINE':
        case 'ENGINE_BESTMOVE':
          this.lineListeners.forEach((fn) => fn(msg.line, msg.engine));
          break;
        case 'ENGINE_ERROR':
          console.warn('[Compact Gix] ENGINE_ERROR from host:', msg.reason);
          this.engineReady = false;
          this.currentEngine = null;
          this.errorRejecters.splice(0).forEach((r) => r(new Error(msg.reason)));
          break;
      }
    }

    async _healthTick() {
      if (!this.engineReady) return;
      if (this._analyzeInFlight) return;
      if (!this.iframe || !this.iframe.isConnected) {
        console.warn('[Compact Gix] health: iframe gone → recover');
        this.recover();
        return;
      }
      const ok = await this._pingEngine();
      if (ok) {
        this._consecutiveHealthFailures = 0;
      } else {
        this._consecutiveHealthFailures++;
        console.warn('[Compact Gix] health: ping failed (' + this._consecutiveHealthFailures + '/' + HEALTH_MAX_FAILURES + ')');
        if (this._consecutiveHealthFailures >= HEALTH_MAX_FAILURES) {
          console.warn('[Compact Gix] health: recovering engine');
          this.recover();
        }
      }
    }

    _pingEngine() {
      return new Promise((resolve) => {
        let done = false;
        const finish = (ok) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          try { off(); } catch (e) {}
          resolve(ok);
        };
        const timer = setTimeout(() => finish(false), HEALTH_PING_TIMEOUT_MS);
        const off = this.onLine((line) => {
          if (line === 'readyok') finish(true);
        });
        try { this.sendCommand('isready'); }
        catch (e) { finish(false); }
      });
    }

    recover() {
      console.log('[Compact Gix] recover: tearing down worker');
      try {
        if (this.iframe && this.iframeReady) {
          this.iframe.contentWindow.postMessage({ type: 'STOP_ENGINE' }, '*');
        }
      } catch (e) {}
      this.engineReady = false;
      this.currentEngine = null;
      this._currentVariantSet = null;
      this._consecutiveTimeouts = 0;
      this._consecutiveHealthFailures = 0;
    }

    _waitForHostReady(timeoutMs = this.iframeLoadTimeout) {
      return new Promise((resolve, reject) => {
        if (this.iframeReady) { resolve(); return; }
        const timer = setTimeout(
          () => reject(new Error('Timeout waiting for engine-host iframe')),
          timeoutMs
        );
        this.hostReadyResolvers.push(() => { clearTimeout(timer); resolve(); });
      });
    }

    async _ensureIframe() {
      const valid = this.iframe && this.iframe.isConnected && this.iframeReady;
      if (valid) return;
      if (this.iframe && !this.iframe.isConnected) {
        console.warn('[Compact Gix] iframe detached, rebuilding');
        this._teardownIframe();
      } else if (this.iframe) {
        try { await this._waitForHostReady(); return; }
        catch (e) { this._teardownIframe(); }
      }
      const iframe = document.createElement('iframe');
      iframe.src = chrome.runtime.getURL('engine-host.html');
      iframe.style.display = 'none';
      iframe.setAttribute('aria-hidden', 'true');
      document.documentElement.appendChild(iframe);
      this.iframe = iframe;
      await this._waitForHostReady();
    }

    _teardownIframe() {
      if (this.iframe) {
        try { this.iframe.remove(); } catch (e) {}
        this.iframe = null;
      }
      this.iframeReady = false;
      this.engineReady = false;
      this.currentEngine = null;
    }

    async loadEngine(engineName) {
      if (this.currentEngine === engineName && this.engineReady) return engineName;
      if (this._loadingEngine === engineName && this._loadingPromise) return this._loadingPromise;

      this._loadingEngine = engineName;
      this._loadingPromise = (async () => {
        try {
          await this._ensureIframe();
          this.engineReady = false;
          this.currentEngine = engineName;
          const readyPromise = new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('Timeout /uciok/')), this.uciTimeout);
            this.readyResolvers.push((n) => { clearTimeout(timer); resolve(n); });
            this.errorRejecters.push((e) => { clearTimeout(timer); reject(e); });
          });
          this.iframe.contentWindow.postMessage({ type: 'LOAD_ENGINE', engine: engineName }, '*');
          return await readyPromise;
        } finally {
          this._loadingEngine = null;
          this._loadingPromise = null;
        }
      })();
      return this._loadingPromise;
    }

    sendCommand(cmd) {
      if (!this.iframe || !this.iframe.isConnected) {
        if (this.iframe) {
          console.warn('[Compact Gix] iframe detached during sendCommand');
          this._teardownIframe();
        }
        throw new Error('engine-host iframe is not ready');
      }
      if (!this.iframeReady) throw new Error('engine-host iframe is not ready');
      this.iframe.contentWindow.postMessage({ type: 'UCI_COMMAND', command: cmd }, '*');
    }

    onLine(listener) {
      this.lineListeners.push(listener);
      return () => {
        const i = this.lineListeners.indexOf(listener);
        if (i !== -1) this.lineListeners.splice(i, 1);
      };
    }

    destroy() {
      if (this._healthTimer) {
        clearInterval(this._healthTimer);
        this._healthTimer = null;
      }
      this._teardownIframe();
    }
  }

  window.ProxyEngine = ProxyEngine;

  try {
    function parseInfoLine(line) {
      if (!line.startsWith('info ')) return null;
      const depthM = line.match(/\bdepth (\d+)/);
      if (!depthM) return null;
      const multipvM = line.match(/\bmultipv (\d+)/);
      const scoreM = line.match(/\bscore (cp|mate) (-?\d+)/);
      if (!scoreM) return null;
      const pvM = line.match(/\bpv (.+)$/);
      if (!pvM) return null;
      const pvMoves = pvM[1].trim().split(/\s+/).filter(Boolean);
      if (!pvMoves.length) return null;
      return {
        depth: Number(depthM[1]),
        multipv: multipvM ? Number(multipvM[1]) : 1,
        scoreType: scoreM[1],
        score: Number(scoreM[2]),
        move: pvMoves[0],
        pv: pvMoves,
      };
    }

    function dedupeAnalysis(lines, fen) {
      const side = (fen.split(' ')[1] || 'w');
      const byMultiPV = new Map();
      for (const raw of lines) {
        const parsed = parseInfoLine(raw);
        if (!parsed) continue;
        if (parsed.evalPawns === undefined && window.CoachChess?.evalToPawns) {
          parsed.evalPawns = window.CoachChess.evalToPawns(parsed.score, side);
        }
        const existing = byMultiPV.get(parsed.multipv);
        if (!existing || parsed.depth > existing.depth) {
          byMultiPV.set(parsed.multipv, parsed);
        }
      }
      return Array.from(byMultiPV.values()).sort((a, b) => a.multipv - b.multipv);
    }

    class EngineFacade {
      constructor(proxy) { this._proxy = proxy; }

      async setOptions(opts) {
        const want960 = isChess960Mode();
        const variantKey = want960 ? 'chess960' : 'standard';
        if (this._proxy._currentVariantSet !== variantKey) {
          try {
            this._proxy.sendCommand(`setoption name UCI_Chess960 value ${want960 ? 'true' : 'false'}`);
            if (want960) console.log('[Compact Gix] UCI_Chess960 enabled');
            this._proxy._currentVariantSet = variantKey;
          } catch (e) {}
        }
        try { this._proxy.sendCommand(`setoption name Threads value ${SAFE_THREADS}`); } catch (e) {}
        try { this._proxy.sendCommand(`setoption name Hash value ${SAFE_HASH_MB}`); } catch (e) {}
        if (opts && opts.MultiPV !== undefined) {
          try { this._proxy.sendCommand(`setoption name MultiPV value ${opts.MultiPV}`); } catch (e) {}
        }
        // Honor the Stockfish strength options supplied by the Lichess human
        // profile. Previously these options were silently ignored.
        if (opts && opts.UCI_LimitStrength !== undefined) {
          const value = String(opts.UCI_LimitStrength).toLowerCase() === 'true' ? 'true' : 'false';
          try { this._proxy.sendCommand(`setoption name UCI_LimitStrength value ${value}`); } catch (e) {}
        }
        if (opts && opts.UCI_Elo !== undefined) {
          const elo = Math.max(1320, Math.min(2850, Number(opts.UCI_Elo) || 1320));
          try { this._proxy.sendCommand(`setoption name UCI_Elo value ${elo}`); } catch (e) {}
        }
      }

      stop() {
        try { this._proxy.sendCommand('stop'); } catch (e) {}
      }

      async analyze(fen, opts = {}) {
        if (!this._proxy.engineReady) {
          try { await this._proxy.loadEngine(this._proxy.currentEngine || 'stockfish'); }
          catch (e) {
            console.warn('[Compact Gix] analyze pre-load failed:', e && e.message);
            return [];
          }
        }
        if (this._proxy._currentVariantSet === null) {
          try { await this.setOptions({}); } catch (e) {}
        }

        this._proxy._analyzeInFlight = true;

        return new Promise((resolve) => {
          const lines = [];

          let depth = Math.min(opts.depth ?? MAX_DEPTH, MAX_DEPTH);
          let multiPV = Math.min(opts.multiPv ?? MAX_MULTIPV, MAX_MULTIPV);

          // ---- PANIC/URGENT depth caps ---------------------------------
          // PANIC (clock < 10s):  depth 5, multiPV 1  → ~150-300ms
          // URGENT (clock < 20s): depth 6, multiPV 2  → ~300-600ms
          const clockSec = getMyClockSeconds();
          if (clockSec != null) {
            if (clockSec < 10) {
              depth = Math.min(depth, PANIC_DEPTH);
              multiPV = 1;
              console.log('[Compact Gix] analyze: PANIC — depth', depth, 'multiPV', multiPV, '(clock', clockSec.toFixed(1) + 's)');
            } else if (clockSec < 20) {
              depth = Math.min(depth, URGENT_DEPTH);
              multiPV = Math.min(multiPV, 2);
              console.log('[Compact Gix] analyze: URGENT — depth', depth, 'multiPV', multiPV, '(clock', clockSec.toFixed(1) + 's)');
            }
          }

          console.log(
            '[Compact Gix] analyze: multiPV =', multiPV,
            '| depth =', depth,
            '| personality =', window.CoachState?.settings?.personality,
            '| arrowCount =', window.CoachState?.settings?.arrowCount
          );

          let settled = false;
          let off = () => {};
          let goSent = false;

          const watchdog = setTimeout(() => {
            if (settled) return;
            settled = true;
            try { off(); } catch (e) {}
            this._proxy._analyzeInFlight = false;
            console.warn('[Compact Gix] analyze timed out — marking engine dead');
            this._proxy.engineReady = false;
            this._proxy.currentEngine = null;
            this._proxy._consecutiveTimeouts++;
            if (this._proxy._consecutiveTimeouts >= 1) {
              console.warn('[Compact Gix] timeout — recovering immediately');
              this._proxy.recover();
            }
            resolve([]);
          }, ANALYZE_TIMEOUT_MS);

          const settle = (result) => {
            if (settled) return;
            settled = true;
            clearTimeout(watchdog);
            try { off(); } catch (e) {}
            this._proxy._analyzeInFlight = false;
            if (result && result.length > 0) {
              this._proxy._consecutiveTimeouts = 0;
              this._proxy._lastSuccessTime = Date.now();
            }
            resolve(result);
          };

          off = this._proxy.onLine((line) => {
            if (settled) return;
            if (!line) return;

            if (line === 'readyok' && !goSent) {
              goSent = true;
              try {
                this._proxy.sendCommand(`position fen ${fen}`);
                this._proxy.sendCommand(`go depth ${depth}`);
              } catch (e) {
                console.warn('[Compact Gix] go send threw:', e && e.message);
                this._proxy.engineReady = false;
                this._proxy.currentEngine = null;
                settle([]);
              }
              return;
            }

            if (line.startsWith('info') && line.includes(' pv ')) {
              lines.push(line);
            }
            if (line.startsWith('bestmove')) {
              const result = dedupeAnalysis(lines, fen);
              console.log(
                '[Compact Gix] analyze result:', result.length, 'candidates:',
                result.map(c => `${c.move}(mv${c.multipv} d${c.depth})`).join(', ')
              );
              settle(result);
            }
          });

          try {
            this._proxy.sendCommand('stop');
            this._proxy.sendCommand(`setoption name MultiPV value ${multiPV}`);
            this._proxy.sendCommand('isready');
          } catch (e) {
            console.warn('[Compact Gix] analyze init send threw:', e && e.message);
            this._proxy.engineReady = false;
            this._proxy.currentEngine = null;
            settle([]);
          }
        });
      }
    }

    const proxy = new ProxyEngine();
    const real = window.CoachEngines;
    real._proxy = proxy;
    real._error = null;

    real.loadActive = async function (name) {
      await proxy.loadEngine(name);
      this._active = new EngineFacade(proxy);
      return this._active;
    };
    real.sendCommand = function (cmd) { proxy.sendCommand(cmd); };
    real.onLine = function (fn) { return proxy.onLine(fn); };
    real.reset = async function () {
      console.log('[Compact Gix] engine reset requested');
      proxy.recover();
      real._active = null;
    };
    real.recover = function () { proxy.recover(); };

    window.EngineManager = {
      loadActive() {
        const s = window.CoachState || {};
        return window.CoachEngines.loadActive(s.settings?.engine || 'stockfish');
      },
      sendCommand(c) { return window.CoachEngines.sendCommand(c); },
      onLine(f) { return window.CoachEngines.onLine(f); },
      reset() { return window.CoachEngines.reset(); },
      recover() { return window.CoachEngines.recover(); },
    };

    console.log('[Compact Gix] engine-manager.js: CoachEngines is live');
  } catch (err) {
    console.error('[Compact Gix] engine-manager.js: init failed:', err);
    window.CoachEngines._error = err && err.message ? err.message : String(err);
  }
})();