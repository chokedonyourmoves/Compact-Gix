chrome.runtime.onInstalled.addListener(() => {
  console.log('[Compact Gix] installed');
});

// When settings change in storage (from popup or widget), broadcast to all
// chess.com / lichess tabs so open widgets stay in sync.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.coachSettings) return;
  const newSettings = changes.coachSettings.newValue;
  chrome.tabs.query({}, (tabs) => {
    for (const t of tabs) {
      if (!t.url) continue;
      if (!/chess\.com|lichess\.org/.test(t.url)) continue;
      chrome.tabs.sendMessage(t.id, {
        type: 'coach-settings',
        settings: newSettings,
      }).catch(() => {});
    }
  });
});