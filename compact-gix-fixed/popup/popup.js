// popup/popup.js
chrome.storage.local.get(['coachSettings'], (res) => {
  const s = res.coachSettings || {};
  document.getElementById('engine').value = s.engine || 'stockfish';
  document.getElementById('personality').value = s.personality || 'best';
  document.getElementById('elo').value = s.elo || 1800;
  document.getElementById('elo-val').textContent = s.elo || 1800;
  document.getElementById('arrows').value = s.arrowCount || 3;
});

function persist() {
  chrome.storage.local.get(['coachSettings'], (res) => {
    const s = res.coachSettings || {};
    s.engine = document.getElementById('engine').value;
    s.personality = document.getElementById('personality').value;
    s.elo = parseInt(document.getElementById('elo').value, 10);
    s.arrowCount = parseInt(document.getElementById('arrows').value, 10) || 3;
    chrome.storage.local.set({ coachSettings: s });
  });
}

document.getElementById('engine').onchange = persist;
document.getElementById('personality').onchange = persist;
document.getElementById('elo').oninput = () => {
  document.getElementById('elo-val').textContent = document.getElementById('elo').value;
  persist();
};
document.getElementById('arrows').oninput = persist;