(() => {
  const TMW_TIERS = [
    'Student',
    'Trainee',
    'Debut',
    'Major',
    'Prima',
    'Divine',
    'Eternal',
    'Immortal',
    'Mythic',
  ];

  let currentSettings = {
    targetTier: 'Major',
    autoScanCards: true,
    showTierBreakdown: true,
  };

  let scanQueue = [];
  let activeFetches = 0;
  const MAX_CONCURRENT_CARDS = 2;
  const processedDeckCards = new WeakSet();
  let intersectionObserver = null;

  function sendMessage(msg) {
    return new Promise((resolve, reject) => {
      try {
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
      } catch (err) {
        reject(err);
      }
    });
  }

  function isDetailRoute() {
    return /^\/decks\/media\/(\d+)(?:\/(detail|vocabulary|kanji|stats))?/.test(
      window.location.pathname,
    );
  }

  function isSubPageRoute() {
    return /^\/decks\/media\/(\d+)\/(vocabulary|kanji|stats)/.test(
      window.location.pathname,
    );
  }

  function getDetailDeckId() {
    const match = window.location.pathname.match(/^\/decks\/media\/(\d+)/);
    return match ? Number(match[1]) : null;
  }

  function extractDeckIdFromCard(cardEl) {
    const link = cardEl.querySelector('a[href*="/decks/media/"]');
    if (!link) return null;
    const match = (link.getAttribute('href') || '').match(/\/decks\/media\/(\d+)/);
    return match ? Number(match[1]) : null;
  }

  function formatPct(val) {
    return Number(val || 0).toFixed(1) + '%';
  }

  function formatInt(val) {
    return Number(val || 0).toLocaleString();
  }

  function buildStackedBar(coverage) {
    const bar = document.createElement('div');
    bar.className = 'jiten-tmw-bar-track';

    for (let i = 0; i < coverage.tierBreakdown.length; i++) {
      const item = coverage.tierBreakdown[i];
      if (item.weightedPct <= 0.05) continue;
      const seg = document.createElement('div');
      seg.className = 'jiten-tmw-bar-seg';
      if (i > coverage.targetTierIndex) {
        seg.classList.add('jiten-tmw-bar-seg--beyond');
      }
      seg.style.width = item.weightedPct.toFixed(3) + '%';
      seg.style.backgroundColor = item.color;
      seg.title = `${item.tier}: ${formatPct(item.weightedPct)} weighted (${formatInt(item.uniqueCount)} unique words)`;
      bar.appendChild(seg);
    }

    return bar;
  }

  function renderDetailWidget(container, deckId, coverage) {
    const isSubPage = container.dataset.routeKind === 'subpage';
    container.innerHTML = '';
    container.className = isSubPage
      ? 'jiten-tmw-panel jiten-tmw-panel--subpage'
      : 'jiten-tmw-panel';
    container.dataset.deckId = String(deckId);

    const header = document.createElement('div');
    header.className = 'jiten-tmw-panel-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'jiten-tmw-title-wrap';
    const title = document.createElement('span');
    title.className = 'jiten-tmw-title';
    title.textContent = 'TMW v2 Coverage';
    const sub = document.createElement('span');
    sub.className = 'jiten-tmw-subtitle';
    sub.textContent = `${formatInt(coverage.coveredUniqueWords)} / ${formatInt(coverage.totalUniqueWords)} unique words`;
    titleWrap.appendChild(title);
    titleWrap.appendChild(sub);

    const controls = document.createElement('div');
    controls.className = 'jiten-tmw-controls';
    const label = document.createElement('label');
    label.className = 'jiten-tmw-select-label';
    label.textContent = 'Target Rank';
    const select = document.createElement('select');
    select.className = 'jiten-tmw-select';
    for (const tier of TMW_TIERS) {
      const opt = document.createElement('option');
      opt.value = tier;
      opt.textContent = tier;
      if (tier === coverage.targetTier) opt.selected = true;
      select.appendChild(opt);
    }
    select.addEventListener('change', async () => {
      const nextTier = select.value;
      currentSettings.targetTier = nextTier;
      await sendMessage({ type: 'UPDATE_SETTINGS', settings: { targetTier: nextTier } });
      loadDetailPanel(container, deckId, nextTier, false);
    });
    controls.appendChild(label);
    controls.appendChild(select);

    header.appendChild(titleWrap);
    header.appendChild(controls);
    container.appendChild(header);

    const metricsRow = document.createElement('div');
    metricsRow.className = 'jiten-tmw-metrics';

    const m1 = document.createElement('div');
    m1.className = 'jiten-tmw-metric';
    m1.innerHTML = `<span class="jiten-tmw-metric-label">Weighted Coverage (up to ${coverage.targetTier})</span><span class="jiten-tmw-metric-value">${formatPct(coverage.weightedCoveragePct)}</span>`;

    const m2 = document.createElement('div');
    m2.className = 'jiten-tmw-metric';
    m2.innerHTML = `<span class="jiten-tmw-metric-label">Unique Word Coverage</span><span class="jiten-tmw-metric-value">${formatPct(coverage.uniqueCoveragePct)}</span>`;

    const m3 = document.createElement('div');
    m3.className = 'jiten-tmw-metric';
    m3.innerHTML = `<span class="jiten-tmw-metric-label">Any TMW Rank Match</span><span class="jiten-tmw-metric-value">${formatPct(
      coverage.totalOccurrences > 0
        ? (coverage.matchedAnyOccurrences / coverage.totalOccurrences) * 100
        : 0,
    )}</span>`;

    metricsRow.appendChild(m1);
    metricsRow.appendChild(m2);
    metricsRow.appendChild(m3);
    container.appendChild(metricsRow);

    container.appendChild(buildStackedBar(coverage));

    if (currentSettings.showTierBreakdown) {
      const grid = document.createElement('div');
      grid.className = 'jiten-tmw-tier-grid';
      for (let i = 0; i < coverage.tierBreakdown.length; i++) {
        const item = coverage.tierBreakdown[i];
        const cell = document.createElement('div');
        cell.className = 'jiten-tmw-tier-cell';
        if (i <= coverage.targetTierIndex) {
          cell.classList.add('jiten-tmw-tier-cell--active');
        }
        cell.innerHTML = `
          <div class="jiten-tmw-tier-head">
            <span class="jiten-tmw-swatch" style="background:${item.color}"></span>
            <span class="jiten-tmw-tier-name">${item.tier}</span>
          </div>
          <div class="jiten-tmw-tier-stats">${formatPct(item.weightedPct)} · ${formatInt(item.uniqueCount)} ${item.uniqueCount === 1 ? 'word' : 'words'}</div>
        `;
        grid.appendChild(cell);
      }
      container.appendChild(grid);
    }

    if (coverage.topUncoveredWords && coverage.topUncoveredWords.length > 0) {
      const availableRanks = [];
      for (let i = coverage.targetTierIndex + 1; i < TMW_TIERS.length; i++) {
        availableRanks.push(TMW_TIERS[i]);
      }
      availableRanks.push('Unranked');

      const tierColorMap = new Map(
        coverage.tierBreakdown.map((t) => [t.tier, t.color]),
      );
      const selectedRanks = new Set();

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'jiten-tmw-toggle-btn';

      const wrap = document.createElement('div');
      wrap.className = 'jiten-tmw-uncovered-wrap';
      wrap.hidden = true;

      const filterBar = document.createElement('div');
      filterBar.className = 'jiten-tmw-rank-filters';

      const listWrap = document.createElement('div');
      listWrap.className = 'jiten-tmw-uncovered-list';

      function getFilteredWords() {
        const filtered =
          selectedRanks.size === 0
            ? coverage.topUncoveredWords
            : coverage.topUncoveredWords.filter((w) => selectedRanks.has(w.tmwTier));
        return filtered.slice(0, 30);
      }

      function updateToggleText() {
        const count = getFilteredWords().length;
        toggleBtn.textContent = wrap.hidden
          ? `Show top uncovered words (${count})`
          : `Hide top uncovered words (${count})`;
      }

      function renderFilterBar() {
        filterBar.innerHTML = '';

        const allBtn = document.createElement('button');
        allBtn.type = 'button';
        allBtn.className = 'jiten-tmw-rank-filter-btn';
        allBtn.setAttribute('aria-pressed', String(selectedRanks.size === 0));
        allBtn.textContent = 'All ranks';
        allBtn.addEventListener('click', () => {
          selectedRanks.clear();
          renderFilterBar();
          renderWordRows();
          updateToggleText();
        });
        filterBar.appendChild(allBtn);

        for (const rankName of availableRanks) {
          const hasAny = coverage.topUncoveredWords.some(
            (w) => w.tmwTier === rankName,
          );
          if (!hasAny) continue;

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'jiten-tmw-rank-filter-btn';
          btn.setAttribute('aria-pressed', String(selectedRanks.has(rankName)));

          const sw = document.createElement('span');
          sw.className = 'jiten-tmw-swatch';
          sw.style.backgroundColor = tierColorMap.get(rankName) || '#64748b';
          btn.appendChild(sw);

          const txt = document.createElement('span');
          txt.textContent = rankName;
          btn.appendChild(txt);

          btn.addEventListener('click', () => {
            if (selectedRanks.has(rankName)) {
              selectedRanks.delete(rankName);
            } else {
              selectedRanks.add(rankName);
            }
            renderFilterBar();
            renderWordRows();
            updateToggleText();
          });
          filterBar.appendChild(btn);
        }
      }

      function renderWordRows() {
        listWrap.innerHTML = '';
        const visibleWords = getFilteredWords();

        if (visibleWords.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'jiten-tmw-uncovered-empty';
          empty.textContent = 'No uncovered words match the selected ranks.';
          listWrap.appendChild(empty);
          return;
        }

        for (const word of visibleWords) {
          const row = document.createElement('div');
          row.className = 'jiten-tmw-uncovered-row';
          const left = document.createElement('div');
          left.className = 'jiten-tmw-uncovered-word';
          const wordText =
            word.reading && word.reading !== word.display
              ? `${word.display} (${word.reading})`
              : word.display;
          left.textContent = wordText;
          left.title = wordText;

          const mid = document.createElement('div');
          mid.className = 'jiten-tmw-uncovered-meaning';
          mid.textContent = word.meaning || '—';
          if (word.meaning) mid.title = word.meaning;

          const right = document.createElement('div');
          right.className = 'jiten-tmw-uncovered-meta';
          right.textContent = `${word.tmwTier} · ${formatInt(word.occurrences)}×`;
          row.appendChild(left);
          row.appendChild(mid);
          row.appendChild(right);
          listWrap.appendChild(row);
        }
      }

      renderFilterBar();
      renderWordRows();
      updateToggleText();

      toggleBtn.addEventListener('click', () => {
        wrap.hidden = !wrap.hidden;
        updateToggleText();
      });

      wrap.appendChild(filterBar);
      wrap.appendChild(listWrap);
      container.appendChild(toggleBtn);
      container.appendChild(wrap);
    }
  }

  async function loadDetailPanel(container, deckId, targetTierOverride, forceRefresh) {
    const isSubPage = container.dataset.routeKind === 'subpage';
    container.className = isSubPage
      ? 'jiten-tmw-panel jiten-tmw-panel--subpage jiten-tmw-panel--loading'
      : 'jiten-tmw-panel jiten-tmw-panel--loading';
    container.innerHTML = `<div class="jiten-tmw-loading-row">Calculating TMW v2 coverage for deck #${deckId}...</div>`;
    try {
      const res = await sendMessage({
        type: 'GET_DECK_COVERAGE',
        deckId,
        targetTier: targetTierOverride,
        forceRefresh,
      });
      renderDetailWidget(container, deckId, res.coverage);
    } catch (err) {
      container.className = 'jiten-tmw-panel jiten-tmw-panel--error';
      container.innerHTML = `<div class="jiten-tmw-error-row">TMW v2 coverage error: ${err.message}</div>`;
    }
  }

  function renderCardWidget(slot, deckId, coverage) {
    slot.innerHTML = '';
    slot.className = 'jiten-tmw-card-box';

    const top = document.createElement('div');
    top.className = 'jiten-tmw-card-top';
    top.innerHTML = `
      <span class="jiten-tmw-card-label">TMW ${coverage.targetTier}</span>
      <span class="jiten-tmw-card-nums">${formatPct(coverage.weightedCoveragePct)} weighted · ${formatPct(coverage.uniqueCoveragePct)} unique</span>
    `;
    slot.appendChild(top);
    slot.appendChild(buildStackedBar(coverage));
  }

  function enqueueCardScan(slot, deckId) {
    scanQueue.push({ slot, deckId });
    pumpScanQueue();
  }

  function pumpScanQueue() {
    while (activeFetches < MAX_CONCURRENT_CARDS && scanQueue.length > 0) {
      const job = scanQueue.shift();
      if (!job || !document.body.contains(job.slot)) continue;
      activeFetches += 1;
      job.slot.className = 'jiten-tmw-card-box jiten-tmw-card-box--loading';
      job.slot.innerHTML = `<span class="jiten-tmw-card-label">TMW v2</span><span class="jiten-tmw-card-nums">Scanning vocabulary...</span>`;

      sendMessage({
        type: 'GET_DECK_COVERAGE',
        deckId: job.deckId,
      })
        .then((res) => {
          if (document.body.contains(job.slot)) {
            renderCardWidget(job.slot, job.deckId, res.coverage);
          }
        })
        .catch((err) => {
          if (document.body.contains(job.slot)) {
            job.slot.className = 'jiten-tmw-card-box jiten-tmw-card-box--error';
            job.slot.textContent = 'TMW v2 unavailable: ' + err.message;
          }
        })
        .finally(() => {
          activeFetches -= 1;
          pumpScanQueue();
        });
    }
  }

  function ensureIntersectionObserver() {
    if (intersectionObserver) return intersectionObserver;
    intersectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const slot = entry.target;
          const deckId = Number(slot.dataset.deckId);
          if (!deckId || slot.dataset.scanned === '1') continue;
          slot.dataset.scanned = '1';
          intersectionObserver.unobserve(slot);
          enqueueCardScan(slot, deckId);
        }
      },
      { rootMargin: '180px' },
    );
    return intersectionObserver;
  }

  function mountOnDetailPage() {
    const deckId = getDetailDeckId();
    if (!deckId) return;

    const subPage = isSubPageRoute();
    const routeKind = subPage ? 'subpage' : 'detail';

    const existing = document.querySelector(
      `.jiten-tmw-panel[data-deck-id="${deckId}"][data-route-kind="${routeKind}"]`,
    );
    if (existing) return;

    const stale = document.querySelector('.jiten-tmw-panel');
    if (stale) stale.remove();

    const container = document.createElement('div');
    container.dataset.deckId = String(deckId);
    container.dataset.routeKind = routeKind;

    if (subPage) {
      const breadcrumb =
        document.querySelector('.container nav.p-breadcrumb') ||
        document.querySelector('nav.p-breadcrumb');
      if (breadcrumb && breadcrumb.parentElement) {
        breadcrumb.insertAdjacentElement('afterend', container);
      } else {
        const pageWrap =
          document.querySelector('#app .container.max-w-6xl') ||
          document.querySelector('.container.max-w-6xl') ||
          document.querySelector('main');
        if (!pageWrap) return;
        pageWrap.prepend(container);
      }
    } else {
      const anchor = document
        .querySelector('[data-stat="uniqueWords"]')
        ?.closest('.p-card-content');
      if (!anchor) return;
      anchor.appendChild(container);
    }

    loadDetailPanel(container, deckId, currentSettings.targetTier, false);
  }

  function mountOnCatalogCards() {
    const cards = document.querySelectorAll('.p-card');
    for (const card of cards) {
      if (processedDeckCards.has(card)) continue;
      const deckId = extractDeckIdFromCard(card);
      if (!deckId) continue;

      const content = card.querySelector('.p-card-content');
      if (!content) continue;
      if (card.querySelector('.jiten-tmw-card-box')) continue;

      processedDeckCards.add(card);

      const slot = document.createElement('div');
      slot.className = 'jiten-tmw-card-box';
      slot.dataset.deckId = String(deckId);
      content.appendChild(slot);

      if (currentSettings.autoScanCards) {
        ensureIntersectionObserver().observe(slot);
      } else {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'jiten-tmw-scan-btn';
        btn.textContent = `Check TMW ${currentSettings.targetTier} coverage`;
        btn.addEventListener('click', () => {
          slot.dataset.scanned = '1';
          enqueueCardScan(slot, deckId);
        });
        slot.appendChild(btn);
      }
    }
  }

  function scanPage() {
    if (!window.location.pathname.startsWith('/decks/media')) return;
    if (isDetailRoute()) {
      mountOnDetailPage();
    } else {
      mountOnCatalogCards();
    }
  }

  async function init() {
    try {
      const res = await sendMessage({ type: 'GET_SETTINGS' });
      currentSettings = res.settings;
    } catch {
      // Fallback to defaults if background is still initializing
    }

    scanPage();

    let debounceTimer = null;
    const observer = new MutationObserver(() => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(scanPage, 250);
    });
    observer.observe(document.body, { childList: true, subtree: true });

    let lastHref = window.location.href;
    setInterval(() => {
      if (window.location.href !== lastHref) {
        lastHref = window.location.href;
        scanPage();
      }
    }, 500);
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'SETTINGS_UPDATED' && msg.settings) {
      currentSettings = msg.settings;
      const detail = document.querySelector('.jiten-tmw-panel');
      if (detail && detail.dataset.deckId) {
        loadDetailPanel(
          detail,
          Number(detail.dataset.deckId),
          currentSettings.targetTier,
          false,
        );
      }
      document.querySelectorAll('.jiten-tmw-card-box').forEach((slot) => {
        const deckId = Number(slot.dataset.deckId);
        if (deckId && slot.dataset.scanned === '1') {
          enqueueCardScan(slot, deckId);
        }
      });
    }
  });

  init();
})();
