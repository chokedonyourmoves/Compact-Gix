// engine-host.js - runs inside the extension-origin iframe.

const DEFS = {
  stockfish: 'engines/stockfish/stockfish-19-lite-single.js',
};

const HANDSHAKE_INTERVAL_MS = 500;
const HANDSHAKE_MAX_ATTEMPTS = 60;

let worker = null;
let currentEngine = null;
let engineReady = false;
let handshakeTimer = null;
let handshakeAttempts = 0;

function postToParent(type, payload = {}) {
  window.parent.postMessage({ type, ...payload }, '*');
}

function log(msg, ...rest) {
  console.log('[Compact Gix host]', msg, ...rest);
}

function killWorker() {
  if (handshakeTimer) {
    clearInterval(handshakeTimer);
    handshakeTimer = null;
  }
  if (worker) {
    try { worker.terminate(); } catch (e) {}
    worker = null;
  }
  engineReady = false;
  handshakeAttempts = 0;
}

function startHandshake(engineName) {
  if (handshakeTimer) clearInterval(handshakeTimer);
  handshakeAttempts = 0;

  handshakeTimer = setInterval(() => {
    if (engineReady) {
      clearInterval(handshakeTimer);
      handshakeTimer = null;
      return;
    }
    if (handshakeAttempts >= HANDSHAKE_MAX_ATTEMPTS) {
      clearInterval(handshakeTimer);
      handshakeTimer = null;
      postToParent('ENGINE_ERROR', {
        engine: engineName,
        reason: 'uciok_timeout',
      });
      return;
    }
    if (worker) worker.postMessage('uci');
    handshakeAttempts++;
  }, HANDSHAKE_INTERVAL_MS);
}

async function fetchWorkerBlob(url) {
  const response = await fetch(url, { credentials: 'same-origin' });
  if (!response.ok) throw new Error(`Failed to fetch worker: ${response.status}`);
  const source = await response.text();
  const blob = new Blob([source], { type: 'text/javascript' });
  return URL.createObjectURL(blob);
}

async function loadEngine(engineName) {
  if (currentEngine === engineName && worker && engineReady) {
    log(`re-using live worker for ${engineName}`);
    postToParent('ENGINE_READY', { engine: engineName });
    return;
  }

  if (worker) log(`rebuilding worker for ${engineName}`);
  killWorker();
  currentEngine = engineName;

  const relative = DEFS[engineName];
  if (!relative) {
    postToParent('ENGINE_ERROR', { engine: engineName, reason: 'unknown_engine' });
    return;
  }

  const url = chrome.runtime.getURL(relative);
  const wasmRelative = relative.replace(/\.js$/i, '.wasm');
  const wasmUrl = chrome.runtime.getURL(wasmRelative);

  log(`creating worker from ${url}`);
  log(`wasm URL: ${wasmUrl}`);

  try {
    // Fetch JS as blob to bypass Lichess worker-src CSP.
    // Then append #<wasm-url> so the blob worker can find the .wasm file.
    // (Without the hash, stockfish.js derives wasm path from location.pathname
    // which for a blob URL is the UUID — fetch fails.)
    const blobUrl = await fetchWorkerBlob(url);
    worker = new Worker(blobUrl + '#' + encodeURIComponent(wasmUrl));
    URL.revokeObjectURL(blobUrl);
    log(`worker created for ${engineName}`);
  } catch (err) {
    log('worker creation threw', err);
    postToParent('ENGINE_ERROR', {
      engine: engineName,
      reason: err && err.message ? err.message : String(err),
    });
    return;
  }

  worker.onerror = (err) => {
    log('worker error', err && err.message);
    killWorker();
    currentEngine = null;
    postToParent('ENGINE_ERROR', {
      engine: engineName,
      reason: (err && err.message) || 'worker_error',
    });
  };

  worker.onmessage = (event) => {
    const line = event.data;
    if (typeof line !== 'string') return;

    postToParent('ENGINE_LINE', { engine: engineName, line });

    if (line === 'uciok') {
      if (engineReady) return;
      engineReady = true;
      if (handshakeTimer) {
        clearInterval(handshakeTimer);
        handshakeTimer = null;
      }
      log(`uciok received after ${handshakeAttempts * HANDSHAKE_INTERVAL_MS}ms`);
      worker.postMessage('isready');
      postToParent('ENGINE_READY', { engine: engineName });
      return;
    }

    if (line === 'readyok') {
      postToParent('ENGINE_READYOK', { engine: engineName });
      return;
    }

    if (line.startsWith('bestmove')) {
      postToParent('ENGINE_BESTMOVE', { engine: engineName, line });
    }
  };

  startHandshake(engineName);
}

window.addEventListener('message', (event) => {
  if (event.source !== window.parent) return;
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  switch (msg.type) {
    case 'PING':
      postToParent('ENGINE_HOST_READY');
      break;
    case 'LOAD_ENGINE':
      loadEngine(msg.engine);
      break;
    case 'UCI_COMMAND':
      if (worker && typeof msg.command === 'string') {
        worker.postMessage(msg.command);
      }
      break;
    case 'STOP_ENGINE':
      killWorker();
      currentEngine = null;
      break;
  }
});

postToParent('ENGINE_HOST_READY');