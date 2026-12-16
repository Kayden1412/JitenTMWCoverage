importScripts('tmwf-parser.js');

const DICT_URL = 'https://files.catbox.moe/ocveg2.gz';
const JITEN_API_BASE = 'https://api.jiten.moe/api';
const DB_NAME = 'jiten-tmw-coverage-db';
const DB_VERSION = 1;
const DICT_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const DECK_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours

const DEFAULT_SETTINGS = {
  targetTier: 'Major',
  autoScanCards: true,
  showTierBreakdown: true,
};

let memoryIndex = null;
let indexPromise = null;
const inFlightDecks = new Map();

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('dict')) {
        db.createObjectStore('dict');
      }
      if (!db.objectStoreNames.contains('decks')) {
        db.createObjectStore('decks');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(storeName, key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(storeName, key, value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbClear(storeName) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbCount(storeName) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).count();
    req.onsuccess = () => resolve(req.result || 0);
    req.onerror = () => reject(req.error);
  });
}

async function getSettings() {
  const stored = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(stored.settings || {}) };
}

async function saveSettings(partial) {
  const next = { ...(await getSettings()), ...partial };
  await chrome.storage.local.set({ settings: next });
  return next;
}

async function ensureDictionaryLoaded(forceRefresh = false) {
  if (memoryIndex && !forceRefresh) {
    return memoryIndex;
  }
  if (indexPromise && !forceRefresh) {
    return indexPromise;
  }

  indexPromise = (async () => {
    if (!forceRefresh) {
      try {
        const cached = await idbGet('dict', 'tmwf-raw');
        if (cached && cached.rawBytes && Date.now() - cached.savedAt < DICT_TTL_MS) {
          memoryIndex = parseTmwfRaw(new Uint8Array(cached.rawBytes));
          return memoryIndex;
        }
      } catch (err) {
        console.warn('[Jiten TMW] Failed reading IndexedDB dict cache:', err);
      }
    }

    const res = await fetch(DICT_URL, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error('Failed to download ocveg2.gz (' + res.status + ')');
    }
    const gzBuffer = await res.arrayBuffer();
    const rawBytes = await decompressGzipBuffer(gzBuffer);
    memoryIndex = parseTmwfRaw(rawBytes);

    try {
      await idbPut('dict', 'tmwf-raw', {
        rawBytes: rawBytes.buffer,
        savedAt: Date.now(),
      });
    } catch (err) {
      console.warn('[Jiten TMW] Could not persist dict cache:', err);
    }

    return memoryIndex;
  })();

  try {
    return await indexPromise;
  } finally {
    indexPromise = null;
  }
}

async function fetchAllDeckWords(deckId) {
  const pageSize = 200;
  const firstRes = await fetch(
    `${JITEN_API_BASE}/media-deck/${deckId}/vocabulary?offset=0&limit=${pageSize}`,
  );
  if (!firstRes.ok) {
    throw new Error(`Jiten API returned ${firstRes.status} for deck ${deckId}`);
  }
  const firstJson = await firstRes.json();
  const totalItems = Number(firstJson.totalItems || 0);
  const words = [...((firstJson.data && firstJson.data.words) || [])];

  if (words.length >= totalItems) {
    return words;
  }

  const offsets = [];
  for (let off = pageSize; off < totalItems; off += pageSize) {
    offsets.push(off);
  }

  const concurrency = 4;
  let cursor = 0;
  const pages = new Array(offsets.length);

  async function worker() {
    while (cursor < offsets.length) {
      const idx = cursor++;
      const off = offsets[idx];
      const r = await fetch(
        `${JITEN_API_BASE}/media-deck/${deckId}/vocabulary?offset=${off}&limit=${pageSize}`,
      );
      if (!r.ok) {
        throw new Error(`Jiten API returned ${r.status} at offset ${off}`);
      }
      const j = await r.json();
      pages[idx] = (j.data && j.data.words) || [];
    }
  }

  const workers = [];
  for (let i = 0; i < Math.min(concurrency, offsets.length); i++) {
    workers.push(worker());
  }
  await Promise.all(workers);

  for (let i = 0; i < pages.length; i++) {
    if (pages[i]) words.push(...pages[i]);
  }
  return words;
}

function summarizeRawDeckWords(index, words) {
  const tierUnique = new Array(TMW_TIERS.length).fill(0);
  const tierOcc = new Array(TMW_TIERS.length).fill(0);
  let totalUniqueWords = 0;
  let totalOccurrences = 0;
  const topWords = [];

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const occ = Math.max(0, Number(w.occurrences) || 0);
    totalUniqueWords += 1;
    totalOccurrences += occ;
    const match = matchJitenWordWithIndex(index, w);
    if (match) {
      tierUnique[match.tierIndex] += 1;
      tierOcc[match.tierIndex] += occ;
      topWords.push({
        wordId: w.wordId,
        display: stripFurigana(w.mainReading && w.mainReading.text),
        reading: stripFurigana(
          (w.alternativeReadings || []).find((a) => a.readingType !== 0)?.text || '',
        ),
        occurrences: occ,
        meaning:
          w.definitions && w.definitions[0] && w.definitions[0].meanings
            ? w.definitions[0].meanings.slice(0, 3).join('; ')
            : '',
        tierIndex: match.tierIndex,
        rankLabel: match.rankLabel,
        freq: match.freq,
      });
    } else {
      topWords.push({
        wordId: w.wordId,
        display: stripFurigana(w.mainReading && w.mainReading.text),
        reading: stripFurigana(
          (w.alternativeReadings || []).find((a) => a.readingType !== 0)?.text || '',
        ),
        occurrences: occ,
        meaning:
          w.definitions && w.definitions[0] && w.definitions[0].meanings
            ? w.definitions[0].meanings.slice(0, 3).join('; ')
            : '',
        tierIndex: -1,
        rankLabel: 'Not in TMW v2',
        freq: null,
      });
    }
  }

  topWords.sort((a, b) => b.occurrences - a.occurrences);
  const perTierCounts = new Map();
  const balancedTopWords = [];
  for (let i = 0; i < topWords.length; i++) {
    const item = topWords[i];
    const cnt = perTierCounts.get(item.tierIndex) || 0;
    if (cnt < 25) {
      perTierCounts.set(item.tierIndex, cnt + 1);
      balancedTopWords.push(item);
    }
  }

  return {
    v: 2,
    totalUniqueWords,
    totalOccurrences,
    tierUnique,
    tierOcc,
    topWords: balancedTopWords,
    savedAt: Date.now(),
  };
}

function buildResultFromSummary(deckId, summary, targetTier) {
  const targetTierIndex = Math.max(0, TMW_TIERS.indexOf(targetTier));
  let matchedAnyUnique = 0;
  let matchedAnyOccurrences = 0;
  let coveredUniqueWords = 0;
  let coveredOccurrences = 0;
  let higherRankUnique = 0;
  let higherRankOccurrences = 0;

  for (let i = 0; i < TMW_TIERS.length; i++) {
    matchedAnyUnique += summary.tierUnique[i];
    matchedAnyOccurrences += summary.tierOcc[i];
    if (i <= targetTierIndex) {
      coveredUniqueWords += summary.tierUnique[i];
      coveredOccurrences += summary.tierOcc[i];
    } else {
      higherRankUnique += summary.tierUnique[i];
      higherRankOccurrences += summary.tierOcc[i];
    }
  }

  const unrankedUnique = Math.max(0, summary.totalUniqueWords - matchedAnyUnique);
  const unrankedOccurrences = Math.max(0, summary.totalOccurrences - matchedAnyOccurrences);

  const tierBreakdown = TMW_TIERS.map((tier, idx) => ({
    tier,
    tierIndex: idx,
    uniqueCount: summary.tierUnique[idx],
    occurrenceCount: summary.tierOcc[idx],
    uniquePct:
      summary.totalUniqueWords > 0
        ? (summary.tierUnique[idx] / summary.totalUniqueWords) * 100
        : 0,
    weightedPct:
      summary.totalOccurrences > 0
        ? (summary.tierOcc[idx] / summary.totalOccurrences) * 100
        : 0,
    color: TMW_TIER_COLORS[tier],
  }));

  const topUncoveredWords = (summary.topWords || [])
    .filter((w) => w.tierIndex === -1 || w.tierIndex > targetTierIndex)
    .sort((a, b) => b.occurrences - a.occurrences)
    .map((w) => ({
      wordId: w.wordId,
      display: w.display,
      reading: w.reading,
      occurrences: w.occurrences,
      meaning: w.meaning,
      tmwTier: w.tierIndex === -1 ? 'Unranked' : TMW_TIERS[w.tierIndex],
      tmwRankLabel: w.rankLabel,
      tmwFrequency: w.freq,
    }));

  return {
    deckId,
    targetTier,
    targetTierIndex,
    totalUniqueWords: summary.totalUniqueWords,
    totalOccurrences: summary.totalOccurrences,
    matchedAnyUnique,
    matchedAnyOccurrences,
    coveredUniqueWords,
    coveredOccurrences,
    uniqueCoveragePct:
      summary.totalUniqueWords > 0
        ? (coveredUniqueWords / summary.totalUniqueWords) * 100
        : 0,
    weightedCoveragePct:
      summary.totalOccurrences > 0
        ? (coveredOccurrences / summary.totalOccurrences) * 100
        : 0,
    tierBreakdown,
    uncoveredBreakdown: {
      higherRankUnique,
      higherRankOccurrences,
      unrankedUnique,
      unrankedOccurrences,
    },
    topUncoveredWords,
    computedAt: new Date(summary.savedAt).toISOString(),
  };
}

async function getDeckCoverage(deckId, targetTierOverride, forceRefresh = false) {
  const settings = await getSettings();
  const targetTier = targetTierOverride || settings.targetTier || 'Major';

  if (!forceRefresh) {
    const cachedSummary = await idbGet('decks', String(deckId));
    if (
      cachedSummary &&
      cachedSummary.v === 2 &&
      Date.now() - cachedSummary.savedAt < DECK_TTL_MS
    ) {
      return buildResultFromSummary(deckId, cachedSummary, targetTier);
    }
  }

  if (inFlightDecks.has(deckId)) {
    const summary = await inFlightDecks.get(deckId);
    return buildResultFromSummary(deckId, summary, targetTier);
  }

  const job = (async () => {
    const [index, words] = await Promise.all([
      ensureDictionaryLoaded(false),
      fetchAllDeckWords(deckId),
    ]);
    const summary = summarizeRawDeckWords(index, words);
    try {
      await idbPut('decks', String(deckId), summary);
    } catch (err) {
      console.warn('[Jiten TMW] Could not cache deck summary:', err);
    }
    return summary;
  })();

  inFlightDecks.set(deckId, job);
  try {
    const summary = await job;
    return buildResultFromSummary(deckId, summary, targetTier);
  } finally {
    inFlightDecks.delete(deckId);
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (msg.type === 'GET_STATUS') {
      const settings = await getSettings();
      const index = await ensureDictionaryLoaded(false);
      const cachedDecks = await idbCount('decks');
      sendResponse({
        ok: true,
        settings,
        cachedDecks,
        dict: {
          title: index.metadata.title,
          revision: index.metadata.revision,
          entryCount: index.entryCount,
          tierTotals: index.tierTotals,
          tiers: TMW_TIERS,
        },
      });
    } else if (msg.type === 'GET_SETTINGS') {
      const settings = await getSettings();
      sendResponse({ ok: true, settings });
    } else if (msg.type === 'UPDATE_SETTINGS') {
      const settings = await saveSettings(msg.settings || {});
      sendResponse({ ok: true, settings });
    } else if (msg.type === 'GET_DECK_COVERAGE') {
      const coverage = await getDeckCoverage(
        Number(msg.deckId),
        msg.targetTier,
        Boolean(msg.forceRefresh),
      );
      sendResponse({ ok: true, coverage });
    } else if (msg.type === 'REFRESH_DICT') {
      const index = await ensureDictionaryLoaded(true);
      await idbClear('decks');
      sendResponse({
        ok: true,
        entryCount: index.entryCount,
      });
    } else if (msg.type === 'CLEAR_DECK_CACHE') {
      await idbClear('decks');
      sendResponse({ ok: true });
    } else {
      sendResponse({ ok: false, error: 'Unknown message type' });
    }
  })().catch((err) => {
    sendResponse({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  });
  return true;
});
