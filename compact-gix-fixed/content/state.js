// content/state.js — Shared runtime state.
(function () {
  window.CoachState = {
    site: location.hostname.includes('chess.com') ? 'chesscom' : 'lichess',
    enabled: true,
    settings: {
      engine: 'stockfish',
      personality: 'best',
      elo: 1800,
      arrowCount: 3,
      analyzeOpponent: false,
      autoMove: false,
      premove: false,
      fastRender: true,
      guideMode: true,
      depth: 0,
    },
    lastFen: null,
    lastResult: null,
    workerReady: false,
    widget: null,
    settingsReady: false,
  };

  window.CoachState.settingsLoaded = new Promise((resolve) => {
    try {
      chrome.storage.local.get(['coachSettings'], (res) => {
        if (res && res.coachSettings) {
          Object.assign(window.CoachState.settings, res.coachSettings);
        }
        window.CoachState.settingsReady = true;
        resolve();
      });
    } catch (e) {
      window.CoachState.settingsReady = true;
      resolve();
    }
  });

  window.CoachState.saveSettings = function () {
    try {
      chrome.storage.local.set({ coachSettings: window.CoachState.settings });
    } catch (e) {}
  };

  window.CoachState.log = function (...args) {
    console.log('%c[Compact Gix]', 'color:#81b64c', ...args);
  };
})();