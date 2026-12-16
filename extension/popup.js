const dictStatusEl = document.getElementById('dictStatus');
const cacheCountEl = document.getElementById('cacheCount');
const targetTierEl = document.getElementById('targetTier');
const autoScanCardsEl = document.getElementById('autoScanCards');
const showTierBreakdownEl = document.getElementById('showTierBreakdown');
const refreshDictBtn = document.getElementById('refreshDictBtn');
const clearCacheBtn = document.getElementById('clearCacheBtn');
const feedbackEl = document.getElementById('feedback');

function sendMessage(msg) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!response || !response.ok) {
        reject(new Error((response && response.error) || 'Request failed'));
        return;
      }
      resolve(response);
    });
  });
}

async function notifyActiveJitenTabs(settings) {
  const tabs = await chrome.tabs.query({ url: 'https://jiten.moe/*' });
  for (const tab of tabs) {
    if (tab.id) {
      chrome.tabs.sendMessage(tab.id, { type: 'SETTINGS_UPDATED', settings }).catch(() => {});
    }
  }
}

async function loadStatus() {
  try {
    const res = await sendMessage({ type: 'GET_STATUS' });
    dictStatusEl.textContent = `${res.dict.title} v${res.dict.revision} (${res.dict.entryCount.toLocaleString()} entries)`;
    cacheCountEl.textContent = String(res.cachedDecks || 0);
    targetTierEl.value = res.settings.targetTier;
    autoScanCardsEl.checked = Boolean(res.settings.autoScanCards);
    showTierBreakdownEl.checked = Boolean(res.settings.showTierBreakdown);
  } catch (err) {
    dictStatusEl.textContent = 'Error loading';
    feedbackEl.textContent = err.message;
  }
}

async function persistSettings() {
  const next = {
    targetTier: targetTierEl.value,
    autoScanCards: autoScanCardsEl.checked,
    showTierBreakdown: showTierBreakdownEl.checked,
  };
  const res = await sendMessage({ type: 'UPDATE_SETTINGS', settings: next });
  await notifyActiveJitenTabs(res.settings);
  feedbackEl.textContent = `Updated target rank to ${res.settings.targetTier}.`;
}

targetTierEl.addEventListener('change', persistSettings);
autoScanCardsEl.addEventListener('change', persistSettings);
showTierBreakdownEl.addEventListener('change', persistSettings);

refreshDictBtn.addEventListener('click', async () => {
  refreshDictBtn.disabled = true;
  feedbackEl.textContent = 'Downloading dictionary...';
  try {
    const res = await sendMessage({ type: 'REFRESH_DICT' });
    feedbackEl.textContent = `Reloaded ${res.entryCount.toLocaleString()} entries.`;
    await loadStatus();
  } catch (err) {
    feedbackEl.textContent = err.message;
  } finally {
    refreshDictBtn.disabled = false;
  }
});

clearCacheBtn.addEventListener('click', async () => {
  clearCacheBtn.disabled = true;
  try {
    await sendMessage({ type: 'CLEAR_DECK_CACHE' });
    cacheCountEl.textContent = '0';
    feedbackEl.textContent = 'Cleared cached deck coverages.';
  } catch (err) {
    feedbackEl.textContent = err.message;
  } finally {
    clearCacheBtn.disabled = false;
  }
});

loadStatus();
